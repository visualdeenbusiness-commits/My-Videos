// Moves a demo account forward in time, in the exact order things happened.
// The live bot and the past-price test both use this file, so a test result means the same thing as a live one.
import * as E from '../docs/engine.js'; import * as X from '../docs/claude.js'; import * as K from '../docs/quick.js'; import { M } from '../docs/markets.js';
export const CHARTS = ['5m', '15m', '30m', '1h', '2h', '4h', '1d'], CLASSIC = ['ict', 'trend', 'all', 'swing'], DAY = 864e5, WEEK = 6048e5;
const rank = Object.fromEntries(CHARTS.map((f, i) => [f, i]));
// Earlier first. When several charts speak at the same moment, the biggest chart goes first.
export const order = (a, b) => a.t - b.t || rank[b.f] - rank[a.f];

// Every signal one market gave after `from` and up to `to`. charts = { '5m': finished candles, ... }
// The trend check and the Quick strategy also need the 4-hour candles of Bitcoin (b4) and of this market (c4)
export function scan(s, day, charts, from, to, strats = CLASSIC, b4 = null, c4 = charts['4h']) {
  const out = [], coin = M[s]?.g === 'coin', fast = coin && b4 && c4?.length > 200 && strats.includes('quick'); let D, W, q4;
  for (const f of CHARTS) {
    const c = charts[f], ms = E.TF[f]; if (!c || c.length < 212 || c.at(-1)[0] + ms <= from) continue;
    D ??= E.prepare(day, DAY); W ??= E.prepare(E.resample(day, WEEK), WEEK); const P = E.prepare(c, ms);
    const Q = f === X.PLAYS.brk.tf && strats.includes('claude') && coin ? X.prepCoin(c) : null, B = fast && f in K.BREAK.calm ? q4 ??= X.prepCoin(c4) : null;
    for (let i = c.length - 1; i > 210 && c[i][0] + ms > from; i--) { const t = c[i][0] + ms; if (t <= to) for (const k of strats) { const g = k === 'quick' ? B && K.quickBreak(P, i, B, b4, D, f) : k === 'claude' ? Q && X.breakout(P, Q, i, E.dayRange(D, t)) : E.signal(P, i, D, W, k); if (g && (!E.WITH.includes(k) || E.leans(coin, c4 || [], b4, t, g.entry, g.d))) out.push({ t, k, s, f, g }); } }
  }
  return out;
}
// Stocks: ICT lost there in both test years, and the others were not steady, so ICT stays out and the rest trade small.
// Sudden moves in gold and the euro lost in all three test years, so the News strategy leaves them alone.
export const weight = (k, s, g) => { const x = M[s]?.g; if (k === 'claude' || k === 'quick') return g.w; if (k === 'news') return x === 'coin' ? 1 : /^(PAXG|EUR)/.test(s) ? 0 : E.RULES.small; return x !== 'stock' ? g.w : k === 'ict' ? 0 : E.RULES.small; };
// How much of the account one trade may use. Everything grows with the balance. The smallest trade never gets smaller than it was at the start,
// but it shrinks while a lot of the money is in trades, so the next signals still find room.
export const sizes = (acc, o, risk) => { const R = E.RULES, free = (acc.cash - acc.pos.reduce((q, p) => q + p.margin, 0)) / acc.cash; return { lev: o.lev, risk, autoLev: true, minM: Math.max(acc.start, acc.cash) * R.least.find(x => free > x[0])[1], maxM: R.most, room: R.room }; };
// Why a signal was not taken, or 'Opened'. There is no limit on open trades: a strategy only skips a market where it already has one.
export function take(acc, e, o) {
  const w = (o.weight || weight)(e.k, e.s, e.g); if (!w) return 'Not a market for this strategy';
  if (!o.on) return 'Bot is off'; if (acc.pos.some(p => p.sym === e.s)) return 'Already in a trade'; if (e.g.play === 'jump' && acc.trades.slice(-80).some(p => p.sym === e.s && p.play === 'jump' && e.t - p.open < K.JUMP.rest)) return 'Already traded this jump'; if (e.k === 'news' && [...acc.pos, ...acc.trades.slice(-12)].filter(p => p.d === e.g.d && e.t - (p.t ?? p.open) < 36e5).length >= E.JUMP.crowd) return 'Enough trades on this news';
  return E.openPos(acc, e.s, { ...e.g, w }, e.g.entry, e.t, { ...sizes(acc, o, o.risk * w), tf: e.f }) ? 'Opened' : 'Not enough free balance';
}
// small(s, from, to) lists the small candles of a market that finished by `to`, each as [candle, end time]
export function exits(acc, to, small, on) { for (const p of [...acc.pos]) for (const [c, end] of small(p.sym, p.last, to)) { const x = E.checkExit(acc, p, c, end); if (x) { on('close', x); break; } } }
export function advance(acc, events, to, o, small, on = () => { }) { for (const e of events) { exits(acc, e.t, small, on); on('signal', e, take(acc, e, o)); } exits(acc, to, small, on); }
// Claude's decision once a day, right after the daily candle closes. F = coin readings, K = stock readings (with `low`, the lowest price of its last days), px = prices now.
export function daily(acc, { F, K, px }, t, o, on = () => { }) {
  const m = X.mood(F), rk = X.stockRank(K), L = []; if (!m) return null; const syms = o.syms || Object.keys(px), id = Object.fromEntries(syms.map(s => [M[s]?.t, s]));
  for (const p of [...acc.pos]) { const n = M[p.sym]?.t; if (!px[p.sym]) continue;
    if (p.play === 'strong') { const why = X.coinExit(n, F[n], m); if (why) on('close', E.closePos(acc, p, px[p.sym], t, why)); }
    // After the bounce the stop follows under the lowest price of the last days
    else if (p.play === 'dip' && K[n]) { if (K[n].rsi > 60) p.ran = 1; if (p.ran && K[n].low > p.stop && K[n].low < px[p.sym]) E.moveStop(p, K[n].low, t); } }
  for (const [n, s] of Object.entries(id)) { const g = M[s].g === 'coin' ? X.coinPlan(n, F[n], m) : M[s].g === 'stock' ? X.stockPlan(n, K[n], rk) : null; if (g && px[s]) L.push([s, g]); }
  for (const [s, g] of L.sort((a, b) => b[1].score - a[1].score)) { const moved = (px[s] - g.entry) / (g.entry - g.stop), e = { k: 'claude', s, f: X.PLAYS[g.play].tf, t, g: { ...g, stop: g.stop + px[s] - g.entry, entry: px[s], tg: [1, 2, 3, 4].map(n => px[s] + (g.entry - g.stop) * n) } }; on('signal', e, moved > .5 || moved < -.7 ? 'Price already moved' : take(acc, e, o)); }
  return { m, rk };
}
