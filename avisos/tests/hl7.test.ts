import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Deframer, frame, parseTime, parseVitals } from '../src/hl7.ts';
import { toHl7 } from '../src/monitor.ts';
import { T0 } from './kit.ts';

const base = toHl7({ bed: '07', at: T0, hr: 80, spo2: 97, rr: 16 }, 'X1');

test('reads bed, time and values, and never the patient', () => {
  const v = parseVitals(base);
  assert.equal(v.bed, '07');
  assert.deepEqual(v.readings.map((r) => [r.p, r.v, r.at]), [['hr', 80, T0], ['spo2', 97, T0], ['rr', 16, T0]]);
  assert.doesNotMatch(JSON.stringify(v), /見本|患者|DEMO/);
});

test('TCP may cut anywhere, even inside a character, or join several messages', () => {
  const two = Buffer.concat([frame(base), frame(base)]);
  for (const size of [1, 7, 100, two.length]) {
    const d = new Deframer(), out: string[] = [];
    for (let i = 0; i < two.length; i += size) out.push(...d.push(two.subarray(i, i + size)));
    assert.deepEqual(out, [base, base], `pieces of ${size}`);
  }
  assert.throws(() => new Deframer().push(Buffer.alloc(70_000, 65)), /message_too_long/);
});

test('a strange value is "no value", never zero and never normal', () => {
  const value = (v: string) => parseVitals(base.replace('|97|', `|${v}|`)).readings[1]!.v;
  assert.deepEqual(['', '--', 'abc', '9e1', '1 2'].map(value), [null, null, null, null, null]);
  assert.deepEqual(['0', '88,5', '<70', '-100'].map(value), [0, 88.5, 70, -100]);
});

test("the monitor's own critical flag is kept, also on a measurement without a rule here", () => {
  assert.equal(parseVitals(toHl7({ bed: '1', at: T0, hr: 80, alarm: 'hr' }, 'a')).readings[0]!.alarm, true);
  const unknown = base.replace('147842^MDC_ECG_HEART_RATE^MDC', '999^SOMETHING^X');
  assert.equal(parseVitals(unknown).readings.length, 2);
  assert.deepEqual(parseVitals(unknown.replace('|||||F', '||H~HH|||F')).readings[0], { p: 'other', at: T0, v: 80, alarm: true });
});

test('a bed that is not a plain label is not repeated: the device name takes its place', () => {
  assert.equal(parseVitals(base.replace('WARD^^07', 'WARD^^Taro Mihon')).bed, 'MONITOR-07');
  assert.equal(parseVitals(base.replace('WARD^^07', '').replace('MONITOR-07', '')).bed, 'UNKNOWN');
});

test('times with and without offset; impossible ones are no time', () => {
  assert.equal(parseTime('20260115220000'), T0);
  assert.equal(parseTime('20260115130000+0000'), T0);
  assert.equal(parseTime('yesterday'), null);
  for (const bad of ['', 'hello', 'MSH|', 'MSH|^~\\&|A|B|||20260115||ADT^A01|1']) assert.throws(() => parseVitals(bad));
});
