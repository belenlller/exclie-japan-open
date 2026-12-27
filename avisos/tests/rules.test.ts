import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { loadRules } from '../src/rules.ts';
import { kit, person, script, T0 } from './kit.ts';

const S = 1000, MIN = 60 * S;
const run = async (name: string) => { const k = kit(); let i = 0; for (const m of script(name)) { await k.clock.to(T0 + Math.floor(i++ / 6) * 10 * S); k.service.receive(m); } await k.clock.to(k.clock.now()); return k; };
const outcomes = (k: ReturnType<typeof kit>) => k.log().flatMap((e) => (e.t === 'message' ? e.decisions.map((d) => d.outcome) : []));

test('loose sensor, short: nobody is called and the log says why', async () => {
  const k = await run('sensor_off');
  assert.equal(k.alerts().length, 0);
  assert.ok(outcomes(k).includes('sensor_off') && outcomes(k).includes('sensor_back'));
});

test('loose sensor, long: the nurse is told, not the doctor', async () => {
  const k = kit();
  for (let t = 0; t <= 6 * MIN; t += 20 * S) await k.send({ bed: '01', at: T0 + t, spo2: null, hr: 80 });
  assert.deepEqual(k.delivered().map((m) => m.to), ['nurse-a']);
  assert.equal(k.alerts()[0]!.level, 'technical');
});

test('brief change that corrects itself: no message, one line of explanation', async () => {
  const k = await run('brief');
  assert.equal(k.delivered().length, 0);
  assert.ok(outcomes(k).includes('watching') && outcomes(k).includes('recovered'));
});

test('slow worsening: one single alert for the bed, two minutes after leaving the range', async () => {
  const k = await run('worse');
  assert.equal(k.alerts().length, 1);
  assert.equal(k.alerts()[0]!.why, 'sustained');
});

test('a value that keeps going in and out is not hidden forever by the "brief" rule', async () => {
  const k = kit();
  for (let t = 0; t < 9 * MIN; t += 20 * S) await k.send({ bed: '01', at: T0 + t, spo2: Math.floor(t / MIN) % 2 ? 90 : 97 });
  assert.deepEqual(k.alerts().map((a) => a.why), ['repeated']);
});

test('a loose sensor in the middle does not reset the count', async () => {
  const k = kit();
  for (const [t, v] of [[0, 90], [40, null], [80, null], [120, 90]] as const) await k.send({ bed: '01', at: T0 + t * S, spo2: v });
  assert.deepEqual(k.alerts().map((a) => a.why), ['sustained']);
});

test('critical data that arrives late, or with a broken clock, still rings', async () => {
  const k = kit();
  await k.send({ bed: '01', at: T0 + 5 * MIN, spo2: 97 });
  k.service.receive((await import('../src/monitor.ts')).toHl7({ bed: '01', at: T0 + MIN, spo2: 70 }, 'late'));
  assert.equal(k.alerts()[0]!.late, true);
  const j = kit(), { toHl7 } = await import('../src/monitor.ts');
  j.service.receive(toHl7({ bed: '01', at: T0 + 9e9, spo2: 97 }, 'future')); // must not make everything after it "old"
  for (let t = 0; t <= 130; t += 10) await j.send({ bed: '01', at: T0 + t * S, spo2: 90 });
  assert.deepEqual(j.alerts().map((a) => a.why), ['sustained']);
});

test('answered and still wrong: it rings again. Answered and a NEW critical sign: it rings at once', async () => {
  const k = kit();
  await k.send({ bed: '01', at: T0, spo2: 70, hr: 80 });
  k.service.acknowledge('A1', person('nurse-a'));
  await k.send({ bed: '01', at: T0 + 60 * S, spo2: 70, hr: 80 });
  assert.equal(k.alerts().length, 1);
  await k.send({ bed: '01', at: T0 + 80 * S, spo2: 70, hr: 20 });
  assert.equal(k.alerts().length, 2);
  k.service.acknowledge('A2', person('nurse-a'));
  await k.send({ bed: '01', at: T0 + 6 * MIN, spo2: 70, hr: 80 });
  assert.equal(k.alerts().length, 3);
});

