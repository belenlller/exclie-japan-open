// Three ways of writing a message, behind the same two verbs: get(path) and set(path, value).
import { SetAside } from './contract.ts';

export interface Document { get(path: string): string; set(path: string, value: string | number): void; text(): string }
type Format = { path: RegExp; extension: string; open(text: string): Document[]; blank(): Document };

// --- CSV (RFC 4180). A path is the name of a column; the first row names them.
class Row implements Document {
  cells: Map<string, string>;
  constructor(cells: Map<string, string>) { this.cells = cells; }
  get(path: string) { return this.cells.get(path) ?? ''; }
  set(path: string, value: string | number) { this.cells.set(path, String(value)); }
  text() {
    const line = (cells: Iterable<string>) => [...cells].map((c) => (/[",\r\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(',');
    return `${line(this.cells.keys())}\r\n${line(this.cells.values())}\r\n`;
  }
}
function openCsv(text: string): Document[] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  const body = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < body.length; i++) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') quoted = false; else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && body[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (quoted) throw new SetAside('unclosed_quote');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const [head, ...data] = rows.filter((r) => r.some((v) => v.trim() !== ''));
  return data.map((r) => new Row(new Map(head!.map((h, i) => [h.trim(), (r[i] ?? '').trim()]))));
}

// --- JSON. A path is "patient.name.family". A file holds one object or a list of them.
class Tree implements Document {
  root: Record<string, unknown>;
  constructor(root: Record<string, unknown>) { this.root = root; }
  get(path: string) {
    let at: unknown = this.root;
    for (const step of path.split('.')) at = typeof at === 'object' && at !== null && Object.hasOwn(at, step) ? (at as Record<string, unknown>)[step] : undefined;
    return typeof at === 'string' || typeof at === 'number' ? String(at).trim() : '';
  }
  set(path: string, value: string | number) {
    const steps = path.split('.'), last = steps.pop()!;
    let at = this.root;
    for (const step of steps) at = (at[step] ??= {}) as Record<string, unknown>;
    at[last] = value;
  }
  text() { return `${JSON.stringify(this.root, null, 2)}\n`; }
}
function openJson(text: string): Document[] {
  let all: unknown;
  try { all = JSON.parse(text); } catch { throw new SetAside('not_json'); }
  return [all].flat().map((o) => { if (typeof o !== 'object' || o === null) throw new SetAside('not_json_objects'); return new Tree(o as Record<string, unknown>); });
}

// --- HL7 v2, just enough. A path is "PID-3.1" (field 3, component 1) or "PID-5[8=I].1" (the repetition whose component 8 is I).
const HL7 = /^([A-Z][A-Z0-9]{2})-(\d{1,2})(?:\[(\d{1,2})=([A-Za-z0-9]+)\])?(?:\.(\d{1,2}))?$/;
const ESCAPES: Record<string, string> = { F: '|', S: '^', R: '~', T: '&', E: '\\' };
class Hl7 implements Document {
  segments: string[][];                                      // segment → fields; MSH-1 is the separator itself, so MSH counts one more
  constructor(segments: string[][]) { this.segments = segments; }
  private part(path: string) {
    const [, name, field, key, is, component] = HL7.exec(path)!;
    return { name: name!, field: +field!, key: key ? +key : 0, is: is ?? '', component: +(component ?? 1) };
  }
  get(path: string) {
    const p = this.part(path);
    const reps = (this.segments.find((s) => s[0] === p.name)?.[p.field] ?? '').split('~').map((r) => r.split('^'));
    const value = (p.key ? reps.find((r) => r[p.key - 1] === p.is) : reps[0])?.[p.component - 1] ?? '';
    return value.replace(/\\([FSRTE])\\/g, (_, c: string) => ESCAPES[c]!).trim();
  }
  set(path: string, value: string | number) {
    const p = this.part(path);
    let segment = this.segments.find((s) => s[0] === p.name);
    if (!segment) this.segments.push(segment = [p.name]);
    while (segment.length <= p.field) segment.push('');
    const reps = segment[p.field] === '' ? [] : segment[p.field]!.split('~').map((r) => r.split('^'));
    let rep = p.key ? reps.find((r) => r[p.key - 1] === p.is) : reps[0];
    if (!rep) reps.push(rep = []);
    for (const [at, text] of [[p.component, String(value)], ...(p.key ? [[p.key, p.is]] : [])] as [number, string][]) {
      while (rep.length < at) rep.push('');
      rep[at - 1] = text.replace(/[|^~&\\]/g, (c) => `\\${Object.keys(ESCAPES).find((k) => ESCAPES[k] === c)}\\`);
    }
    segment[p.field] = reps.map((r) => r.join('^')).join('~');
  }
  text() { return this.segments.map((s) => (s[0] === 'MSH' ? `MSH|${s.slice(2).join('|')}` : s.join('|'))).join('\r') + '\r'; }
}
function openHl7(text: string): Document[] {
  return text.split(/(?:^|(?<=[\r\n]))(?=MSH)/).filter((m) => m.trim()).map((m) => {
    if (!m.startsWith('MSH|^~\\&|')) throw new SetAside('not_hl7');
    return new Hl7(m.split(/[\r\n]+/).filter(Boolean).map((l) => l.split('|')).map((f) => (f[0] === 'MSH' ? ['MSH', '|', ...f.slice(1)] : f)));
  });
}

export const FORMATS: Record<string, Format> = {
  hl7v2: { path: HL7, extension: 'hl7', open: openHl7, blank: () => new Hl7([['MSH', '|', '^~\\&']]) },
  csv: { path: /^[^\r\n]+$/, extension: 'csv', open: openCsv, blank: () => new Row(new Map()) },
  json: { path: /^(?!.*(?:^|\.)(?:__proto__|constructor|prototype)(?:\.|$))[^.]+(?:\.[^.]+)*$/, extension: 'json', open: openJson, blank: () => new Tree({}) },
};
