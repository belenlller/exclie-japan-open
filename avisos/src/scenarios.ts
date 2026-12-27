// The scripts of the simulated monitors. Same seed, same night: anyone can repeat it and get the same numbers.
import type { Person } from './service.ts';
import type { Sample } from './monitor.ts';

export const MIN = 60_000;
export const BEDS = ['01', '02', '03', '04', '05', '06', '07', '08'];

/** Invented people. Each nurse has half of the ward; `external` can open only what is sent to them. */
export const STAFF: Person[] = [
  { id: 'nurse-a', name: 'Nurse A', role: 'nurse', beds: BEDS.slice(0, 4) }, { id: 'nurse-b', name: 'Nurse B', role: 'nurse', beds: BEDS.slice(4) },
  { id: 'charge', name: 'Charge nurse', role: 'charge' }, { id: 'doctor', name: 'Doctor on call', role: 'doctor' },
  { id: 'backup', name: 'Second doctor', role: 'backup' }, { id: 'external', name: 'Outside specialist', role: 'external' },
];

export type Happening = { bed: string; at: number; type: 'sensor_off' | 'brief' | 'worse' | 'critical' | 'monitor_alarm'; minutes: number; p?: 'hr' | 'spo2' | 'rr' };

function random(seed: number): () => number { // mulberry32
  return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Values of a bed at a moment: a calm base with small noise, changed by whatever is happening there. */
export function samples(beds: string[], start: number, minutes: number, everySeconds: number, happenings: Happening[], seed = 7): Sample[] {
  const rnd = random(seed), out: Sample[] = [];
  const noise = (n: number) => Math.round((rnd() - 0.5) * 2 * n);
  for (let t = 0; t < minutes * 60; t += everySeconds) for (const [i, bed] of beds.entries()) {
    const at = start + t * 1000;
    const s: Sample = { bed, at, hr: 72 + (i % 4) * 4 + noise(5), spo2: 97 + noise(1), rr: 16 + noise(2) };
    for (const h of happenings) {
      const into = (t / 60 - h.at) / h.minutes;
      if (h.bed !== bed || into < 0 || into >= 1) continue;
      const p = h.p ?? 'spo2';
      if (h.type === 'sensor_off') s[p] = null;
      if (h.type === 'brief') s[p] = { hr: 128, spo2: 89, rr: 27 }[p] + noise(1);
      if (h.type === 'worse') { s.spo2 = Math.round(95 - 9 * into); s.rr = Math.round(19 + 10 * into); s.hr = Math.round(88 + 26 * into); }
      if (h.type === 'critical') s[p] = { hr: 30, spo2: 76, rr: 4 }[p] + noise(1);
      if (h.type === 'monitor_alarm') s.alarm = p; // its value looks normal: only the monitor knows
    }
    out.push(s);
  }
  return out;
}

const SENSORS: [string, number, number][] = [['03', 21, 2], ['06', 48, 3], ['01', 95, 2], ['04', 133, 2], ['07', 170, 8], ['02', 214, 3], ['08', 262, 2], ['05', 305, 3], ['03', 351, 2], ['06', 402, 3], ['01', 441, 2]];
const BRIEF: [string, number, 'hr' | 'spo2' | 'rr'][] = [['02', 12, 'spo2'], ['05', 34, 'hr'], ['08', 57, 'spo2'], ['01', 66, 'rr'], ['04', 83, 'spo2'], ['06', 104, 'hr'], ['03', 118, 'spo2'], ['07', 146, 'spo2'], ['02', 158, 'hr'],
  ['05', 191, 'spo2'], ['08', 203, 'rr'], ['01', 226, 'spo2'], ['06', 249, 'spo2'], ['03', 271, 'hr'], ['04', 288, 'spo2'], ['07', 322, 'spo2'], ['02', 339, 'rr'], ['08', 364, 'spo2'], ['05', 377, 'hr'], ['01', 412, 'spo2'], ['04', 428, 'spo2'], ['06', 455, 'rr'], ['03', 466, 'spo2']];

/** Eight hours, eight beds. Three hard moments: several beds at once (03:00), no AI (03:10 to 03:50) and no messenger (04:40 to 04:50). */
export const SHIFT = {
  minutes: 480, everySeconds: 20,
  happenings: [
    ...SENSORS.map(([bed, at, minutes]): Happening => ({ bed, at, minutes, type: 'sensor_off' })),
    ...BRIEF.map(([bed, at, p]): Happening => ({ bed, at, p, minutes: 1, type: 'brief' })),
    { bed: '04', at: 110, minutes: 14, type: 'worse' }, { bed: '06', at: 232, minutes: 3, type: 'critical', p: 'hr' },
    { bed: '02', at: 300, minutes: 12, type: 'worse' }, { bed: '05', at: 301, minutes: 2, type: 'critical' }, { bed: '07', at: 302, minutes: 2, type: 'monitor_alarm', p: 'hr' },
    { bed: '08', at: 325, minutes: 10, type: 'worse' }, { bed: '03', at: 402, minutes: 3, type: 'critical', p: 'rr' },
  ] as Happening[],
  aiDown: [310, 350] as const, messengerDown: [400, 410] as const,
};

/** Short scripts, one idea each. `criticals` says which beds must ring as critical, decided here and not by the rules under test. */
export const SCRIPTS: Record<string, { minutes: number; happenings: Happening[]; criticals: string[]; scramble?: boolean }> = {
  sensor_off: { minutes: 12, happenings: [{ bed: '01', at: 3, minutes: 3, type: 'sensor_off' }], criticals: [] },
  brief: { minutes: 12, happenings: [{ bed: '01', at: 3, minutes: 1, type: 'brief', p: 'spo2' }], criticals: [] },
  worse: { minutes: 20, happenings: [{ bed: '01', at: 3, minutes: 12, type: 'worse' }], criticals: [] },
  critical: { minutes: 12, happenings: [{ bed: '01', at: 3, minutes: 2, type: 'critical', p: 'spo2' }], criticals: ['01'] },
  monitor_alarm: { minutes: 12, happenings: [{ bed: '01', at: 3, minutes: 1, type: 'monitor_alarm', p: 'hr' }], criticals: ['01'] },
  many: { minutes: 15, happenings: [{ bed: '01', at: 3, minutes: 2, type: 'critical', p: 'hr' }, { bed: '02', at: 3, minutes: 2, type: 'critical', p: 'spo2' }, { bed: '03', at: 3, minutes: 2, type: 'critical', p: 'rr' }, { bed: '04', at: 3, minutes: 9, type: 'worse' }, { bed: '05', at: 3, minutes: 1, type: 'brief' }, { bed: '06', at: 3, minutes: 2, type: 'sensor_off' }], criticals: ['01', '02', '03'] },
  scrambled: { minutes: 15, scramble: true, happenings: [{ bed: '01', at: 5, minutes: 1, type: 'critical', p: 'spo2' }, { bed: '02', at: 5, minutes: 1, type: 'brief', p: 'hr' }], criticals: ['01'] },
};

/** Swaps neighbours and repeats some messages, as a line that drops and recovers does. */
export function scramble<T>(list: T[], seed = 3): T[] {
  const rnd = random(seed), out = [...list];
  for (let i = 0; i + 9 < out.length; i += 3) { const j = i + Math.floor(rnd() * 9); [out[i], out[j]] = [out[j]!, out[i]!]; }
  return out.flatMap((x) => (rnd() < 0.2 ? [x, x] : [x]));
}
