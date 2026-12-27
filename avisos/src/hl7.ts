// HL7 v2 over MLLP: read what a bedside monitor sends, and answer it. Only what this demo needs.

export type Param = 'hr' | 'spo2' | 'rr' | 'other';
/** One measurement. `v` is null when the monitor could not measure (sensor off). `alarm` is the monitor's OWN critical flag. */
export type Reading = { p: Param; at: number | null; v: number | null; alarm: boolean };
export type Vitals = { id: string; bed: string; readings: Reading[] };

const CODES: Record<string, Param> = { '147842': 'hr', '150456': 'spo2', '151562': 'rr' };

/** HL7 time (YYYYMMDDHHMM[SS][.S][+ZZZZ]) to epoch ms, or null. Without an offset it is read as Japan time. */
export function parseTime(text: string): number | null {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\.\d+)?([+-]\d{4})?$/.exec(text.trim());
  if (!m) return null;
  const zone = m[7] ?? '+0900';
  const minutes = (zone[0] === '-' ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(3)));
  return Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!, Number(m[6] ?? 0)) - minutes * 60_000;
}

export function formatTime(ms: number): string {
  return new Date(ms + 9 * 3_600_000).toISOString().replace(/[-:T]/g, '').slice(0, 14) + '+0900';
}

/**
 * Reads one ORU^R01. The patient segment (PID) is never looked at: a name that is not read cannot leak.
 * Throws when it is not HL7; a strange value becomes "no value", never a crash and never a normal reading.
 */
export function parseVitals(text: string): Vitals {
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l !== '');
  const msh = lines[0] ?? '';
  if (!/^MSH.{5}/.test(msh)) throw new Error('not_hl7');
  const bar = msh[3]!, hat = msh[4]!, tilde = msh[5]!;
  const segments = lines.map((l) => l.split(bar));
  const head = segments[0]!; // MSH-1 is the separator itself, so MSH-n sits at n-1
  if (!(head[8] ?? '').startsWith(`ORU${hat}R01`)) throw new Error('not_a_result');

  const place = (s: string | undefined) => (/^[A-Za-z0-9-]{1,12}$/.test(s ?? '') ? s! : '');
  const pv1 = segments.find((s) => s[0] === 'PV1');
  // An unknown bed must still be able to ring: fall back to the name of the device.
  const bed = place((pv1?.[3] ?? '').split(hat)[2]) || place(head[2]) || 'UNKNOWN';

  let observed = parseTime(head[6] ?? '');
  const readings: Reading[] = [];
  for (const s of segments) {
    if (s[0] === 'OBR') observed = parseTime(s[7] ?? '') ?? observed;
    if (s[0] !== 'OBX') continue;
    const alarm = (s[8] ?? '').split(tilde).some((f) => f === 'HH' || f === 'LL');
    const p = CODES[(s[3] ?? '').split(hat)[0]!] ?? (alarm ? 'other' : null);
    if (!p) continue; // a measurement this demo has no rule for, and the monitor is not alarming about it
    const number = /^[<>]?\s*(-?\d+(?:[.,]\d+)?)$/.exec((s[5] ?? '').trim());
    const v = s[11] === 'X' || !number ? null : Number(number[1]!.replace(',', '.'));
    readings.push({ p, at: parseTime(s[14] ?? '') ?? observed, v, alarm });
  }
  return { id: head[9] ?? '', bed, readings };
}

export function reply(id: string, code: 'AA' | 'AE' | 'AR'): string {
  const clean = id.replace(/[^\w.-]/g, '').slice(0, 40);
  return `MSH|^~\\&|AVISOS|DEMO|||||ACK^R01|${clean}|P|2.6\rMSA|${code}|${clean}\r`;
}

export const frame = (text: string): Buffer => Buffer.from(`\x0b${text}\x1c\r`, 'utf8');

/** Cuts a TCP stream into MLLP messages. TCP splits and joins as it likes, so bytes are kept until the end mark arrives. */
export class Deframer {
  #rest: Buffer = Buffer.alloc(0);
  static readonly MAX = 64 * 1024;

  push(chunk: Buffer): string[] {
    this.#rest = Buffer.concat([this.#rest, chunk]);
    const out: string[] = [];
    for (;;) {
      const end = this.#rest.indexOf(0x1c);
      if (end < 0) break;
      const start = this.#rest.lastIndexOf(0x0b, end);
      out.push(this.#rest.subarray(start + 1, end).toString('utf8'));
      this.#rest = this.#rest.subarray(end + 1);
    }
    if (this.#rest.length > Deframer.MAX) throw new Error('message_too_long');
    return out;
  }
}
