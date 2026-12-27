// Simulated bedside monitors: they speak HL7 v2 over a real TCP connection, wait for the answer and repeat what was not acknowledged.
import net from 'node:net';
import { Deframer, formatTime, frame } from './hl7.ts';

export type Sample = { bed: string; at: number; hr?: number | null; spo2?: number | null; rr?: number | null; alarm?: 'hr' | 'spo2' | 'rr' };

const OBX = { hr: ['147842^MDC_ECG_HEART_RATE^MDC', '264864^MDC_DIM_BEAT_PER_MIN^MDC'], spo2: ['150456^MDC_PULS_OXIM_SAT_O2^MDC', '262688^MDC_DIM_PERCENT^MDC'], rr: ['151562^MDC_RESP_RATE^MDC', '264928^MDC_DIM_RESP_PER_MIN^MDC'] } as const;

/** The patient segment carries an INVENTED name on purpose: the tests check that it never comes out on the other side. */
export function toHl7(s: Sample, id: string): string {
  const time = formatTime(s.at), lines = [
    `MSH|^~\\&|MONITOR-${s.bed}|WARD-DEMO|||${time}||ORU^R01^ORU_R01|${id}|P|2.6`,
    `PID|||DEMO-${s.bed}^^^DEMO||見本^患者${s.bed}`, `PV1||I|WARD^^${s.bed}`, `OBR|1|||VITALS|||${time}`,
  ];
  let n = 0;
  for (const p of ['hr', 'spo2', 'rr'] as const) {
    const v = s[p];
    if (v === undefined) continue;
    lines.push(`OBX|${++n}|NM|${OBX[p][0]}|1.0.0.${n}|${v ?? ''}|${OBX[p][1]}||${s.alarm === p ? 'LL' : ''}|||${v === null ? 'X' : 'F'}`);
  }
  return lines.join('\r') + '\r';
}

export class MonitorLink {
  #socket: net.Socket | null = null;
  #cut = new Deframer();
  #waiting: { ok: (code: string) => void; fail: (e: Error) => void } | null = null;
  #port: number;
  constructor(port: number) { this.#port = port; }

  async #connect(): Promise<net.Socket> {
    if (this.#socket && !this.#socket.destroyed) return this.#socket;
    const s = net.connect(this.#port, '127.0.0.1');
    s.setNoDelay(true);
    this.#cut = new Deframer();
    s.on('data', (d: Buffer) => { for (const t of this.#cut.push(d)) { const w = this.#waiting; this.#waiting = null; w?.ok(/\rMSA\|(\w\w)/.exec(t)?.[1] ?? 'AE'); } });
    const lost = () => { const w = this.#waiting; this.#waiting = null; w?.fail(new Error('connection_lost')); };
    s.on('close', lost); s.on('error', () => s.destroy());
    await new Promise<void>((ok, no) => { s.once('connect', ok); s.once('error', no); });
    return (this.#socket = s);
  }

  /** Sends one message and returns the code of the answer (AA, AE or AR). Throws if the line drops first. */
  async once(text: string): Promise<string> {
    const s = await this.#connect();
    return new Promise((ok, fail) => { this.#waiting = { ok, fail }; s.write(frame(text)); });
  }

  /** Repeats until the message is accepted, as a monitor with memory would. */
  async deliver(text: string, everyMs = 50): Promise<void> {
    for (;;) {
      try { if ((await this.once(text)) === 'AA') return; } catch { /* the service is down: try again */ }
      await new Promise((r) => setTimeout(r, everyMs));
    }
  }
  close(): void { this.#socket?.destroy(); }
}
