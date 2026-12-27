// Dates, times and characters: each company writes them its own way, in both directions.
/** Not understood, with its reason. The message is kept apart and everything else goes on. */
export class SetAside extends Error {}

export const CONTRACT_DATE = 'YYYY-MM-DD';
export const CONTRACT_TIME = 'YYYY-MM-DDThh:mm:ss+09:00';    // Japan has one time zone; every example here is in it
export const ERA = 'JP-ERA';

// Japanese eras: first day, last day. A date outside its era is a typing error, not a date.
const ERAS: [string, string, string][] = [
  ['大正', '1912-07-30', '1926-12-24'], ['昭和', '1926-12-25', '1989-01-07'], ['平成', '1989-01-08', '2019-04-30'], ['令和', '2019-05-01', '9999-12-31']];
const TOKENS = ['YYYY', 'MM', 'DD', 'hh', 'mm', 'ss'];
const TOKEN = /YYYY|MM|DD|hh|mm|ss/g;

export const isFormat = (format: string, type: 'date' | 'time') => (type === 'date' && format === ERA)
  || (type === 'date' ? TOKENS.slice(0, 3) : TOKENS).every((t) => format.split(t).length === 2) && (type === 'time' || !/hh|mm|ss/.test(format));

function parse(value: string, format: string): Record<string, string> {
  const text = value.normalize('NFKC').trim();
  let found: Record<string, string>;
  if (format === ERA) {
    const p = /^(大正|昭和|平成|令和)(元|\d{1,2})年(\d{1,2})月(\d{1,2})日$/.exec(text);
    if (!p) throw new SetAside('unreadable_date');
    const [, first, last] = ERAS.find(([name]) => name === p[1])!;
    found = { YYYY: String(+first.slice(0, 4) + (p[2] === '元' ? 1 : +p[2]!) - 1), MM: p[3]!.padStart(2, '0'), DD: p[4]!.padStart(2, '0') };
    const iso = `${found.YYYY}-${found.MM}-${found.DD}`;
    if (iso < first || iso > last) throw new SetAside('unreadable_date');
  } else {
    const names = format.match(TOKEN)!, some = /[^A-Za-z]/.test(format) ? '(\\d{1,2})' : '(\\d{2})';  // 2027/1/5 yes, 202715 no
    const shape = format.split(TOKEN).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const p = new RegExp(`^${shape[0]}${names.map((n, i) => (n === 'YYYY' ? '(\\d{4})' : some) + shape[i + 1]).join('')}$`).exec(text);
    if (!p) throw new SetAside('unreadable_date');
    found = Object.fromEntries(names.map((n, i) => [n, p[i + 1]!.padStart(2, '0')]));
  }
  const iso = `${found.YYYY}-${found.MM}-${found.DD}T${found.hh ?? '00'}:${found.mm ?? '00'}:${found.ss ?? '00'}`;
  const real = new Date(`${iso}Z`);                         // February 30th does not come back as it went in
  if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 19) !== iso) throw new SetAside('unreadable_date');
  return found;
}

/** The same date or time, from one way of writing it to another. */
export function convert(value: string, from: string, to: string): string {
  const parts = parse(value, from);
  if (to !== ERA) return to.replace(TOKEN, (t) => parts[t] ?? '00');
  const iso = `${parts.YYYY}-${parts.MM}-${parts.DD}`, era = ERAS.find(([, first, last]) => iso >= first && iso <= last);
  if (!era) throw new SetAside('date_before_the_eras_known_here');
  const year = +parts.YYYY! - +era[1].slice(0, 4) + 1;
  return `${era[0]}${year === 1 ? '元' : year}年${+parts.MM!}月${+parts.DD!}日`;
}

export const CHARSETS = ['utf-8', 'shift_jis', 'euc-jp'];
export function decode(bytes: Uint8Array, charset: string): string {
  try { return new TextDecoder(charset, { fatal: true }).decode(bytes); } catch { throw new SetAside(`not_${charset}`); }
}

// Node reads Shift_JIS but does not write it. So: read every possible pair of bytes once, and turn the table around.
const tables = new Map<string, Map<string, number[]>>();
function table(charset: string): Map<string, number[]> {
  let t = tables.get(charset);
  if (t) return t;
  t = new Map();
  const decoder = new TextDecoder(charset, { fatal: true });
  const add = (bytes: number[]) => {
    try { const c = decoder.decode(Uint8Array.from(bytes)); if ([...c].length === 1 && !t!.has(c)) t!.set(c, bytes); return true; } catch { return false; }
  };
  for (let a = 0; a < 256; a++) if (!add([a]) && a > 0x80) for (let b = 0x40; b < 256; b++) add([a, b]);
  tables.set(charset, t);
  return t;
}
// Three signs that Japanese character sets and Unicode number differently: 〜 − ‖. They look the same and mean the same.
export const canon = (text: string) => text.replace(/\u301c/g, '\uff5e').replace(/\u2212/g, '\uff0d').replace(/\u2016/g, '\u2225');
export function encode(text: string, charset: string): Buffer {
  if (charset === 'utf-8') return Buffer.from(text);
  const t = table(charset);
  return Buffer.from([...canon(text)].flatMap((c) => t.get(c) ?? (() => { throw new SetAside(`character_not_in_${charset}: ${c}`); })()));
}
