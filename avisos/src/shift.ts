// `npm run demo`: one simulated night, eight beds, over real TCP and HL7. Prints the result and writes out/shift.json.
// The replay does not wait for the disk after each line (`sync: false`); the live service and the latency measurement do.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { settle, VirtualClock } from './clock.ts';
import { Journal, type Entry } from './journal.ts';
import { SimulatedMessenger } from './messenger.ts';
import { MonitorLink, toHl7 } from './monitor.ts';
import { loadRules } from './rules.ts';
import { BEDS, MIN, samples, SHIFT, STAFF } from './scenarios.ts';
import { listen, monitorServer } from './server.ts';
import { Service } from './service.ts';
import { SimulatedWriter, type Writer } from './writer.ts';

const START = Date.UTC(2026, 0, 15, 13, 0); // 22:00 in Japan, an invented night
const RUN = new URL('../run/shift/', import.meta.url).pathname, OUT = new URL('../out/', import.meta.url).pathname;

export async function runShift(dir: string) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const clock = new VirtualClock(START), rules = loadRules(), minute = () => (clock.now() - START) / MIN;
  const during = ([from, to]: readonly [number, number]) => minute() >= from && minute() < to;
  const good = new SimulatedWriter();
  const writer: Writer = { name: good.name, write: (f) => (during(SHIFT.aiDown) ? new Promise(() => {}) : good.write(f)) };
  const messenger = new SimulatedMessenger(`${dir}messages.jsonl`);
  let n = 0;
  const service = new Service({ rules, clock, writer, messenger, journal: `${dir}journal.jsonl`, staff: STAFF, sync: false, baseUrl: 'http://127.0.0.1:31401', newId: () => `A${String(++n).padStart(2, '0')}` });
  const person = (id: string) => STAFF.find((s) => s.id === id)!;

  // Simulated people. They answer in 25 to 70 seconds, except bed 06, where nurse and doctor are busy and it must climb.
  let asked = false;
  messenger.onDelivered = (key, m) => {
    const alert = service.state.alerts.get(key.split(':')[0]!);
    if (!alert) return;
    if (alert.bed === '06' && alert.level === 'critical' && key.split(':')[1] === '0') return;
    clock.after(alert.level === 'critical' ? 25_000 : 70_000, () => service.acknowledge(alert.id, person(m.to)));
    if (!asked && alert.level === 'warning') { asked = true; clock.after(4 * MIN, () => void consult(alert.id)); }
  };
  const consult = async (id: string) => {
    const token = (await service.share(id, person('doctor'), 'external', 'phantom-1'))!.split('/x/')[1]!;
    clock.after(1 * MIN, () => service.openShare(token, person('nurse-a')));  // forwarded to someone else
    clock.after(3 * MIN, () => service.openShare(token, person('external'))); // in time
    clock.after(40 * MIN, () => service.openShare(token, person('external'))); // too late
  };

  // The line is not perfect: about 1 % of the messages come twice and 1 % arrive 45 s late.
  const list = samples(BEDS, START, SHIFT.minutes, SHIFT.everySeconds, SHIFT.happenings).map((s, i) => ({ at: s.at, text: toHl7(s, String(i + 1)) }));
  const queue = list.flatMap((m, i) => (i % 97 === 50 ? [m, { ...m, at: m.at + 5_000 }] : i % 89 === 40 ? [{ ...m, at: m.at + 45_000 }] : [m])).sort((a, b) => a.at - b.at);

  const server = monitorServer(() => service), link = new MonitorLink(await listen(server, 0));
  let boardSeen = 0;
  for (const m of queue) {
    await clock.to(m.at);
    messenger.mode = during(SHIFT.messengerDown) ? 'down' : 'ok';
    await link.deliver(m.text);
    await settle();
    // With the messenger down, the charge nurse sees the wall board and goes.
    if (messenger.mode === 'down') for (const a of service.state.alerts.values()) if (a.ackAt === null && a.openedAt === clock.now()) { boardSeen++; clock.after(45_000, () => service.acknowledge(a.id, person('charge'))); }
  }
  await clock.to(START + (SHIFT.minutes + 5) * MIN);
  service.stop(); link.close(); server.close();
  return { log: new Journal(`${dir}journal.jsonl`).read(), sentByMonitors: queue.length, boardSeen, rules };
}

