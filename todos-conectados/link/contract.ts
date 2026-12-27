// The common contract: three kinds of message, their fields, and the rules for living with other versions of it.
// The fields themselves are data, in contract/<version>.json. CONTRACT.md explains them.
import { readFileSync } from 'node:fs';
import { CONTRACT_DATE, CONTRACT_TIME, SetAside, convert } from './formats.ts';
export { SetAside };

export type Field = { type: 'text' | 'date' | 'time' | 'yen' | 'code'; values?: string[]; required?: boolean };
export type Data = Record<string, string | number>;
export type Envelope = { contract: string; kind: string; from: string; id: string; data: Data };
export type Contract = { version: string; kinds: Record<string, Record<string, Field>> };

export const VERSIONS = ['1.0', '1.1'];
const file = (name: string) => JSON.parse(readFileSync(new URL(`../contract/${name}.json`, import.meta.url), 'utf8'));
const loaded = new Map<string, Contract>(VERSIONS.map((v) => [v, file(v)]));
export const contract = (version: string): Contract => loaded.get(version) ?? (() => { throw new Error(`contract ${version} is not known`); })();
export const examples = (): Record<string, Data> => file('examples');

const isText = (v: unknown): v is string => typeof v === 'string' && v !== '' && v === v.trim() && v.length <= 200 && !/\p{Cc}/u.test(v);

function good(field: Field, v: unknown): boolean {
  switch (field.type) {
    case 'yen': return Number.isSafeInteger(v) && (v as number) >= 0;
    case 'code': return typeof v === 'string' && field.values!.includes(v);
    case 'date': case 'time': {
      const format = field.type === 'date' ? CONTRACT_DATE : CONTRACT_TIME;
      try { return typeof v === 'string' && convert(v, format, format) === v; } catch { return false; }
    }
    default: return isText(v);
  }
}

/**
 * What a company that speaks `mine` understands of a message.
 *  - Same first number (1.0 and 1.1): understood. What a newer version added is left out and named in `ignored`.
 *  - Another first number (2.0): nothing is guessed. It is set aside, and the reason says which versions meet.
 */
export function understand(message: unknown, mine: string): { envelope: Envelope; ignored: string[] } {
  const m = message as Envelope;
  if (typeof m !== 'object' || m === null || typeof m.data !== 'object' || m.data === null) throw new SetAside('not_a_message');
  const version = /^(\d{1,3})\.(\d{1,3})$/.exec(String(m.contract));
  if (!version) throw new SetAside('missing_contract_version');
  const [major, minor] = mine.split('.').map(Number) as [number, number];
  if (Number(version[1]) !== major) throw new SetAside(`other_contract: the message is written in ${m.contract}, this company reads ${major}.x`);
  if (!isText(m.id)) throw new SetAside('missing_id');
  const kinds = contract(mine).kinds;
  if (typeof m.kind !== 'string' || !Object.hasOwn(kinds, m.kind)) throw new SetAside('unknown_kind');
  const fields = kinds[m.kind]!;

  const data: Data = {}, ignored: string[] = [];
  for (const [name, value] of Object.entries(m.data)) {
    if (!Object.hasOwn(fields, name)) {
      if (Number(version[2]) <= minor) throw new SetAside(`unknown_field: ${name.slice(0, 40)}`);
      ignored.push(name.slice(0, 40));
    } else if (!good(fields[name]!, value)) throw new SetAside(`bad_value: ${name}`);
    else data[name] = value;
  }
  for (const [name, field] of Object.entries(fields)) if (field.required && !(name in data)) throw new SetAside(`missing: ${name}`);
  return { envelope: { contract: m.contract, kind: m.kind, from: m.from, id: m.id, data }, ignored };
}
