// The one file each company adds: where each value lives in ITS messages. The same file works in both directions.
import { type Data, type Envelope, type Field, SetAside, VERSIONS, contract, understand } from './contract.ts';
import { type Document, FORMATS } from './documents.ts';
import { CHARSETS, CONTRACT_DATE, CONTRACT_TIME, canon, convert, decode, encode, isFormat } from './formats.ts';

/** A path; "=X" for a value that is always the same; or a path with instructions. */
export type Rule = string | { at: string; format?: string; codes?: Record<string, string>; word?: number };
type Kind = { is: Record<string, string>; fixed?: Record<string, string>; id: string; fields: Record<string, Rule> };
export type Company = {
  company: string; contract: string; format: string; charset: string; sends: string[]; receives: string[]; kinds: Record<string, Kind>;
};

const full = (r: Rule) => (typeof r === 'string' ? { at: r } : r) as Exclude<Rule, string>;
const native = (f: Field) => (f.type === 'date' ? CONTRACT_DATE : CONTRACT_TIME);

/** Everything wrong with the file, in words. Empty means it can be used. */
export function problems(c: Company): string[] {
  if (typeof c !== 'object' || c === null) return ['the file must be a JSON object'];
  const out: string[] = [];
  if (!/^[a-z0-9-]{1,40}$/.test(c.company ?? '')) out.push('company: use lowercase letters, digits and hyphens');
  if (!VERSIONS.includes(c.contract)) out.push(`contract: must be one of ${VERSIONS.join(', ')}`);
  if (!Object.hasOwn(FORMATS, c.format ?? '')) out.push(`format: must be one of ${Object.keys(FORMATS).join(', ')}`);
  if (!CHARSETS.includes(c.charset)) out.push(`charset: must be one of ${CHARSETS.join(', ')}`);
  if (!Array.isArray(c.sends) || !Array.isArray(c.receives) || c.sends.length + c.receives.length === 0) out.push('sends, receives: two lists, and at least one kind between them');
  if (out.length) return out;

  const { kinds } = contract(c.contract), { path } = FORMATS[c.format]!;
  for (const kind of new Set([...c.sends, ...c.receives])) {
    if (!Object.hasOwn(kinds, kind)) { out.push(`${kind}: not a kind of contract ${c.contract} (${Object.keys(kinds).join(', ')})`); continue; }
    const k = c.kinds?.[kind], fields = kinds[kind]!;
    if (!k) { out.push(`kinds.${kind}: missing`); continue; }
    if (!Object.keys(k.is ?? {}).length) out.push(`${kind}.is: say how to recognise this kind of message`);
    for (const [where, p] of [...Object.keys(k.is ?? {}).map((p) => ['is', p]), ...Object.keys(k.fixed ?? {}).map((p) => ['fixed', p]), ['id', k.id]] as [string, string][]) {
      if (typeof p !== 'string' || !path.test(p)) out.push(`${kind}.${where}: "${p}" is not a ${c.format} path`);
    }
    for (const [name, field] of Object.entries(fields)) if (field.required && !k.fields?.[name]) out.push(`${kind}.${name}: missing, and the contract asks for it`);
    for (const [name, r] of Object.entries(k.fields ?? {})) {
      const where = `${kind}.${name}`, field = Object.hasOwn(fields, name) ? fields[name]! : undefined, rule = full(r), at = rule?.at;
      if (!field) { out.push(`${where}: contract ${c.contract} has no such field (${Object.keys(fields).join(', ')})`); continue; }
      if (typeof at !== 'string' || at === '') { out.push(`${where}: needs "at"`); continue; }
      const constant = at.startsWith('=');
      if (constant && c.receives.includes(kind)) out.push(`${where}: a constant cannot hold what others send`);
      if (!constant && !path.test(at)) out.push(`${where}: "${at}" is not a ${c.format} path`);
      if ((field.type === 'date' || field.type === 'time') && !constant && !isFormat(rule.format ?? '', field.type)) {
        out.push(`${where}: needs "format", like ${field.type === 'date' ? 'YYYY/MM/DD or JP-ERA' : 'YYYY/MM/DD hh:mm:ss'}`);
      }
      if (field.type !== 'code') continue;
      const codes = constant ? [at.slice(1)] : Object.values(rule.codes ?? {});
      if (!codes.length) out.push(`${where}: needs "codes"`);
      for (const v of codes) if (!field.values!.includes(v)) out.push(`${where}: "${v}" is not one of ${field.values!.join(', ')}`);
      const written = Object.entries(rule.codes ?? {}).filter(([yours]) => yours !== '*').map(([, v]) => v);
      if (c.receives.includes(kind)) for (const v of field.values!) if (!written.includes(v)) out.push(`${where}: others may send "${v}" and there is no code of yours for it`);
    }
  }
  return out;
}

