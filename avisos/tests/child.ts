// The service in its own process, so that a test can kill it for real.
import { realClock } from '../src/clock.ts';
import { SimulatedMessenger } from '../src/messenger.ts';
import { loadRules } from '../src/rules.ts';
import { STAFF } from '../src/scenarios.ts';
import { listen, monitorServer } from '../src/server.ts';
import { Service } from '../src/service.ts';
import { SimulatedWriter } from '../src/writer.ts';

const [dir, port] = process.argv.slice(2) as [string, string];
const rules = loadRules();
rules.levels.critical.ack_seconds = 600; // no climb during the test: here only the first call counts
const service = new Service({ rules, clock: realClock, writer: new SimulatedWriter(), messenger: new SimulatedMessenger(`${dir}messages.jsonl`), journal: `${dir}journal.jsonl`, staff: STAFF.map((s) => ({ ...s, beds: s.id === 'nurse-b' ? [] : undefined })), baseUrl: 'http://127.0.0.1:1' });
await listen(monitorServer(() => service), Number(port));
