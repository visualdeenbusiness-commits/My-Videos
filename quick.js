// The Quick strategy: fast trades on short charts. Both kinds were tested on 112 coins since 2020, also on coins that were taken off the exchange later.
//   Jump            5-minute chart            one of the most traded coins suddenly rises far more than in a normal hour, close to its 20-day high. Such moves often go on for a day or two.
//   Quick breakout  15-minute, 1 and 2 hours  a calm coin leaves its range while trading picks up
// Both only go the way Bitcoin is leaning. A trade that is not winning after six hours is closed.
// Candles are [time, open, high, low, close, volume, volume in dollars].
import { RULES, MANAGE, dayRange } from './engine.js'; import { levels } from './claude.js';
const H = 2, L = 3, C = 4, M5 = 3e5, H1 = 36e5, H4 = 144e5, DAYS20 = 120, money = k => k[6] ?? k[5];
export const JUMP = {
  wins: [[6, 5], [12, 4]], // at least 5 times the normal noise in 30 minutes, or 4 times in an hour
  market: 2,               // the average coin moved less than this at the same time
  near: .6, wild: .15,     // place in the 20-day range (-1 = lowest, 1 = highest), and the widest normal day allowed
  top: 30,                 // only coins among the 30 most traded of the last week. Below that, jumps lost money
  k: .75, soon: 6 * H1, till: 48 * H1, rest: 12 * H1 // stop in normal days, hours to start winning, last moment, pause before the same coin again
};
export const BREAK = { calm: { '15m': .035, '1h': .05, '2h': .06 }, look: 20, k: 2, soon: 6 * H1, w: .33 }; // w = part of the full risk
// Last candle that had finished by time t (-1 when there is none)
export const lastAt = (c, ms, t) => { let a = 0, b = c.length - 1, r = -1; while (a <= b) { const m = (a + b) >> 1; if (c[m][0] + ms <= t) { r = m; a = m + 1; } else b = m - 1; } return r; };
// Where a price sits between the lowest (-1) and the highest (1) of the last n candles up to j
export const place = (c, j, n, px) => { if (j + 1 < n) return NaN; let h = -Infinity, l = Infinity; for (let i = j - n + 1; i <= j; i++) { if (c[i][H] > h) h = c[i][H]; if (c[i][L] < l) l = c[i][L]; } return h > l ? (px - l) / (h - l) * 2 - 1 : 0; };
// Bitcoin's side: its last finished 4-hour close in its own 20-day range
export const btcSide = (b4, t) => { const j = lastAt(b4, H4, t); return j < 0 ? NaN : place(b4, j, DAYS20, b4[j][C]); };
// Does a trade go with the coin's own 20-day side and with Bitcoin's?
export const withTrend = (c4, b4, t, px, d) => place(c4, lastAt(c4, H4, t), DAYS20, px) * d > 0 && btcSide(b4, t) * d > 0;

