// Waits for the next visit, or ends early when a trusted phone presses a button.
import { readFileSync } from 'node:fs'; import { open, waiting } from './inbox.mjs';
const st = JSON.parse(readFileSync(process.argv[2])), end = Date.now() + (+process.argv[3] || 830) * 1000;
while (Date.now() < end) {
  try { for (const m of await waiting()) if (await open(m, st.keys || [], st.cmdAt || 0)) { console.log('Button pressed'); process.exit(0); } } catch (e) { console.log(e.message); }
  await new Promise(r => setTimeout(r, Math.min(20000, Math.max(0, end - Date.now()))));
}
console.log('Time for the next visit');