/** A file of the company → its messages, one by one, so that a bad one does not spoil the rest. */
export const open = (c: Company, bytes: Uint8Array): Document[] => FORMATS[c.format]!.open(decode(bytes, c.charset));

function value(rule: Rule, field: Field, doc: Document): string | number | undefined {
  const r = full(rule);
  let v = r.at.startsWith('=') ? r.at.slice(1) : doc.get(r.at);
  if (r.word) v = v.split(/[\s\u3000]+/)[r.word - 1] ?? '';
  if (v === '') return undefined;
  if (field.type === 'date' || field.type === 'time') return convert(v, r.format ?? native(field), native(field));
  if (field.type === 'yen') {
    const digits = v.normalize('NFKC').replace(/^¥|円$/g, '');
    if (!/^(\d+|\d{1,3}(,\d{3})+)$/.test(digits)) throw new SetAside(`unreadable_amount: ${r.at}`);
    return Number(digits.replaceAll(',', ''));
  }
  if (r.codes) {
    const code = Object.hasOwn(r.codes, v) ? r.codes[v] : r.codes['*'];
    if (code === undefined) throw new SetAside(`unknown_code: ${r.at}`);
    return code;
  }
  return v;
}

function readAs(c: Company, kind: string, doc: Document): { id: string; data: Data } {
  const k = c.kinds[kind]!, fields = contract(c.contract).kinds[kind]!, data: Data = {};
  for (const [name, rule] of Object.entries(k.fields)) { const v = value(rule, fields[name]!, doc); if (v !== undefined) data[name] = v; }
  return { id: doc.get(k.id), data };
}

/** The company's message → the common contract. */
export function read(c: Company, doc: Document): Envelope {
  const kind = Object.keys(c.kinds).find((k) => Object.entries(c.kinds[k]!.is).every(([p, v]) => doc.get(p) === v));
  if (!kind || !c.sends.includes(kind)) throw new SetAside(kind ? `this_company_does_not_send: ${kind}` : 'unknown_message');
  return understand({ contract: c.contract, kind, from: c.company, ...readAs(c, kind, doc) }, c.contract).envelope;
}

/** The common contract → a message of the company, in its format and its characters. It is read back before anybody uses it. */
export function write(c: Company, { kind, id, data }: Pick<Envelope, 'kind' | 'id' | 'data'>): Buffer {
  const k = c.kinds[kind]!, fields = contract(c.contract).kinds[kind]!, { blank } = FORMATS[c.format]!, doc = blank();
  for (const [p, v] of Object.entries({ ...k.fixed, ...k.is })) doc.set(p, v);
  doc.set(k.id, id);
  const kept: Data = {};
  for (const [name, rule] of Object.entries(k.fields)) {
    const v = data[name], field = fields[name]!, r = full(rule);
    if (v === undefined) continue;
    kept[name] = v;
    let mine: string | number = v;
    if (field.type === 'date' || field.type === 'time') mine = convert(String(v), native(field), r.format!);
    else if (field.type === 'code') mine = Object.keys(r.codes!).find((yours) => yours !== '*' && r.codes![yours] === v)!;
    if (r.word) { const words = doc.get(r.at).split('\u3000'); words[r.word - 1] = String(v); mine = Array.from(words, (w) => w ?? '').join('\u3000'); }
    doc.set(r.at, mine);
  }
  const bytes = encode(doc.text(), c.charset), back = readAs(c, kind, open(c, bytes)[0]!);
  const same = (a: unknown, b: unknown) => canon(String(a)) === canon(String(b));
  for (const name of Object.keys({ ...kept, ...back.data })) if (!same(back.data[name], kept[name])) throw new SetAside(`cannot_be_written_here: ${name}`);
  if (!same(back.id, id)) throw new SetAside('cannot_be_written_here: id');
  return bytes;
}
