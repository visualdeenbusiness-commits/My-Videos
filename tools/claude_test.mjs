// Replays Claude's strategy on past prices with the same money rules as the live bot.
import { readFileSync, readdirSync } from 'node:fs'; import { gunzipSync } from 'node:zlib'; import { pathToFileURL } from 'node:url';
import * as E from '../docs/engine.js'; import * as X from '../docs/claude.js';
const H4 = 144e5, DAY = 864e5, load = p => JSON.parse(gunzipSync(readFileSync(p)));
export const STOCKS = 'AAPL MSFT GOOGL AMZN META NVDA TSLA AMD NFLX AVGO INTC CSCO ORCL CRM ADBE QCOM TXN MU IBM JPM BAC GS V MA PYPL WMT COST HD NKE MCD SBUX KO PEP PG JNJ PFE MRK LLY UNH XOM CVX BA CAT GE F GM DIS T VZ COIN MSTR PLTR UBER SNAP BABA TSM SHOP HOOD SMCI ARM'.split(' ');
export function world(dir, coins, stocks = STOCKS) {
  const W = { coin: {}, stock: {} }; coins ??= readdirSync(dir).filter(f => f.endsWith('_4h.json.gz') && f !== 'PAXG_4h.json.gz').map(f => f.slice(0, -11));
  for (const s of coins) { let c = load(`${dir}/${s}_4h.json.gz`); if (s === 'LUNA') c = c.filter(k => k[0] < Date.parse('2022-05-09')); const P = X.prepCoin(c); P.ix = new Map(c.map((k, i) => [k[0] + H4, i])); W.coin[s] = P; }
  for (const s of stocks) { const c = load(`${dir}/Y_${s}_1d.json.gz`).map(k => [Math.floor(k[0] / DAY) * DAY, ...k.slice(1)]), P = X.prepStock(c.map(k => [k[0], k[4]])); P.c = c; P.ix = new Map(c.map((k, i) => [k[0] + DAY, i])); W.stock[s] = P; }
  return W;
}
export function run(W, from, to, o = {}) {
  const acc = E.newAccount(o.cash || 100, from), step = (o.every || 24) * 36e5, scale = o.scale || 1, L = { ...X.LIMITS, ...o.limits }, days = [], px = {}; let mood = null, last = 0;
  const open = (sym, coin, g, price, t) => { if (o.skip?.includes(g.play) || acc.pos.length >= L.maxPos || acc.pos.some(p => p.sym === sym)) return; const heat = acc.pos.reduce((q, p) => q + Math.max(0, (p.entry - p.stop) * p.d) * p.qty, 0) / acc.cash * 100, risk = Math.min(g.risk * scale, L.heat * scale - heat); if (risk < g.risk * scale * .35) return; const p = E.openPos(acc, sym, g, price, t, { lev: o.lev || 10, risk, autoLev: true, minM: acc.start * E.RULES.minMargin }); if (p) { p.play = g.play; p.coin = coin; } };
  const done = (p, r) => { r.play = p.play; };
  for (let t = Math.ceil(from / H4) * H4; t <= to; t += H4) {
    for (const p of [...acc.pos]) { const P = W.coin[p.coin] || W.stock[p.coin], i = P.ix.get(t); if (i === undefined) continue; const k = P.c[i]; if (k[0] < p.t) continue; px[p.sym] = k[4]; const r = E.checkExit(acc, p, k, t); if (r) done(p, r); }
    const cands = [];
    if ((t - (o.phase || 0) * 36e5) % step === 0) {
      const F = {}; for (const [s, P] of Object.entries(W.coin)) { const i = P.ix.get(t); if (i !== undefined) { F[s] = P.at(i); px[s] = P.px[i]; } } mood = X.mood(F);
      for (const p of [...acc.pos]) if (W.coin[p.coin]) { const why = X.coinExit(p, F[p.coin], mood, t) || (F[p.coin] === undefined && t - p.last > 3 * DAY ? 'Stopped trading' : null); if (why) done(p, E.closePos(acc, p, px[p.sym], t, why)); }
      for (const s in F) { const g = X.coinPlan(s, F[s], mood); if (g) cands.push([s, g]); }
    }
    if (t % DAY === 0) {
      const F = {}; for (const [s, P] of Object.entries(W.stock)) { const i = P.ix.get(t); if (i !== undefined) { F[s] = P.at(i); px[s] = P.px[i]; } }
      if (Object.keys(F).length > 5) { const rk = X.stockRank(F); for (const p of [...acc.pos]) if (W.stock[p.coin]) { const why = X.stockExit(F[p.coin]); if (why) done(p, E.closePos(acc, p, px[p.sym], t, why)); } for (const s in F) { const g = X.stockPlan(s, F[s], rk); if (g) cands.push([s, g]); } }
      days.push([t, E.equity(acc, px)]);
    }
    for (const [s, g] of cands.sort((a, b) => b[1].score - a[1].score)) open(s, s, g, px[s], t);
    if (acc.cash < 5) break;
  }
  for (const p of [...acc.pos]) done(p, E.closePos(acc, p, px[p.sym] ?? p.entry, to, 'End of test')); return { acc, days };
}
export function report(R, label = '') {
  const v = R.days.map(d => d[1]), r = v.slice(1).map((x, i) => Math.log(x / v[i])), m = r.reduce((a, b) => a + b, 0) / r.length, sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / r.length), T = R.acc.trades; let pk = 0, dd = 0; for (const x of v) { pk = Math.max(pk, x); dd = Math.max(dd, 1 - x / pk); }
  const by = {}; for (const t of T) { const b = by[t.play] ??= { n: 0, w: 0, p: 0 }; b.n++; b.w += t.pnl > 0; b.p += t.pnl; } const yr = {}; for (const [t, e] of R.days) yr[new Date(t - 1).getUTCFullYear()] = e; let prev = R.acc.start; const ys = Object.entries(yr).map(([y, e]) => { const s = `${y}:${((e / prev - 1) * 100).toFixed(0)}%`; prev = e; return s; }).join(' ');
  return { label, end: v.at(-1), dd, sharpe: m / sd * Math.sqrt(365), n: T.length, win: T.filter(t => t.pnl > 0).length / T.length, text: `${label.padEnd(26)} $${v.at(-1).toFixed(0).padStart(5)} dd${(dd * 100).toFixed(0).padStart(3)}% sharpe ${(m / sd * Math.sqrt(365)).toFixed(2)} n${T.length} win${(T.filter(t => t.pnl > 0).length / T.length * 100).toFixed(0)}% liq${T.filter(t => t.how === 'Liquidated').length} | ${ys} | ${Object.entries(by).map(([k, b]) => `${k} n${b.n} w${(b.w / b.n * 100).toFixed(0)}% $${b.p.toFixed(0)}`).join(', ')}` };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const W = world(process.argv[2]), d = x => Date.parse(x), PR = [['18-20', '2018-06-01', '2021-01-01'], ['21-23', '2021-01-01', '2024-01-01'], ['24-25', '2024-01-01', '2026-01-01']];
  for (const [l, o] of [['12h', {}], ['24h', { every: 24 }], ['strength only', { skip: ['leader', 'dip', 'weak'] }], ['strength+leader', { skip: ['dip', 'weak'] }], ['no weak', { skip: ['weak'] }], ['no dip', { skip: ['dip'] }], ['12h x1.3', { scale: 1.3 }]]) for (const [n, a, b] of PR) console.log(report(run(W, d(a), d(b), o), `${l} ${n}`).text);
}
