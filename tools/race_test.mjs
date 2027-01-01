// The race on past prices: every strategy with $100, on the same coins and stocks, with the live bot's own rules.
// Old headlines cannot be replayed, so the News strategy is tested without them: it follows every sudden coin move with heavy trading.
// Usage: node --max-old-space-size=6500 tools/race_test.mjs <history folder> <history5 folder> <history5b folder> [save]
import { readFileSync, writeFileSync, existsSync } from 'node:fs'; import { gunzipSync } from 'node:zlib'; import { pathToFileURL } from 'node:url';
import * as E from '../docs/engine.js'; import { MARKETS, M } from '../docs/markets.js'; import * as Cl from '../docs/claude.js'; import * as K from '../docs/quick.js'; import { scan, order, advance, daily, CLASSIC, DAY } from '../bot/sim.mjs';
const json = f => JSON.parse(gunzipSync(readFileSync(f))), CUT = Date.parse('2023-11-15');
// 5-minute candles are stored as small whole-number steps; this puts them back
export function unpack(file) {
  const b = gunzipSync(readFileSync(file)), nl = b.indexOf(10), h = JSON.parse(b.subarray(0, nl)), n = h.n, k = 10 ** h.dp, raw = b.buffer.slice(b.byteOffset + nl + 1, b.byteOffset + b.length), A = Array.from({ length: 5 }, (_, i) => new Int32Array(raw, i * 4 * n, n)), v = new Float32Array(raw, 20 * n, n), out = new Array(n); let pc = 0, t = h.t0 - 3e5;
  for (let i = 0; i < n; i++) { const o = pc + A[1][i], c = o + A[2][i]; t += A[0][i] * 3e5; out[i] = [t, o / k, (Math.max(o, c) + A[3][i]) / k, (Math.min(o, c) - A[4][i]) / k, c / k, v[i]]; pc = c; } return out;
}
// All charts of one market. Trades are closed on the 5-minute candles. Stocks use real share prices before their token was listed (`small` = [candle, end]).
export function market(m, H, H5, H5B = '') {
  const own = `${H5}/${m.s}.bin.gz`, f5 = existsSync(own) ? own : `${H5B}/${m.s}.bin.gz`; if (!existsSync(f5)) return null; const all = unpack(f5), m5 = f5 === own ? all : all.filter(k => k[0] >= CUT), t0 = m5[0][0], ch = { '5m': m5 }; let small = null;
  const join = (old, ms) => { const cut = Math.ceil(t0 / ms) * ms; return [...old.filter(k => k[0] < cut), ...E.resample(m5, ms).filter(k => k[0] >= cut)]; };
  ch['15m'] = E.resample(m5, 9e5); ch['30m'] = E.resample(m5, 18e5);
  if (m.g === 'coin') { const f = `${H}/${m.t}_4h.json.gz`; if (f5 === own && !existsSync(f)) return null; const o = f5 === own ? json(f) : E.resample(all, 144e5); ch['1h'] = E.resample(m5, 36e5); ch['2h'] = E.resample(m5, 72e5); ch['4h'] = f5 === own ? join(o, 144e5) : o; ch['1d'] = f5 === own ? join(E.resample(o, DAY), DAY) : E.resample(all, DAY); }
  else if (m.g === 'stock' && existsSync(`${H}/Y_${m.t}_1h.json.gz`)) {
    const h = json(`${H}/Y_${m.t}_1h.json.gz`), d = json(`${H}/Y_${m.t}_1d.json.gz`).map(k => [Math.floor(k[0] / DAY) * DAY, ...k.slice(1)]); ch['1h'] = join(E.resample(h, 36e5), 36e5); ch['4h'] = join(E.resample(h, 144e5), 144e5); ch['1d'] = join(d, DAY);
    small = [...d.filter(k => k[0] + DAY <= h[0][0]).map(k => [k, k[0] + DAY]), ...h.filter(k => k[0] + 36e5 <= t0).map(k => [k, k[0] + 36e5]), ...m5.map(k => [k, k[0] + 3e5])];
  } else { ch['1h'] = E.resample(m5, 36e5); ch['4h'] = E.resample(m5, 144e5); ch['1d'] = E.resample(m5, DAY); }
  return { s: m.s, ch, small, starts: small ? Float64Array.from(small, x => x[0][0]) : Float64Array.from(m5, k => k[0]) };
}
const candle = (x, i) => x.small ? x.small[i] : [x.ch['5m'][i], x.starts[i] + 3e5], first = (a, t) => { let l = 0, r = a.length; while (l < r) { const m = (l + r) >> 1; if (a[m] < t) l = m + 1; else r = m; } return l; }, priceAt = (x, t) => candle(x, Math.max(0, first(x.starts, t) - 1))[0][4];
export function events(X, from, to, strats = [...CLASSIC, 'claude', 'quick']) {
  const ev = [], C = X.filter(x => M[x.s].g === 'coin' && x.ch['5m']), b4 = C.find(x => x.s === 'BTCUSDT')?.ch['4h']; for (const x of X) ev.push(...scan(x.s, x.ch['1d'], x.ch, from, to, strats, b4)); for (const x of C) ev.push(...sudden(x, b4, from, to));
  if (b4 && strats.includes('quick')) ev.push(...K.jumpSignals(C.map(x => ({ s: x.s, c5: x.ch['5m'], h1: x.ch['1h'], D: E.prepare(x.ch['1d'], DAY) })), b4, from, to)); return ev.sort(order);
}
// Sudden moves, entered one candle later, as the live bot would. Only moves that go with the trend of the coin and of Bitcoin
export function sudden(x, b4, from, to) { const c = x.ch['5m'], D = E.prepare(x.ch['1d'], DAY), at = new Map(c.map((k, i) => [k[0], i])), out = []; for (const j of E.jumps(c, D, from, to)) { const k = c[at.get(j.t)]; if (!k || j.vol < E.JUMP.vol || (b4 && !K.withTrend(x.ch['4h'], b4, j.t, j.px, j.d))) continue; const g = E.jumpPlan(j, k[4]); if (g) out.push({ t: j.t + 3e5, k: 'news', s: x.s, f: '5m', g, j }); } return out; }
export function race(X, ev, k, from, to, o = {}) {
  const by = Object.fromEntries(X.map(x => [x.s, x])), acc = E.newAccount(100, from), small = function* (s, a, b) { const x = by[s]; for (let i = first(x.starts, a); i < x.starts.length; i++) { const q = candle(x, i); if (q[1] > b) break; yield q; } }, why = {};
  const S = { on: true, lev: 10, risk: 1.5, ...o, syms: X.map(x => x.s) }, note = (a, x, r) => { if (a === 'signal') why[r] = (why[r] || 0) + 1; }, mine = ev.filter(e => e.k === k && e.t > from && e.t <= to), days = [];
  if (k !== 'claude') advance(acc, mine, to, S, small, note); else { // Claude also decides once a day
    const px = {}; let a = 0; for (let t = Math.floor(from / DAY) * DAY + DAY; t <= to; t += DAY) { let b = a; while (b < mine.length && mine[b].t <= t) b++; advance(acc, mine.slice(a, b), t, S, small, note); a = b; for (const x of X) if (x.starts[0] < t) px[x.s] = priceAt(x, t); if (!o.noDaily) daily(acc, { ...readings(X, t), px }, t, S, note); days.push([t, E.equity(acc, px)]); }
    advance(acc, mine.slice(a), to, S, small, note);
  } const n = acc.trades.length;
  for (const p of [...acc.pos]) E.closePos(acc, p, priceAt(by[p.sym], to), to, 'End of test'); return { ...E.stats(acc.trades, 100), acc, why, n, days };
}
// What Claude reads at midnight: every coin from its 4-hour candles, every stock from its weekday closes
const wd = t => { const w = new Date(t).getUTCDay(); return w > 0 && w < 6; };
export function readings(X, t) {
  const F = {}, K = {}; for (const x of X) { const n = M[x.s].t;
    if (M[x.s].g === 'coin') { const Q = x.Q ??= Cl.prepCoin(x.ch['4h']), ix = x.ix ??= new Map(x.ch['4h'].map((c, i) => [c[0] + 144e5, i])), i = ix.get(t); if (i !== undefined) F[n] = Q.at(i); }
    else if (M[x.s].g === 'stock' && wd(t - DAY)) { const D = x.wd ??= x.ch['1d'].filter(c => wd(c[0])), Q = x.Q ??= Cl.prepStock(D.map(c => [c[0] / DAY, c[4]])), ix = x.ix ??= new Map(D.map((c, i) => [c[0] + DAY, i])), i = ix.get(t), f = i === undefined ? null : Q.at(i); if (f) K[n] = { ...f, low: Math.min(...D.slice(i + 1 - Cl.PLAYS.dip.low, i + 1).map(c => c[3])) }; }
  } return { F, K };
}
// The markets of the test: every coin with price history, and the stocks with a long history
export function load(H, H5, H5B) { const S21 = Object.keys(JSON.parse(readFileSync(new URL('../docs/prehistory.json', import.meta.url)))); return MARKETS.filter(m => m.g === 'coin' || S21.includes(m.t)).map(m => market(m, H, H5, H5B)).filter(Boolean); }
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [, , H, H5, H5B, save] = process.argv, d = x => Date.parse(x), P = [['2024–25', d('2024-01-01'), d('2026-01-01')], ['2026', d('2026-01-01'), d('2026-12-31')]], X = load(H, H5, H5B), ev = events(X, P[0][1], P[1][2]), rows = [], count = g => X.filter(x => M[x.s].g === g).length;
  console.log(count('coin'), 'coins', count('stock'), 'stocks', ev.length, 'signals', Math.round(process.memoryUsage().heapUsed / 1e6), 'MB');
  for (const k of [...CLASSIC, 'news', 'quick', 'claude']) { const r = P.map(([, a, b]) => race(X, ev, k, a, b)), h = r[1].acc.trades.map(t => (t.close - t.open) / 36e5).sort((a, b) => a - b), mg = r[1].acc.trades.map(t => t.margin).sort((a, b) => a - b); rows.push({ st: k, a: Math.round(r[0].end), b: Math.round(r[1].end), dd: Math.round(Math.max(r[0].dd, r[1].dd)), win: Math.round(r[1].win), n: r[1].n, n0: r[0].n, missed: (r[0].why['Not enough free balance'] || 0) + (r[1].why['Not enough free balance'] || 0), hours: Math.round(h[h.length >> 1]) }); }
  console.table(rows); if (save) writeFileSync(new URL('../docs/backtest.json', import.meta.url), JSON.stringify({ made: new Date().toISOString().slice(0, 10), coins: count('coin'), stocks: count('stock'), mine: rows.sort((x, y) => y.b - x.b) }));
}
