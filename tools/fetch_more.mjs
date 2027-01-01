// Downloads 5-minute candles packed small: older years of the coins the bot watches, plus more coins (also ones that were taken off the exchange, so a test does not only see survivors). Runs on GitHub.
import { writeFileSync, mkdirSync } from 'node:fs'; import { gzipSync } from 'node:zlib'; import { MARKETS } from '../docs/markets.js';
mkdirSync('out', { recursive: true }); const log = [], sleep = ms => new Promise(s => setTimeout(s, ms)), FROM = Date.parse('2020-01-01'), CUT = Date.parse('2023-11-15'), t0 = Date.now(); let slot = 0;
const gate = async () => { const n = Date.now(); slot = Math.max(slot + 28, n); await sleep(slot - n); };
const get = async u => { for (let i = 0; i < 6; i++) { await gate(); try { const r = await fetch(u, { signal: AbortSignal.timeout(20000) }); if (r.ok) return await r.json(); if (r.status === 400) return null; log.push(`${r.status} ${u.slice(-60)}`); if (r.status === 429 || r.status === 418) await sleep(30000); } catch (e) { log.push(`${e.message} ${u.slice(-60)}`); } await sleep(1000 * (i + 1)); } throw new Error('gave up ' + u); };
const dec = s => { const x = s.replace(/0+$/, ''), i = x.indexOf('.'); return i < 0 ? 0 : x.length - i - 1; };
// Columns: steps since the last candle, then open, close, high and low as small whole-number differences, then volume in dollars
function pack(rows, dp) {
  const n = rows.length, k = 10 ** dp, I = x => Math.round(+x * k), A = Array.from({ length: 5 }, () => new Int32Array(n)), v = new Float32Array(n); let pc = 0, pt = rows[0][0] - 3e5;
  rows.forEach((r, i) => { const o = I(r[1]), h = I(r[2]), l = I(r[3]), c = I(r[4]); A[0][i] = (r[0] - pt) / 3e5; A[1][i] = o - pc; A[2][i] = c - o; A[3][i] = h - Math.max(o, c); A[4][i] = Math.min(o, c) - l; v[i] = r[5]; pc = c; pt = r[0]; });
  const head = Buffer.from(JSON.stringify({ n, dp, t0: rows[0][0] }) + '\n'); return gzipSync(Buffer.concat([head, ...A.map(a => Buffer.from(a.buffer)), Buffer.from(v.buffer)]), { level: 9 });
}
async function one(s, to) {
  let t = FROM, rows = [], dp = 0; while (true) { const k = await get(`https://data-api.binance.vision/api/v3/klines?symbol=${s}&interval=5m&limit=1000&startTime=${t}`); if (!k?.length) break; for (const c of k) if (c[6] < t0 && c[0] < to) { for (let j = 1; j < 5; j++) dp = Math.max(dp, dec(c[j])); rows.push([c[0], +c[1], +c[2], +c[3], +c[4], +c[7]]); } if (k.length < 1000 || k.at(-1)[0] >= to) break; t = k.at(-1)[0] + 1; }
  if (!rows.length) return log.push(`${s}: nothing`); const b = pack(rows, dp); writeFileSync(`out/${s}.bin.gz`, b); log.push(`${s}: ${rows.length} from ${new Date(rows[0][0]).toISOString().slice(0, 10)} dp${dp} ${(b.length / 1e6).toFixed(2)}MB`);
}
const MORE = `ETC POL MATIC CAKE JST ASTER FET RENDER RNDR TIA OP PENGU TRUMP DASH LDO BONK FLOKI GALA SEI CRV JUP STX PENDLE QNT ZEN AR APE STRK ETHFI EIGEN AERO MORPHO VIRTUAL WLFI KAVA EGLD PYTH LUNC SKY RAY XPL ZRO CKB THETA VET XTZ SAND MANA AXS GRT IMX DYDX SNX COMP YFI CHZ ENS KSM NEO IOTA RUNE S JTO
FTM EOS MKR BNX WAVES LUNA REN XMR OMG KLAY BAKE REEF SRM UNFI`.split(/\s+/), old = MARKETS.filter(m => m.g === 'coin').map(m => m.s);
const q = [...old.map(s => [s, CUT]), ...MORE.map(s => [s + 'USDT', Infinity])]; await Promise.all(Array.from({ length: 14 }, async () => { while (q.length) { const [s, to] = q.shift(); try { await one(s, to); } catch (e) { log.push(`${s}: FAILED ${e.message}`); } } }));
log.push(`done in ${Math.round((Date.now() - t0) / 1000)}s`); writeFileSync('out/log.txt', log.join('\n')); console.log(log.join('\n'));
