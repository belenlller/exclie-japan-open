import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fill, load, measure, plant, PLANTED } from '../measure/run.js';
import { better, birthOptions, Entry, ROLES, same } from '../web/public/app/core.js';

const roles = Object.keys(ROLES);
const sum = (p) => p.done + p.known + p.missing;

test('every field is in exactly one step, and the identity pause comes before what only this person can answer', () => {
  for (const role of roles) {
    const { fields, blocks } = ROLES[role], order = Object.keys(blocks);
    assert.deepEqual(Object.values(blocks).flat().sort(), Object.keys(fields).sort());
    const e = new Entry(role, 'new', load(role, 0, 'es').known);
    const after = order.slice(order.indexOf('identity') + 1);
    assert.ok(after.length > 0 && after.every((b) => e.locked(b)));
    assert.ok(order.slice(0, order.indexOf('identity')).every((b) => !e.locked(b)));
  }
});

test('progress tells the truth: known is not confirmed, a doubt is not done, and nothing known starts at zero', () => {
  const { known } = load('tech', 0, 'es');
  const e = new Entry('tech', 'new', known);
  assert.deepEqual(e.progress(), { total: 10, done: 0, known: 8, missing: 2 });
  e.confirm('study');
  assert.deepEqual(e.progress(), { total: 10, done: 3, known: 5, missing: 2 });
  e.set('contrast', '920');
  assert.deepEqual(e.progress(), { total: 10, done: 3, known: 6, missing: 1 });
  assert.deepEqual(new Entry('tech', 'new').progress(), { total: 10, done: 0, known: 0, missing: 10 });
  for (const role of roles) for (const screen of ['usual', 'new']) { const p = new Entry(role, screen, load(role, 0, 'ja').known).progress(); assert.equal(sum(p), p.total); }
});

test('an unusual value is doubted, and the person has the last word until the value changes', () => {
  const e = new Entry('tech', 'new', {});
  for (const [v, why] of [['92', null], ['20', null], ['150', null], ['19', 'range'], ['151', 'range'], ['９２', null], ['noventa', 'not_a_number'], ['-5', 'range'], ['unknown', null]]) { e.set('contrast', v); assert.equal(e.doubt('contrast'), why, v); }
  e.set('contrast', '160'); assert.ok(!e.finished('contrast'));
  e.accept('contrast'); assert.ok(e.finished('contrast'));
  e.set('contrast', '1600'); assert.equal(e.doubt('contrast'), 'range');
  const d = new Entry('doctor', 'new', {});
  d.set('evolution', 'worse'); d.set('next', '3m'); assert.equal(d.doubt('next'), 'worse_late');
  d.set('evolution', 'same'); assert.equal(d.doubt('next'), null);
});

test('blank and spaces are blank; the usual screen only insists on its required fields', () => {
  const e = new Entry('tech', 'usual', load('tech', 0, 'es').known);
  assert.deepEqual(e.missing(), ['number', 'name', 'exam']);
  e.set('number', '   '); assert.ok(e.missing().includes('number'));
  for (const id of ['number', 'name', 'exam']) e.set(id, 'x');
  assert.deepEqual(e.missing(), []);
  assert.equal(new Entry('doctor', 'usual', load('doctor', 0, 'es').known).values.name, 'Haruko Mihon', 'the open record is in the heading');
});

test('the identity pause: the wrong date stops, and three different dates are offered', () => {
  const c = load('tech', 0, 'es'), e = new Entry('tech', 'new', c.known);
  assert.equal(e.identify('1961-04-15'), false); assert.ok(e.locked('contrast')); assert.equal(e.identityMisses, 1);
  assert.equal(e.identify('1961/04/14'), true); assert.ok(!e.locked('contrast'));
  for (let y = 1920; y < 2027; y++) for (const md of ['01-01', '02-28', '02-29', '12-31', '11-11']) {
    const o = birthOptions(`${y}-${md}`);
    assert.equal(new Set(o).size, 3); assert.ok(o.includes(`${y}-${md}`)); assert.ok(o.every((d) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d)));
  }
});

test('writing it differently is not a mistake; a different value is', () => {
  assert.ok(same('name', '見本花子', '見本 花子')); assert.ok(same('exam', 'tc  de PIERNA con contraste', 'TC de pierna con contraste'));
  assert.ok(same('birth', '1961/04/14', '1961-04-14')); assert.ok(same('dose', '１２．４', '12.4')); assert.ok(same('dose', '12.40', '12.4'));
  assert.ok(!same('temperature', '368', '36.8')); assert.ok(!same('number', 'T-204871', 'T-204817')); assert.ok(!same('birth', '14-04-1961', '1961-04-14'));
});

test('at the end nothing is claimed about a field that turned out wrong', () => {
  const c = load('doctor', 0, 'es'), { e } = fill('doctor', 'new', c, { careless: true });
  assert.deepEqual(e.check(c.truth).wrong, ['allergies']);
  assert.ok(e.gains([]).includes('allergies') && !e.gains(['allergies']).includes('allergies'));
  assert.ok(e.gains([]).includes('unexplored'));
});

test('your own mark: fewer mistakes come before less time', () => {
  const r = (faults, seconds) => ({ wrong: Array(faults), blank: [], seconds });
  assert.ok(better(r(0, 90), r(1, 10))); assert.ok(better(r(0, 9), r(0, 10))); assert.ok(!better(r(1, 5), r(0, 60))); assert.ok(better(r(3, 5), undefined));
});

test('the script: both screens end up right, in all the cases and languages, and each difficulty is in every case', () => {
  for (const role of roles) for (const i of [0, 1]) for (const l of ['ja', 'en', 'es']) {
    const c = load(role, i, l);
    assert.equal(Object.keys(c.known).filter((id) => c.known[id] !== c.truth[id]).length, 1, 'one outdated item per case');
    for (const screen of ['usual', 'new']) { const { e, closed } = fill(role, screen, c); assert.ok(closed); assert.deepEqual(e.check(c.truth).wrong, []); assert.equal(e.check(c.truth).blank.length, screen === 'usual' ? 1 : 0); }
  }
});

test('the recorded measurement is the one this code gives, and it also shows what the new screen lets through', () => {
  const saved = JSON.parse(readFileSync(new URL('../run/measure.json', import.meta.url), 'utf8'));
  assert.deepEqual(saved, measure());
  assert.equal(plant('tech', 'new', 'plausible', load('tech', 0, 'es')), 'passes'); assert.equal(plant('tech', 'usual', 'not_read', load('tech', 0, 'es')), 'right');
  assert.equal(saved.totals.planted, Object.values(PLANTED).flatMap(Object.keys).length);
});
