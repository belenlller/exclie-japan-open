// What a script can measure, and nothing else: how much has to be typed, how often something the system already had is typed again,
// and which planted mistakes each screen lets through. No people took part, so this says nothing about whether anybody works better.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Entry, ROLES } from '../web/public/app/core.js';

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const CASES = JSON.parse(readFileSync(at('../web/cases.json'), 'utf8'));
const SCREENS = ['usual', 'new'], LANGUAGES = ['ja', 'en', 'es'];

const inLanguage = (values, l) => Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'object' ? v[l] : v]));
export function load(role, index, l) {
  const { sheet, record } = CASES[role][index];
  const truth = inLanguage(sheet, l);
  return { truth, known: Object.fromEntries(Object.keys(ROLES[role].fields).filter((id) => ROLES[role].fields[id].known).map((id) => [id, inLanguage(record, l)[id] ?? truth[id]])) };
}

/** Fills one screen from the case sheet, copying exactly. `slip` changes what it types; `careless` confirms without reading. */
export function fill(role, screen, { truth, known }, { slip = {}, wristband = truth.birth, careless = false } = {}) {
  const e = new Entry(role, screen, known);
  const work = { characters: 0, choices: 0 };
  const put = (id) => {
    const value = id in slip ? slip[id] : truth[id], options = screen === 'usual' ? e.fields[id].usual ?? e.fields[id].options : e.fields[id].options;
    if (options && !options.includes(value)) return; // The screen has no such answer: it stays blank.
    if (options) work.choices++; else work.characters += [...String(value)].length;
    e.set(id, value);
  };
  if (screen === 'usual') Object.keys(e.fields).filter((id) => !e.fields[id].shown).forEach(put);
  else for (const [block, ids] of Object.entries(e.blocks)) {
    if (e.locked(block)) break;
    if (block === 'identity') { work.choices++; e.identify(wristband); continue; }
    for (const id of ids) if (e.state[id] === 'empty' || (!careless && e.values[id] !== truth[id])) put(id);
    if (ids.some((id) => e.state[id] === 'known')) { work.choices++; e.confirm(block); }
  }
  const again = [...e.retyped].filter((id) => known[id] === truth[id]).length; // The system had it, and had it right.
  return { e, work: { ...work, typed_again: again, corrected: e.retyped.size - again }, closed: e.missing().length === 0 };
}

/** `real` is what was true in the room when it is not what the sheet says: another person on the table, another record open. */
const other = { number: 'T-204871', name: '***', birth: '1964-04-21' };
export const PLANTED = {
  tech: {
    digits_swapped: (c) => ({ slip: { number: c.truth.number.replace(/(.)(.)$/, '$2$1') } }),
    other_person: () => ({ wristband: other.birth, real: other }),
    other_side: (c) => ({ slip: { side: c.truth.side === 'right' ? 'left' : 'right' } }),
    ten_times: (c) => ({ slip: { contrast: `${c.truth.contrast}0` } }),
    plausible: (c) => ({ slip: { contrast: [...c.truth.contrast].reverse().join('') } }),
    not_asked: () => ({}),
    not_read: () => ({ careless: true }),
  },
  doctor: {
    lost_point: (c) => ({ slip: { temperature: c.truth.temperature.replace('.', '') } }),
    other_record: () => ({ wristband: other.birth, real: { name: other.name, birth: other.birth } }),
    not_examined: () => ({}),
    no_plan: () => ({ slip: { plan: '' } }),
    worse_late: () => ({ slip: { evolution: 'worse', next: '3m' }, real: { evolution: 'worse', next: '1m' } }),
    filler: () => ({ slip: { plan: '.' }, real: { plan: 'x' } }),
    not_read: () => ({ careless: true }),
  },
};
/** Which field each planted mistake is about; only that one is judged. */
const ABOUT = { digits_swapped: 'number', other_person: 'number', other_side: 'side', ten_times: 'contrast', plausible: 'contrast', not_asked: 'reaction', lost_point: 'temperature', other_record: 'name', not_examined: 'abdomen', no_plan: 'plan', worse_late: 'next', filler: 'plan' };

/** 'passes': it closes and the record is wrong or silently blank. 'stopped': the screen asks before closing. 'right': it never gets in. */
export function plant(role, screen, name, c) {
  const { real = {}, ...how } = PLANTED[role][name](c);
  const { e, closed } = fill(role, screen, c, how);
  if (!closed) return 'stopped';
  const field = ABOUT[name] ?? Object.keys(e.fields).find((id) => c.known[id] !== undefined && c.known[id] !== c.truth[id]);
  const { blank, wrong } = e.check({ ...c.truth, ...real });
  return blank.includes(field) || wrong.includes(field) || (name === 'filler' && e.values.plan === '.') ? 'passes' : 'right';
}

export function measure() {
  const work = {}, planted = {};
  for (const role of Object.keys(ROLES)) {
    for (const l of LANGUAGES) for (const screen of SCREENS) {
      const runs = CASES[role].map((_, i) => fill(role, screen, load(role, i, l)));
      const mean = (f) => Math.round(runs.reduce((s, r) => s + f(r), 0) / runs.length);
      ((work[role] ??= {})[l] ??= {})[screen] = { ...Object.fromEntries(Object.keys(runs[0].work).map((k) => [k, mean((r) => r.work[k])])), blank: mean((r) => r.e.check({}).blank.length) };
    }
    planted[role] = Object.fromEntries(Object.keys(PLANTED[role]).map((name) => {
      const [first, ...rest] = CASES[role].flatMap((_, i) => LANGUAGES.map((l) => Object.fromEntries(SCREENS.map((s) => [s, plant(role, s, name, load(role, i, l))]))));
      if (rest.some((r) => r.usual !== first.usual || r.new !== first.new)) throw new Error(`${name}: the cases do not agree`);
      return [name, first];
    }));
  }
  const all = Object.values(planted).flatMap((p) => Object.values(p));
  return { how: 'script, no people', cases: Object.values(CASES).flat().length, work, planted, totals: { planted: all.length, ...Object.fromEntries(SCREENS.map((s) => [s, all.filter((p) => p[s] === 'passes').length])) } };
}

if (process.argv[1] === at('run.js')) {
  mkdirSync(at('../run'), { recursive: true });
  const result = measure();
  writeFileSync(at('../run/measure.json'), `${JSON.stringify(result, null, 1)}\n`);
  console.log(JSON.stringify(result.totals), JSON.stringify(result.work.tech.es));
  console.table(Object.assign({}, ...Object.values(result.planted)));
}
