// Who writes the words of an alert. The writer never decides whether to ring, whom to call or how urgent it is.
import type { Alert, Point } from './rules.ts';
import type { Text } from './journal.ts';

/** What the writer may know: no patient name, no record number. The bed and the numbers of the last minutes. */
export type Facts = { bed: string; level: Alert['level']; why: Alert['why']; p: Alert['p']; value: number | null; minutes: number; from: number | null; others: { p: Point['p']; from: number | null; to: number | null }[] };
export interface Writer { readonly name: string; write(facts: Facts, signal: AbortSignal): Promise<Text> }

const NAME = {
  hr: { ja: '心拍数', en: 'heart rate', es: 'frecuencia cardiaca' }, spo2: { ja: 'SpO₂', en: 'SpO₂', es: 'SpO₂' },
  rr: { ja: '呼吸数', en: 'breathing rate', es: 'frecuencia respiratoria' }, other: { ja: 'モニタのアラーム', en: 'monitor alarm', es: 'alarma del monitor' },
};

/** The fixed text of the rule. Always available: no network, cannot fail. */
export function ruleText(f: Facts): Text {
  const n = NAME[f.p], v = f.value ?? '-';
  switch (f.why) {
    case 'sensor_off': return { ja: `${n.ja}のセンサーから${f.minutes}分間、値が届いていません。`, en: `No ${n.en} value from the sensor for ${f.minutes} min.`, es: `El sensor de ${n.es} lleva ${f.minutes} min sin dar valor.` };
    case 'monitor_alarm': return { ja: `モニタが緊急アラームを出しています（${n.ja} ${v}）。`, en: `The monitor raised its own critical alarm (${n.en} ${v}).`, es: `El monitor dio su propia alarma crítica (${n.es} ${v}).` };
    case 'limit': return { ja: `${n.ja} ${v}：例として設定した緊急範囲に該当します。`, en: `${cap(n.en)} ${v}: outside the example critical limit.`, es: `${cap(n.es)} ${v}: fuera del límite crítico de ejemplo.` };
    case 'repeated': return { ja: `${n.ja}が短時間に何度も範囲外になっています（現在 ${v}）。`, en: `${cap(n.en)} keeps leaving its range (now ${v}).`, es: `La ${n.es} sale de su rango una y otra vez (ahora ${v}).`.replace('La SpO₂', 'SpO₂') };
    default: return { ja: `${n.ja} ${v}：${f.minutes}分間、範囲外が続いています。`, en: `${cap(n.en)} ${v}: out of range for ${f.minutes} min.`, es: `${cap(n.es)} ${v}: fuera de rango desde hace ${f.minutes} min.` };
  }
}
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** Default writer: same facts, same words. It adds what the other signals were doing, which is what a person would look up. */
export class SimulatedWriter implements Writer {
  readonly name = 'simulated';
  async write(f: Facts): Promise<Text> {
    const base = ruleText(f);
    const seen = f.others.filter((o) => o.from !== null && o.to !== null && o.p !== 'other');
    const part = (lang: keyof Text) => seen.map((o) => `${NAME[o.p][lang]} ${o.from}→${o.to}`).join(lang === 'ja' ? '、' : ', ');
    const own = f.from !== null && f.value !== null && f.from !== f.value ? ` ${f.from}→${f.value}` : '';
    if (!seen.length) return base;
    return {
      ja: `${base.ja}直近10分の変化：${own ? `${NAME[f.p].ja}${own}、` : ''}${part('ja')}。`,
      en: `${base.en} Last 10 min: ${own ? `${NAME[f.p].en}${own}, ` : ''}${part('en')}.`,
      es: `${base.es} Últimos 10 min: ${own ? `${NAME[f.p].es}${own}, ` : ''}${part('es')}.`,
    };
  }
}

/** Refuses a text that is empty, too long, or holds a number that was not in the facts. The rule's text goes out instead. */
export function checkText(text: Text, f: Facts): Text {
  const known = new Set([10, f.value, f.from, f.minutes, ...f.others.flatMap((o) => [o.from, o.to]), ...(f.bed.match(/\d+/g) ?? []).map(Number)]);
  for (const lang of ['ja', 'en', 'es'] as const) {
    const s = text?.[lang];
    if (typeof s !== 'string' || s.trim() === '' || s.length > 400) throw new Error('bad_text');
    const plain = s.normalize('NFKC').replace(/SpO2/gi, '');
    for (const n of plain.match(/\d+(?:\.\d+)?/g) ?? []) if (!known.has(Number(n))) throw new Error('invented_number');
  }
  return { ja: text.ja.trim(), en: text.en.trim(), es: text.es.trim() };
}

const SYSTEM = `You write the note a nurse or doctor reads after opening an alert from a SIMULATED bedside monitor (a software demonstration, no real patient).
Say what changed, for how long, and what the other signals were doing, in one or two short plain sentences.
Use only the numbers you are given. Do not diagnose, do not suggest treatment, do not say how urgent it is, do not reassure: the rules already decided to alert.
Return the same note in Japanese (ja, polite and brief), English (en) and Spanish (es).`;

/** Claude, with the user's own key. Loaded only when chosen, so the demo runs without installing anything. */
export class ClaudeWriter implements Writer {
  readonly name = 'claude-opus-5-6';
  async write(f: Facts, signal: AbortSignal): Promise<Text> {
    const { default: Anthropic } = await import('@anthropic-ai/sdk');
    // No retries and no fallback model: if this does not answer in time, the rule's own text is already waiting.
    const client = new Anthropic({ maxRetries: 0 });
    const line = { type: 'string' } as const;
    const res = await client.messages.create({
      model: 'claude-opus-5-6',
      max_tokens: 4000,
      system: SYSTEM,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: { type: 'object', properties: { ja: line, en: line, es: line }, required: ['ja', 'en', 'es'], additionalProperties: false } } },
      messages: [{ role: 'user', content: JSON.stringify(f) }],
    }, { signal });
    if (res.stop_reason !== 'end_turn') throw new Error(`stopped_${res.stop_reason}`);
    return JSON.parse(res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')) as Text;
  }
}
