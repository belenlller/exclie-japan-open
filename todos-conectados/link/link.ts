// The link: a small program that runs INSIDE each company, next to its system. There is no server in the middle.
//
//   system/out/  ──▶ read with company.json ──▶ journal ──▶ straight to each partner, one by one, until it answers
//   system/in/   ◀── written with company.json ◀── journal ◀── what partners send
//
//   node link/link.ts <folder> <port>       the folder holds company.json, partners.json and system/
import { createHmac, timingSafeEqual } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, statSync, writeSync } from 'node:fs';
import { type IncomingMessage, type Server, type ServerResponse, createServer } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Company, open, problems, read, write } from './company.ts';
import { type Envelope, SetAside, understand } from './contract.ts';
import { FORMATS } from './documents.ts';
import { type Fact, Journal, hashOf, keyOf, readJournal } from './journal.ts';

/** An agreement with another company: where it is, the key only the two know, and what WE decided to send it. */
export type Partner = { url: string; key: string; send: string[] };
export const sign = (key: string, body: string) => createHmac('sha256', key).update(body).digest('hex');

const HOST = '127.0.0.1', MAX_BODY = 64 * 1024;
type Queue = { next: number; done: Set<string>; busy: boolean; failures: number; notBefore: number };
export type Options = { look?: number; retry?: [first: number, longest: number]; patience?: number; say?: (text: string) => void };

export class Link {
  readonly company: Company;
  private folder: string;
  private options: Required<Options>;
  private journal!: Journal;
  private partners: Record<string, Partner> = {};
  private partnersRead = 0;
  private made: { hash: string; message: Envelope }[] = [];
  private known = new Map<string, string>();                 // key → hash, ours and theirs
  private apart = new Set<string>();
  private queues = new Map<string, Queue>();
  private server?: Server;
  private timer?: NodeJS.Timeout;

  constructor(folder: string, options: Options = {}) {
    this.folder = folder;
    this.options = { look: 100, retry: [200, 5000], patience: 3000, say: () => {}, ...options };
    this.company = JSON.parse(readFileSync(join(folder, 'company.json'), 'utf8')) as Company;
    const wrong = problems(this.company);
    if (wrong.length) throw new Error(`company.json: ${wrong.join('; ')}`);
  }

  /** The port is taken first: a second link on the same folder stops here, before touching anything. */
  async start(port: number): Promise<number> {
    this.server = createServer((req, res) => void this.answer(req, res));
    await new Promise<void>((ok, no) => this.server!.once('error', no).listen(port, HOST, ok));
    for (const sub of ['in/done', 'out/done', 'out/unreadable']) mkdirSync(join(this.folder, 'system', sub), { recursive: true });
    const file = join(this.folder, 'journal.jsonl');
    for (const fact of readJournal(file)) this.remember(fact);
    this.journal = new Journal(file);
    this.timer = setInterval(() => { try { this.look(); } catch (e) { this.options.say((e as Error).message); } }, this.options.look);
    return (this.server.address() as { port: number }).port;
  }

  async stop() {
    clearInterval(this.timer);
    this.timer = undefined;
    this.server?.closeAllConnections();
    await new Promise((ok) => this.server?.close(ok));
    while ([...this.queues.values()].some((q) => q.busy)) await new Promise((ok) => setTimeout(ok, 5));
    this.journal.close();
  }

  /** For the tests: a place where a cut could fall. */
  protected point(_name: 'made' | 'written' | 'received' | 'answered' | 'heard') {}

  private note(fact: Fact) { this.journal.add(fact); this.remember(fact); }
  private remember(f: Fact) {
    if (f.t === 'made') { this.made.push(f); this.known.set(keyOf(f.message), f.hash); }
    else if (f.t === 'received') this.known.set(keyOf(f.message), f.hash);
    else if (f.t === 'set_aside') this.apart.add(f.from + f.hash);
    else if (f.t === 'delivered') this.queue(f.to).done.add(f.hash);
    // 'refused' is not remembered on purpose: when the link starts again, it is offered once more. Perhaps they changed.
  }
  private setAside(from: string, raw: string, reason: string) {
    const hash = hashOf(raw);
    if (!this.apart.has(from + hash)) this.note({ t: 'set_aside', from, hash, reason, raw });
  }

  private look() {
    this.agreements();
    for (const f of readdirSync(join(this.folder, 'system/out')).filter((n) => n.endsWith(`.${FORMATS[this.company.format]!.extension}`)).sort()) this.leave(f);
    for (const name of Object.keys(this.partners)) if (!this.queue(name).busy && Date.now() >= this.queue(name).notBefore) void this.deliver(name);
  }

  /** partners.json is read again when it changes, so a new company joins without stopping anybody. */
  private agreements() {
    const file = join(this.folder, 'partners.json'), changed = statSync(file).mtimeMs;
    if (changed === this.partnersRead) return;
    try { this.partners = JSON.parse(readFileSync(file, 'utf8')); } catch { return; }   // half written: next time
    this.partnersRead = changed;
    for (const q of this.queues.values()) q.next = 0;                                   // perhaps we send more kinds now
  }

  // ---------------------------------------------------------------- from our system to the others

