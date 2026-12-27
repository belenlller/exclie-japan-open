// One mapping file per source system. This module reads them and turns a message into the common format, which is based
// on FHIR R4 resources (Patient, Condition, Procedure, Observation). Nothing here knows about any particular hospital.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Message, PATH, type Segment, parse, read } from './hl7.ts';
import { type Row } from './csv.ts';

/** A path ("PID-3.1", or a column name), "=X" for a constant, or a path with instructions. */
export type Rule = string | { at: string; date?: string; codes?: Record<string, string>; word?: number; required?: boolean };
type NameRule = { family: Rule; given: Rule };
type RecordRule = { type: 'Condition' | 'Procedure' | 'Outcome'; each?: string; code: Rule; date?: Rule; stage?: Rule };
export type Mapping = {
  system: string; role: 'registers' | 'reports'; format: 'hl7v2' | 'csv'; charset: string; sender?: string; messageId: string; hospital: Rule;
  patient: { id: Rule; kanji?: NameRule; kana?: NameRule; latin?: NameRule; birthDate?: Rule; sex?: Rule; phone?: Rule };
  records?: RecordRule[];
};
export type Resource = { resourceType: string; id: string; [k: string]: unknown };
export class SetAside extends Error {}

const DATES: Record<string, RegExp> = {
  'YYYYMMDD': /^(\d{4})(\d{2})(\d{2})(?:\d{2,6})?$/,
  'YYYY/MM/DD': /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/,
  'YYYY-MM-DD': /^(\d{4})-(\d{2})-(\d{2})$/,
};
// Japanese eras: first day, last day. A date outside its era is a typing error, not a date.
const ERAS: Record<string, [string, string]> = {
  '大正': ['1912-07-30', '1926-12-25'], '昭和': ['1926-12-25', '1989-01-07'],
  '平成': ['1989-01-08', '2019-04-30'], '令和': ['2019-05-01', '9999-12-31'],
};
const FORMATS = [...Object.keys(DATES), 'JP-ERA'];
const VOCABULARY = {
  sex: ['male', 'female', 'other', 'unknown'],
  Condition: ['lung', 'colon', 'liver', 'stomach', 'breast', 'other'],
  Procedure: ['surgery', 'chemotherapy', 'radiotherapy'],
  Outcome: ['remission', 'stable', 'progression', 'deceased'],
};

export function toIsoDate(value: string, format: string): string {
  let y = 0, m = 0, d = 0, era: [string, string] | undefined;
  if (format === 'JP-ERA') {
    const p = /^(大正|昭和|平成|令和)(元|\d{1,2})年(\d{1,2})月(\d{1,2})日$/.exec(value.normalize('NFKC'));
    if (!p) throw new SetAside('unreadable_date');
    era = ERAS[p[1]!]!;
    y = +era[0].slice(0, 4) + (p[2] === '元' ? 1 : +p[2]!) - 1; m = +p[3]!; d = +p[4]!;
  } else {
    const p = DATES[format]?.exec(value);
    if (!p) throw new SetAside('unreadable_date');
    y = +p[1]!; m = +p[2]!; d = +p[3]!;
  }
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const real = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 10) !== iso) throw new SetAside('unreadable_date');
  if (era && (iso < era[0] || iso > era[1])) throw new SetAside('unreadable_date');
  return iso;
}

/** Everything wrong with a mapping file, in words. Empty means it can be used. */
export function problems(m: Mapping): string[] {
  const out: string[] = [];
  const rule = (where: string, r: Rule | undefined, needed = false) => {
    if (r === undefined) { if (needed) out.push(`${where}: missing`); return; }
    const at = typeof r === 'string' ? r : r?.at;
    if (typeof at !== 'string' || at === '') { out.push(`${where}: needs "at"`); return; }
    if (m.format === 'hl7v2' && !at.startsWith('=') && !PATH.test(at)) out.push(`${where}: "${at}" is not an HL7 path`);
    if (typeof r === 'object' && r.date && !FORMATS.includes(r.date)) out.push(`${where}: date must be one of ${FORMATS.join(', ')}`);
  };
  const codes = (where: string, r: Rule | undefined, allowed: string[]) => {
    const used = typeof r === 'object' ? Object.values(r.codes ?? {}) : typeof r === 'string' && r.startsWith('=') ? [r.slice(1)] : [];
    if (r !== undefined && used.length === 0) out.push(`${where}: needs "codes"`);
    for (const c of used) if (!allowed.includes(c)) out.push(`${where}: "${c}" is not one of ${allowed.join(', ')}`);
  };
  if (!/^[a-z0-9-]{1,40}$/.test(m.system ?? '')) out.push('system: use lowercase letters, digits and hyphens');
  if (m.role !== 'registers' && m.role !== 'reports') out.push('role: registers (creates patients) or reports (only adds facts to them)');
  if (m.format !== 'hl7v2' && m.format !== 'csv') out.push('format: must be hl7v2 or csv');
  try { new TextDecoder(m.charset ?? 'missing'); } catch { out.push(`charset: "${m.charset}" is not known`); }
  if (m.format === 'hl7v2' && !m.sender) out.push('sender: HL7 mappings need the value of MSH-3');
  rule('messageId', m.messageId, true);
  rule('hospital', m.hospital, true);
  rule('patient.id', m.patient?.id, true);
  const names = (['kanji', 'kana', 'latin'] as const).filter((k) => m.patient?.[k]);
  if (names.length === 0) out.push('patient: needs a name (kanji, kana or latin)');
  for (const k of names) { rule(`patient.${k}.family`, m.patient[k]!.family, true); rule(`patient.${k}.given`, m.patient[k]!.given, true); }
  rule('patient.birthDate', m.patient?.birthDate); rule('patient.sex', m.patient?.sex); rule('patient.phone', m.patient?.phone);
  codes('patient.sex', m.patient?.sex, VOCABULARY.sex);
  for (const [i, r] of (m.records ?? []).entries()) {
    const where = `records[${i}]`;
    if (!['Condition', 'Procedure', 'Outcome'].includes(r.type)) { out.push(`${where}.type: Condition, Procedure or Outcome`); continue; }
    if (m.format === 'csv' && r.each) out.push(`${where}.each: only for HL7`);
    rule(`${where}.code`, r.code, true); rule(`${where}.date`, r.date); rule(`${where}.stage`, r.stage);
    codes(`${where}.code`, r.code, VOCABULARY[r.type]);
  }
  return out;
}

