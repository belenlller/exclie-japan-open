// The check each company runs alone, on its own computer, with invented data and nobody else involved:
//   ./run.sh check my-company.json my-sample.csv
// It checks THIS project's contract. It is not a test of HL7, of FHIR or of any national standard.
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Company, open, problems, read, write } from './company.ts';
import { type Data, SetAside, contract, examples } from './contract.ts';
import { type Document, FORMATS } from './documents.ts';
import { Link, sign } from './link.ts';

export type Check = { id: string; name: string; ok: boolean; detail: string };
const why = (f: () => unknown) => { try { f(); return ''; } catch (e) { return e instanceof SetAside ? e.message : `crash: ${(e as Error).message}`; } };

/** The invented example of a kind, once for every value a code can take, with only the fields this contract version has. */
export function variants(version: string, kind: string): Data[] {
  const fields = contract(version).kinds[kind]!, base = Object.fromEntries(Object.entries(examples()[kind]!).filter(([name]) => name in fields));
  return [base, ...Object.entries(fields).flatMap(([name, f]) => (f.values ?? []).map((v) => ({ ...base, [name]: v })))];
}

export async function check(company: Company, sample: Buffer): Promise<Check[]> {
  const out: Check[] = [];
  const say = (id: string, name: string, wrong: string, good = 'yes') => { out.push({ id, name, ok: wrong === '', detail: wrong || good }); return wrong === ''; };
  if (!say('formed', 'The file is well formed', problems(company).join('; '))) return out;
  const { kinds } = contract(company.contract);

  if (company.sends.length) {
    let docs: Document[] = [];
    if (!say('sample', 'The sample can be read', why(() => { docs = open(company, sample); if (!docs.length) throw new SetAside('there is no message in it'); }), `${docs.length} messages`)) return out;
    const failed = docs.map((d, i) => [i + 1, why(() => read(company, d))] as const).filter(([, r]) => r);
    if (!say('translated', 'Every message reaches the common contract', failed.map(([i, r]) => `message ${i}: ${r}`).join('; '), `${docs.length} of ${docs.length}`)) return out;
    const messages = docs.map((d) => read(company, d));
    say('numbers', 'Message numbers do not repeat', new Set(messages.map((m) => m.kind + m.id)).size === messages.length ? '' : 'two messages share a number');
    // A wrong path does not fail: it just never finds anything. So say what was never found.
    const never = company.sends.flatMap((kind) => Object.keys(company.kinds[kind]!.fields).filter((f) => !messages.some((m) => m.kind === kind && f in m.data)).map((f) => `${kind}.${f}`));
    say('promised', 'Everything the file promises appears in the sample', never.length ? `never found, is the path right? ${never.join(', ')}` : '');
    const silent = company.sends.flatMap((kind) => Object.entries(kinds[kind]!).filter(([, f]) => f.required).flatMap(([name]) => {
      const rule = company.kinds[kind]!.fields[name]!, path = typeof rule === 'string' ? rule : rule.at, i = messages.findIndex((m) => m.kind === kind);
      if (path.startsWith('=') || i < 0) return [];
      const blind = { get: (p: string) => (p === path ? '' : docs[i]!.get(p)) } as Document;
      return why(() => read(company, blind)) ? [] : [`${kind}.${name}`];
    }));
    say('mandatory', 'Without something mandatory, the message is set aside', silent.length ? `not noticed: ${silent.join(', ')}` : '');
  }
  for (const kind of company.receives) {
    const all = variants(company.contract, kind), wrong = [...new Set(all.map((data) => why(() => write(company, { kind, id: 'x-1', data }))).filter(Boolean))];
    say(`written_${kind}`, `What others send can be written here: ${kind}`, wrong.join('; '), `${all.length} variants, written and read back`);
  }
  if (out.every((c) => c.ok)) await together(company, sample, say);
  return out;
}

/** The real link with this file, and one invented partner that writes down what it gets. */
async function together(company: Company, sample: Buffer, say: (id: string, name: string, wrong: string, good?: string) => boolean) {
  const folder = mkdtempSync(join(tmpdir(), 'check-')), key = 'only-for-this-check', got: string[] = [];
  const partner = createServer(async (req, res) => { let body = ''; for await (const p of req) body += p; got.push(body); res.end('{"status":"stored"}'); });
  await new Promise<void>((ok) => partner.listen(0, '127.0.0.1', ok));
  mkdirSync(join(folder, 'system/out'), { recursive: true });
  writeFileSync(join(folder, 'company.json'), JSON.stringify(company));
  writeFileSync(join(folder, 'partners.json'), JSON.stringify({ partner: { url: `http://127.0.0.1:${(partner.address() as { port: number }).port}`, key, send: company.sends } }));
  const extension = FORMATS[company.format]!.extension, link = new Link(folder, { look: 20 }), port = await link.start(0);
  const settle = async () => { for (let last = -1; last !== got.length;) { last = got.length; await new Promise((ok) => setTimeout(ok, 250)); } };
  const send = async (message: object) => {
    const body = JSON.stringify(message);
    const res = await fetch(`http://127.0.0.1:${port}/messages`, { method: 'POST', body, headers: { 'x-from': 'partner', 'x-signature': sign(key, body) } });
    return await res.json() as { status?: string; reason?: string };
  };
  try {
    await settle();
    if (company.sends.length) {
      const expected = open(company, sample).length;
      for (const name of ['1', '2']) { writeFileSync(join(folder, `system/out/${name}.${extension}`), sample); await settle(); }
      say('delivers', 'The link delivers the sample, and the same file again adds nothing', got.length === expected ? '' : `${got.length} deliveries, expected ${expected}`, `${got.length} deliveries`);
    }
    if (company.receives.length) {
      const messages = company.receives.map((kind, i) => ({ contract: company.contract, kind, from: 'partner', id: `P${i}`, data: variants(company.contract, kind)[0]! }));
      const answers = [];
      for (const m of [...messages, ...messages]) answers.push((await send(m)).status);
      const files = readdirSync(join(folder, 'system/in')).filter((f) => f.endsWith(`.${extension}`)).length;
      say('twice', 'What arrives twice is written once', files === messages.length && answers.join() === [...messages.map(() => 'stored'), ...messages.map(() => 'duplicate')].join() ? '' : `${files} files, ${answers.join(', ')}`, `${files} file(s)`);
      const first = messages[0]!, newer = await send({ ...first, contract: '1.99', id: 'P-newer', data: { ...first.data, addedLater: 'x' } });
      say('newer', 'A message of a newer 1.x is understood', newer.status === 'stored' ? '' : `${newer.reason}`);
      const other = await send({ ...first, contract: '2.0', id: 'P-other' });
      say('other', 'A message of contract 2.0 is set aside with its reason', other.reason?.startsWith('other_contract') ? '' : 'it was not', other.reason);
    }
  } finally { await link.stop(); partner.closeAllConnections(); partner.close(); rmSync(folder, { recursive: true }); }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [file, sample] = process.argv.slice(2);
  if (!file || !sample) { console.error('usage: ./run.sh check <my-company.json> <my-sample>'); process.exit(2); }
  const checks = await check(JSON.parse(readFileSync(file, 'utf8')), readFileSync(sample));
  for (const c of checks) console.log(`${c.ok ? 'ok  ' : 'FAIL'} ${c.name}: ${c.detail}`);
  const bad = checks.filter((c) => !c.ok).length;
  console.log(bad ? `\n${bad} problem(s). Nobody else was involved.` : '\nReady. What is left is the agreement with each partner.');
  process.exit(bad ? 1 : 0);
}
