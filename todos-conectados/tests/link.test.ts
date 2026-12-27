import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { type Company, open, problems, read, write } from '../link/company.ts';
import { type Envelope, SetAside, contract, understand } from '../link/contract.ts';
import { check, variants } from '../link/check.ts';
import { canon, convert, decode, encode } from '../link/formats.ts';
import { readJournal } from '../link/journal.ts';
import { Link, type Options, sign } from '../link/link.ts';

const ROOT = join(import.meta.dirname, '..');
const file = (c: string) => join(ROOT, c === 'e' ? 'examples/company-e.json' : `companies/company-${c}.json`);
const company = (c: string): Company => JSON.parse(readFileSync(file(c), 'utf8'));
const SAMPLES: Record<string, string> = { a: 'company-a.hl7', b: 'company-b.csv', c: 'company-c.json', d: 'company-d.csv', e: 'company-e-sample.json' };
const sample = (c: string) => readFileSync(join(ROOT, 'examples', SAMPLES[c]!));
const temp = mkdtempSync(join(tmpdir(), 'todos-'));
after(() => rmSync(temp, { recursive: true, force: true }));
const sleep = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
async function until(what: () => boolean, ms = 8000) { for (const end = Date.now() + ms; !what(); await sleep(10)) assert.ok(Date.now() < end, `never happened: ${what}`); }

// --- the contract

test('1.1 only adds to 1.0, and what it adds is optional: that is what makes them live together', () => {
  const older = contract('1.0').kinds, newer = contract('1.1').kinds;
  assert.deepEqual(Object.keys(older), Object.keys(newer));
  for (const [kind, fields] of Object.entries(older)) for (const [name, field] of Object.entries(fields)) assert.deepEqual(newer[kind]![name], field, `${kind}.${name}`);
  const added = Object.entries(newer).flatMap(([kind, fields]) => Object.entries(fields).filter(([name]) => !(name in older[kind]!)));
  assert.deepEqual(added.map(([name, f]) => [name, Boolean(f.required)]), [['language', false]]);
});

const PATIENT: Envelope = { contract: '1.0', kind: 'patient', from: 'company-a', id: 'A1', data: { patient: '0010427', familyName: '見本', givenName: '太郎', birthDate: '1961-04-12' } };
const CHARGE: Envelope = { contract: '1.0', kind: 'charge', from: 'company-d', id: 'D1', data: { patient: '0010427', date: '2027-01-15', item: 'リハビリ', amount: 4900, payer: 'insurer' } };
const refusal = (f: () => unknown) => { try { f(); } catch (e) { assert.ok(e instanceof SetAside, String(e)); return e.message; } return 'understood'; };

test('versions: a newer 1.x is understood and says what it left out; 2.0 is not guessed', () => {
  const newer = { ...PATIENT, contract: '1.1', data: { ...PATIENT.data, language: 'vi' } };
  assert.deepEqual(understand(newer, '1.0').ignored, ['language']);
  assert.ok(!('language' in understand(newer, '1.0').envelope.data));
  assert.equal(understand(newer, '1.1').envelope.data.language, 'vi');
  assert.deepEqual(understand(PATIENT, '1.1').ignored, []);
  assert.equal(refusal(() => understand({ ...PATIENT, contract: '2.0' }, '1.0')), 'other_contract: the message is written in 2.0, this company reads 1.x');
  assert.equal(refusal(() => understand({ ...PATIENT, data: { ...PATIENT.data, language: 'vi' } }, '1.0')), 'unknown_field: language');
});

