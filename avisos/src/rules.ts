// The fixed rules. Pure: given what is known and one new message, say what to do and WHY. No AI, no clock, no network here.
import { readFileSync } from 'node:fs';
import type { Param, Vitals } from './hl7.ts';

export type Level = 'critical' | 'warning' | 'technical';
type Range = [number, number];
export type Rules = {
  notice: string;
  limits: Record<'hr' | 'spo2' | 'rr', { warn: Range; critical: Range }>;
  sustained_seconds: number; repeats: { times: number; within_seconds: number };
  sensor_off_seconds: number; recovered_seconds: number; ai_timeout_seconds: number;
  levels: Record<Level, { ack_seconds: number; remind_seconds: number; chain: string[][] }>;
};

/** Reads and checks the file. A broken limit must stop the start, not be found out during the night. */
export function loadRules(file: string | URL = new URL('../rules.json', import.meta.url)): Rules {
  const r = JSON.parse(readFileSync(file, 'utf8')) as Rules;
  const bad = (what: string) => { throw new Error(`rules.json: ${what}`); };
  for (const p of ['hr', 'spo2', 'rr'] as const) {
    const l = r.limits?.[p] ?? bad(`missing ${p}`);
    for (const x of [...l.warn, ...l.critical]) if (typeof x !== 'number' || !Number.isFinite(x)) bad(`${p}: not a number`);
    if (l.warn.length !== 2 || l.critical.length !== 2) bad(`${p}: need [low, high]`);
    if (!(l.critical[0] <= l.warn[0] && l.warn[0] < l.warn[1] && l.warn[1] <= l.critical[1])) bad(`${p}: limits out of order`);
  }
  const positive: [string, number][] = [['sustained_seconds', r.sustained_seconds], ['sensor_off_seconds', r.sensor_off_seconds],
    ['recovered_seconds', r.recovered_seconds], ['ai_timeout_seconds', r.ai_timeout_seconds], ['repeats.times', r.repeats?.times], ['repeats.within_seconds', r.repeats?.within_seconds]];
  for (const level of ['critical', 'warning', 'technical'] as const) {
    const l = r.levels?.[level] ?? bad(`missing level ${level}`);
    positive.push([`${level}.ack_seconds`, l.ack_seconds], [`${level}.remind_seconds`, l.remind_seconds]);
    if (!l.chain?.length || l.chain.some((step) => !step.length)) bad(`${level}: nobody to tell`);
  }
  for (const [name, n] of positive) if (!(typeof n === 'number' && n > 0)) bad(`${name} must be above zero`);
  return r;
}

/** A stored measurement: `at` is when the monitor took it. */
export type Point = { p: Param; at: number; v: number | null; alarm: boolean };
export type Alert = { id: string; bed: string; p: Param; level: Level; why: 'limit' | 'monitor_alarm' | 'sustained' | 'repeated' | 'sensor_off'; v: number | null; at: number; openedAt: number; late: boolean };
export type AlertState = Alert & { ackAt: number | null; ended: boolean };
export type Outcome = 'alert' | 'covered' | 'watching' | 'recovered' | 'sensor_off' | 'sensor_back' | 'late';
/** One line of explanation. Normal readings leave none; everything else does, above all what was NOT sent. */
export type Decision = { p: Param; outcome: Outcome; level?: Level; v: number | null; alert?: string; crossed?: boolean };
export type Verdict = { points: Point[]; decisions: Decision[]; alerts: Alert[]; ended: string[] };

type Kind = 'ok' | 'off' | 'warn' | 'critical';
export function kind(rules: Rules, r: { p: Param; v: number | null; alarm: boolean }): Kind {
  if (r.alarm) return 'critical'; // the monitor says so: never argued with
  if (r.v === null) return 'off';
  if (r.p === 'other') return 'ok';
  const l = rules.limits[r.p];
  if (r.v < l.critical[0] || r.v > l.critical[1]) return 'critical';
  return r.v < l.warn[0] || r.v > l.warn[1] ? 'warn' : 'ok';
}

const RANK: Record<Level, number> = { technical: 0, warning: 1, critical: 2 };

