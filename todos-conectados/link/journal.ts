// A company's memory: one JSON line per fact, on disk before anybody is told. After a cut, the link rebuilds itself from it.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, fsyncSync, ftruncateSync, openSync, readFileSync, truncateSync, writeSync } from 'node:fs';
import type { Envelope } from './contract.ts';

export type Fact =
  | { t: 'made'; hash: string; message: Envelope }                                                        // from our system, ready to go
  | { t: 'delivered'; to: string; hash: string }                                                          // that partner has it
  | { t: 'refused'; to: string; hash: string; reason: string }                                            // that partner set it aside
  | { t: 'received'; hash: string; message: Envelope; ignored: string[] }                                 // written in our format
  | { t: 'set_aside'; from: string; hash: string; reason: string; raw: string };                          // not understood, kept whole

export const hashOf = (content: string | Uint8Array) => createHash('sha256').update(content).digest('hex').slice(0, 32);
/** Two messages with the same key are the same message, or a mistake. */
export const keyOf = (m: Pick<Envelope, 'from' | 'kind' | 'id'>) => JSON.stringify([m.from, m.kind, m.id]);

export function readJournal(file: string): Fact[] {
  if (!existsSync(file)) return [];
  const text = readFileSync(file, 'utf8');
  return text.slice(0, text.lastIndexOf('\n') + 1).split('\n').filter(Boolean).map((l) => JSON.parse(l) as Fact);
}

export class Journal {
  private fd: number;
  constructor(file: string) {
    if (existsSync(file)) {
      const bytes = readFileSync(file), whole = bytes.lastIndexOf(10) + 1;
      if (whole < bytes.length) truncateSync(file, whole);      // half a line: cut before anybody was told
    }
    this.fd = openSync(file, 'a', 0o600);
  }
  /** All or nothing: if the disk is full, the half line goes away and whoever asked will try again. */
  add(fact: Fact) {
    const before = fstatSync(this.fd).size, line = Buffer.from(JSON.stringify(fact) + '\n');
    try { if (writeSync(this.fd, line) !== line.length) throw new Error('disk full'); fsyncSync(this.fd); }
    catch (e) { ftruncateSync(this.fd, before); throw e; }
  }
  close() { closeSync(this.fd); }
}