// The answer covers the sign that was seen, not the bed. With the earlier rule (an answer kept every sign of the bed quiet for 30 minutes) these fail.
test('answered for one sign: a different one that goes wrong later rings in two minutes, not in thirty', async () => {
  const k = kit(), step = (t: number, hr: number) => k.send({ bed: '01', at: T0 + t * S, spo2: t < 60 ? 97 : 88, hr, rr: 16 });
  for (let t = 0; t <= 240; t += 20) { await step(t, 76); if (t === 240) k.service.acknowledge('A1', person('nurse-a')); }
  for (let t = 260; t < 600; t += 20) await step(t, 76);
  assert.deepEqual(k.alerts().map((a) => a.p), ['spo2'], 'the sign that was answered stays quiet');
  for (let t = 600; t <= 720; t += 20) await step(t, 140);
  assert.deepEqual(k.alerts().map((a) => [a.p, a.level, a.why, (a.openedAt - T0) / S]), [['spo2', 'warning', 'sustained', 180], ['hr', 'warning', 'sustained', 720]]);
  k.service.acknowledge('A2', person('nurse-a'));
  for (let t = 740; t <= 1500; t += 20) await step(t, 140);
  assert.equal(k.alerts().length, 2, 'both answered: neither rings again yet');
});

test('nobody has answered yet: a second sign of the same bed does not add a second call', async () => {
  const k = kit();
  for (let t = 0; t <= 300; t += 20) await k.send({ bed: '01', at: T0 + t * S, spo2: 88, hr: t < 60 ? 76 : 140 });
  assert.deepEqual(k.alerts().map((a) => a.p), ['spo2']);
  k.service.acknowledge('A1', person('nurse-a'));
  await k.send({ bed: '01', at: T0 + 320 * S, spo2: 88, hr: 140 });
  assert.deepEqual(k.alerts().map((a) => a.p), ['spo2', 'hr'], 'once answered, the other sign is still out of range and says so');
});

test('a critical answered for one sign does not hide a lasting change in another', async () => {
  const k = kit();
  await k.send({ bed: '01', at: T0, spo2: 70, hr: 80 });
  k.service.acknowledge('A1', person('nurse-a'));
  for (let t = 20; t <= 140; t += 20) await k.send({ bed: '01', at: T0 + t * S, spo2: 97, hr: 140 });
  assert.deepEqual(k.alerts().map((a) => [a.p, a.level]), [['spo2', 'critical'], ['hr', 'warning']]);
});

test('an old message repeated after everything is over does not ring again', async () => {
  const k = kit(), { toHl7 } = await import('../src/monitor.ts'), old = toHl7({ bed: '01', at: T0, spo2: 70 }, 'one');
  k.service.receive(old);
  k.service.acknowledge('A1', person('nurse-a'));
  for (let t = 20; t <= 900; t += 20) await k.send({ bed: '01', at: T0 + t * S, spo2: 97 });
  assert.match(k.service.receive(old), /MSA\|AA/);
  assert.equal(k.alerts().length, 1);
  assert.equal(k.log().at(-1)!.t, 'duplicate');
});

test('a warning in progress never swallows a critical', async () => {
  const k = kit();
  for (let t = 0; t <= 120; t += 20) await k.send({ bed: '01', at: T0 + t * S, spo2: 90 });
  await k.send({ bed: '01', at: T0 + 140 * S, spo2: 75 });
  assert.deepEqual(k.alerts().map((a) => a.level), ['warning', 'critical']);
});

test('a broken rules file stops the start', () => {
  const file = `${mkdtempSync(`${tmpdir()}/avisos-`)}/rules.json`, good = loadRules();
  const breakIt: ((r: any) => void)[] = [(r) => delete r.limits.hr, (r) => { r.limits.spo2.critical = [95, 100]; }, (r) => { r.limits.rr.warn = ['10', 24]; }, (r) => { r.sustained_seconds = 0; }, (r) => { r.levels.critical.chain = []; }, (r) => { r.levels.warning.ack_seconds = null; }];
  for (const b of breakIt) { const r = structuredClone(good); b(r); writeFileSync(file, JSON.stringify(r)); assert.throws(() => loadRules(file), /rules\.json/); }
});
