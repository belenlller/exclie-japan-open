// The promise of this piece: no critical event without an alert, in any script, with the AI, the messenger or the disk broken.
import assert from 'node:assert/strict';
import { chmodSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { toHl7 } from '../src/monitor.ts';
import { SCRIPTS } from '../src/scenarios.ts';
import { ruleText, type Writer } from '../src/writer.ts';
import { kit, person, script, T0 } from './kit.ts';

const S = 1000, MIN = 60 * S;
const writers: Record<string, Writer | undefined> = {
  ok: undefined,
  stuck: { name: 'stuck', write: () => new Promise(() => {}) },
  broken: { name: 'broken', write: async () => { throw new Error('boom'); } },
  throws_at_once: { name: 'sync', write: () => { throw new Error('boom'); } },
  invents: { name: 'invents', write: async () => ({ ja: '血圧 250', en: 'Blood pressure 250', es: 'Presión 250' }) },
  empty: { name: 'empty', write: async () => undefined as never },
};

for (const name of Object.keys(SCRIPTS)) for (const w of Object.keys(writers)) for (const phone of ['ok', 'down', 'hang', 'lostReply'] as const) {
  test(`${name}: AI ${w}, messenger ${phone}`, async () => {
    const k = kit(writers[w] ? { writer: writers[w] } : {});
    k.messenger.mode = phone;
    let i = 0;
    const rang = new Set<string>();
    for (const m of script(name)) {
      await k.clock.to(T0 + Math.floor(i++ / 6) * 10 * S);
      const before = k.alerts().length;
      k.service.receive(m);
      // On the wall board in the same instant, before any network or AI had a chance to run.
      for (const a of k.alerts().slice(before)) { assert.ok(k.service.board().some((b) => b.bed === a.bed && b.level === a.level)); if (a.level === 'critical') rang.add(a.bed); }
    }
    assert.deepEqual([...rang].sort(), SCRIPTS[name]!.criticals);
    for (const e of k.log()) if (e.t === 'message') for (const d of e.decisions) if (d.level === 'critical') assert.ok(d.alert, 'a critical reading without an alert');

    k.messenger.mode = 'ok'; // it comes back, and what was waiting goes out once
    await k.clock.to(k.clock.now() + 3 * MIN);
    const got = k.delivered();
    for (const a of k.alerts()) assert.ok(got.some((m) => m.key.startsWith(`${a.id}:0:`)), `${a.id} never reached a phone`);
    assert.equal(new Set(got.map((m) => m.key)).size, got.length);
    for (const m of got) assert.deepEqual([Object.keys(m).sort().join(), /^Bed \d\d$/.test(m.body), /^http:\/\/127\.0\.0\.1:1\/a\/A\d+$/.test(m.link)], ['body,key,link,to,urgent', true, true]);
    assert.doesNotMatch(readFileSync(`${k.dir}journal.jsonl`, 'utf8') + JSON.stringify(got), /見本|患者|DEMO-/);
    if (w !== 'ok') for (const a of k.alerts()) assert.equal(a.text?.by, 'rule');
    k.service.stop();
  });
}

test('critical goes out without waiting for the AI; a warning waits, but only up to the limit', async () => {
  const k = kit({ writer: writers.stuck! });
  await k.send({ bed: '01', at: T0, spo2: 70 });
  assert.equal(k.delivered().length, 2);
  for (let t = 0; t <= 120; t += 20) await k.send({ bed: '02', at: T0 + t * S, spo2: 90 });
  const count = () => k.delivered().filter((m) => m.body === 'Bed 02').length;
  await k.clock.to(k.clock.now() + 7.9 * S); assert.equal(count(), 0);
  await k.clock.to(k.clock.now() + 0.2 * S); assert.equal(count(), 1);
  k.service.stop();
});

test('nobody answers: it climbs, and an outage does not end in a burst of repeated calls', async () => {
  const k = kit();
  await k.send({ bed: '01', at: T0, spo2: 70 });
  await k.clock.to(T0 + 125 * S);
  assert.deepEqual(k.delivered().map((m) => m.to), ['nurse-a', 'doctor', 'charge', 'backup']);
  k.messenger.mode = 'down';
  await k.clock.to(T0 + 30 * MIN);
  k.messenger.mode = 'ok';
  await k.clock.to(T0 + 32 * MIN);
  assert.ok(k.delivered().length <= 7, `${k.delivered().length} messages`);
  assert.ok(k.delivered().length >= 5, 'it keeps calling');
  k.service.acknowledge('A1', person('backup'));
  const n = k.delivered().length;
  await k.clock.to(T0 + 90 * MIN);
  assert.equal(k.delivered().length, n);
});

test('disk full or read-only: it rings anyway, the monitor is not told "stored", and nothing is lost later', async () => {
  const k = kit(), file = `${k.dir}journal.jsonl`;
  writeFileSync(file, ''); chmodSync(file, 0o400);
  const m = toHl7({ bed: '01', at: T0, spo2: 70 }, '1');
  assert.match(k.service.receive(m), /MSA\|AE/);
  assert.equal(k.service.board().length, 1);
  await k.clock.to(T0 + 1);
  assert.equal(k.delivered().length, 2);
  chmodSync(file, 0o600);
  assert.match(k.service.receive(m), /MSA\|AA/);
  assert.deepEqual(k.log().slice(0, 2).map((e) => e.t).includes('message'), true);
  assert.equal(statSync(file).mode & 0o077, 0);
  k.restart();
  await k.clock.to(T0 + 2);
  assert.equal(k.delivered().length, 2);
  k.service.stop();
});

test('the text of the rule exists for every reason and language', () => {
  for (const why of ['limit', 'monitor_alarm', 'sustained', 'repeated', 'sensor_off'] as const) for (const p of ['hr', 'spo2', 'rr', 'other'] as const) {
    const t = ruleText({ bed: '1', level: 'warning', why, p, value: 1, minutes: 2, from: null, others: [] });
    for (const s of [t.ja, t.en, t.es]) assert.ok(s.length > 5 && !/undefined|null/.test(s));
  }
});
