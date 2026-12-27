import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { test } from 'node:test';
import { Journal } from '../src/journal.ts';
import { MonitorLink, toHl7 } from '../src/monitor.ts';
import { kit, script, T0 } from './kit.ts';

const S = 1000;

async function night(restartAt: (i: number) => boolean, prepare?: (k: ReturnType<typeof kit>, i: number) => void) {
  const k = kit(); let i = 0;
  for (const m of script('many')) {
    await k.clock.to(T0 + Math.floor(i / 6) * 10 * S);
    prepare?.(k, i);
    k.service.receive(m);
    if (restartAt(i)) k.restart(); // before the send had a chance to finish
    i++;
  }
  await k.clock.to(T0 + 20 * 60 * S);
  k.service.stop();
  return { sent: k.delivered().map((m) => m.key).sort(), k };
}

test('restarting after every single message gives exactly the same calls', async () => {
  const calm = (await night(() => false)).sent;
  assert.ok(calm.length > 5);
  assert.deepEqual((await night(() => true)).sent, calm);
  for (const n of [2, 5, 17]) assert.deepEqual((await night((i) => i % n === 0)).sent, calm);
});

test('dying between "delivered" and "written down" does not repeat the message', async () => {
  const k = kit();
  k.messenger.mode = 'lostReply';
  await k.send({ bed: '01', at: T0, spo2: 70 });
  assert.equal(k.log().filter((e) => e.t === 'sent').length, 0);
  k.restart();
  await k.clock.to(T0 + 10 * S);
  assert.deepEqual([k.delivered().length, k.log().filter((e) => e.t === 'sent').length], [2, 2]);
  k.service.stop();
});

test('the climb keeps its hour across a restart', async () => {
  const k = kit();
  await k.send({ bed: '01', at: T0, spo2: 70 });
  await k.clock.to(T0 + 50 * S); k.restart();
  await k.clock.to(T0 + 59 * S); assert.equal(k.delivered().length, 2);
  await k.clock.to(T0 + 61 * S); assert.equal(k.delivered().at(-1)!.to, 'charge');
  k.service.stop();
});

test('a line cut in half is skipped, counted, and does not spoil the next one', async () => {
  const k = kit();
  await k.send({ bed: '01', at: T0, spo2: 97 });
  k.service.stop();
  appendFileSync(`${k.dir}journal.jsonl`, '{"t":"message","now":17');
  k.restart();
  assert.equal(k.service.journal.damaged, 1);
  assert.match(await k.send({ bed: '01', at: T0 + S, spo2: 70 }), /MSA\|AA/);
  k.restart();
  assert.equal(k.alerts().length, 1);
  k.service.stop();
});

test('kill -9 again and again while monitors talk: every critical bed rings once', { timeout: 60_000 }, async () => {
  const dir = mkdtempSync(`${tmpdir()}/avisos-`) + '/', port = 31450;
  const start = () => spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', new URL('./child.ts', import.meta.url).pathname, dir, String(port)], { stdio: 'ignore' });
  let child = start(), stop = false, kills = 0;
  const killer = (async () => { while (!stop) { await new Promise((r) => setTimeout(r, 250 + (kills * 37) % 200)); if (stop) break; const gone = new Promise((r) => child.once('exit', r)); child.kill('SIGKILL'); await gone; kills++; child = start(); } })();
  const link = new MonitorLink(port), beds = Array.from({ length: 60 }, (_, i) => `K${i}`);
  for (const [i, bed] of beds.entries()) {
    const at = Date.now();
    await link.deliver(toHl7({ bed, at: at - 1000, spo2: 97 }, `${i}a`), 20);
    await link.deliver(toHl7({ bed, at, spo2: 70 }, `${i}b`), 20);
    await new Promise((r) => setTimeout(r, 40));
  }
  stop = true; await killer;
  await new Promise((r) => setTimeout(r, 7_000)); // the last life picks up whatever was pending
  link.close(); const gone = new Promise((r) => child.once('exit', r)); child.kill('SIGKILL'); await gone;

  const alerts = new Journal(`${dir}journal.jsonl`).read().flatMap((e) => (e.t === 'message' ? e.alerts : []));
  const keys = readFileSync(`${dir}messages.jsonl`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).key as string);
  assert.ok(kills >= 8, `${kills} kills`);
  assert.deepEqual(alerts.map((a) => a.bed).sort(), [...beds].sort());
  assert.equal(new Set(keys).size, keys.length, 'repeated message');
  assert.equal(keys.length, beds.length * 2); // nurse and doctor
});