test('every wrong value is named, and nothing breaks', () => {
  const p = (data: object) => refusal(() => understand({ ...PATIENT, data: { ...PATIENT.data, ...data } }, '1.0'));
  const c = (data: object) => refusal(() => understand({ ...CHARGE, data: { ...CHARGE.data, ...data } }, '1.0'));
  assert.equal(p({}), 'understood');
  for (const birthDate of ['1961-02-30', '19610412', 1961, null, '']) assert.equal(p({ birthDate }), 'bad_value: birthDate');
  for (const familyName of ['', ' 見本', '見\n本', 'x'.repeat(201), {}, ['見本']]) assert.equal(p({ familyName }), 'bad_value: familyName');
  for (const amount of ['4900', -1, 1.5, Number.NaN, 1e20]) assert.equal(c({ amount }), 'bad_value: amount');
  assert.equal(c({ payer: 'nobody' }), 'bad_value: payer');
  assert.equal(refusal(() => understand({ ...CHARGE, data: { patient: '1' } }, '1.0')), 'missing: date');
  for (const [m, why] of [[null, 'not_a_message'], [{ ...PATIENT, data: 3 }, 'not_a_message'], [{ ...PATIENT, contract: undefined }, 'missing_contract_version'],
    [{ ...PATIENT, id: '' }, 'missing_id'], [{ ...PATIENT, kind: 'constructor' }, 'unknown_kind']] as const) assert.equal(refusal(() => understand(m, '1.0')), why);
});

// --- formats and characters

test('HL7 with and without MSH-18: the same patient, and what we write names its characters', () => {
  const a = company('a'), named = sample('a').toString('utf8'), silent = named.replaceAll('||||||UNICODE UTF-8\r', '\r');
  assert.ok(named.includes('|2.5||||||UNICODE UTF-8\rPID|') && !silent.includes('UNICODE'));
  const patients = (text: string) => open(a, Buffer.from(text)).map((d) => read(a, d));
  assert.ok(patients(silent).length > 1);
  assert.equal(patients(silent)[0]!.data.familyName, '見本');
  assert.deepEqual(patients(silent), patients(named));
  const [written] = open(a, write(a, CHARGE));
  assert.deepEqual([written!.get('MSH-12'), written!.get('MSH-18'), written!.get('FT1-8')], ['2.5', 'UNICODE UTF-8', 'リハビリ']);
});

test('dates in the way of each company, back and forth', () => {
  for (const [value, format, iso] of [['昭和36年4月12日', 'JP-ERA', '1961-04-12'], ['平成元年1月8日', 'JP-ERA', '1989-01-08'], ['令和元年5月1日', 'JP-ERA', '2019-05-01'],
    ['2027/01/05', 'YYYY/MM/DD', '2027-01-05'], ['20270105', 'YYYYMMDD', '2027-01-05'], ['2027年01月05日', 'YYYY年MM月DD日', '2027-01-05']] as const) {
    assert.equal(convert(value, format, 'YYYY-MM-DD'), iso);
    assert.equal(convert(iso, 'YYYY-MM-DD', format), value);
  }
  assert.equal(convert('２０２７/1/5', 'YYYY/MM/DD', 'YYYY-MM-DD'), '2027-01-05');
  for (const [v, f] of [['2027/02/30', 'YYYY/MM/DD'], ['昭和64年1月8日', 'JP-ERA'], ['平成31年5月1日', 'JP-ERA'], ['202715', 'YYYYMMDD'], ['2027-01-15 24:00:00', 'YYYY-MM-DD hh:mm:ss']] as const) {
    assert.equal(refusal(() => convert(v, f, 'YYYY-MM-DD')), 'unreadable_date', v);
  }
});

test('Shift_JIS is written with the same table it is read with; a character it lacks is named', () => {
  for (const charset of ['shift_jis', 'euc-jp']) for (const text of ['見本　太郎 ﾀﾛｳ 髙﨑 ①㈱ ￥ABC', '1〜3日分 −5']) assert.equal(decode(encode(text, charset), charset), canon(text));
  assert.deepEqual([...encode('表', 'shift_jis')], [0x95, 0x5c]);      // the famous one: its second byte is a backslash
  for (const c of ['𠮷', '¥', 'é']) assert.equal(refusal(() => encode(`x${c}`, 'shift_jis')), `character_not_in_shift_jis: ${c}`);
});

// --- the one file

test('five companies, five ways of writing, the same patient', () => {
  const whole = { ...PATIENT.data, familyKana: 'ミホン', givenKana: 'タロウ', sex: 'male', phone: '090-0000-0001' };
  assert.deepEqual(read(company('a'), open(company('a'), sample('a'))[0]!).data, { ...whole, language: 'ja' });
  for (const c of ['b', 'c', 'd', 'e']) {
    const mine = { ...company(c), sends: ['patient'] }, back = read(mine, open(mine, write(mine, { kind: 'patient', id: 'x', data: whole }))[0]!);
    for (const [name, v] of Object.entries(back.data)) assert.equal(v, whole[name as keyof typeof whole], `${c}.${name}`);
    for (const must of ['patient', 'familyName', 'givenName', 'birthDate']) assert.ok(must in back.data, `${c}.${must}`);
  }
});

