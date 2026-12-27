// Several companies on this computer: one real process each, that can be killed, frozen and started again.
import { type ChildProcess, spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Company, open, read, write } from '../link/company.ts';
import { type Envelope, understand } from '../link/contract.ts';
import { hashOf, readJournal } from '../link/journal.ts';
import { type Partner, sign } from '../link/link.ts';
import { AGREEMENTS, NATIVE, NEW } from './day.ts';

const ROOT = join(import.meta.dirname, '..');
export const sleep = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms));
const OPTIONS = JSON.stringify({ look: 40, retry: [60, 300], patience: 800 });

export class World {
  readonly folder: string;
  readonly port: number;
  readonly here: string[] = [];
  readonly companies: Record<string, Company> = {};
  repeatsRecognised = 0;
  private processes = new Map<string, ChildProcess>();
  private written: { company: string; text: string }[] = [];
  private files = 0;
  private reader: NodeJS.Timeout;

  constructor(folder: string, port: number) {
    this.folder = folder; this.port = port;
    rmSync(folder, { recursive: true, force: true });
    // Each company's OWN system: it reads what the link leaves in system/in/, notes it in its ledger and moves it to done/.
    this.reader = setInterval(() => { for (const c of this.here) this.readAtHome(c); }, 30);
  }
  at(c: string, ...rest: string[]) { return join(this.folder, c, ...rest); }

  /** A company arrives with its one file. Those who agreed with it add a line of their own; nobody stops. */
  join(c: string) {
    for (const sub of ['in/done', 'out']) mkdirSync(this.at(c, 'system', sub), { recursive: true });
    copyFileSync(join(ROOT, c === NEW ? 'examples' : 'companies', `${c}.json`), this.at(c, 'company.json'));
    this.companies[c] = JSON.parse(readFileSync(this.at(c, 'company.json'), 'utf8'));
    this.here.push(c);
    for (const one of this.here) {
      const partners = Object.fromEntries(this.here.filter((o) => AGREEMENTS[one]![o] || AGREEMENTS[o]![one])
        .map((o): [string, Partner] => [o, { url: `http://127.0.0.1:${this.portOf(o)}`, key: this.key(one, o), send: AGREEMENTS[one]![o] ?? [] }]));
      writeFileSync(this.at(one, 'partners.json.part'), JSON.stringify(partners, null, 2));
      renameSync(this.at(one, 'partners.json.part'), this.at(one, 'partners.json'));
    }
  }
  private portOf(c: string) { return this.port + 'abcde'.indexOf(c.at(-1)!); }
  private key(a: string, b: string) { return hashOf(`${this.folder} ${[a, b].sort().join(' ')}`); }      // invented; a real one is random and shared in person

  async on(c: string) {
    const p = spawn(process.execPath, ['--experimental-strip-types', '--no-warnings', join(ROOT, 'link/link.ts'), this.at(c), String(this.portOf(c))], { env: { ...process.env, LINK_OPTIONS: OPTIONS }, stdio: ['ignore', 'pipe', 'inherit'] });
    this.processes.set(c, p);
    await new Promise<void>((ok, no) => {
      p.stdout!.on('data', (d: Buffer) => { this.repeatsRecognised += String(d).split('already here').length - 1; if (String(d).includes(' is on')) ok(); });
      p.once('exit', () => no(new Error(`${c} did not start`)));
    });
  }
  /** kill -9: no goodbye, whatever it was doing. */
  async off(c: string) {
    const p = this.processes.get(c);
    if (!p) return;
    this.processes.delete(c);
    await new Promise((ok) => { p.once('exit', ok); p.kill('SIGKILL'); });
  }
  freeze(c: string) { this.processes.get(c)!.kill('SIGSTOP'); }
  thaw(c: string) { this.processes.get(c)!.kill('SIGCONT'); }
  isOn(c: string) { return this.processes.has(c); }
  async end() { clearInterval(this.reader); for (const c of this.here) { if (this.isOn(c)) this.thaw(c); await this.off(c); } }

