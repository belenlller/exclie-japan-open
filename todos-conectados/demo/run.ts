// Runs everything for real and writes what happened in run/recording.json. The page only shows that file.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { check } from '../link/check.ts';
import { type Company, open } from '../link/company.ts';
import { readJournal } from '../link/journal.ts';
import { DAY, FIRST, INVALID, NEW } from './day.ts';
import { World, sleep } from './world.ts';

const ROOT = join(import.meta.dirname, '..'), RUN = join(ROOT, 'run'), SEED = 20270115;
const ROUNDS = Number(process.env.ROUNDS ?? 60), PORT = 31800;
const say = (text: string) => console.log(text);
const letter = (c: string) => c.at(-1)!;

function photo(w: World) {
  return {
    links: w.links().map((l) => ({ ...l, from: letter(l.from), to: letter(l.to) })),
    companies: Object.fromEntries(w.here.map((c) => [letter(c), { on: w.isOn(c), read: w.ledger(c).length, own_waiting: w.isOn(c) ? 0 : ownWaiting(w, c) }])),
  };
}
/** Messages its own system wrote while the link was off: they wait at home. */
const ownWaiting = (w: World, c: string) => readdirSync(w.at(c, 'system/out')).filter((f) => /\.(hl7|csv|json)$/.test(f))
  .reduce((n, f) => n + open(w.companies[c]!, readFileSync(w.at(c, 'system/out', f))).length, 0);
const delivered = (p: ReturnType<typeof photo>, without = '') => p.links.filter((l) => l.from !== without && l.to !== without).reduce((n, l) => n + l.delivered, 0);

/** One of the days the page can show: with or without the new company, and with one switched off or none. */
async function day(folder: string, port: number, withNew: boolean, off: string | null) {
  const w = new World(join(RUN, folder), port);
  try {
    for (const c of FIRST) w.join(c);
    for (const c of FIRST) await w.on(c);
    for (const c of FIRST) w.writes(c, DAY[c]![0]);
    await w.settled();
    if (withNew) { w.join(NEW); await w.on(NEW); w.writes(NEW, DAY[NEW]![0]); await w.settled(); }
    const before = photo(w);
    if (off) await w.off(off);
    for (const c of w.here) w.writes(c, DAY[c]![1]);
    await w.settled();
    const during = photo(w);
    if (!off) return { state: { ...during, score: w.score() }, score: w.score(), world: w };
    await w.on(off);
    await w.settled();
    const x = letter(off), back = photo(w);
    return { score: w.score(), state: { off: { ...during, others_delivered: delivered(during, x) - delivered(before, x) }, back: { ...back, caught_up: delivered(back) - delivered(during), score: w.score() } }, world: w };
  } finally { await w.end(); }
}

/** Cuts at random moments: kill -9, start again, several times, while everybody works. */
function random(seed: number) { return () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; }; }
async function cuts(rounds: number) {
  const total = { rounds, kills: 0, expected: 0, lost: 0, repeated: 0, strange: 0, resent_and_recognised: 0 };
  const round = async (i: number, port: number) => {
    const dice = random(SEED + i), w = new World(join(RUN, `cuts-${port}`), port), all = [...FIRST, NEW];
    try {
      for (const c of all) w.join(c);
      await Promise.all(all.map((c) => w.on(c)));
      const work = (async () => { for (let n = 1; n <= 24; n++) { for (const c of all) w.writes(c, [n]); await sleep(60); } })();
      for (let k = 0; k < 4; k++) {
        const c = all[Math.floor(dice() * all.length)]!;
        await sleep(dice() * 180);
        await w.off(c); total.kills++;
        await sleep(dice() * 250);
        await w.on(c);
      }
      await work; await w.settled();
      const s = w.score();
      total.expected += s.expected; total.lost += s.lost; total.repeated += s.repeated; total.strange += s.strange; total.resent_and_recognised += w.repeatsRecognised;
    } finally { await w.end(); }
  };
  let next = 0;
  await Promise.all([0, 1, 2].map(async (lane) => { while (next < rounds) await round(next++, PORT + 40 + lane * 10); }));
  return total;
}