test('awkward values survive the trip in every format, or are refused: never changed in silence', () => {
  for (const c of ['a', 'b', 'c', 'd', 'e']) for (const kind of company(c).receives) for (const data of variants(company(c).contract, kind)) {
    for (const [field, text] of Object.entries({ item: '薬 "A", 3|4^5~6&7\\8, 1〜2日', place: '3F, "東"', phone: '|^~\\&' })) {
      if (!(field in data)) continue;
      const mine = { ...company(c), sends: [kind] }, back = read(mine, open(mine, write(mine, { kind, id: 'x', data: { ...data, [field]: text } }))[0]!);
      if (field in back.data) assert.equal(canon(String(back.data[field])), canon(text), `${c} ${field}`);
    }
  }
  const spaced = { ...PATIENT.data, givenName: '太郎 二世' };
  assert.equal(refusal(() => write(company('b'), { kind: 'patient', id: 'x', data: spaced })), 'cannot_be_written_here: givenName');
  assert.equal(refusal(() => write(company('b'), { kind: 'patient', id: 'x', data: { ...PATIENT.data, familyName: '𠮷田' } })), 'character_not_in_shift_jis: 𠮷');
});

test('the check passes for the five companies, and each kind of mistake is named', async () => {
  for (const c of Object.keys(SAMPLES)) assert.deepEqual((await check(company(c), sample(c))).filter((r) => !r.ok), [], c);
  const broken = async (c: string, change: (m: any) => void) => { const m = company(c); change(m); return (await check(m, sample(c))).filter((r) => !r.ok).map((r) => r.detail).join(); };
  assert.match(await broken('e', (m) => { m.kinds.charge.fields.amount = '薬.値段'; }), /missing: amount/);
  assert.match(await broken('a', (m) => { m.kinds.patient.fields.phone = 'PID-14'; }), /never found.*patient\.phone/);
  assert.match(await broken('d', (m) => { m.kinds.charge.fields.date.format = 'YYYYMMDD'; }), /unreadable_date/);
  assert.match(await broken('d', (m) => { delete m.kinds.alert.fields.level.codes.RED; }), /others may send "critical"/);
  assert.match(await broken('b', (m) => { m.kinds.patient.fields.birthdate = 'x'; }), /no such field/);
  assert.match(await broken('b', (m) => { m.kinds.patient.fields.sex = '=male'; }), /a constant cannot hold/);
  assert.match(await broken('c', (m) => { m.kinds.alert.id = '__proto__.x'; }), /is not a json path/);
  assert.match(await broken('b', (m) => { m.charset = 'utf-8'; }), /not_utf-8/);
  assert.match(await broken('a', (m) => { m.kinds.patient.id = 'MSH-7'; }), /share a number/);
  for (const nothing of [{}, null, { company: 'x', contract: '2.0' }]) assert.ok(problems(nothing as Company).length > 0);
});

// --- the link

let n = 0;
type Send = Record<string, string[]>;
/** A folder for one company, with partners at given addresses. */
function home(c: string, partners: Record<string, { port: number; send?: string[]; key?: string }>) {
  const folder = join(temp, `${++n}-${c}`);
  mkdirSync(join(folder, 'system/out'), { recursive: true });
  cpSync(file(c), join(folder, 'company.json'));
  const agree = (p: typeof partners) => writeFileSync(join(folder, 'partners.json'), JSON.stringify(Object.fromEntries(Object.entries(p).map(([o, { port, send = [], key = 'k' }]) => [`company-${o}`, { url: `http://127.0.0.1:${port}`, key, send }]))));
  agree(partners);
  const system = join(folder, 'system');
  return { folder, agree, leave: (name: string, bytes: Uint8Array | string) => writeFileSync(join(system, 'out', name), bytes),
    got: () => (existsSync(join(system, 'in')) ? [...readdirSync(join(system, 'in')), ...readdirSync(join(system, 'in/done'))].filter((f) => f !== 'done') : []),
    facts: () => readJournal(join(folder, 'journal.jsonl')) };
}
const FAST: Options = { look: 15, retry: [30, 60], patience: 400 };
const post = (port: number, body: string, from = 'company-d', key = 'k') => fetch(`http://127.0.0.1:${port}/messages`, { method: 'POST', body, headers: { 'x-from': from, 'x-signature': sign(key, body) } })
  .then(async (r) => [r.status, Object.values(await r.json() as object)[0]] as const);

