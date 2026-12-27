// From one monitor message to one useful notice. The order matters: write down, answer the monitor, ring; the AI comes last.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { type Clock, within } from './clock.ts';
import { parseVitals, reply } from './hl7.ts';
import { type Entry, Journal, type Open, type Share, State } from './journal.ts';
import type { Messenger } from './messenger.ts';
import { decide, type Rules } from './rules.ts';
import { checkText, type Facts, ruleText, type Writer } from './writer.ts';

export type Person = { id: string; name: string; role: string; beds?: string[] };
export type Options = { rules: Rules; clock: Clock; writer: Writer; messenger: Messenger; journal: string; staff: Person[]; baseUrl: string; newId?: () => string; sync?: boolean };

const SEND_TIMEOUT = 5_000, RETRY_FIRST = 5_000, RETRY_MAX = 60_000;
export const SHARE_MINUTES = 15;
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export class Service {
  readonly state = new State();
  readonly journal: Journal;
  readonly o: Options;
  #timers = new Map<string, () => void>();
  #busy = new Set<string>();
  #stopped = false;

  constructor(options: Options) {
    this.o = options;
    if (!options.staff.some((s) => s.role === 'charge' && !s.beds)) throw new Error('staff: someone must be in charge of every bed');
    this.journal = new Journal(options.journal, options.sync);
    for (const e of this.journal.read()) this.state.apply(e);
    // Whatever was half done when the process died continues from here.
    for (const a of this.state.alerts.values()) if (a.ackAt === null) this.#carryOn(a);
  }

  stop(): void { this.#stopped = true; for (const cancel of this.#timers.values()) cancel(); this.#timers.clear(); this.journal.close(); }

  /** Handles one HL7 message and returns the answer for the monitor. AA only when it is safely on disk. */
  receive(text: string): string {
    const now = this.o.clock.now(), sha = sha256(text);
    let msg;
    try { msg = parseVitals(text); } catch (e) {
      this.#log({ t: 'unreadable', now, reason: (e as Error).message });
      return reply('', 'AE');
    }
    if (this.state.seen.has(sha)) { // byte for byte the same, time included: the monitor is repeating itself
      return reply(msg.id, this.#log({ t: 'duplicate', now, sha, bed: msg.bed }) ? 'AA' : 'AE');
    }
    const verdict = decide(this.o.rules, (p) => this.state.history(msg.bed, p), [...this.state.alerts.values()].filter((a) => a.bed === msg.bed), msg, now, this.o.newId ?? randomUUID);
    const saved = this.#log({ t: 'message', now, sha, id: msg.id, bed: msg.bed, ...verdict });
    for (const a of verdict.alerts) this.#carryOn(this.state.alerts.get(a.id)!); // even if the disk failed: ringing comes first
    return reply(msg.id, saved ? 'AA' : 'AE');
  }

  /** The wall board of the ward. It needs neither the messenger nor the AI, so it shows an alert the moment it opens. */
  board(): { bed: string; level: Open['level']; since: number }[] {
    return [...this.state.alerts.values()].filter((a) => a.ackAt === null).map((a) => ({ bed: a.bed, level: a.level, since: a.openedAt }));
  }

  recipients(a: Open, step = a.step): Person[] {
    const chain = this.o.rules.levels[a.level].chain;
    const roles = chain[Math.min(step, chain.length - 1)]!;
    const people = this.o.staff.filter((s) => roles.includes(s.role) && (!s.beds || s.beds.includes(a.bed)));
    // A bed nobody was given must not ring in an empty room.
    return people.length ? people : this.o.staff.filter((s) => s.role === 'charge');
  }

  /** Whether this person may open this alert: their own beds, or no bed limit. External specialists never. */
  maySee(who: Person, a: Open): boolean { return who.role !== 'external' && (!who.beds || who.beds.includes(a.bed)); }

  acknowledge(id: string, who: Person): boolean {
    const a = this.state.alerts.get(id);
    if (!a || !this.maySee(who, a)) return false;
    if (a.ackAt === null) {
      this.#log({ t: 'ack', now: this.o.clock.now(), alert: id, by: who.id });
      this.#timers.get(id)?.(); this.#timers.delete(id);
    }
    return true;
  }

  // --- alerts -------------------------------------------------------------------------------------------------

  #carryOn(a: Open): void {
    if (a.level === 'critical') { this.#page(a); if (!a.text) void this.#write(a); } // the words catch up later, inside the link
    else if (a.text) this.#page(a);
    else void this.#write(a).then(() => this.#page(a));
    this.#watch(a);
  }

  /** Asks the writer, with a limit. Late, broken or making things up: the text of the rule is used. */
  async #write(a: Open): Promise<void> {
    const facts = this.#facts(a), stop = new AbortController();
    let by: 'ai' | 'rule' = 'ai', text, reason: string | undefined;
    try {
      const work = Promise.resolve().then(() => this.o.writer.write(facts, stop.signal));
      text = checkText(await within(this.o.clock, this.o.rules.ai_timeout_seconds * 1000, work), facts);
    } catch (e) { stop.abort(); by = 'rule'; text = ruleText(facts); reason = shortReason(e); }
    if (!this.#stopped) this.#log({ t: 'written', now: this.o.clock.now(), alert: a.id, by, text, ...(reason ? { reason } : {}) });
  }

  #facts(a: Open): Facts {
    const start = a.at - 10 * 60_000;
    const recent = (p: Open['p']) => this.state.history(a.bed, p).filter((x) => x.at >= start && x.at <= a.at && x.v !== null);
    const own = this.state.history(a.bed, a.p).filter((x) => x.at <= a.at);
    const limits = a.p === 'other' ? null : this.o.rules.limits[a.p].warn;
    const calm = own.findLastIndex((x) => (a.level === 'technical' ? x.v !== null : x.v !== null && limits !== null && x.v >= limits[0] && x.v <= limits[1]));
    const since = own[calm + 1]?.at ?? a.at;
    return {
      bed: a.bed, level: a.level, why: a.why, p: a.p, value: a.v, minutes: Math.round((a.at - since) / 60_000), from: recent(a.p)[0]?.v ?? null,
      others: (['hr', 'spo2', 'rr'] as const).filter((p) => p !== a.p).map((p) => ({ p, from: recent(p)[0]?.v ?? null, to: recent(p).at(-1)?.v ?? null })),
    };
  }

  /** Sends to everyone called so far who has not been reached yet. */
  #page(a: Open): void {
    const last = this.o.rules.levels[a.level].chain.length - 1, key = (step: number, who: Person) => `${a.id}:${step}:${who.id}`;
    for (let step = 0; step <= Math.min(a.step, last); step++) for (const who of this.recipients(a, step)) void this.#deliver(a, step, key(step, who), who.id, 0);
    // Past the end of the chain the last person is called again, but only if the earlier call did arrive.
    if (a.step > last) for (const who of this.recipients(a)) if (a.done.has(key(last, who))) void this.#deliver(a, a.step, key(a.step, who), who.id, 0);
  }

  async #deliver(a: Open, step: number, key: string, to: string, tries: number): Promise<void> {
    if (this.#stopped || a.done.has(key) || this.#busy.has(key)) return;
    // After a long outage, one reminder is useful and ten are noise.
    if (step < a.step && step >= this.o.rules.levels[a.level].chain.length) return;
    const now = () => this.o.clock.now();
    if (a.ackAt !== null) { this.#log({ t: 'not_needed', now: now(), key, alert: a.id, to }); return; }
    this.#busy.add(key);
    try {
      const message = { to, body: `Bed ${a.bed}`, link: `${this.o.baseUrl}/a/${a.id}`, urgent: a.level === 'critical' };
      await within(this.o.clock, SEND_TIMEOUT, this.o.messenger.send(key, message));
      if (!this.#stopped) this.#log({ t: 'sent', now: now(), key, alert: a.id, to });
    } catch (e) {
      if (this.#stopped) return;
      this.#log({ t: 'send_failed', now: now(), key, alert: a.id, to, reason: shortReason(e) });
      this.#timers.set(key, this.o.clock.after(Math.min(RETRY_FIRST * 2 ** tries, RETRY_MAX), () => { this.#timers.delete(key); void this.#deliver(a, step, key, to, tries + 1); }));
    } finally { this.#busy.delete(key); }
  }

  /** Nobody answered: call the next person. The time counts from the step itself, not from a delivery that may never happen. */
  #watch(a: Open): void {
    if (this.#stopped) return;
    const wait = a.steppedAt + this.o.rules.levels[a.level].ack_seconds * 1000 - this.o.clock.now();
    this.#timers.set(a.id, this.o.clock.after(wait, () => {
      if (a.ackAt !== null || this.#stopped) return;
      this.#log({ t: 'escalated', now: this.o.clock.now(), alert: a.id, step: a.step + 1 }); // past the end of the chain, the last one is called again
      if (a.text || a.level === 'critical') this.#page(a);
      this.#watch(a);
    }));
  }

  // --- outside specialist -------------------------------------------------------------------------------------

  /** A doctor asks an outside specialist to look at ONE image. The token is sent once and only its hash is kept. */
  async share(id: string, by: Person, toId: string, image: string): Promise<string | null> {
    const a = this.state.alerts.get(id), to = this.o.staff.find((s) => s.id === toId && s.role === 'external');
    if (!a || !to || by.role !== 'doctor' || !this.maySee(by, a)) return null;
    const token = randomBytes(24).toString('base64url'), link = randomUUID(), now = this.o.clock.now();
    this.#log({ t: 'shared', now, link, hash: sha256(token), alert: id, by: by.id, to: toId, image, until: now + SHARE_MINUTES * 60_000 });
    const url = `${this.o.baseUrl}/x/${token}`;
    await within(this.o.clock, SEND_TIMEOUT, this.o.messenger.send(`share:${link}`, { to: toId, body: 'Image to review', link: url, urgent: false }));
    return url;
  }

  /** Opens a shared image: right link, right person, in time. Every try is written down, also the refused ones. */
  openShare(token: string, who: Person): Share | 'expired' | 'wrong_person' | 'unknown' {
    const share = this.state.shares.get(sha256(token)), now = this.o.clock.now();
    const result = !share ? 'unknown' : share.to !== who.id ? 'wrong_person' : now >= share.until ? 'expired' : 'shown';
    const saved = this.#log({ t: 'link', now, link: share?.link ?? null, by: who.id, result });
    return result === 'shown' && saved ? share! : result === 'shown' ? 'unknown' : result; // no record, no image
  }

  viewed(id: string, by: Person, allowed: boolean): void { this.#log({ t: 'viewed', now: this.o.clock.now(), alert: id, by: by.id, allowed }); }

  #log(e: Entry): boolean { this.state.apply(e); return this.journal.append(e); }
}

/** Error text from outside may carry anything; the log keeps a short code only. */
function shortReason(e: unknown): string {
  const err = e as { message?: string; name?: string; status?: number };
  if (typeof err?.status === 'number') return `http_${err.status}`;
  return /^[a-z_]{1,40}$/.test(err?.message ?? '') ? err.message! : (err?.name ?? 'error').slice(0, 40);
}
