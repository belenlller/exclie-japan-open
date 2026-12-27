// The messaging connector. Here it is SIMULATED: it writes to a file on this machine and nothing leaves it.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';

/** All that ever travels: a bed and a link that asks for a sign-in. No name, no number, no diagnosis. */
export type Message = { to: string; body: string; link: string; urgent: boolean };
export interface Messenger { send(key: string, message: Message): Promise<void> }

export class SimulatedMessenger implements Messenger {
  /** Test switches: `down` refuses, `hang` never answers, `lostReply` delivers but the answer gets lost. */
  mode: 'ok' | 'down' | 'hang' | 'lostReply' = 'ok';
  onDelivered: (key: string, message: Message) => void = () => {};
  #file: string;
  #keys = new Set<string>();
  constructor(file: string) {
    this.#file = file;
    if (existsSync(file)) for (const l of readFileSync(file, 'utf8').split('\n')) if (l) { try { this.#keys.add((JSON.parse(l) as { key: string }).key); } catch { /* cut line */ } }
  }
  async send(key: string, message: Message): Promise<void> {
    if (this.mode === 'down') throw new Error('messenger_down');
    if (this.mode === 'hang') return new Promise(() => {});
    if (!this.#keys.has(key)) { // the same key twice is the same message: that is what makes a retry safe
      this.#keys.add(key);
      appendFileSync(this.#file, JSON.stringify({ key, ...message }) + '\n', { mode: 0o600 });
      this.onDelivered(key, message);
    }
    if (this.mode === 'lostReply') throw new Error('reply_lost');
  }
}
