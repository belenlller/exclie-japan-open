// Translates the source files of many run folders without opening a port: used to try many invented worlds quickly.
import { copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Journal } from '../receiver/journal.ts';
import { loadMappings } from '../receiver/mapping.ts';
import { Receiver } from '../receiver/server.ts';

const mappings = loadMappings(join(import.meta.dirname, '../mappings'));
for (const run of process.argv.slice(2)) {
  for (const [system, from, to] of [['hospital-a', 'a.hl7', 'a.hl7'], ['hospital-b', 'b.hl7', 'b.hl7'], ['registry-c', 'c.csv', '1.csv'], ['registry-c', 'c-sent-again.csv', '2.csv']] as const) {
    mkdirSync(join(run, 'inbox', system), { recursive: true });
    copyFileSync(join(run, 'source', from), join(run, 'inbox', system, to));
  }
  const receiver = new Receiver(mappings, new Journal(join(run, 'journal.jsonl')));
  receiver.scan(join(run, 'inbox'));
  receiver.journal.close();
}