/** A company that accepts the call and never answers is worse than one that is off. The others must not notice. */
async function frozen() {
  const w = new World(join(RUN, 'frozen'), PORT + 30);
  try {
    for (const c of [...FIRST, NEW]) { w.join(c); await w.on(c); }
    for (const c of w.here) w.writes(c, DAY[c]![0]);
    await w.settled();
    const before = delivered(photo(w), 'b');
    w.freeze('company-b');
    for (const c of w.here) w.writes(c, DAY[c]![1]);
    await w.settled(['company-b']);
    await sleep(1800);                                       // long enough for several calls to B to give up
    const during = photo(w), others = delivered(during, 'b') - before, waiting = during.links.filter((l) => l.to === 'b').reduce((n, l) => n + l.waiting, 0);
    w.thaw('company-b');
    await w.settled();
    // While we are here: a company that already speaks contract 2.0, which nobody here knows.
    const old = { contract: '1.1', kind: 'charge', from: NEW, id: 'E9001', data: { patient: '0010427', date: '2027-01-15', item: '内服薬 7日分', amount: 1250, payer: 'patient' } };
    const other = await w.post(NEW, 'company-b', { ...old, contract: '2.0', id: 'E9000' });
    const after = await w.post(NEW, 'company-b', old);
    if (other.status !== 422 || after.status !== 'stored') throw new Error('versions');
    const s = w.score();
    return { frozen: { others_delivered: others, waited: waiting, expected: s.expected, lost: s.lost, repeated: s.repeated }, other_contract: { reason: other.reason, next: after.status } };
  } finally { await w.end(); }
}

mkdirSync(RUN, { recursive: true });
say('1. The days: with 4 and with 5 companies, switching off each one');
const jobs = [false, true].flatMap((withNew) => [null, ...FIRST, ...(withNew ? [NEW] : [])].map((off) => ({ withNew, off })));
const days: Record<string, Record<string, unknown>> = { four: {}, five: {} };
let full: World | undefined, at = 0;
await Promise.all([0, 1, 2].map(async (lane) => {
  while (at < jobs.length) {
    const { withNew, off } = jobs[at++]!, group = withNew ? 'five' : 'four', name = off ? letter(off) : 'all';
    const { state, score: s, world } = await day(`day-${group}-${name}`, PORT + lane * 10, withNew, off);
    days[group]![name] = state;
    if (withNew && !off) full = world;
    say(`   ${group} companies, ${off ?? 'nobody'} off: ${s.expected} deliveries due, ${s.lost} lost, ${s.repeated} repeated, ${s.strange} strange`);
  }
}));

say('2. One that freezes, and one that speaks another contract');
const special = await frozen();
say(`   ${JSON.stringify(special)}`);
say(`3. Cuts at random: ${ROUNDS} rounds of kill -9`);
const cut = await cuts(ROUNDS);
say(`   ${JSON.stringify(cut)}`);

// The same patient, as each company really has it on its disk.
const w = full!, first = readJournal(w.at('company-a', 'journal.jsonl')).find((f) => f.t === 'made')!;
const text = (c: string, bytes: Uint8Array) => new TextDecoder(w.companies[c]!.charset).decode(bytes).trim();
const same = Object.fromEntries(w.here.map((c) => {
  const box = w.at(c, c === 'company-a' ? 'system/out/done' : 'system/in/done');
  const found = readdirSync(box).map((f) => text(c, readFileSync(join(box, f)))).find((t) => t.includes(c === 'company-a' ? '|A0001|' : 'company-a-A0001'))!;
  return [letter(c), c === 'company-a' ? found.split(/(?=MSH\|)/)[0]!.trim() : found];
}));
const ignored = Object.fromEntries(w.here.map((c) => [letter(c), [...new Set(readJournal(w.at(c, 'journal.jsonl')).flatMap((f) => (f.t === 'received' ? f.ignored : [])))]]));

// The new company's check, with its file as it is and with one wrong path.
const file = JSON.parse(readFileSync(join(ROOT, `examples/${NEW}.json`), 'utf8')) as Company, sample = readFileSync(join(ROOT, `examples/${NEW}-sample.json`));
const wrong = structuredClone(file); wrong.kinds.charge!.fields.amount = '薬.値段';
const result = async (c: Company) => (await check(c, sample)).map(({ id, ok, detail }) => ({ id, ok, detail }));
const companies = Object.fromEntries(w.here.map((c) => { const { format, charset, contract, sends, receives } = w.companies[c]!; return [letter(c), { format, charset, contract, sends, receives }]; }));

writeFileSync(join(RUN, 'recording.json'), JSON.stringify({
  seed: SEED, companies, days, same_patient: { native: same, contract: first.t === 'made' ? first.message : null, ignored },
  set_aside: { company: 'd', number: INVALID, ...w.aside('company-d')[0]! }, new_company: { file, lines: readFileSync(join(ROOT, `examples/${NEW}.json`), 'utf8').trim().split('\n').length, check: await result(file), wrong: await result(wrong) },
  ...special, cuts: cut,
}, null, 1) + '\n');
const bad = [cut, special.frozen, ...Object.values(days).flatMap((g) => Object.values(g)).map((d: any) => (d.back ?? d).score)].some((s) => s.lost + s.repeated + (s.strange ?? 0) > 0);
say(bad ? 'SOMETHING WAS LOST OR REPEATED' : '\nNothing lost, nothing repeated. run/recording.json');
process.exit(bad ? 1 : 0);
