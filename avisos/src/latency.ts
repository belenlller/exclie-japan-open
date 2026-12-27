// `npm run latency`: real clock, real TCP. From the moment the monitor writes to the socket until the notice is out. Writes out/latency.json.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { realClock } from './clock.ts';
import { SimulatedMessenger } from './messenger.ts';
import { MonitorLink, toHl7 } from './monitor.ts';
import { loadRules } from './rules.ts';
import { STAFF } from './scenarios.ts';
import { listen, monitorServer } from './server.ts';
import { Service } from './service.ts';
import { SimulatedWriter, type Writer } from './writer.ts';

const DIR = new URL('../run/latency/', import.meta.url).pathname, OUT = new URL('../out/', import.meta.url).pathname;
const staff = STAFF.map((s) => ({ ...s, beds: undefined })); // many invented beds, one ward
const stuck: Writer = { name: 'stuck', write: () => new Promise(() => {}) };

async function measure(times: number, level: 'critical' | 'warning', writer: Writer, messenger: 'ok' | 'down') {
  rmSync(DIR, { recursive: true, force: true }); mkdirSync(DIR, { recursive: true });
  const phone = new SimulatedMessenger(`${DIR}messages.jsonl`); phone.mode = messenger;
  const service = new Service({ rules: loadRules(), clock: realClock, writer, messenger: phone, journal: `${DIR}journal.jsonl`, staff, baseUrl: 'http://127.0.0.1:31401' });
  const server = monitorServer(() => service), link = new MonitorLink(await listen(server, 0)), took: number[] = [];
  let id = 0, out: (() => void) | null = null;
  phone.onDelivered = () => { out?.(); out = null; };
  for (let i = 0; i < times; i++) {
    const bed = `L${i}`, now = Date.now();
    await link.deliver(toHl7({ bed, at: now - 125_000, hr: 76, rr: 16, spo2: level === 'critical' ? 97 : 90 }, String(++id)));
    const last = toHl7({ bed, at: now, hr: 77, rr: 16, spo2: level === 'critical' ? 76 : 89 }, String(++id));
    const began = performance.now();
    if (messenger === 'ok') { const arrived = new Promise<void>((r) => { out = r; }); await Promise.all([arrived.then(() => took.push(performance.now() - began)), link.once(last)]); }
    else { await link.once(last); if (!service.board().some((a) => a.bed === bed)) throw new Error('not on the board'); took.push(performance.now() - began); }
    // Answered at once, so that this bed leaves the round and the next one is alone.
    for (const a of service.state.alerts.values()) if (a.ackAt === null) service.acknowledge(a.id, staff[2]!);
  }
  service.stop(); link.close(); server.close();
  took.sort((a, b) => a - b);
  const at = (q: number) => Math.round(took[Math.min(took.length - 1, Math.floor(took.length * q))]! * 10) / 10;
  return { times, p50_ms: at(0.5), p95_ms: at(0.95), max_ms: at(1) };
}

const result = {
  machine: `${os.cpus()[0]?.model}, Node ${process.version}`,
  critical_to_phone: await measure(300, 'critical', new SimulatedWriter(), 'ok'),
  critical_to_phone_ai_stuck: await measure(300, 'critical', stuck, 'ok'),
  critical_to_board_messenger_down: await measure(300, 'critical', stuck, 'down'),
  warning_to_phone: await measure(100, 'warning', new SimulatedWriter(), 'ok'),
  warning_to_phone_ai_stuck: await measure(3, 'warning', stuck, 'ok'),
};
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}latency.json`, JSON.stringify(result, null, 1) + '\n');
console.log(result);
process.exit(0);
