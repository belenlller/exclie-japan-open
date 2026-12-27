// The two doors, both on 127.0.0.1 only: MLLP for the monitors and HTTP for the people.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { Deframer, frame } from './hl7.ts';
import type { Person, Service } from './service.ts';

const HOST = '127.0.0.1';

export function monitorServer(service: () => Service): net.Server {
  return net.createServer((socket) => {
    const cut = new Deframer();
    socket.setNoDelay(true);
    socket.on('error', () => socket.destroy());
    socket.on('data', (chunk: Buffer) => {
      try { for (const text of cut.push(chunk)) socket.write(frame(service().receive(text))); } catch { socket.destroy(); }
    });
  });
}

export async function listen(server: net.Server, port: number): Promise<number> {
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, HOST, ok); });
  return (server.address() as AddressInfo).port;
}

const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const page = (title: string, body: string) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:18px/1.6 system-ui,"Hiragino Sans",sans-serif;max-width:560px;margin:0 auto;padding:24px}button,input{font:inherit;padding:10px 16px;margin:6px 0;max-width:100%}.critical{color:#d03b3b}small{opacity:.75}img{width:100%;border-radius:12px}</style>
<p><small>DEMONSTRATION. Simulated monitors, invented data. Not for clinical use.</small></p>${body}</html>`;

/** `pins` maps a person to the PIN of this run. PINs are made at start and never written to disk or git. */
export function peopleServer(service: () => Service, pins: Map<string, string>): http.Server {
  const sessions = new Map<string, { who: Person; until: number }>();
  const failures = new Map<string, { count: number; until: number }>();

  const session = (req: http.IncomingMessage): Person | null => {
    const id = /(?:^|;\s*)s=([\w-]{32})(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
    const s = id ? sessions.get(id) : undefined;
    return s && s.until > Date.now() ? s.who : null;
  };
  const send = (res: http.ServerResponse, status: number, title: string, body: string, headers: http.OutgoingHttpHeaders = {}) => {
    res.writeHead(status, {
      'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; frame-ancestors 'none'", ...headers,
    });
    res.end(page(title, body));
  };
  const login = (next: string, note = '') => `<h1>Sign in</h1><p>${esc(note)}</p><form method="post" action="/login"><input type="hidden" name="next" value="${esc(next)}"><label>User<br><input name="user" autocomplete="username" required></label><br><label>PIN<br><input name="pin" type="password" autocomplete="current-password" required></label><br><button>Open</button></form>`;
  // Same answer whether it does not exist or is not yours: an id tried by hand tells nothing.
  const notFound = (res: http.ServerResponse) => send(res, 404, 'Not found', '<h1>Not found</h1>');

  return http.createServer((req, res) => {
    void (async () => {
      const path = (req.url ?? '/').split('?')[0]!, sv = service();
      const host = req.headers.host ?? '';
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) return send(res, 400, 'Bad request', '<h1>Bad request</h1>');
      if (req.method === 'POST') {
        if (req.headers.origin !== `http://${host}`) return send(res, 403, 'Refused', '<h1>Refused</h1>'); // a form of another site
        const form = await body(req);
        if (!form) return send(res, 413, 'Too long', '<h1>Too long</h1>');
        if (path === '/login') {
          const user = form.get('user') ?? '', next = /^\/[ax]\/[\w-]{1,64}$/.test(form.get('next') ?? '') ? form.get('next')! : '/board';
          const pin = pins.get(user), f = failures.get(user);
          const blocked = f !== undefined && f.count >= 5 && f.until > Date.now();
          const given = Buffer.from((form.get('pin') ?? '').padEnd(32).slice(0, 32)), right = Buffer.from((pin ?? '').padEnd(32).slice(0, 32));
          const who = sv.o.staff.find((s) => s.id === user);
          if (blocked || !pin || !who || given.length !== right.length || !timingSafeEqual(given, right)) {
            if (pin && !blocked) failures.set(user, { count: (f && f.until > Date.now() ? f.count : 0) + 1, until: Date.now() + 60_000 });
            return send(res, 401, 'Sign in', login(next, 'User or PIN not valid.'));
          }
          failures.delete(user);
          const id = randomBytes(24).toString('base64url');
          sessions.set(id, { who, until: Date.now() + 30 * 60_000 });
          return send(res, 303, 'Signed in', '', { 'Set-Cookie': `s=${id}; HttpOnly; SameSite=Strict; Path=/; Max-Age=1800`, Location: next });
        }
        const who = session(req), ack = /^\/a\/([\w-]{1,64})\/ack$/.exec(path)?.[1], share = /^\/a\/([\w-]{1,64})\/share$/.exec(path)?.[1];
        if (!who) return send(res, 401, 'Sign in', login('/board'));
        if (ack) return sv.acknowledge(ack, who) ? send(res, 303, 'Done', '', { Location: `/a/${ack}` }) : notFound(res);
        if (share) {
          const url = await sv.share(share, who, form.get('to') ?? '', 'phantom-1').catch(() => 'failed');
          if (url === null) return notFound(res);
          return url === 'failed' ? send(res, 502, 'Not sent', '<h1>The message did not go out. Try again.</h1>') : send(res, 200, 'Sent', '<h1>Sent</h1><p>The link works for 15 minutes and only for that person.</p>');
        }
        return notFound(res);
      }
      if (req.method !== 'GET') return send(res, 405, 'Not allowed', '<h1>Not allowed</h1>');
      if (path === '/board' || path === '/') {
        const rows = sv.board().map((a) => `<li class="${a.level}"><b>Bed ${esc(a.bed)}</b> ${a.level}</li>`).join('');
        return send(res, 200, 'Ward board', `<h1>Ward board</h1><ul>${rows || '<li>Nothing waiting.</li>'}</ul>`);
      }
      const who = session(req), alert = /^\/a\/([\w-]{1,64})$/.exec(path)?.[1], token = /^\/x\/([\w-]{32})$/.exec(path)?.[1];
      if (!alert && !token) return notFound(res);
      if (!who) return send(res, 401, 'Sign in', login(path)); // a chat app that previews the link sees only this
      if (alert) {
        const a = sv.state.alerts.get(alert);
        if (!a) return notFound(res);
        const allowed = sv.maySee(who, a);
        sv.viewed(alert, who, allowed);
        if (!allowed) return notFound(res);
        const words = a.text ? `<p lang="ja">${esc(a.text.text.ja)}</p><p>${esc(a.text.text.en)}</p><p lang="es">${esc(a.text.text.es)}</p><small>Text: ${a.text.by === 'ai' ? `AI writer (${esc(sv.o.writer.name)})` : 'fixed rule'}</small>` : '<p>Preparing the note. The alert does not wait for it.</p>';
        const others = who.role === 'doctor' ? sv.o.staff.filter((s) => s.role === 'external').map((s) => `<form method="post" action="/a/${esc(alert)}/share"><input type="hidden" name="to" value="${esc(s.id)}"><button>Ask ${esc(s.name)} to look at the image</button></form>`).join('') : '';
        return send(res, 200, `Bed ${a.bed}`, `<h1 class="${a.level}">Bed ${esc(a.bed)} · ${a.level}</h1>${words}${a.ackAt === null ? `<form method="post" action="/a/${esc(alert)}/ack"><button>I am on it</button></form>` : '<p><b>Someone is on it.</b></p>'}${others}`);
      }
      const share = sv.openShare(token!, who);
      if (share === 'expired') return send(res, 410, 'Expired', '<h1>This link has expired</h1><p>Ask for a new one.</p>');
      if (typeof share === 'string') return notFound(res);
      return send(res, 200, 'Image', `<h1>Image to review</h1><img alt="Synthetic drawing, not a real study" src="data:image/svg+xml;base64,${Buffer.from(phantom(`${who.id} ${new Date().toISOString().slice(0, 16)}Z`)).toString('base64')}"><p><small>Synthetic drawing. Opened by ${esc(who.name)}; this visit was recorded.</small></p>`);
    })().catch(() => { if (!res.headersSent) send(res, 500, 'Error', '<h1>Something failed</h1>'); else res.end(); });
  });
}

