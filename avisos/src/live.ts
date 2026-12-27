// `npm run live`: the same service in real time, to look at it with a browser. `AVISOS_WRITER=claude` uses your own key.
import { randomInt } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { realClock } from './clock.ts';
import { SimulatedMessenger } from './messenger.ts';
import { MonitorLink, toHl7 } from './monitor.ts';
import { loadRules } from './rules.ts';
import { samples, STAFF } from './scenarios.ts';
import { listen, monitorServer, peopleServer } from './server.ts';
import { Service } from './service.ts';
import { ClaudeWriter, SimulatedWriter } from './writer.ts';

const DIR = new URL('../run/live/', import.meta.url).pathname, HTTP = 31401, MLLP = 31400;
mkdirSync(DIR, { recursive: true });
const messenger = new SimulatedMessenger(`${DIR}messages.jsonl`);
messenger.onDelivered = (_, m) => console.log(`  message to ${m.to.padEnd(8)} | ${m.body} | ${m.link}`);
const service = new Service({ rules: loadRules(), clock: realClock, writer: process.env.AVISOS_WRITER === 'claude' ? new ClaudeWriter() : new SimulatedWriter(), messenger, journal: `${DIR}journal.jsonl`, staff: STAFF, baseUrl: `http://127.0.0.1:${HTTP}` });
const pins = new Map(STAFF.map((s) => [s.id, String(randomInt(1e6, 1e7))]));
await listen(monitorServer(() => service), MLLP);
await listen(peopleServer(() => service, pins), HTTP);
console.log(`\n  Ward board: http://127.0.0.1:${HTTP}/board   (stop with Ctrl+C)\n  PINs of this run: ${[...pins].map(([k, v]) => `${k} ${v}`).join(' · ')}\n`);

// Three minutes: a loose sensor, a brief change, one critical, one that gets slowly worse.
const link = new MonitorLink(MLLP), start = Date.now();
const list = samples(['01', '02', '03', '04'], start, 6, 5, [{ bed: '01', at: 0.2, minutes: 1, type: 'sensor_off' }, { bed: '02', at: 0.5, minutes: 0.4, type: 'brief' }, { bed: '03', at: 1, minutes: 0.5, type: 'critical' }, { bed: '04', at: 0.3, minutes: 5, type: 'worse' }]);
for (const [i, s] of list.entries()) {
  await new Promise((r) => setTimeout(r, Math.max(0, s.at - Date.now())));
  await link.deliver(toHl7(s, `${start}-${i}`));
}
