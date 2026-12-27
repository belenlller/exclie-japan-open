import assert from 'node:assert/strict';
import { appendFileSync, mkdtempSync, readFileSync, rmSync, mkdirSync, writeFileSync, existsSync, copyFileSync } from 'node:fs';
import { get as httpGet } from 'node:http';
import { type AddressInfo, connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { conformance } from '../receiver/conformance.ts';
import { parseCsv } from '../receiver/csv.ts';
import { parse, read } from '../receiver/hl7.ts';
import { Journal } from '../receiver/journal.ts';
import { type Mapping, loadMappings, problems, toIsoDate } from '../receiver/mapping.ts';
import { Receiver, splitMessages } from '../receiver/server.ts';

const ROOT = join(import.meta.dirname, '..');
const mappings = loadMappings(join(ROOT, 'mappings'));
const folder = mkdtempSync(join(tmpdir(), 'receiver-'));
after(() => rmSync(folder, { recursive: true }));

let n = 0;
const fresh = () => { const file = join(folder, `${++n}.jsonl`); const j = new Journal(file); return { file, r: new Receiver(mappings, j) }; };
const lines = (file: string) => readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const A = (id: string, change: (s: string) => string = (s) => s) => Buffer.from(change([
  `MSH|^~\\&|EHR-A|HOSP-A|RECEIVER|DEMO|20250106||ADT^A04|${id}|P|2.5`,
  'PID|1||0010427^^^A^MR||山田^花子^^^^^L^I~ヤマダ^ハナコ^^^^^L^P||19610412|F|||||090-0000-0001',
  'DG1|1||C34.9^^I10||20240110', 'OBX|1|ST|STAGE||II', 'PR1|1||SURG||20240301'].join('\r')));

test('paths find a value by position, by what it says, and give back nothing when it is not there', () => {
  const m = parse(A('1').toString());
  assert.equal(read(m, 'PID-3.1'), '0010427');
  assert.equal(read(m, 'PID-5[1].2'), 'ハナコ');
  assert.equal(read(m, 'PID-5[8=P].1'), 'ヤマダ');
  assert.equal(read(m, 'OBX(3=STAGE)-5'), 'II');
  assert.equal(read(m, 'OBX(3=OTHER)-5'), '');
  assert.equal(read(m, 'ZZZ-1'), '');
  assert.equal(read(parse('MSH|^~\\&|X\rNTE|1||a\\T\\b\\S\\c\\F\\d'), 'NTE-3'), 'a&b^c|d');
});

test('hospital A becomes the common format', () => {
  const { r, file } = fresh();
  assert.match(r.hl7(A('1')), /MSA\|AA\|1\|stored/);
  const [patient, condition, procedure] = lines(file)[0].resources;
  assert.deepEqual([patient.identifier[0], patient.birthDate, patient.gender], [{ system: 'urn:demo:hospital:A', value: '0010427' }, '1961-04-12', 'female']);
  assert.deepEqual(patient.name.map((x: any) => [x.extension[0].valueCode, x.family, x.given[0]]), [['IDE', '山田', '花子'], ['SYL', 'ヤマダ', 'ハナコ']]);
  assert.deepEqual([condition.code.coding[0].code, condition.recordedDate, condition.stage[0].summary.text], ['lung', '2024-01-10', 'II']);
  assert.deepEqual([procedure.code.coding[0].code, procedure.performedDateTime, procedure.subject.reference], ['surgery', '2024-03-01', `Patient/${patient.id}`]);
});

test('hospital B says the same with another charset and other places, and the result is the same', () => {
  const { r, file } = fresh();
  for (const one of splitMessages(readFileSync(join(ROOT, 'examples/hospital-b.hl7')))) assert.match(r.hl7(one), /MSA\|AA/);
  const p = lines(file)[0].resources[0];
  assert.match(p.name.find((x: any) => x.extension[0].valueCode === 'IDE').family, /^[一-鿿]+$/);
  assert.match(p.birthDate, /^\d{4}-\d{2}-\d{2}$/);
});

test('the same message twice is stored once', () => {
  const { r, file } = fresh();
  r.hl7(A('1'));
  assert.match(r.hl7(A('1')), /MSA\|AA\|1\|duplicate/);
  assert.deepEqual(lines(file).map((l) => l.status), ['stored', 'duplicate']);
});

test('the same number with other content is not a repetition: it is set aside', () => {
  const { r } = fresh();
  r.hl7(A('1'));
  assert.match(r.hl7(A('1', (s) => s.replace('花子', '太郎'))), /MSA\|AE\|1\|message_id_reused/);
});

test('what is mandatory and missing, or cannot be read, is set aside with its reason', () => {
  const { r } = fresh();
  const cases: [string, (s: string) => string][] = [
    ['missing_patient_id', (s) => s.replace('0010427', '')], ['missing_patient_name', (s) => s.replace(/山田.*\^P\|/, '|')],
    ['missing_message_id', (s) => s.replace('|A04X|', '||')], ['unreadable_date', (s) => s.replace('19610412', '19610231')],
    ['unknown_code_PR1-3.1', (s) => s.replace('SURG', 'constructor')], ['missing_code_PR1', (s) => s.replace('SURG', '')]];
  for (const [reason, change] of cases) {
    assert.match(r.hl7(A('A04X', change)), new RegExp(`MSA\\|AE\\|[^|]*\\|${reason.replace('.', '\\.')}`), reason);
  }
  assert.match(r.hl7(A('A04X')), /MSA\|AA/, 'once corrected, the same number can come in');
});

test('nobody here speaks for an unknown sender, and noise is answered without breaking', () => {
  const { r } = fresh();
  assert.match(r.hl7(A('1', (s) => s.replace('EHR-A', 'OTHER'))), /MSA\|AR\|1\|unknown_sender/);
  assert.match(r.hl7(Buffer.from('hello')), /MSA\|AR/);
  assert.match(r.hl7(Buffer.concat([A('2'), Buffer.from([0xff, 0xfe])])), /MSA\|AR\|2\|unreadable_message/);
});

test('memory survives a restart, even one in the middle of a line', () => {
  const { r, file } = fresh();
  r.hl7(A('1'));
  r.journal.close();
  appendFileSync(file, '{"system":"hospital-a","messageId":"2","sta');
  const again = new Receiver(mappings, new Journal(file));
  assert.match(again.hl7(A('1')), /duplicate/);
  assert.match(again.hl7(A('2')), /stored/);
  assert.deepEqual(lines(file).map((l) => l.status), ['stored', 'duplicate', 'stored']);
});

test('MLLP: a message in pieces, two in one packet, and the answer to each', async () => {
  const { r } = fresh();
  const server = r.mllp().listen(0, '127.0.0.1');
  await new Promise((ok) => server.once('listening', ok));
  const frame = (b: Buffer) => Buffer.concat([Buffer.from([0x0b]), b, Buffer.from([0x1c, 0x0d])]);
  const answers = await new Promise<string>((ok) => {
    let text = '';
    const s = connect((server.address() as AddressInfo).port, '127.0.0.1', () => {
      const first = frame(A('1'));
      s.write(first.subarray(0, 90));                    // cut in the middle of a kanji or not, it must not matter
      setTimeout(() => s.write(Buffer.concat([first.subarray(90), frame(A('2')), frame(A('1'))])), 20);
    });
    s.on('data', (d) => { text += d; if (text.split('\x1c').length === 4) { s.end(); ok(text); } });
  });
  server.close();
  assert.deepEqual([...answers.matchAll(/MSA\|(\w+)\|(\d)\|(\w+)/g)].map((m) => m.slice(1).join(' ')), ['AA 1 stored', 'AA 2 stored', 'AA 1 duplicate']);
});

test('the live feed says what arrived and never about whom; other hosts are refused', async (t) => {
  const { r } = fresh();
  const probe = r.mllp().listen(0, '127.0.0.1');         // borrow a free port number
  await new Promise((ok) => probe.once('listening', ok));
  const port = (probe.address() as AddressInfo).port;
  await new Promise((ok) => probe.close(ok));
  const server = r.http(port, 'http://127.0.0.1:1').listen(port, '127.0.0.1');
  t.after(() => { server.close(); server.closeAllConnections(); });
  await new Promise((ok) => server.once('listening', ok));
  const status = await new Promise((ok) => httpGet({ port, host: '127.0.0.1', path: '/events', headers: { host: 'evil.example' } }, (res) => { res.destroy(); ok(res.statusCode); }));
  assert.equal(status, 421);
  const text = await new Promise<string>((ok) => {
    const req = httpGet({ port, host: '127.0.0.1', path: '/events' }, (res) => {
      let all = '';
      res.on('data', (d) => { all += d; if (all.includes('hospital-a')) { req.destroy(); ok(all); } });
      setTimeout(() => r.hl7(A('1')), 20);
    });
    req.on('error', () => {});
  });
  assert.match(text, /"status":"stored".*"Patient","Condition","Procedure"/);
  assert.doesNotMatch(text, /山田|0010427|1961|090-/);
});

test('files: one bad row does not stop the others, the same file again adds nothing', () => {
  const { r, file } = fresh();
  const inbox = join(folder, 'inbox'), drop = (name: string, text: string) => { mkdirSync(join(inbox, 'registry-c'), { recursive: true }); writeFileSync(join(inbox, 'registry-c', name), text); };
  const text = readFileSync(join(ROOT, 'examples/registry-c.csv'), 'utf8').replace(/昭和\d+年/, '昭和99年');
  drop('1.csv', text); r.scan(inbox);
  drop('2.csv', text); r.scan(inbox);
  drop('3.csv', '"never closed'); r.scan(inbox);
  assert.deepEqual(lines(file).map((l) => l.status), ['set_aside', 'stored', 'stored', 'set_aside', 'duplicate', 'duplicate']);
  assert.ok(existsSync(join(inbox, 'registry-c/done/1.csv')) && existsSync(join(inbox, 'registry-c/rejected/3.csv')));
});

test('a fourth system is one more file, and no code', () => {
  const four = join(folder, 'four');
  mkdirSync(four);
  for (const f of ['hospital-a', 'hospital-b', 'registry-c']) copyFileSync(join(ROOT, `mappings/${f}.json`), join(four, `${f}.json`));
  copyFileSync(join(ROOT, 'examples/clinic-d.json'), join(four, 'clinic-d.json'));
  const all = loadMappings(four), file = join(folder, 'four.jsonl'), r = new Receiver(all, new Journal(file));
  r.csv(all.find((m) => m.system === 'clinic-d')!, readFileSync(join(ROOT, 'examples/clinic-d.csv')));
  const [first, second] = lines(file).map((l) => l.resources);
  assert.deepEqual(first.map((x: any) => x.resourceType), ['Patient', 'Condition', 'Procedure']);
  assert.deepEqual([first[0].name[0].family, first[0].birthDate, first[1].code.coding[0].code], ['見本', '1950-03-04', 'lung']);
  assert.equal(second[0].birthDate, '1989-01-08');
});

test('dates: eras have a first and a last day', () => {
  assert.equal(toIsoDate('令和元年5月1日', 'JP-ERA'), '2019-05-01');
  assert.equal(toIsoDate('昭和６４年1月7日', 'JP-ERA'), '1989-01-07');
  for (const [v, f] of [['昭和64年1月8日', 'JP-ERA'], ['平成元年1月7日', 'JP-ERA'], ['20230229', 'YYYYMMDD'], ['2023/13/01', 'YYYY/MM/DD'], ['', 'YYYYMMDD']] as const) {
    assert.throws(() => toIsoDate(v, f), /unreadable_date/, v);
  }
});

test('CSV with quotes, commas and line breaks inside', () => {
  assert.deepEqual(parseCsv('\uFEFFa,b\r\n"x, ""y""\n z",2\n\n'), [{ a: 'x, "y"\n z', b: '2' }]);
});

test('conformance: the four mappings pass, and each kind of mistake is named', () => {
  const load = (f: string) => JSON.parse(readFileSync(join(ROOT, f), 'utf8')) as Mapping, sample = (f: string) => readFileSync(join(ROOT, 'examples', f));
  for (const [m, s] of [['mappings/hospital-a.json', 'hospital-a.hl7'], ['mappings/hospital-b.json', 'hospital-b.hl7'], ['mappings/registry-c.json', 'registry-c.csv'], ['examples/clinic-d.json', 'clinic-d.csv']] as const) {
    assert.deepEqual(conformance(load(m), sample(s)).filter((c) => !c.ok), [], m);
  }
  const broken = (change: (m: any) => void) => { const m = load('mappings/hospital-a.json'); change(m); return conformance(m, sample('hospital-a.hl7')).filter((c) => !c.ok).map((c) => c.detail).join(); };
  assert.match(broken((m) => { m.patient.phone = 'PID-12'; }), /phone: never found/);
  assert.match(broken((m) => { m.patient.id = 'PID-4'; }), /missing_patient_id/);
  assert.match(broken((m) => { m.patient.birthDate.date = 'YYYY/MM/DD'; }), /unreadable_date/);
  assert.match(broken((m) => { m.records[0].code.codes['C34.9'] = 'pulmon'; }), /"pulmon" is not one of/);
  assert.match(broken((m) => { m.sender = 'OTHER'; }), /the mapping expects "OTHER"/);
  assert.match(broken((m) => { m.messageId = 'MSH-7'; }), /share a number/);
  assert.match(problems({} as Mapping).join(), /patient: needs a name/);
});
