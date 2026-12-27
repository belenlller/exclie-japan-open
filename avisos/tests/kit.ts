import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { VirtualClock } from '../src/clock.ts';
import { Journal } from '../src/journal.ts';
import { SimulatedMessenger } from '../src/messenger.ts';
import { toHl7 } from '../src/monitor.ts';
import { loadRules } from '../src/rules.ts';
import { samples, SCRIPTS, scramble, STAFF } from '../src/scenarios.ts';
import { Service, type Options } from '../src/service.ts';
import { SimulatedWriter } from '../src/writer.ts';

export const T0 = Date.UTC(2026, 0, 15, 13, 0);
export const person = (id: string) => STAFF.find((s) => s.id === id)!;

/** A service on virtual time whose files survive `restart()`, as they would on a real machine. */
export function kit(extra: Partial<Options> = {}) {
  const dir = mkdtempSync(`${tmpdir()}/avisos-`) + '/', clock = new VirtualClock(T0);
  let n = 0;
  const build = () => {
    const messenger = new SimulatedMessenger(`${dir}messages.jsonl`);
    return { messenger, service: new Service({ rules: loadRules(), clock, writer: new SimulatedWriter(), messenger, journal: `${dir}journal.jsonl`, staff: STAFF, sync: false, baseUrl: 'http://127.0.0.1:1', newId: () => `A${++n}`, ...extra }) };
  };
  const k = {
    dir, clock, ...build(),
    restart() { k.service.stop(); Object.assign(k, build()); },
    log: () => new Journal(`${dir}journal.jsonl`).read(),
    delivered: () => { try { return readFileSync(`${dir}messages.jsonl`, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as { key: string; to: string; body: string; link: string; urgent: boolean }); } catch { return []; } },
    alerts: () => [...k.service.state.alerts.values()],
    async send(s: Parameters<typeof toHl7>[0], id = String(s.at)) { await k.clock.to(Math.max(k.clock.now(), s.at)); const r = k.service.receive(toHl7(s, id)); await k.clock.to(k.clock.now()); return r; },
  };
  return k;
}
export type Kit = ReturnType<typeof kit>;

export function script(name: string): string[] {
  const s = SCRIPTS[name]!, list = samples(['01', '02', '03', '04', '05', '06'], T0, s.minutes, 10, s.happenings).map((x, i) => toHl7(x, String(i)));
  return s.scramble ? scramble(list) : list;
}
