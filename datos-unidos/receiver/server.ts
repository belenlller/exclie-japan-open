// Receiver: HL7 v2 over MLLP, files dropped in inbox/<system>/, and a live feed (server-sent events) of what arrives.
//   node receiver/server.ts <run folder> <mappings folder> <mllp port> <http port>
import { createServer as createHttp, type ServerResponse } from 'node:http';
import { createServer as createTcp } from 'node:net';
import { mkdirSync, readFileSync, readdirSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseCsv } from './csv.ts';
import { acknowledge, parse, read } from './hl7.ts';
import { type Entry, Journal } from './journal.ts';
import { type Mapping, csvReader, decode, hl7Reader, loadMappings, messageId, translate } from './mapping.ts';

const HOST = '127.0.0.1';
const MAX_MESSAGE = 1024 * 1024;
const START = 0x0b, END = 0x1c;

export class Receiver {
  private listeners = new Set<ServerResponse>();
  private mappings: Mapping[];
  readonly journal: Journal;
  constructor(mappings: Mapping[], journal: Journal) { this.mappings = mappings; this.journal = journal; }

  /** One HL7 message in, one acknowledgement out. */
  hl7(bytes: Uint8Array): string {
    let id = '';
    try {
      // The header is plain ASCII in every charset used here, so the sender can be known before decoding the rest.
      const header = parse(Buffer.from(bytes).toString('latin1').split(/[\r\n]/)[0]!);
      id = read(header, 'MSH-10');
      const mapping = this.mappings.find((m) => m.format === 'hl7v2' && m.sender === read(header, 'MSH-3'));
      if (!mapping) return acknowledge(id, 'AR', 'unknown_sender');
      const text = decode(mapping, bytes), msg = parse(text), get = hl7Reader(msg);
      const entry = this.keep(mapping, messageId(mapping, get), text, () => translate(mapping, get, msg));
      return acknowledge(id, entry.status === 'set_aside' ? 'AE' : 'AA', entry.reason ?? entry.status);
    } catch (e) { return acknowledge(id, 'AR', (e as Error).message === 'not_hl7' ? 'not_hl7' : 'unreadable_message'); }
  }

  /** A CSV file: every row is a message. One bad row does not stop the others. */
  csv(mapping: Mapping, bytes: Uint8Array): Entry[] {
    return parseCsv(decode(mapping, bytes)).map((row) => {
      const get = csvReader(row);
      return this.keep(mapping, messageId(mapping, get), JSON.stringify(row), () => translate(mapping, get));
    });
  }

  private keep(mapping: Mapping, id: string, raw: string, make: () => ReturnType<typeof translate>): Entry {
    const entry = this.journal.add(mapping.system, mapping.role, id, raw, make);
    // The feed says what happened, never to whom.
    const event = { system: entry.system, status: entry.status, reason: entry.reason ?? null,
      resources: (entry.resources ?? []).map((r) => r.resourceType), counts: this.journal.counts };
    for (const l of this.listeners) l.write(`data: ${JSON.stringify(event)}\n\n`);
    return entry;
  }

  /** Files are moved out of the inbox once read; what could not be read at all goes to rejected/. */
  scan(inbox: string) {
    for (const m of this.mappings) {
      const folder = join(inbox, m.system);
      for (const sub of ['', 'done', 'rejected']) mkdirSync(join(folder, sub), { recursive: true });
      for (const f of readdirSync(folder).filter((f) => /\.(csv|hl7)$/.test(f)).sort()) {
        let to = 'done';
        try {
          const bytes = readFileSync(join(folder, f));
          if (m.format === 'csv') this.csv(m, bytes);
          else for (const one of splitMessages(bytes)) this.hl7(one);
        } catch { to = 'rejected'; }
        renameSync(join(folder, f), join(folder, to, f));
      }
    }
  }

  mllp() {
    return createTcp((socket) => {
      let buffer = Buffer.alloc(0);
      socket.setTimeout(30_000, () => socket.destroy());
      socket.on('error', () => socket.destroy());
      socket.on('data', (part: Buffer) => {
        buffer = Buffer.concat([buffer, part]);
        for (let end; (end = buffer.indexOf(Buffer.from([END, 0x0d]))) >= 0; buffer = buffer.subarray(end + 2)) {
          const start = buffer.indexOf(START);
          if (start < 0 || start > end) continue;
          const answer = Buffer.from(this.hl7(buffer.subarray(start + 1, end)));
          socket.write(Buffer.concat([Buffer.from([START]), answer, Buffer.from([END, 0x0d])]));
        }
        if (buffer.length > MAX_MESSAGE) socket.destroy();
      });
    });
  }

  /** Read only. `Host` is checked so that a web page elsewhere cannot reach it through a DNS trick. */
  http(port: number, page: string) {
    return createHttp((req, res) => {
      if (![`${HOST}:${port}`, `localhost:${port}`].includes(req.headers.host ?? '')) { res.writeHead(421).end(); return; }
      if (req.method !== 'GET') { res.writeHead(405).end(); return; }
      if (req.url === '/counts') { res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(this.journal.counts)); return; }
      if (req.url !== '/events') { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': page });
      res.write(`data: ${JSON.stringify({ counts: this.journal.counts })}\n\n`);
      this.listeners.add(res);
      req.on('close', () => this.listeners.delete(res));
    });
  }
}

/** A .hl7 file may hold several messages, each starting with MSH at the beginning of a line. */
export function splitMessages(bytes: Buffer): Buffer[] {
  return bytes.toString('latin1').split(/(?:^|(?<=[\r\n]))(?=MSH)/).filter((s) => s.trim()).map((s) => Buffer.from(s, 'latin1'));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [run, folder, mllpPort, httpPort, page = ''] = process.argv.slice(2);
  const receiver = new Receiver(loadMappings(folder!), new Journal(join(run!, 'journal.jsonl')));
  receiver.mllp().listen(Number(mllpPort), HOST);
  receiver.http(Number(httpPort), page).listen(Number(httpPort), HOST);
  setInterval(() => receiver.scan(join(run!, 'inbox')), 200);
  process.on('SIGTERM', () => process.exit(0));
}
