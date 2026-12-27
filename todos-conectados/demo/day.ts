// One invented working day. Each company's own system writes in its own way; these strings are typed by hand, not by the link.
import { encode } from '../link/formats.ts';

/** Who agreed to send what to whom. There is no list of everybody anywhere: each company only knows its own lines. */
export const AGREEMENTS: Record<string, Record<string, string[]>> = {
  'company-a': { 'company-b': ['patient'], 'company-c': ['patient'], 'company-d': ['patient'], 'company-e': ['patient'] },
  'company-b': { 'company-a': ['charge'] },
  'company-c': { 'company-d': ['alert'] },
  'company-d': { 'company-b': ['charge'] },
  'company-e': { 'company-b': ['charge'] },
};
export const FIRST = ['company-a', 'company-b', 'company-c', 'company-d'], NEW = 'company-e';

type Person = [number: string, family: string, given: string, kanaFamily: string, kanaGiven: string, birth: string, sex: string, phone: string, language: string];
const PEOPLE: Person[] = [
  ['0010427', '見本', '太郎', 'ミホン', 'タロウ', '19610412', 'M', '090-0000-0001', 'ja'], ['0010428', '例田', '花子', 'レイダ', 'ハナコ', '19890108', 'F', '090-0000-0002', 'vi'],
  ['0010429', '試野', '一郎', 'タメシノ', 'イチロウ', '19480703', 'M', '090-0000-0003', 'ja'], ['0010430', '仮山', '春子', 'カリヤマ', 'ハルコ', '20190501', 'F', '090-0000-0004', 'en'],
  ['0010431', '架谷', '健', 'カケヤ', 'ケン', '19750930', 'M', '090-0000-0005', 'ja']];

export const NATIVE: Record<string, { extension: string; one(n: number): string; file(all: string[]): Uint8Array }> = {
  'company-a': {                                             // reception: HL7 v2; MSH-18 names the characters
    extension: 'hl7',
    one: (n) => {
      const [number, f, g, fk, gk, birth, sex, phone, language] = PEOPLE[(n - 1) % PEOPLE.length]!;
      return `MSH|^~\\&|FRONT|A|||20270115090000||ADT^A04|A${pad(n)}|P|2.5||||||UNICODE UTF-8\rPID|1||${number}^^^A^MR||${f}^${g}^^^^^L^I~${fk}^${gk}^^^^^L^P||${birth}|${sex}|||||${phone}||${language}\r`;
    },
    file: (all) => Buffer.from(all.join('')),
  },
  'company-b': {                                             // billing: CSV in Shift_JIS, era dates
    extension: 'csv',
    one: (n) => `会計,B${pad(n)},${person(n)},令和9年1月15日,初診料,"2,910",${n % 2 ? '保険' : '本人'}\r\n`,
    file: (all) => encode(`区分,伝票番号,患者番号,日付,内容,金額,負担\r\n${all.join('')}`, 'shift_jis'),
  },
  'company-c': {                                             // bedside monitors: JSON
    extension: 'json',
    one: (n) => `{ "type": "event", "ref": "C${pad(n)}", "event": { "bed": "3F-0${1 + (n % 8)}", "priority": ${1 + (n % 3)}, "cause": "${n % 2 ? 'limit' : 'lead_off'}", "time": "2027-01-15 10:${String(n % 60).padStart(2, '0')}:07" } }`,
    file: (all) => Buffer.from(`[${all.join(',\n')}]`),
  },
  'company-d': {                                             // ward: CSV in UTF-8, other columns. Its message 3 carries a date that does not exist
    extension: 'csv',
    one: (n) => `SERVICE,D${pad(n)},${person(n)},${n === 3 ? '2027/02/30' : '2027/01/15'},リハビリ 40分,4900,${n % 2 ? 'INS' : 'PT'}\n`,
    file: (all) => Buffer.from(`record,no,patient_id,day,service,yen,paid_by\n${all.join('')}`),
  },
  'company-e': {                                             // pharmacy, the new one: JSON in Japanese
    extension: 'json',
    one: (n) => `{ "種類": "薬代", "番号": "E${pad(n)}", "患者": { "番号": "${person(n)}" }, "調剤日": "2027年1月15日", "薬": { "名称": "内服薬 7日分", "金額": 1250 }, "支払": "窓口" }`,
    file: (all) => Buffer.from(`[${all.join(',\n')}]`),
  },
};
function pad(n: number) { return String(n).padStart(4, '0'); }
function person(n: number) { return PEOPLE[(n - 1) % PEOPLE.length]![0]; }

/** Message numbers each company writes before and after the moment somebody is switched off. */
export const DAY: Record<string, [before: number[], after: number[]]> = {
  'company-a': [[1, 2, 3], [4, 5]], 'company-b': [[1, 2], [3]], 'company-c': [[1, 2], [3, 4]], 'company-d': [[1, 2, 3], [4, 5]], 'company-e': [[1], [2]],
};
export const INVALID = 'D0003';
