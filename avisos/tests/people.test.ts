import assert from 'node:assert/strict';
import type http from 'node:http';
import { after, before, test } from 'node:test';
import { STAFF } from '../src/scenarios.ts';
import { listen, peopleServer } from '../src/server.ts';
import { kit, T0, type Kit } from './kit.ts';

const pins = new Map(STAFF.map((s, i) => [s.id, `pin-${i}`]));
let k: Kit, server: http.Server, base = '';
before(async () => {
  k = kit(); server = peopleServer(() => k.service, pins); base = `http://127.0.0.1:${await listen(server, 0)}`;
  await k.send({ bed: '01', at: T0, spo2: 70 }); // A1, beds of nurse A
});
after(() => { k.service.stop(); server.closeAllConnections(); server.close(); });

const post = (path: string, form: Record<string, string>, cookie = '', origin = base) => fetch(base + path, { method: 'POST', redirect: 'manual', headers: { origin, cookie, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(form).toString() });
const get = (path: string, cookie = '') => fetch(base + path, { headers: { cookie } });
const signIn = async (user: string) => (await post('/login', { user, pin: pins.get(user)!, next: '/board' })).headers.get('set-cookie')!.split(';')[0]!;

test('without a session the link shows nothing, not even whether it exists', async () => {
  for (const path of ['/a/A1', '/a/nope']) { const r = await get(path); assert.equal(r.status, 401); assert.doesNotMatch(await r.text(), /SpO|Bed|critical<|70/); }
  assert.match((await (await get('/board')).text()), /Bed 01/); // the wall board says the bed and nothing else
  assert.doesNotMatch(await (await get('/board')).text(), /70|SpO/);
});

test('another nurse, or the outside specialist, cannot open nor answer an alert that is not theirs', async () => {
  for (const user of ['nurse-b', 'external']) {
    const c = await signIn(user);
    assert.equal((await get('/a/A1', c)).status, 404);
    assert.equal((await post('/a/A1/ack', {}, c)).status, 404);
  }
  assert.equal(k.alerts()[0]!.ackAt, null);
  assert.equal(k.log().filter((e) => e.t === 'viewed' && !e.allowed).length, 2);
});

test('a form from another site, a foreign host and a false session are refused', async () => {
  const c = await signIn('nurse-a');
  assert.equal((await post('/a/A1/ack', {}, c, 'http://evil.example')).status, 403);
  assert.equal((await post('/a/A1/ack', {}, 's=' + 'x'.repeat(32))).status, 401);
  assert.equal((await post('/login', { user: 'nurse-a', pin: pins.get('nurse-a')!, next: 'https://evil.example/' })).headers.get('location'), '/board');
  assert.equal((await post('/login', { x: 'y'.repeat(5000) })).status, 413);
});

test('a doctor shares one image: only that person, only for 15 minutes, everything recorded', async () => {
  assert.equal((await post('/a/A1/share', { to: 'external' }, await signIn('nurse-a'))).status, 404); // only a doctor
  const doctor = await signIn('doctor');
  assert.equal((await post('/a/A1/share', { to: 'nurse-b' }, doctor)).status, 404); // only to an outside specialist
  assert.equal((await post('/a/A1/share', { to: 'external' }, doctor)).status, 200);
  const message = k.delivered().at(-1)!, path = new URL(message.link).pathname;
  assert.deepEqual([message.to, message.body], ['external', 'Image to review']);
  assert.equal(k.log().some((e) => JSON.stringify(e).includes(path.split('/')[2]!)), false, 'the token must not be in the log');

  assert.equal((await get(path)).status, 401);
  assert.equal((await get(path, doctor)).status, 404);
  const external = await signIn('external'), seen = await get(path, external);
  assert.equal(seen.status, 200);
  assert.match(await seen.text(), /data:image\/svg/);
  assert.match(seen.headers.get('cache-control')!, /no-store/);
  await k.clock.to(k.clock.now() + 15 * 60_000);
  assert.equal((await get(path, external)).status, 410);
  assert.equal((await get('/x/' + 'a'.repeat(32), external)).status, 404);
  assert.deepEqual(k.log().flatMap((e) => (e.t === 'link' ? [e.result] : [])), ['wrong_person', 'shown', 'expired', 'unknown']);
});

test('the right nurse opens, answers, and the calls stop', async () => {
  const c = await signIn('nurse-a');
  assert.match(await (await get('/a/A1', c)).text(), /SpO₂ 70/);
  assert.equal((await post('/a/A1/ack', {}, c)).status, 303);
  const n = k.delivered().length;
  await k.clock.to(k.clock.now() + 60 * 60_000);
  assert.equal(k.delivered().length, n);
});

test('five wrong PINs close that user for a minute', async () => {
  for (let i = 0; i < 5; i++) assert.equal((await post('/login', { user: 'backup', pin: 'x', next: '' })).status, 401);
  assert.equal((await post('/login', { user: 'backup', pin: pins.get('backup')!, next: '' })).status, 401);
});