export function loadMappings(folder: string): Mapping[] {
  const all = readdirSync(folder).filter((f) => f.endsWith('.json')).sort().map((f) => {
    const m = JSON.parse(readFileSync(join(folder, f), 'utf8')) as Mapping;
    const wrong = problems(m);
    if (wrong.length) throw new Error(`${f}: ${wrong.join('; ')}`);
    return m;
  });
  const keys = all.flatMap((m) => [m.system, ...(m.sender ? [`sender ${m.sender}`] : [])]);
  if (new Set(keys).size !== keys.length) throw new Error('two mappings share a system or a sender');
  return all;
}

export const decode = (m: Mapping, bytes: Uint8Array) => new TextDecoder(m.charset, { fatal: true }).decode(bytes);

type Reader = (path: string, segment?: Segment) => string;
export const hl7Reader = (msg: Message): Reader => (path, segment) => read(msg, path, segment);
export const csvReader = (row: Row): Reader => (column) => row[column] ?? '';

function value(rule: Rule | undefined, get: Reader, segment?: Segment): string | undefined {
  if (rule === undefined) return undefined;
  const r = typeof rule === 'string' ? { at: rule } : rule;
  let v = r.at.startsWith('=') ? r.at.slice(1) : get(r.at, segment);
  if (r.word !== undefined) v = v.split(/[\s\u3000]+/)[r.word - 1] ?? '';
  if (v === '') {
    if (r.required) throw new SetAside(`missing_${r.at}`);
    return undefined;
  }
  if (r.date) return toIsoDate(v, r.date);
  if (r.codes) {
    const c = Object.hasOwn(r.codes, v) ? r.codes[v] : r.codes['*'];
    if (c === undefined) throw new SetAside(`unknown_code_${r.at}`);
    return c;
  }
  return v;
}

export const messageId = (m: Mapping, get: Reader) => value(m.messageId, get) ?? '';

/** Message → resources. Throws SetAside with the reason when something mandatory is missing or cannot be read. */
export function translate(m: Mapping, get: Reader, msg?: Message): Resource[] {
  const id = messageId(m, get);
  if (!id) throw new SetAside('missing_message_id');
  const hospital = value(m.hospital, get);
  if (!hospital) throw new SetAside('missing_hospital');
  const patientId = value(m.patient.id, get);
  if (!patientId) throw new SetAside('missing_patient_id');

  const name = ([['kanji', 'IDE'], ['kana', 'SYL'], ['latin', 'ABC']] as const).flatMap(([script, code]) => {
    const family = value(m.patient[script]?.family, get), given = value(m.patient[script]?.given, get);
    if (!family && !given) return [];
    return [{ family, given: given ? [given] : [],
      extension: [{ url: 'http://hl7.org/fhir/StructureDefinition/iso21090-EN-representation', valueCode: code }] }];
  });
  if (name.length === 0) throw new SetAside('missing_patient_name');

  const base = createHash('sha256').update(JSON.stringify([m.system, id])).digest('hex').slice(0, 24);
  const meta = { source: `urn:demo:${m.system}#${id}` };
  const phone = value(m.patient.phone, get);
  const patient: Resource = {
    resourceType: 'Patient', id: `p-${base}`, meta,
    identifier: [{ system: `urn:demo:hospital:${hospital}`, value: patientId }], name,
    birthDate: value(m.patient.birthDate, get), gender: value(m.patient.sex, get),
    telecom: phone ? [{ system: 'phone', value: phone }] : undefined,
  };

  const subject = { reference: `Patient/${patient.id}` };
  const coded = (kind: string, code: string) => ({ coding: [{ system: `urn:demo:${kind}`, code }] });
  const records = (m.records ?? []).flatMap((r, i) => {
    const segments: (Segment | undefined)[] = r.each && msg ? msg.segments.filter((s) => s.name === r.each) : r.each ? [] : [undefined];
    return segments.flatMap((segment, j): Resource[] => {
      const code = value(r.code, get, segment);
      if (!code) { if (r.each) throw new SetAside(`missing_code_${r.each}`); return []; }
      const date = value(r.date, get, segment), stage = value(r.stage, get, segment);
      const common = { id: `r-${base}-${i}-${j}`, meta, subject };
      if (r.type === 'Condition') return [{ resourceType: 'Condition', ...common, code: coded('tumour', code), recordedDate: date, stage: stage ? [{ summary: { text: stage } }] : undefined }];
      if (r.type === 'Procedure') return [{ resourceType: 'Procedure', ...common, status: 'completed', code: coded('treatment', code), performedDateTime: date }];
      return [{ resourceType: 'Observation', ...common, status: 'final', code: { text: 'outcome' }, valueCodeableConcept: coded('outcome', code), effectiveDateTime: date }];
    });
  });
  return [patient, ...records];
}

export { parse };