/** Is this already in someone's hands? If so, a second message would only be noise. */
function covering(rules: Rules, alerts: AlertState[], level: Level, p: Param, now: number): AlertState | undefined {
  return alerts.find((a) => {
    if ((level === 'technical') !== (a.level === 'technical') || RANK[a.level] < RANK[level]) return false;
    if (level === 'technical' && a.p !== p) return false;
    if (a.ackAt === null) return true;                                             // still being escalated
    if (a.ended || now - a.ackAt > rules.levels[level].remind_seconds * 1000) return false; // over, or answered long ago and still wrong
    return a.p === p;                                                              // the answer was about that sign: a different one rings again, at any level
  });
}

export function decide(rules: Rules, history: (p: Param) => Point[], alerts: AlertState[], msg: Vitals, now: number, newId: () => string): Verdict {
  const out: Verdict = { points: [], decisions: [], alerts: [], ended: [] };
  const open = [...alerts];
  for (const r of msg.readings) {
    // A missing time, or one from the future (wrong clock), would break the order: use the time of arrival.
    const at = r.at === null || r.at > now + 120_000 ? now : r.at;
    const point: Point = { p: r.p, at, v: r.v, alarm: r.alarm };
    const before = [...history(r.p), ...out.points.filter((x) => x.p === r.p)].sort((a, b) => a.at - b.at);
    const late = before.length > 0 && at < before.at(-1)!.at;
    const line = [...before, point].sort((a, b) => a.at - b.at); // late data takes its real place
    out.points.push(point);

    const k = kind(rules, r);
    const before1 = late ? undefined : before.at(-1);
    const crossed = !late && (k !== 'ok') && (!before1 || kind(rules, before1) !== k);
    const say = (outcome: Outcome, extra: Partial<Decision> = {}) => out.decisions.push({ p: r.p, outcome, v: r.v, ...(crossed ? { crossed } : {}), ...extra });
    const ring = (level: Level, why: Alert['why']) => {
      const same = covering(rules, open, level, r.p, now);
      if (same) return say('covered', { level, alert: same.id });
      const alert: Alert = { id: newId(), bed: msg.bed, p: r.p, level, why, v: r.v, at, openedAt: now, late };
      out.alerts.push(alert); open.push({ ...alert, ackAt: null, ended: false });
      say('alert', { level, alert: alert.id });
    };

    if (k === 'critical') { ring('critical', r.alarm ? 'monitor_alarm' : 'limit'); continue; } // one reading is enough, even a late one

    const newest = line.at(-1)!;
    const run = trailing(line, (x) => kind(rules, x) === kind(rules, newest));
    const seconds = (newest.at - run[0]!.at) / 1000;
    const newestKind = kind(rules, newest);

    if (newestKind === 'off') {
      if (seconds >= rules.sensor_off_seconds) ring('technical', 'sensor_off'); else say('sensor_off');
      continue;
    }
    // Out of range, looking past the moments without a value: a loose sensor must not reset the count.
    const measured = line.filter((x) => kind(rules, x) !== 'off');
    const outRun = trailing(measured, (x) => kind(rules, x) !== 'ok');
    if (outRun.length > 0) {
      const recent = measured.filter((x) => x.at > newest.at - rules.repeats.within_seconds * 1000);
      const times = recent.filter((x, i) => kind(rules, x) !== 'ok' && (i === 0 || kind(rules, recent[i - 1]!) === 'ok')).length;
      if (newest.at - outRun[0]!.at >= rules.sustained_seconds * 1000) ring('warning', 'sustained');
      else if (times >= rules.repeats.times) ring('warning', 'repeated');
      else say(late ? 'late' : 'watching', { level: 'warning' });
      continue;
    }
    // Back to normal. Say so in the log, and close the episode once it has lasted.
    if (late) { say('late'); continue; }
    const previous = before.at(-1);
    if (previous && kind(rules, previous) === 'off') say('sensor_back');
    else if (previous && kind(rules, previous) !== 'ok') say('recovered');
    if (seconds >= rules.recovered_seconds) for (const a of alerts) if (a.p === r.p && !a.ended && a.at < run[0]!.at) out.ended.push(a.id);
  }
  return out;
}

function trailing<T>(list: T[], test: (x: T) => boolean): T[] {
  let i = list.length;
  while (i > 0 && test(list[i - 1]!)) i--;
  return list.slice(i);
}
