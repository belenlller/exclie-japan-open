// Time is injected, so the same code runs live or replays an eight-hour shift in seconds, always with the same result.

export interface Clock {
  now(): number;
  after(ms: number, run: () => void): () => void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  after: (ms, run) => { const t = setTimeout(run, Math.max(0, ms)); return () => clearTimeout(t); },
};

export class VirtualClock implements Clock {
  #now: number;
  #next = 0;
  #timers = new Map<number, { at: number; run: () => void }>();
  constructor(start: number) { this.#now = start; }
  now(): number { return this.#now; }
  after(ms: number, run: () => void): () => void {
    const id = this.#next++;
    this.#timers.set(id, { at: this.#now + Math.max(0, ms), run });
    return () => { this.#timers.delete(id); };
  }
  /** Moves time forward, firing every timer on its minute and letting its promises finish before the next one. */
  async to(target: number): Promise<void> {
    await settle();
    for (;;) {
      const due = [...this.#timers].filter(([, t]) => t.at <= target).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      this.#timers.delete(due[0]);
      this.#now = Math.max(this.#now, due[1].at);
      due[1].run();
      await settle();
    }
    this.#now = Math.max(this.#now, target);
  }
}

export const settle = (): Promise<void> => new Promise((done) => setImmediate(done));

/** Resolves with the promise or rejects with `timeout`, whichever comes first. */
export function within<T>(clock: Clock, ms: number, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = clock.after(ms, () => reject(new Error('timeout')));
    work.then((v) => { cancel(); resolve(v); }, (e) => { cancel(); reject(e); });
  });
}