/** Turns the log into what the page shows. Everything is counted from the log; nothing is typed in. */
export function report({ log, sentByMonitors, rules }: Awaited<ReturnType<typeof runShift>>) {
  const of = <T extends Entry['t']>(t: T) => log.filter((e): e is Extract<Entry, { t: T }> => e.t === t);
  const min = (ms: number) => Math.round(((ms - START) / MIN) * 100) / 100, role = (id: string) => STAFF.find((s) => s.id === id)?.role ?? id;
  const messages = of('message');

  // "Without filter" = one notice each time a sign LEAVES its range or a sensor lets go. Not one per reading: that would be far more.
  const signs = messages.flatMap((m) => m.decisions.map((d) => ({ ...d, bed: m.bed, at: m.points.find((x) => x.p === d.p)!.at })));
  const crossings = signs.flatMap((d, i) => {
    if (!d.crossed) return [];
    let fate: 'alert' | 'covered' | 'brief' | 'sensor' = d.v === null ? 'sensor' : 'brief', alert: string | undefined;
    for (const x of signs.slice(i)) {
      if (x.bed !== d.bed || x.p !== d.p) continue;
      if (x.outcome === 'alert' || x.outcome === 'covered') { fate = x.outcome; alert = x.alert; break; }
      if (x.outcome === 'recovered' || x.outcome === 'sensor_back') break;
    }
    return [{ bed: d.bed, p: d.p, min: min(d.at), fate, ...(alert ? { alert } : {}) }];
  });

  const alerts = messages.flatMap((m) => m.alerts).map((a) => {
    const text = of('written').find((w) => w.alert === a.id), ack = of('ack').find((x) => x.alert === a.id);
    const calls = [...of('sent'), ...of('send_failed'), ...of('not_needed')].filter((x) => x.alert === a.id).sort((x, y) => x.now - y.now)
      .map((x) => ({ to: role(x.to), result: x.t, min: min(x.now), step: Number(x.key.split(':')[1]) }));
    return { id: a.id, bed: a.bed, level: a.level, why: a.why, p: a.p, v: a.v, min: min(a.openedAt), calls, text: text?.text ?? null, by: text?.by ?? null, writer_problem: text?.reason ?? null, ack: ack ? { by: role(ack.by), min: min(ack.now) } : null };
  });

  const criticals = signs.filter((d) => d.level === 'critical');
  const fates = Object.fromEntries((['alert', 'covered', 'brief', 'sensor'] as const).map((f) => [f, crossings.filter((c) => c.fate === f).length]));
  return {
    simulated: true, start: '22:00', minutes: SHIFT.minutes, beds: BEDS, every_seconds: SHIFT.everySeconds,
    totals: {
      sent_by_monitors: sentByMonitors, received: messages.length, repeated: of('duplicate').length, readings: messages.reduce((s, m) => s + m.points.length, 0),
      without_filter: crossings.length, alerts: alerts.length, messages_sent: of('sent').length,
      critical_readings: criticals.length, critical_without_alert: criticals.filter((d) => !d.alert).length, fates,
    },
    crossings, alerts,
    links: [...of('shared').map((s) => ({ min: min(s.now), result: 'shared', by: role(s.by) })), ...of('link').map((l) => ({ min: min(l.now), result: l.result, by: role(l.by ?? '') }))].sort((a, b) => a.min - b.min),
    outages: { ai: SHIFT.aiDown, messenger: SHIFT.messengerDown }, rules,
  };
}

if (import.meta.main ?? process.argv[1]?.endsWith('shift.ts')) {
  console.log('\n  Replaying eight hours over TCP. On a busy disk it can take a minute or two.');
  const began = performance.now(), r = report(await runShift(RUN));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}shift.json`, JSON.stringify(r, null, 1) + '\n');
  const clock = (m: number) => { const x = Math.floor(m) + 22 * 60; return `${String(Math.floor(x / 60) % 24).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
  console.log(`\n  One simulated night, ${r.beds.length} beds (${((performance.now() - began) / 1000).toFixed(1)} s to replay)\n`);
  console.log(`  ${String(r.totals.received).padStart(6)}  monitor messages received (+${r.totals.repeated} repeated, ignored)`);
  console.log(`  ${String(r.totals.without_filter).padStart(6)}  would ring without a filter`);
  console.log(`  ${String(r.totals.alerts).padStart(6)}  alerts (${r.totals.messages_sent} phone messages)`);
  console.log(`  ${String(r.totals.critical_without_alert).padStart(6)}  critical readings without an alert, of ${r.totals.critical_readings}\n`);
  for (const a of r.alerts) console.log(`  ${clock(a.min)}  bed ${a.bed}  ${a.level.padEnd(9)} ${a.why.padEnd(13)} ${a.calls.map((c) => `${c.to}:${c.result}`).join(' ')}  ack: ${a.ack ? `${a.ack.by} ${clock(a.ack.min)}` : 'none'}${a.writer_problem ? `  (AI: ${a.writer_problem}, rule text used)` : ''}`);
  console.log('\n  Written to out/shift.json. Simulated monitors, invented data, example limits. Not for clinical use.\n');
}