  private leave(name: string) {
    const from = join(this.folder, 'system/out', name), bytes = readFileSync(from);
    let to = 'done';
    try {
      for (const doc of open(this.company, bytes)) {
        let message: Envelope;
        try { message = read(this.company, doc); } catch (e) { this.setAside(this.company.company, doc.text(), reasonOf(e)); continue; }
        const hash = hashOf(JSON.stringify(message)), known = this.known.get(keyOf(message));
        if (known === undefined) this.note({ t: 'made', hash, message });
        else if (known !== hash) this.setAside(this.company.company, doc.text(), 'number_used_before_with_other_content');
        this.point('made');
      }
    } catch (e) {
      if (!(e instanceof SetAside)) throw e;                 // the disk, not the file
      this.setAside(this.company.company, bytes.toString('base64'), e.message);
      to = 'unreadable';
    }
    renameSync(from, join(this.folder, 'system/out', to, name));
  }

  private queue(partner: string): Queue {
    if (!this.queues.has(partner)) this.queues.set(partner, { next: 0, done: new Set(), busy: false, failures: 0, notBefore: 0 });
    return this.queues.get(partner)!;
  }

  /** Each partner has its own queue, in order. One that does not answer only delays itself. */
  private async deliver(name: string) {
    const q = this.queue(name);
    q.busy = true;
    try {
      for (; this.timer && q.next < this.made.length; q.next++) {
        const { hash, message } = this.made[q.next]!, partner = this.partners[name];
        if (!partner) return;
        if (q.done.has(hash) || !partner.send.includes(message.kind)) continue;
        const body = JSON.stringify(message);
        const res = await fetch(`${partner.url}/messages`, { method: 'POST', body, redirect: 'error', signal: AbortSignal.timeout(this.options.patience),
          headers: { 'content-type': 'application/json', 'x-from': this.company.company, 'x-signature': sign(partner.key, body) } });
        const answer = await res.json() as { reason?: string };
        if (!this.timer) return;
        this.point('heard');
        if (res.status === 200) this.note({ t: 'delivered', to: name, hash });
        else if (res.status === 422) { q.done.add(hash); this.note({ t: 'refused', to: name, hash, reason: String(answer.reason).slice(0, 200) }); }
        else throw new Error(`HTTP ${res.status}`);           // not there, not agreed yet, disk full: the message stays ours
        q.failures = 0;
      }
    } catch {
      const [first, longest] = this.options.retry;
      q.notBefore = Date.now() + Math.min(longest, first * 2 ** Math.min(q.failures++, 10));
    } finally { q.busy = false; }
  }

  // ---------------------------------------------------------------- from the others to our system

  private async answer(req: IncomingMessage, res: ServerResponse) {
    const say = (status: number, body: object) => { this.point('answered'); res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body)); };
    try {
      if (req.method !== 'POST' || req.url !== '/messages') return say(404, {});
      const parts: Buffer[] = [];
      let size = 0;
      for await (const part of req) { size += part.length; if (size > MAX_BODY) { say(413, {}); req.destroy(); return; } parts.push(part); }
      const body = Buffer.concat(parts).toString('utf8'), from = String(req.headers['x-from']);
      const partner = Object.hasOwn(this.partners, from) ? this.partners[from] : undefined;
      const theirs = Buffer.from(String(req.headers['x-signature'])), good = Buffer.from(sign(partner?.key ?? '', body));
      if (!partner || theirs.length !== good.length || !timingSafeEqual(theirs, good)) return say(401, {});
      try { say(200, { status: this.receive(from, body) }); } catch (e) {
        if (!(e instanceof SetAside)) throw e;
        this.setAside(from, body, e.message);
        say(422, { reason: e.message });
      }
    } catch { if (!res.headersSent) say(500, {}); }           // our fault, not the message's: they will send it again
  }

  private receive(from: string, body: string): 'stored' | 'duplicate' {
    let message: Envelope, ignored: string[], bytes: Buffer;
    try {
      ({ envelope: message, ignored } = understand(JSON.parse(body), this.company.contract));
      if (message.from !== from) throw new SetAside('signed_by_another_company');
      if (!this.company.receives.includes(message.kind)) throw new SetAside(`this_company_does_not_receive: ${message.kind}`);
      const known = this.known.get(keyOf(message));
      if (known === hashOf(body)) { this.options.say(`already here: ${message.id}`); return 'duplicate'; }
      if (known !== undefined) throw new SetAside('number_used_before_with_other_content');
      bytes = write(this.company, { ...message, id: `${from}-${message.id}` });
    } catch (e) { throw e instanceof SetAside ? e : new SetAside(reasonOf(e)); }

    // First the file, then the journal, then the answer. A cut between any two is repaired by the next attempt, because the name of
    // the file depends only on the message, and the system moves what it has read to in/done/ instead of deleting it.
    const hash = hashOf(body), name = `${message.kind}-${hashOf(keyOf(message))}.${FORMATS[this.company.format]!.extension}`, box = join(this.folder, 'system/in');
    if (!existsSync(join(box, name)) && !existsSync(join(box, 'done', name))) {
      const fd = openSync(join(box, `${name}.part`), 'w', 0o600);
      writeSync(fd, bytes); fsyncSync(fd); closeSync(fd);
      renameSync(join(box, `${name}.part`), join(box, name));
    }
    this.point('written');
    this.note({ t: 'received', hash, message, ignored });
    this.point('received');
    return 'stored';
  }
}

const reasonOf = (e: unknown) => (e instanceof SetAside ? e.message : `unexpected: ${(e as Error).message}`.slice(0, 200));

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [folder, port] = process.argv.slice(2);
  if (!folder || !port) { console.error('usage: node link/link.ts <folder> <port>'); process.exit(2); }
  const link = new Link(folder, { ...JSON.parse(process.env.LINK_OPTIONS ?? '{}') as Options, say: console.log });
  await link.start(Number(port));
  console.log(`${link.company.company} is on, port ${port}`);
}
