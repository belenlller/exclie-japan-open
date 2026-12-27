// Removes each protection, one at a time and in a copy, and demands that a test notices. A test that still passes proves nothing.
//   node tests/protections.ts
import { spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..');
// what is removed · file · text · replacement · the test that must notice
const PROTECTIONS: [string, string, string, string, string][] = [
  ['another contract is not guessed', 'link/contract.ts', 'if (Number(version[1]) !== major)', 'if (false)', 'versions:'],
  ['a field nobody declared is an error', 'link/contract.ts', 'if (Number(version[2]) <= minor) throw', 'if (false) throw', 'versions:'],
  ['what is ignored is named', 'link/contract.ts', 'ignored.push(name.slice(0, 40));', ';', 'versions:'],
  ['every value is checked on arrival', 'link/contract.ts', 'else if (!good(fields[name]!, value)) throw', 'else if (false) throw', 'every wrong value'],
  ['what is mandatory', 'link/contract.ts', 'if (field.required && !(name in data)) throw', 'if (false) throw', 'every wrong value'],
  ['a date that does not exist', 'link/formats.ts', 'if (Number.isNaN(real.getTime()) || real.toISOString().slice(0, 19) !== iso) throw', 'if (false) throw', 'dates in the way'],
  ['the last day of an era', 'link/formats.ts', 'if (iso < first || iso > last) throw', 'if (false) throw', 'dates in the way'],
  ['a character the charset lacks', 'link/formats.ts', "t.get(c) ?? (() => { throw new SetAside(`character_not_in_${charset}: ${c}`); })()", 't.get(c) ?? [63]', 'Shift_JIS'],
  ['signs with two numbers', 'link/formats.ts', "text.replace(/\\u301c/g, '\\uff5e')", 'text', 'Shift_JIS'],
  ['quotes inside CSV', 'link/documents.ts', "`\"${c.replaceAll('\"', '\"\"')}\"`", '`"${c}"`', 'awkward values'],
  ['separators inside HL7', 'link/documents.ts', "text.replace(/[|^~&\\\\]/g, (c) => `\\\\${Object.keys(ESCAPES).find((k) => ESCAPES[k] === c)}\\\\`)", 'text', 'awkward values'],
  ['what is written is read back', 'link/company.ts', 'if (!same(back.data[name], kept[name])) throw', 'if (false) throw', 'awkward values'],
  ['a code for everything others may send', 'link/company.ts', 'if (!written.includes(v)) out.push', 'if (false) out.push', 'the check passes'],
  ['the check looks for what was never found', 'link/check.ts', "never.length ? `never found", "false ? `never found", 'the check passes'],
  ['one bad message does not stop the file', 'link/link.ts', "this.setAside(this.company.company, doc.text(), reasonOf(e)); continue; }", 'throw e; }', 'an invalid message'],
  ['the signature', 'link/link.ts', 'if (!partner || theirs.length !== good.length || !timingSafeEqual(theirs, good))', 'if (!partner)', 'who may speak'],
  ['only partners', 'link/link.ts', 'if (!partner || theirs', 'if (theirs', 'who may speak'],
  ['each one speaks in its own name', 'link/link.ts', 'if (message.from !== from) throw', 'if (false) throw', 'who may speak'],
  ['only what was agreed comes in', 'link/link.ts', 'if (!this.company.receives.includes(message.kind)) throw', 'if (false) throw', 'who may speak'],
  ['the name of the file', 'link/link.ts', '${message.kind}-${hashOf(keyOf(message))}', '${message.id}', 'never becomes a path'],
  ['a repeated message', 'link/link.ts', 'if (known === hashOf(body)) {', 'if (false) {', 'the same message twice'],
  ['a number used for something else', 'link/link.ts', "if (known !== undefined) throw new SetAside('number", "if (false) throw new SetAside('number", 'the same message twice'],
  ['half a line after a power cut', 'link/journal.ts', 'if (whole < bytes.length) truncateSync(file, whole);', '', 'the same message twice'],
  ['a call that is never answered', 'link/link.ts', 'signal: AbortSignal.timeout(this.options.patience),', '', 'one partner off'],
  ['each partner has its own queue', 'link/link.ts', 'if (!this.queue(name).busy && Date.now()', 'if (![...this.queues.values()].some((q) => q.busy) && Date.now()', 'one partner off'],
  ['agreements are read again', 'link/link.ts', 'if (changed === this.partnersRead) return;', 'if (this.partnersRead) return;', 'a new company'],
  ['only what we decided goes out', 'link/link.ts', '!partner.send.includes(message.kind)', 'false', 'a new company'],
  ['a refusal is not repeated for ever', 'link/link.ts', "q.done.add(hash); this.note({ t: 'refused'", "q.next--; this.note({ t: 'refused'", 'what was refused'],
  ['a refusal is offered again after a restart', 'link/link.ts', "else if (f.t === 'delivered') this.queue", "else if (f.t === 'delivered' || f.t === 'refused') this.queue", 'what was refused'],
  ['only a yes is a yes', 'link/link.ts', 'if (res.status === 200) this.note', 'if (res.status !== 422) this.note', 'a full disk'],
  ['the port first', 'link/link.ts', "this.server!.once('error', no).listen(port, HOST, ok)", "{ this.server!.once('error', () => ok()).listen(port, HOST, ok); }", 'two links'],
  ['cut before the journal: the file is not written again', 'link/link.ts', "if (!existsSync(join(box, name)) && !existsSync(join(box, 'done', name))) {", '{', '"written"'],
  ['cut after the journal: it is remembered', 'link/link.ts', "else if (f.t === 'received') this.known.set(keyOf(f.message), f.hash);", '', '"answered"'],
  ['cut after "made": the file is read again and not doubled', 'link/link.ts', "if (known === undefined) this.note({ t: 'made', hash, message });", "if (true) this.note({ t: 'made', hash, message });", '"made"'],
  ['delivered is noted after the answer, not before', 'link/link.ts', "const res = await fetch(", "this.note({ t: 'delivered', to: name, hash }); const res = await fetch(", 'a full disk'],
];

const run = (folder: string, name: string, port: number) => new Promise<number | null>((ok) => spawn(process.execPath,
  ['--experimental-strip-types', '--no-warnings', '--test', '--test-force-exit', '--test-timeout=40000', `--test-name-pattern=${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'tests/link.test.ts'],
  { cwd: folder, stdio: 'ignore', env: { ...process.env, TEST_PORT: String(port) } }).once('exit', ok));

const temp = mkdtempSync(join(tmpdir(), 'protections-'));
let survivors = 0, next = 0;
try {
  await Promise.all([0, 1, 2, 3].map(async (lane) => {
    const copy = join(temp, String(lane));
    for (const part of ['contract', 'link', 'companies', 'examples', 'tests', 'package.json']) cpSync(join(ROOT, part), join(copy, part), { recursive: true });
    while (next < PROTECTIONS.length) {
      const [what, file, old, without, name] = PROTECTIONS[next++]!, path = join(copy, file), original = readFileSync(path, 'utf8');
      if (original.split(old).length !== 2) throw new Error(`${file}: expected exactly one «${old}»`);
      if (await run(copy, name, 31870 + lane * 2) !== 0) throw new Error(`«${name}» fails before removing anything`);
      writeFileSync(path, original.replace(old, () => without));
      const noticed = await run(copy, name, 31870 + lane * 2) !== 0;
      writeFileSync(path, original);
      if (!noticed) survivors++;
      console.log(`${noticed ? 'ok  ' : 'FAIL'} without: ${what}`);
    }
  }));
} finally { rmSync(temp, { recursive: true, force: true }); }
console.log(`\n${PROTECTIONS.length - survivors} of ${PROTECTIONS.length} protections are watched by a test`);
process.exit(survivors ? 1 : 0);
