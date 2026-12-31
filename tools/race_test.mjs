// The race on past prices: every strategy with $100, on the same coins and stocks, with the live bot's own rules.
// Old headlines cannot be replayed, so the News strategy is tested without them: it follows every sudden coin move with heavy trading.
// Usage: node tools/race_test.mjs <history folder> <history5 folder> [save]
import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import { gunzipSync } from 'node:zlib'; import { pathToFileURL } from 'node:url';
import * as E from '../docs/engine.js'; import { MARKETS, M } from '../docs/markets.js'; import { scan, order, advance, CLASSIC, DAY } from '../bot/sim.mjs'; import * as C from './claude_test.mjs';
const json = f => JSON.parse(gunzipSync(readFileSync(f)));
// 5-minute candles are stored as small whole-number steps; this puts them back
export function unpack(file) {
  const b = gunzipSync(readFileSync(file)), nl = b.indexOf(10), h = JSON.parse(b.subarray(0, nl)), n = h.n, k = 10 ** h.dp, raw = b.buffer.slice(b.byteOffset + nl + 1, b.byteOffset + b.length), A = Array.from({ length: 5 }, (_, i) => new Int32Array(raw, i * 4 * n, n)), v = new Float32Array(raw, 20 * n, n), out = new Array(n); let pc = 0, t = h.t0 - 3e5;
  for (let i = 0; i < n; i++) { const o = pc + A[1][i], c = o + A[2][i]; t += A[0][i] * 3e5; out[i] = [t, o / k, (Math.max(o, c) + A[3][i]) / k, (Math.min(o, c) - A[4][i]) / k, c / k, v[i]]; pc = c; } return out;
}
// All charts of one market, plus the small candles used for exits: [candle, end]
export function market(m, H, H5) {
  const f5 = `${H5}/${m.s}.bin.gz`; if (!existsSync(f5)) return null; const m5 = unpack(f5), t0 = m5[0][0], ch = { '5m': m5 }, small = m5.map(k => [k, k[0] + 3e5]);
  const join = (old, ms) => { const cut = Math.ceil(t0 / ms) * ms; return [...old.filter(k => k[0] < cut), ...E.resample(m5, ms).filter(k => k[0] >= cut)]; };
  ch['15m'] = E.resample(m5, 9e5); ch['30m'] = E.resample(m5, 18e5);
  if (m.g === 'coin') { const f = `${H}/${m.t}_4h.json.gz`; if (!existsSync(f)) return null; const o = json(f); ch['1h'] = E.resample(m5, 36e5); ch['4h'] = join(o, 144e5); ch['1d'] = join(E.resample(o, DAY), DAY); }
  else if (m.g === 'stock' && existsSync(`${H}/Y_${m.t}_1h.json.gz`)) { // real share prices before the token was listed
    const h = json(`${H}/Y_${m.t}_1h.json.gz`), d = json(`${H}/Y_${m.t}_1d.json.gz`).map(k => [Math.floor(k[0] / DAY) * DAY, ...k.slice(1)]); ch['1h'] = join(E.resample(h, 36e5), 36e5); ch['4h'] = join(E.resample(h, 144e5), 144e5); ch['1d'] = join(d, DAY);
    small.unshift(...d.filter(k => k[0] + DAY <= h[0][0]).map(k => [k, k[0] + DAY]), ...h.filter(k => k[0] + 36e5 <= t0).map(k => [k, k[0] + 36e5]));
  } else { ch['1h'] = E.resample(m5, 36e5); ch['4h'] = E.resample(m5, 144e5); ch['1d'] = E.resample(m5, DAY); }
  return { s: m.s, ch, small, starts: Float64Array.from(small, x => x[0][0]) };
}
export function events(X, from, to) { const ev = []; for (const x of X) ev.push(...scan(x.s, x.ch['1d'], x.ch, from, to), ...(M[x.s].g === 'coin' ? sudden(x, from, to) : [])); return ev.sort(order); }
// Sudden moves, entered one candle later, as the live bot would
export function sudden(x, from, to) { const c = x.ch['5m'], D = E.prepare(x.ch['1d'], DAY), at = new Map(c.map((k, i) => [k[0], i])), out = []; for (const j of E.jumps(c, D, from, to)) { const k = c[at.get(j.t)]; if (!k || j.vol < E.JUMP.vol) continue; const g = E.jumpPlan(j, k[4]); if (g) out.push({ t: j.t + 3e5, k: 'news', s: x.s, f: '5m', g, j }); } return out; }
export function race(X, ev, k, from, to, o = {}) {
  const by = Object.fromEntries(X.map(x => [x.s, x])), acc = E.newAccount(100, from), first = (a, t) => { let l = 0, r = a.length; while (l < r) { const m = (l + r) >> 1; if (a[m] < t) l = m + 1; else r = m; } return l; };
  const small = function* (s, a, b) { const x = by[s]; for (let i = first(x.starts, a); i < x.small.length && x.small[i][1] <= b; i++) yield x.small[i]; }, why = {};
  advance(acc, ev.filter(e => e.k === k && e.t > from && e.t <= to), to, { on: true, lev: 10, risk: 1.5, ...o }, small, (a, x, r) => { if (a === 'signal') why[r] = (why[r] || 0) + 1; }); const n = acc.trades.length;
  for (const p of [...acc.pos]) { const x = by[p.sym]; E.closePos(acc, p, x.small[Math.max(0, first(x.starts, to) - 1)][0][4], to, 'End of test'); } return { ...E.stats(acc.trades, 100), acc, why, n };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , H, H5, save] = process.argv, d = x => Date.parse(x), P = [['2024–25', d('2024-01-01'), d('2026-01-01')], ['2026', d('2026-01-01'), d('2026-12-31')]], S21 = Object.keys(JSON.parse(readFileSync(new URL('../docs/prehistory.json', import.meta.url))));
  const list = MARKETS.filter(m => (m.g === 'coin' && existsSync(`${H}/${m.t}_4h.json.gz`)) || S21.includes(m.t)), X = list.map(m => market(m, H, H5)).filter(Boolean), ev = events(X, P[0][1], P[1][2]), W = C.world(H, list.filter(m => m.g === 'coin').map(m => m.t), S21), rows = [];
  console.log(X.length, 'markets', ev.length, 'signals');
  for (const k of [...CLASSIC, 'news', 'claude']) { const r = P.map(([, a, b]) => { if (k !== 'claude') return race(X, ev, k, a, b); const z = C.report(C.run(W, a, b)); return { end: z.end, dd: z.dd * 100, n: z.n, win: z.win * 100, why: { 'Not enough free balance': z.missed } }; }); rows.push({ st: k, a: Math.round(r[0].end), b: Math.round(r[1].end), dd: Math.round(Math.max(r[0].dd, r[1].dd)), win: Math.round(r[1].win), n: r[1].n, n0: r[0].n, missed: r[0].why['Not enough free balance'] + r[1].why['Not enough free balance'] || 0 }); }
  console.table(rows); if (save) writeFileSync(new URL('../docs/backtest.json', import.meta.url), JSON.stringify({ made: new Date().toISOString().slice(0, 10), mine: rows.sort((x, y) => y.b - x.b) }));
}
