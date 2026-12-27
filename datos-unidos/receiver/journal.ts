// The receiver's memory: one JSON line per message, written before the sender gets its answer. It survives a restart.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, truncateSync, writeSync } from 'node:fs';
import type { Resource } from './mapping.ts';

export type Status = 'stored' | 'duplicate' | 'set_aside';
export type Entry = { system: string; role: string; messageId: string; hash: string; status: Status; reason?: string; resources?: Resource[]; raw?: string };

export const hashOf = (content: string) => createHash('sha256').update(content).digest('hex');

export class Journal {
  readonly counts: Record<string, Record<Status, number>> = {};
  private stored = new Map<string, string>();
  private fd: number;

  constructor(file: string) {
    if (existsSync(file)) {
      const bytes = readFileSync(file);
      const whole = bytes.lastIndexOf(10) + 1;
      if (whole < bytes.length) truncateSync(file, whole); // half a line: the power went out before the sender was told «stored»
      for (const line of bytes.subarray(0, whole).toString('utf8').split('\n')) if (line) this.remember(JSON.parse(line));
    }
    this.fd = openSync(file, 'a', 0o600);
  }

  /** Decides what a message is. Only a stored message blocks a later one, so a corrected message can come in. */
  add(system: string, role: string, messageId: string, raw: string, translate: () => Resource[]): Entry {
    const hash = hashOf(raw), key = JSON.stringify([system, messageId]);
    const known = this.stored.get(key);
    let entry: Entry;
    if (known === hash) entry = { system, role, messageId, hash, status: 'duplicate' };
    else if (known !== undefined) entry = { system, role, messageId, hash, status: 'set_aside', reason: 'message_id_reused', raw };
    else {
      try { entry = { system, role, messageId, hash, status: 'stored', resources: translate() }; }
      catch (e) { entry = { system, role, messageId, hash, status: 'set_aside', reason: (e as Error).message, raw }; }
    }
    writeSync(this.fd, JSON.stringify(entry) + '\n');
    fsyncSync(this.fd);
    this.remember(entry);
    return entry;
  }

  private remember(e: Entry) {
    if (e.status === 'stored') this.stored.set(JSON.stringify([e.system, e.messageId]), e.hash);
    const c = (this.counts[e.system] ??= { stored: 0, duplicate: 0, set_aside: 0 });
    c[e.status]++;
  }

  close() { closeSync(this.fd); }
}