test('an invalid message is set aside with its reason, here and there, and the ones after it go on', async () => {
  const b = home('b', { d: { port: 1 } }), B = new Link(b.folder, FAST), port = await B.start(0);
  const d = home('d', { b: { port, send: ['charge'] } }), D = new Link(d.folder, FAST);
  await D.start(0);
  d.leave('1.csv', sample('d').toString().replace('D0002,0010428,2027/01/15', 'D0002,0010428,2027/02/30') + 'SERVICE,D0003,0010429,2027/01/15,検査,500,PT\n');
  d.leave('2.csv', 'record,no\n"never closed');
  d.leave('3.csv', sample('d').toString().split('\n')[0] + '\nSERVICE,D0004,𠮷1,2027/01/15,検査,500,PT\nSERVICE,D0005,0010429,2027/01/15,検査,500,PT\nSERVICE,D0001,0010427,2027/01/15,other,1,PT\nPATIENT,D0006,1,,,,\n');
  await until(() => b.got().length === 3 && d.facts().some((f) => f.t === 'refused'));
  assert.deepEqual(d.facts().flatMap((f) => (f.t === 'set_aside' ? [f.reason] : [])), ['unreadable_date', 'unclosed_quote', 'number_used_before_with_other_content', 'this_company_does_not_send: patient']);
  assert.deepEqual(d.facts().flatMap((f) => (f.t === 'refused' ? [[f.to, f.reason]] : [])), [['company-b', 'character_not_in_shift_jis: 𠮷']]);
  assert.deepEqual(b.facts().flatMap((f) => (f.t === 'set_aside' ? [f.from] : [])), ['company-d']);
  assert.ok(existsSync(join(d.folder, 'system/out/unreadable/2.csv')));
  await D.stop(); await B.stop();
});

test('who may speak: only a partner, with its key, in its own name, about what was agreed', async () => {
  const b = home('b', { d: { port: 1 }, e: { port: 1, key: 'other' } }), B = new Link(b.folder, FAST), port = await B.start(0), body = JSON.stringify(CHARGE);
  await until(() => (B as any).partnersRead > 0);
  assert.equal((await post(port, body, 'company-x'))[0], 401);
  assert.equal((await post(port, body, 'company-x', ''))[0], 401, 'nor with an empty key');
  assert.equal((await post(port, body, 'constructor'))[0], 401);
  assert.equal((await post(port, body, 'company-d', 'wrong'))[0], 401);
  assert.deepEqual(await post(port, body, 'company-e', 'other'), [422, 'signed_by_another_company']);
  assert.deepEqual(await post(port, JSON.stringify({ contract: '1.0', kind: 'alert', from: 'company-d', id: '1', data: { place: '1', level: 'critical', reason: 'other', at: '2027-01-15T10:00:00+09:00' } })), [422, 'this_company_does_not_receive: alert']);
  assert.equal((await post(port, 'not json'))[0], 422);
  assert.deepEqual(b.got(), []);
  assert.equal((await fetch(`http://127.0.0.1:${port}/`)).status, 404);
  assert.notEqual(await post(port, 'x'.repeat(70_000)).then((r) => r[0], () => 'cut'), 200);
  assert.deepEqual(await post(port, body), [200, 'stored']);
  await B.stop();
});

test('the name a partner gives to a message never becomes a path', async () => {
  const b = home('b', { d: { port: 1 } }), B = new Link(b.folder, FAST), port = await B.start(0);
  await until(() => (B as any).partnersRead > 0);
  assert.deepEqual(await post(port, JSON.stringify({ ...CHARGE, id: '../../../escaped' })), [200, 'stored']);
  assert.match(b.got()[0]!, /^charge-[0-9a-f]{32}\.csv$/);
  await B.stop();
});

