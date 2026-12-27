// The link in its own process, that dies (kill -9, by its own hand) the first time it reaches a given point.
import { Link } from '../link/link.ts';

const [folder, port, where] = process.argv.slice(2) as [string, string, string];
class Mortal extends Link { protected override point(name: string) { if (name === where) process.kill(process.pid, 'SIGKILL'); } }
await new Mortal(folder, { look: 20, retry: [40, 100], patience: 500 }).start(Number(port));
console.log('on');
