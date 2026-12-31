// Moves a demo account forward in time, in the exact order things happened.
// The live bot and the past-price test both use this file, so a test result means the same thing as a live one.
import * as E from '../docs/engine.js'; import { M } from '../docs/markets.js';
export const CHARTS = ['5m', '15m', '30m', '1h', '4h', '1d'], CLASSIC = ['ict', 'trend', 'all', 'swing'], DAY = 864e5, WEEK = 6048e5;
const rank = Object.fromEntries(CHARTS.map((f, i) => [f, i]));
// Earlier first. When several charts speak at the same moment, the biggest chart goes first.
export const order = (a, b) => a.t - b.t || rank[b.f] - rank[a.f];

// Every signal one market gave after `from` and up to `to`. charts = { '5m': finished candles, ... }
export function scan(s, day, charts, from, to, strats = CLASSIC) {
  const out = []; let D, W;
  for (const f of CHARTS) {
    const c = charts[f], ms = E.TF[f]; if (!c || c.length < 212 || c.at(-1)[0] + ms <= from) continue;
    D ??= E.prepare(day, DAY); W ??= E.prepare(E.resample(day, WEEK), WEEK); const P = E.prepare(c, ms);
    for (let i = c.length - 1; i > 210 && c[i][0] + ms > from; i--) { const t = c[i][0] + ms; if (t <= to) for (const k of strats) { const g = E.signal(P, i, D, W, k); if (g) out.push({ t, k, s, f, g }); } }
  }
  return out;
}
// Stocks: ICT lost there in both test years, and the others were not steady, so ICT stays out and the rest trade small.
// Sudden moves in gold and the euro lost in all three test years, so the News strategy leaves them alone.
export const weight = (k, s, g) => { const x = M[s]?.g; if (k === 'news') return x === 'coin' ? 1 : /^(PAXG|EUR)/.test(s) ? 0 : E.RULES.small; return x !== 'stock' ? g.w : k === 'ict' ? 0 : E.RULES.small; };
// How much of the account one trade may use
export const sizes = (acc, o, risk) => ({ lev: o.lev, risk, autoLev: true, minM: acc.start * E.RULES.minMargin, maxM: E.RULES.maxMargin, room: E.RULES.room });
// Why a signal was not taken, or 'Opened'. There is no limit on open trades: a strategy only skips a market where it already has one.
export function take(acc, e, o) {
  const w = (o.weight || weight)(e.k, e.s, e.g); if (!w) return 'Not a market for this strategy';
  if (!o.on) return 'Bot is off'; if (acc.pos.some(p => p.sym === e.s)) return 'Already in a trade'; if (e.k === 'news' && [...acc.pos, ...acc.trades.slice(-12)].filter(p => p.d === e.g.d && e.t - (p.t ?? p.open) < 36e5).length >= E.JUMP.crowd) return 'Enough trades on this news';
  return E.openPos(acc, e.s, { ...e.g, w }, e.g.entry, e.t, { ...sizes(acc, o, o.risk * w), tf: e.f }) ? 'Opened' : 'Not enough free balance';
}
// small(s, from, to) lists the small candles of a market that finished by `to`, each as [candle, end time]
export function exits(acc, to, small, on) { for (const p of [...acc.pos]) for (const [c, end] of small(p.sym, p.last, to)) { const x = E.checkExit(acc, p, c, end); if (x) { on('close', x); break; } } }
export function advance(acc, events, to, o, small, on = () => { }) { for (const e of events) { exits(acc, e.t, small, on); on('signal', e, take(acc, e, o)); } exits(acc, to, small, on); }
