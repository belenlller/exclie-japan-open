// Conformance test for a mapping file. Anyone can run it with their own file and a sample of their own messages:
//   node receiver/conformance.ts my-system.json my-sample.hl7      (or .csv)
// It checks conformance with THIS project's common format. It is not a test of HL7, of FHIR or of any national standard.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv } from './csv.ts';
import { read } from './hl7.ts';
import { Journal } from './journal.ts';
import { type Mapping, type Resource, type Rule, SetAside, csvReader, decode, hl7Reader, messageId, parse, problems, translate } from './mapping.ts';
import { splitMessages } from './server.ts';

type Reader = ReturnType<typeof csvReader>;
type Sample = { get: Reader; make: (get: Reader) => Resource[]; raw: string };
export type Check = { name: string; ok: boolean; detail: string };

function samples(m: Mapping, bytes: Buffer): Sample[] {
  if (m.format === 'csv') return parseCsv(decode(m, bytes)).map((row) => ({ get: csvReader(row), make: (get) => translate(m, get), raw: JSON.stringify(row) }));
  return splitMessages(bytes).map((one) => {
    const raw = decode(m, one), msg = parse(raw);
    if (read(msg, 'MSH-3') !== m.sender) throw new Error(`the sample says it comes from "${read(msg, 'MSH-3')}", the mapping expects "${m.sender}"`);
    return { get: hl7Reader(msg), make: (get) => translate(m, get, msg), raw };
  });
}

const at = (r: Rule | undefined) => (r === undefined ? [] : [typeof r === 'string' ? r : r.at]).filter((p) => !p.startsWith('='));
const reason = (f: () => unknown) => { try { f(); return ''; } catch (e) { return e instanceof SetAside ? e.message : `crash: ${(e as Error).message}`; } };

function wrongShape(all: Resource[]): string {
  const [p, ...rest] = all as [any, ...any[]];
  if (p?.resourceType !== 'Patient' || !p.identifier?.[0]?.value || !p.name?.length) return 'the first resource is not a complete Patient';
  if (p.birthDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(p.birthDate)) return `birthDate ${p.birthDate}`;
  for (const r of rest) if (r.subject?.reference !== `Patient/${p.id}`) return `${r.resourceType} does not point to its patient`;
  return new Set(all.map((r) => r.id)).size === all.length ? '' : 'two resources share an id';
}

export function conformance(m: Mapping, bytes: Buffer): Check[] {
  const out: Check[] = [];
  const check = (name: string, detail: string, good = 'yes') => out.push({ name, ok: detail === '', detail: detail || good });
  const wrong = problems(m);
  check('The mapping file is well formed', wrong.join('; '));
  if (wrong.length) return out;

  let list: Sample[] = [];
  check('The sample can be read', reason(() => { list = samples(m, bytes); if (!list.length) throw new SetAside('no messages in the sample'); }), `${list.length} messages`);
  if (!list.length) return out;

  const failed = list.map((s, i) => [i + 1, reason(() => s.make(s.get))] as const).filter(([, r]) => r);
  check('Every message is translated', failed.map(([i, r]) => `message ${i}: ${r}`).join('; '), `${list.length} of ${list.length}`);
  if (failed.length) return out;

  check('The result has the common shape', list.map((s) => wrongShape(s.make(s.get))).find(Boolean) ?? '');
  check('The same message always gives the same result', list.every((s) => JSON.stringify(s.make(s.get)) === JSON.stringify(s.make(s.get))) ? '' : 'it changes');

  const folder = mkdtempSync(join(tmpdir(), 'conformance-'));
  const journal = new Journal(join(folder, 'journal.jsonl'));
  try {
    const ids = list.map((s) => messageId(m, s.get));
    check('Message numbers do not repeat inside the sample', new Set(ids).size === ids.length ? '' : 'two different messages share a number');
    const twice = [...list, ...list].map((s) => journal.add(m.system, m.role, messageId(m, s.get), s.raw, () => s.make(s.get)).status);
    check('A repeated message is not stored twice', twice.slice(list.length).every((s) => s === 'duplicate') ? '' : 'it was stored again');
  } finally { journal.close(); rmSync(folder, { recursive: true }); }

  const names = [m.patient.kanji, m.patient.kana, m.patient.latin].flatMap((n) => (n ? [...at(n.family), ...at(n.given)] : []));
  for (const [what, paths, expected] of [['message number', [m.messageId], 'missing_message_id'], ['hospital', at(m.hospital), 'missing_hospital'],
    ['patient number', at(m.patient.id), 'missing_patient_id'], ['name', names, 'missing_patient_name']] as const) {
    if (!paths.length) continue;                       // a constant cannot go missing
    const s = list[0]!, blind: Reader = (path, segment) => (paths.includes(path) ? '' : s.get(path, segment));
    const got = reason(() => s.make(blind));
    check(`Without the ${what}, the message is set aside`, got === expected ? '' : `expected ${expected}, got ${got || 'stored'}`, got);
  }

  // A wrong path does not fail: it just never finds anything. So say what was never found.
  const everything = list.flatMap((s) => s.make(s.get)) as any[];
  const patients = everything.filter((r) => r.resourceType === 'Patient');
  const written = (code: string) => patients.filter((p) => p.name.some((n: any) => n.extension[0].valueCode === code)).length;
  const expected: [string, unknown, number][] = [
    ['kanji', m.patient.kanji, written('IDE')], ['kana', m.patient.kana, written('SYL')], ['latin', m.patient.latin, written('ABC')],
    ['birthDate', m.patient.birthDate, patients.filter((p) => p.birthDate).length], ['sex', m.patient.sex, patients.filter((p) => p.gender).length],
    ['phone', m.patient.phone, patients.filter((p) => p.telecom).length],
    ...(m.records ?? []).map((r): [string, unknown, number] => [r.type, r, everything.filter((x) => x.resourceType === (r.type === 'Outcome' ? 'Observation' : r.type)).length]),
  ];
  const declared = expected.filter(([, rule]) => rule !== undefined);
  check('Everything the mapping promises appears at least once', declared.filter(([, , n]) => n === 0).map(([k]) => `${k}: never found, is the path right?`).join('; '),
    declared.map(([k, , n]) => `${k} ${n}`).join(', '));
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [mapping, sample] = process.argv.slice(2);
  if (!mapping || !sample) { console.error('usage: node receiver/conformance.ts <mapping.json> <sample.hl7 or sample.csv>'); process.exit(2); }
  const checks = conformance(JSON.parse(readFileSync(mapping, 'utf8')), readFileSync(sample));
  for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`);
  const bad = checks.filter((c) => !c.ok).length;
  console.log(bad ? `\n${bad} problem(s).` : '\nThis mapping can be copied to mappings/.');
  process.exit(bad ? 1 : 0);
}