// The noise of one normal 5-minute candle over the last days, and how big the last k candles were next to it
const made = new WeakMap(); export function prepFast(c) {
  let P = made.get(c); if (P) return P; const n = c.length, lc = new Float64Array(n), noise = new Float64Array(n).fill(NaN), a = 1 - Math.pow(.5, 1 / 288); let s = 0, w = 0;
  for (let i = 0; i < n; i++) { lc[i] = Math.log(c[i][C]); if (!i) continue; const r = lc[i] - lc[i - 1]; s = s * (1 - a) + r * r * a; w = w * (1 - a) + a; if (i >= 576 && s > 0) noise[i] = Math.sqrt(s / w); }
  P = { c, n, noise, z: (i, k) => i < k ? NaN : (lc[i] - lc[i - k]) / (noise[i] * Math.sqrt(k)) }; made.set(c, P); return P;
}
// Jumps of all coins together, because a jump counts only when it stands out from the other coins.
// list = [{ s, c5, h1, D, from }]: finished 5-minute candles, hourly candles, the engine's prepared day chart, and where to start looking. b4 = Bitcoin's 4-hour candles
export function jumpSignals(list, b4, from, to) {
  const J = JUMP, out = [], P = list.map(x => prepFast(x.c5)), all = new Map(), ranks = new Map(), sides = new Map(), once = (m, k, f) => { if (!m.has(k)) m.set(k, f()); return m.get(k); };
  const market = (t, k) => once(all, t + ':' + k, () => { let s = 0, n = 0; for (const p of P) { const i = lastAt(p.c, M5, t); if (i < 0 || p.c[i][0] + M5 !== t) continue; const z = p.z(i, k); if (Number.isFinite(z)) { s += Math.max(-15, Math.min(15, z)); n++; } } return n >= 5 ? s / n : NaN; });
  const rank = (t, s) => { const h = Math.floor(t / H1) * H1; return once(ranks, h, () => new Map(list.map(x => { const j = lastAt(x.h1, H1, h); let q = 0; for (let i = Math.max(0, j - 167); i <= j; i++) q += money(x.h1[i]); return [x.s, j < 0 || h - x.h1[j][0] > 3 * H1 ? -1 : q]; }).sort((a, b) => b[1] - a[1]).map((x, i) => [x[0], i + 1]))).get(s); };
  const btc = t => { const j = lastAt(b4, H4, t); return once(sides, j, () => btcSide(b4, t)); };
  list.forEach((x, q) => { const p = P[q], c = p.c, f = x.from ?? from; for (let i = p.n - 1; i >= 576 && c[i][0] + M5 > f; i--) {
    const t = c[i][0] + M5; if (t > to) continue; const hit = J.wins.find(([k, z]) => p.z(i, k) >= z && market(t, k) < J.market); if (!hit || !(btc(t) > 0)) continue;
    const px = c[i][C], range = dayRange(x.D, t); if (!(range < J.wild) || !(place(x.h1, lastAt(x.h1, H1, t), 480, px) > J.near) || !(rank(t, x.s) <= J.top)) continue;
    const risk = Math.max(J.k * p.noise[i] * Math.sqrt(288), RULES.minMove) * px;
    out.push({ t, k: 'quick', s: x.s, f: '5m', g: { play: 'jump', d: 1, entry: px, stop: px - risk, risk, range, w: 1, soon: J.soon, till: J.till, tg: [1, 2, 3, 4].map(n => px + risk * n), t, why: [`Rose ${(px / c[i - hit[0]][C] * 100 - 100).toFixed(1)}% in ${hit[0] * 5} minutes, about ${Math.round(p.z(i, hit[0]))} times its normal move`, 'It moves much more than the other coins', 'Close to its 20-day high, and one of the most traded coins', 'Bitcoin is in the upper half of its 20-day range'] } });
  } }); return out;
}
// Quick breakout: P = the engine's prepared chart, i = the candle that just closed, Q = prepCoin of the coin's 4-hour candles, b4 = Bitcoin's 4-hour candles, D = the prepared day chart
export function quickBreak(P, i, Q, b4, D, f) {
  const o = BREAK, c = P.c, px = c[i][C], was = c[i - 1]?.[C]; if (i < o.look + 30) return null; const [hi, lo] = levels(c, i, o.look), [h1, l1] = levels(c, i - 1, o.look), d = px > hi && was <= h1 ? 1 : px < lo && was >= l1 ? -1 : 0; if (!d) return null;
  const t = c[i][0] + P.tfMs, range = dayRange(D, t); if (!(range < o.calm[f]) || !withTrend(Q.c, b4, t, px, d) || !(Q.at(lastAt(Q.c, H4, t))?.volu > 0)) return null;
  const risk = Math.max(o.k * P.atr[i], RULES.minMove * px), half = d > 0 ? 'upper' : 'lower';
  return { play: 'quick', d, entry: px, stop: px - d * risk, risk, range, w: o.w, soon: o.soon, ...MANAGE.quick, tg: [1, 2, 3, 4].map(n => px + d * risk * n), t, why: [`Broke ${d > 0 ? 'above' : 'below'} its last ${o.look} candles`, 'More trading than normal in the last 3 days', `The coin and Bitcoin are both in the ${half} half of their 20-day range`, 'A calm coin, so the stop can stay close'] };
}