test('the same message twice is written once, even if the system already took it; the same number with other content is not the same message', async () => {
  const b = home('b', { d: { port: 1 } });
  let B = new Link(b.folder, FAST), port = await B.start(0);
  await until(() => (B as any).partnersRead > 0);
  assert.deepEqual(await post(port, JSON.stringify(CHARGE)), [200, 'stored']);
  assert.deepEqual(await post(port, JSON.stringify(CHARGE)), [200, 'duplicate']);
  assert.deepEqual(await post(port, JSON.stringify({ ...CHARGE, data: { ...CHARGE.data, amount: 1 } })), [422, 'number_used_before_with_other_content']);
  await B.stop();
  appendFileSync(join(b.folder, 'journal.jsonl'), '{"t":"received","hash":"');          // the power went out in the middle of a line
  B = new Link(b.folder, FAST); port = await B.start(0);
  await until(() => (B as any).partnersRead > 0);
  assert.deepEqual(await post(port, JSON.stringify(CHARGE)), [200, 'duplicate'], 'memory survives a restart');
  assert.deepEqual(await post(port, JSON.stringify({ ...CHARGE, id: 'D2' })), [200, 'stored']);
  assert.equal(b.facts().filter((f) => f.t === 'received').length, 2);
  await B.stop();
});

test('one partner off, one that never answers: the third gets everything, and the first two get theirs when they come back', async () => {
  const asleep = createServer(() => {});                                               // accepts the call and says nothing
  await new Promise<void>((ok) => asleep.listen(0, '127.0.0.1', ok));
  const sleepy = (asleep.address() as { port: number }).port;
  const d = home('d', { a: { port: 1 } }), D = new Link(d.folder, FAST), dPort = await D.start(0);
  const a = home('a', { b: { port: 1, send: ['patient'] }, c: { port: sleepy, send: ['patient'] }, d: { port: dPort, send: ['patient'] } }), A = new Link(a.folder, { ...FAST, patience: 3000 });
  await A.start(0);
  a.leave('1.hl7', sample('a'));
  await until(() => d.got().length === 2, 1500);                                        // well before the call to C gives up
  const b = home('b', { a: { port: 1 } }), B = new Link(b.folder, FAST), c = home('c', { a: { port: 1 } }), C = new Link(c.folder, FAST);
  a.agree({ b: { port: await B.start(0), send: ['patient'] }, c: { port: await C.start(0), send: ['patient'] }, d: { port: dPort, send: ['patient'] } });
  await until(() => b.got().length === 2 && c.got().length === 2 && a.facts().filter((f) => f.t === 'delivered').length === 6);
  assert.equal(d.facts().filter((f) => f.t === 'received').length, 2, 'D was not told twice');
  asleep.closeAllConnections(); asleep.close();
  for (const l of [A, B, C, D]) await l.stop();
});

test('a new company joins with its file and a line of agreement, without stopping anybody; without the line it gets nothing', async () => {
  const a = home('a', {}), A = new Link(a.folder, FAST);
  await A.start(0);
  a.leave('1.hl7', sample('a'));
  await until(() => a.facts().filter((f) => f.t === 'made').length === 2);
  const e = home('e', { a: { port: 1 } }), E = new Link(e.folder, FAST), port = await E.start(0);
  await sleep(120);
  assert.deepEqual(e.got(), []);
  a.agree({ e: { port, send: [] } });
  await sleep(120);
  assert.deepEqual(e.got(), [], 'an agreement that sends nothing, sends nothing');
  a.agree({ e: { port, send: ['patient'] } });
  await until(() => e.got().length === 2);
  assert.match(readFileSync(join(e.folder, 'system/in', e.got().find((f) => readFileSync(join(e.folder, 'system/in', f), 'utf8').includes('A0001'))!), 'utf8'), /"生年月日": "1961年04月12日"/);
  await A.stop(); await E.stop();
});

