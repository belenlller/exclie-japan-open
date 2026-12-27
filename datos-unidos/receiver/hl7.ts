// HL7 v2: just enough to read a message. A path says where a value lives:
//   PID-3.1              segment, field, component
//   PID-5[1].1           second repetition
//   PID-5[8=I].1         the repetition whose component 8 is "I"
//   OBX(3=STAGE)-5.1     the OBX segment whose field 3 is "STAGE"

export type Segment = { name: string; fields: string[] };
export type Message = { segments: Segment[]; field: string; component: string; repetition: string; escape: string };

export const PATH = /^([A-Z][A-Z0-9]{2})(?:\((\d+)=([^)]+)\))?(?:-(\d+)(?:\[(?:(\d+)|(\d+)=([^\]]+))\])?(?:\.(\d+))?)?$/;

export function parse(text: string): Message {
  const lines = text.split(/\r\n|\r|\n/).filter((l) => l.trim() !== '');
  const msh = lines[0] ?? '';
  if (!msh.startsWith('MSH') || msh.length < 8) throw new Error('not_hl7');
  const field = msh[3]!, component = msh[4]!, repetition = msh[5]!, escape = msh[6]!;
  const segments = lines.map((line) => {
    const parts = line.split(field);
    // MSH-1 is the separator itself, so MSH counts one more than the others.
    return { name: parts[0]!, fields: parts[0] === 'MSH' ? ['MSH', field, ...parts.slice(1)] : parts };
  });
  return { segments, field, component, repetition, escape };
}

function unescape(m: Message, value: string): string {
  if (!value.includes(m.escape)) return value;
  const names: Record<string, string> = { F: m.field, S: m.component, R: m.repetition, T: '&', E: m.escape };
  let out = '';
  for (let i = 0; i < value.length; i++) {
    const code = value[i + 1] ?? '';
    if (value[i] === m.escape && value[i + 2] === m.escape && code in names) { out += names[code]; i += 2; }
    else out += value[i];
  }
  return out;
}

/** Value at a path, or '' when it is not there. `segment` narrows the search when the caller walks repeated segments. */
export function read(m: Message, path: string, segment?: Segment): string {
  const p = PATH.exec(path);
  if (!p) throw new Error(`bad path ${path}`);
  const [, name, whereField, whereValue, field, index, repField, repValue, component] = p;
  const match = (s: Segment) => s.name === name && (!whereField || first(m, s.fields[+whereField] ?? '') === whereValue);
  const found = segment && match(segment) ? segment : m.segments.find(match);
  const whole = found?.fields[Number(field ?? 0)] ?? '';
  if (name === 'MSH' && (field === '1' || field === '2')) return whole;
  const reps = whole.split(m.repetition);
  const rep = repField ? reps.find((r) => r.split(m.component)[+repField - 1] === repValue) : reps[Number(index ?? 0)];
  return unescape(m, (rep ?? '').split(m.component)[Number(component ?? 1) - 1] ?? '').trim();
}

const first = (m: Message, field: string) => field.split(m.component)[0]!;

/** Acknowledgement: AA stored (or already stored), AE set aside, AR nobody here speaks for that sender. */
export function acknowledge(id: string, code: 'AA' | 'AE' | 'AR', reason = ''): string {
  const clean = (s: string) => s.replace(/[|^~\\&\r\n\x00-\x1f]/g, ' ').slice(0, 120);
  return `MSH|^~\\&|RECEIVER|DEMO|||||ACK|${clean(id) || 'UNKNOWN'}|P|2.5\rMSA|${code}|${clean(id)}|${clean(reason)}\r`;
}