  /** The company's own system writes some messages, in its format. It does so whether its link is on or not. */
  writes(c: string, numbers: number[]) {
    if (!numbers.length) return;
    const native = NATIVE[c]!, texts = numbers.map(native.one), name = `${String(++this.files).padStart(4, '0')}.${native.extension}`;
    this.written.push(...texts.map((text) => ({ company: c, text })));
    writeFileSync(this.at(c, 'system', `${name}.part`), native.file(texts));
    renameSync(this.at(c, 'system', `${name}.part`), this.at(c, 'system/out', name));
  }
  private readAtHome(c: string) {
    const box = this.at(c, 'system/in');
    for (const f of readdirSync(box).filter((n) => /\.(hl7|csv|json)$/.test(n)).sort()) {
      appendFileSync(this.at(c, 'system/ledger.txt'), `${hashOf(readFileSync(join(box, f)))}\n`);
      renameSync(join(box, f), join(box, 'done', f));
    }
  }
  ledger(c: string) { const f = this.at(c, 'system/ledger.txt'); return existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean) : []; }

  /** What each system should have read by the end, worked out from the day itself and not from the links. */
  expected(c: string): string[] {
    const valid = this.written.flatMap(({ company, text }) => {
      if (!AGREEMENTS[company]![c]) return [];
      try { return [read(this.companies[company]!, open(this.companies[company]!, NATIVE[company]!.file([text]))[0]!)]; } catch { return []; }
    });
    const mine = this.companies[c]!;
    return valid.map((m) => understand(m, mine.contract).envelope).map((m) => hashOf(write(mine, { ...m, id: `${m.from}-${m.id}` })));
  }
  /** Against the ledgers: how many deliveries were due, and how many are missing, repeated or different. */
  score() {
    const total = { expected: 0, lost: 0, repeated: 0, strange: 0 };
    for (const c of this.here) {
      const due = this.expected(c), got = this.ledger(c), count = (list: string[], x: string) => list.filter((y) => y === x).length;
      total.expected += due.length;
      total.lost += due.filter((x) => !got.includes(x)).length;
      total.repeated += [...new Set(got)].reduce((n, x) => n + Math.max(0, count(got, x) - 1), 0);
      total.strange += got.filter((x) => !due.includes(x)).length;
    }
    return total;
  }

  /** Read from the journals on disk, without asking the links. */
  links() {
    return this.here.flatMap((from) => {
      const facts = readJournal(this.at(from, 'journal.jsonl')), made = facts.filter((f) => f.t === 'made');
      return this.here.filter((to) => AGREEMENTS[from]![to]).map((to) => {
        const due = made.filter((f) => AGREEMENTS[from]![to]!.includes(f.message.kind));
        const settled = new Set(facts.flatMap((f) => ((f.t === 'delivered' || f.t === 'refused') && f.to === to ? [f.hash] : [])));
        const delivered = new Set(facts.flatMap((f) => (f.t === 'delivered' && f.to === to ? [f.hash] : [])));
        return { from, to, delivered: delivered.size, waiting: due.filter((f) => !settled.has(f.hash)).length };
      });
    });
  }
  unread(c: string) { return readdirSync(this.at(c, 'system/out')).filter((f) => f.endsWith(NATIVE[c]!.extension)).length; }
  aside(c: string) { return readJournal(this.at(c, 'journal.jsonl')).flatMap((f) => (f.t === 'set_aside' ? [{ from: f.from, reason: f.reason, raw: f.raw }] : [])); }

  /** Until everybody who is awake has nothing left to do. */
  async settled(asleep: string[] = []) {
    const awake = this.here.filter((c) => this.isOn(c) && !asleep.includes(c));
    for (const end = Date.now() + 60_000; Date.now() < end; await sleep(40)) {
      const quiet = awake.every((c) => this.unread(c) === 0) && this.links().every((l) => !awake.includes(l.from) || !awake.includes(l.to) || l.waiting === 0)
        && this.here.every((c) => !readdirSync(this.at(c, 'system/in')).some((f) => f !== 'done'));
      if (quiet) return;
    }
    throw new Error(`not settled: ${JSON.stringify(this.links())}`);
  }
  /** Sends any message signed as `from`: for what our own link would never write. */
  async post(from: string, to: string, message: Partial<Envelope>) {
    const body = JSON.stringify(message);
    const res = await fetch(`http://127.0.0.1:${this.portOf(to)}/messages`, { method: 'POST', body, headers: { 'x-from': from, 'x-signature': sign(this.key(from, to), body) } });
    return { status: res.status, ...(await res.json() as { status?: string; reason?: string }) };
  }
}