test('what was refused is offered again when the link restarts: perhaps the other side has a newer version', async () => {
  const answers = [422, 200], seen: string[] = [];
  const other = createServer(async (req, res) => { let b = ''; for await (const p of req) b += p; seen.push(b); res.writeHead(answers.shift() ?? 500).end('{"reason":"other_contract"}'); });
  await new Promise<void>((ok) => other.listen(0, '127.0.0.1', ok));
  const d = home('d', { b: { port: (other.address() as { port: number }).port, send: ['charge'] } });
  d.leave('1.csv', sample('d').toString().split('\n').slice(0, 2).join('\n'));
  let D = new Link(d.folder, FAST);
  await D.start(0);
  await until(() => d.facts().some((f) => f.t === 'refused'));
  await sleep(100);
  assert.equal(seen.length, 1, 'not insisted on while nothing changes');
  await D.stop();
  D = new Link(d.folder, FAST); await D.start(0);
  await until(() => d.facts().some((f) => f.t === 'delivered'));
  assert.equal(seen[0], seen[1]);
  await D.stop(); other.close();
});

test('a full disk or a bug on the other side is not a refusal: the message stays ours until it is really there', async () => {
  let calls = 0;
  const other = createServer((_, res) => { calls++; res.writeHead(calls < 4 ? 500 : 200).end(calls === 2 ? 'not json' : '{}'); });
  await new Promise<void>((ok) => other.listen(0, '127.0.0.1', ok));
  const d = home('d', { b: { port: (other.address() as { port: number }).port, send: ['charge'] } }), D = new Link(d.folder, FAST);
  await D.start(0);
  d.leave('1.csv', sample('d').toString().split('\n').slice(0, 2).join('\n'));
  await until(() => d.facts().some((f) => f.t === 'delivered'));
  assert.deepEqual([calls, d.facts().filter((f) => f.t === 'refused').length], [4, 0]);
  await D.stop(); other.close();
});

test('two links cannot share a port, and the second one touches nothing', async () => {
  const a = home('a', {}), A = new Link(a.folder, FAST), port = await A.start(0);
  await assert.rejects(new Link(a.folder, FAST).start(port), /EADDRINUSE/);
  await A.stop();
});

// Five places where a cut can fall. The process kills itself there, starts again, and in the end each message is once in the system.
for (const [who, where] of [['d', 'made'], ['b', 'written'], ['b', 'received'], ['b', 'answered'], ['d', 'heard']] as const) {
  test(`kill -9 at "${where}" in company ${who}: once, not zero, not two`, async (t) => {
    const first = Number(process.env.TEST_PORT ?? 31890), PORTS = { b: first, d: first + 1 };
    const homes = { b: home('b', { d: { port: PORTS.d } }), d: home('d', { b: { port: PORTS.b, send: ['charge'] } }) };
    const start = async (c: 'b' | 'd', cut: string) => {
      const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', join(ROOT, 'tests/child.ts'), homes[c].folder, String(PORTS[c]), cut], { stdio: ['ignore', 'pipe', 'inherit'] });
      t.after(() => p.kill('SIGKILL'));                       // also when the test fails: a child left behind would keep the port
      await new Promise<void>((ok, no) => { p.stdout.once('data', () => ok()); p.once('exit', () => no(new Error('did not start'))); });
      return p;
    };
    const mortal = await start(who, where), other = await start(who === 'b' ? 'd' : 'b', '');
    const dead = new Promise((ok) => mortal.once('exit', (_, signal) => ok(signal)));
    homes.d.leave('1.csv', sample('d'));
    assert.equal(await dead, 'SIGKILL');
    // Meanwhile the company's system goes on reading: it takes the file away.
    const box = join(homes.b.folder, 'system/in');
    for (const f of homes.b.got()) if (existsSync(join(box, f))) { cpSync(join(box, f), join(box, 'done', f)); rmSync(join(box, f)); }
    const again = await start(who, '');
    await until(() => homes.d.facts().filter((f) => f.t === 'delivered').length === 2);
    assert.equal(homes.b.got().length, 2);
    assert.equal(homes.b.facts().filter((f) => f.t === 'received').length, 2);
    assert.equal(homes.d.facts().filter((f) => f.t === 'made').length, 2);
    for (const p of [again, other]) { const gone = new Promise((ok) => p.once('exit', ok)); p.kill('SIGKILL'); await gone; }          // the ports are free for the next one
  });
}
