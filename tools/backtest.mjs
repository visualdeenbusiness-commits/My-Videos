import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import { gunzipSync } from 'node:zlib';
import * as E from '../docs/engine.js';
export const load = (dir, n) => JSON.parse(gunzipSync(readFileSync(`${dir}/${n}.json.gz`)));
const cache = {};
export function data(dir, sym, tf) { const key = sym + tf; if (cache[key]) return cache[key]; const base = load(dir, sym === 'SPX' ? 'SPX_1h' : sym), ms = E.TF[tf]; const dy = sym === 'SPX' ? load(dir, 'SPX_1d').map(k => [Math.floor(k[0] / 864e5) * 864e5, ...k.slice(1)]) : E.resample(base, 864e5); return cache[key] = { base, P: E.prepare(sym === 'SPX' && tf === '1h' ? base : E.resample(base, ms), ms), day: E.prepare(dy, 864e5), week: E.prepare(E.resample(dy, 6048e5), 6048e5) }; }
export function run(dir, syms, tf, strat, from, to, o) {
  const ev = []; const tfs = Array.isArray(tf) ? [...tf].reverse() : [tf]; tf = tfs[0]; for (const s of syms) for (const f of tfs) { const D = data(dir, s, f); D.P.c.forEach((k, i) => { const t = k[0] + D.P.tfMs; if (t >= from && t < to) { const g = E.signal(D.P, i, D.day, D.week, strat, o); if (g) ev.push([t, s, g, f]); } }); }
  ev.sort((a, b) => a[0] - b[0]); const acc = E.newAccount(o.cash || 100, from), idx = {};
  const adv = t => { for (let go = true; go;) { go = false; let bp = null, bt = Infinity; for (const p of acc.pos) { const b = data(dir, p.sym, tf).base; let j = idx[p.sym] ?? 0; while (j < b.length && b[j][0] < p.last) j++; idx[p.sym] = j; const st = b[1][0] - b[0][0] > 9e5 ? 36e5 : 9e5; if (j < b.length && b[j][0] + st <= t && b[j][0] < bt) { bt = b[j][0]; bp = [p, b[j], b[j][0] + st]; } } if (bp) { E.checkExit(acc, ...bp); go = true; } } };
  for (const [t, s, g, f] of ev) { adv(t); if (acc.cash < 5) break; if (acc.pos.length < (o.max || 3) && !acc.pos.some(p => p.sym === s)) E.openPos(acc, s, g, g.entry, t, { ...o, tf: f }); }
  adv(to); return { ...E.stats(acc.trades, acc.start), liq: acc.trades.filter(t => t.how === 'Liquidated').length, trades: acc.trades };
}