function body(req: http.IncomingMessage): Promise<URLSearchParams | null> {
  return new Promise((done, fail) => {
    const parts: Buffer[] = []; let size = 0;
    req.on('data', (c: Buffer) => { size += c.length; if (size <= 4096) parts.push(c); });
    req.on('end', () => done(size > 4096 ? null : new URLSearchParams(Buffer.concat(parts).toString('utf8'))));
    req.on('error', fail);
  });
}

/** A drawing made of ellipses, so that nobody can take it for a patient. */
export function phantom(mark: string): string {
  const spots = [[150, 190, 46, 92], [250, 190, 46, 92], [208, 220, 30, 40]].map(([x, y, a, b]) => `<ellipse cx="${x}" cy="${y}" rx="${a}" ry="${b}" fill="#20262b"/>`).join('');
  const ribs = Array.from({ length: 7 }, (_, i) => `<path d="M95 ${120 + i * 24}Q200 ${96 + i * 24} 305 ${120 + i * 24}" fill="none" stroke="#8b959e" stroke-width="4" opacity=".5"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#0b0e11"/><ellipse cx="200" cy="200" rx="135" ry="150" fill="#59636c"/>${spots}${ribs}<circle cx="262" cy="160" r="13" fill="#c9d2d9"/><text x="200" y="378" fill="#fff" font-family="sans-serif" font-size="15" text-anchor="middle">SYNTHETIC · ${esc(mark)}</text></svg>`;
}
