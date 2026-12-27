// The log is the only source of truth: one JSON line per fact, never edited. State is what you get by reading it from the top.
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, writeSync } from 'node:fs';
import type { Param } from './hl7.ts';
import type { Alert, AlertState, Decision, Point } from './rules.ts';

export type Text = { ja: string; en: string; es: string };
export type Entry =
  // One line holds the message, the decisions and the alerts it opened: a crash keeps all of it or none.
  | { t: 'message'; now: number; sha: string; id: string; bed: string; points: Point[]; decisions: Decision[]; alerts: Alert[]; ended: string[] }
  | { t: 'duplicate'; now: number; sha: string; bed: string }
  | { t: 'unreadable'; now: number; reason: string }
  | { t: 'written'; now: number; alert: string; by: 'rule' | 'ai'; text: Text; reason?: string }
  | { t: 'escalated'; now: number; alert: string; step: number }
  | { t: 'sent'; now: number; key: string; alert: string; to: string }
  | { t: 'send_failed'; now: number; key: string; alert: string; to: string; reason: string }
  | { t: 'not_needed'; now: number; key: string; alert: string; to: string }
  | { t: 'ack'; now: number; alert: string; by: string }
  | { t: 'shared'; now: number; link: string; hash: string; alert: string; by: string; to: string; image: string; until: number }
  | { t: 'link'; now: number; link: string | null; by: string | null; result: 'shown' | 'expired' | 'wrong_person' | 'unknown' }
  | { t: 'viewed'; now: number; alert: string; by: string; allowed: boolean };

export type Share = Extract<Entry, { t: 'shared' }>;
export type Open = AlertState & { step: number; steppedAt: number; text: { by: 'rule' | 'ai'; text: Text } | null; done: Set<string> };

/** Everything the service knows, built only by `apply`: live and after a restart it goes through the same door. */
export class State {
  seen = new Set<string>();
  beds = new Map<string, Map<Param, Point[]>>();
  alerts = new Map<string, Open>();
  shares = new Map<string, Share>();
  static readonly KEEP_MS = 30 * 60_000;

  history(bed: string, p: Param): Point[] { return this.beds.get(bed)?.get(p) ?? []; }

  apply(e: Entry): void {
    if (e.t === 'message') {
      this.seen.add(e.sha);
      const bed = this.beds.get(e.bed) ?? new Map<Param, Point[]>();
      this.beds.set(e.bed, bed);
      for (const point of e.points) {
        const line = [...(bed.get(point.p) ?? []), point].sort((a, b) => a.at - b.at);
        bed.set(point.p, line.filter((x) => x.at > line.at(-1)!.at - State.KEEP_MS));
      }
      for (const a of e.alerts) this.alerts.set(a.id, { ...a, ackAt: null, ended: false, step: 0, steppedAt: a.openedAt, text: null, done: new Set() });
      for (const id of e.ended) { const a = this.alerts.get(id); if (a) a.ended = true; }
    } else if (e.t === 'shared') {
      this.shares.set(e.hash, e);
    } else if ('alert' in e) {
      const a = this.alerts.get(e.alert);
      if (!a) return;
      if (e.t === 'written') a.text = { by: e.by, text: e.text };
      if (e.t === 'escalated') { a.step = e.step; a.steppedAt = e.now; }
      if (e.t === 'sent' || e.t === 'not_needed') a.done.add(e.key);
      if (e.t === 'ack') a.ackAt ??= e.now;
    }
  }
}

export class Journal {
  #file: string;
  #sync: boolean;
  #fd: number | null = null;
  #waiting: string[] = [];
  damaged = 0;
  /** `sync: false` is only for tests that do not cut the power: it skips waiting for the disk. */
  constructor(file: string, sync = true) { this.#file = file; this.#sync = sync; }

  read(): Entry[] {
    if (!existsSync(this.#file)) return [];
    const out: Entry[] = [];
    for (const line of readFileSync(this.#file, 'utf8').split('\n')) {
      if (line === '') continue;
      try { out.push(JSON.parse(line) as Entry); } catch { this.damaged++; } // cut by a crash: that message was never acknowledged
    }
    return out;
  }

  /** True once it is on disk. If the disk fails the line waits for the next try; the caller keeps ringing all the same. */
  append(entry: Entry): boolean {
    this.#waiting.push(JSON.stringify(entry));
    return this.flush();
  }

  flush(): boolean {
    if (this.#waiting.length === 0) return true;
    try {
      this.#fd ??= openSync(this.#file, 'a', 0o600);
      // The line break goes first, so a line cut by an earlier failure cannot spoil this one.
      const bytes = Buffer.from('\n' + this.#waiting.join('\n') + '\n');
      for (let n = 0; n < bytes.length;) n += writeSync(this.#fd, bytes, n);
      if (this.#sync) fsyncSync(this.#fd);
      this.#waiting = [];
      return true;
    } catch { this.close(); return false; }
  }

  close(): void {
    if (this.#fd === null) return;
    const fd = this.#fd; this.#fd = null;
    try { closeSync(fd); } catch { /* already gone */ }
  }
}
