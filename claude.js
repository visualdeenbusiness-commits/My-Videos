// Claude's strategy: three kinds of trades. Each one was tested alone on prices since 2018, also with coins that died later.
//   Breakout     4-hour chart  a calm coin leaves its range the way it was already going, while trading picks up
//   Strong coin  1-day chart   one of the ten most traded coins, near its 20-day high, with rising volume
//   Stock dip    1-day chart   a very sharp drop in one of the strongest stocks; after the bounce the trade may keep running
// The stop is two normal moves away, every trade risks the same small part of the account, and winners are left to run.
// Candles are [time, open, high, low, close, volume, volume in dollars].
import { RULES, MANAGE } from './engine.js';
const DAY = 864e5, H4 = 144e5, C = 4, money = k => k[6] ?? k[5];
export const PLAYS = {
  // calm: normal days move less than this, and the breakout gets the full risk. Up to `wild` it still earned a little, so it gets a small part. Above that it lost.
  brk: { name: 'Breakout', tf: '4h', calm: .05, wild: .06, look: 20, k: 2 },
  strong: { name: 'Strong coin', tf: '1d', top: 10, k: 2 },
  dip: { name: 'Stock dip', tf: '1d', top: .8, rsi: 5, k: 2, low: 5 }
};

// RSI(2) on closes spaced one day apart, ending at i
export function rsi2(px, i, step) { let n = Math.min(40, Math.floor(i / step)), g = 0, l = 0, k = 0; for (let j = n; j > 0; j--) { const d = px[i - (j - 1) * step] - px[i - j * step], q = Math.min(++k, 2); g = (g * (q - 1) + Math.max(d, 0)) / q; l = (l * (q - 1) + Math.max(-d, 0)) / q; } return l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l); }
const vols = (px, half, per, warm) => { const o = new Float64Array(px.length), a = 1 - Math.pow(.5, 1 / half); let s = 0, w = 0; for (let i = 1; i < px.length; i++) { const r = Math.log(px[i] / px[i - 1]); s = s * (1 - a) + r * r * a; w = w * (1 - a) + a; o[i] = i >= warm ? Math.sqrt(s / w * per) : NaN; } return o; };

// Coins: 4-hour candles in, readings for any candle out
//   vol = a normal day's move, pos = place in the 20-day range from -1 to 1, volu = are the last 3 days busier than the last 30, z20 = the 20-day trend
export function prepCoin(c) {
  const n = c.length, px = c.map(k => k[C]), P = { c, n, px, vol: vols(px, 66, 6, 60) }, sum = f => { const o = new Float64Array(n + 1); for (let i = 0; i < n; i++) o[i + 1] = o[i] + f(i); return o; };
  const sp = sum(i => px[i]), sv = sum(i => money(c[i])), sl = sum(i => Math.log(money(c[i]) + 1)), av = (s, i, k) => (s[i + 1] - s[i + 1 - k]) / k;
  P.at = i => {
    if (i < 360 || !(P.vol[i] > 0)) return null; let h = -Infinity, l = Infinity; for (let j = i - 119; j <= i; j++) { h = Math.max(h, c[j][2]); l = Math.min(l, c[j][3]); }
    return { px: px[i], vol: P.vol[i], pos: h > l ? (px[i] - l) / (h - l) * 2 - 1 : 0, volu: Math.log(av(sv, i, 18) + 1) - Math.log(av(sv, i, 180) + 1), ma50: px[i] / av(sp, i, 300) - 1, liq: av(sl, i, 180), z20: Math.log(px[i] / px[i - 120]) / (P.vol[i] * Math.sqrt(20)) };
  }; return P;
}
// Stocks: one close per trading day
export function prepStock(d) {
  const px = d.map(k => k[1]), n = px.length, vol = vols(px, 11, 1, 20), s = new Float64Array(n + 1); for (let i = 0; i < n; i++) s[i + 1] = s[i] + px[i];
  return { d, n, px, at: i => i < 200 ? null : { px: px[i], vol: vol[i], rsi: rsi2(px, i, 1), ma200: px[i] / ((s[i + 1] - s[i - 199]) / 200) - 1, r160: Math.log(px[i] / px[i - 160]) } };
}
// The mood: Bitcoin's trend and how many coins are above their own 50-day average. `ok` is false when both are down.
export function mood(coins) { const L = Object.entries(coins).filter(x => x[1]), b = coins.BTC; if (!b || L.length < 5) return null; const breadth = L.filter(x => x[1].ma50 > 0).length / L.length * 2 - 1, rank = {}; L.sort((x, y) => y[1].liq - x[1].liq).forEach((x, i) => { rank[x[0]] = i + 1; }); return { z20: b.z20, breadth, rank, ok: b.z20 > 0 || breadth > 0 }; }
export function stockRank(stocks) { const L = Object.entries(stocks).filter(x => x[1]).sort((a, b) => a[1].r160 - b[1].r160), o = {}; L.forEach((x, i) => { o[x[0]] = (i + 1) / L.length; }); return o; }

// Breakout: P = the engine's prepared 4-hour candles, Q = prepCoin of the same candles, i = the candle that just closed, range = a normal day's range
export function levels(c, i, n = PLAYS.brk.look) { let hi = -Infinity, lo = Infinity; for (let j = i - n; j < i; j++) { hi = Math.max(hi, c[j][2]); lo = Math.min(lo, c[j][3]); } return [hi, lo]; }
export function breakout(P, Q, i, range) {
  const B = PLAYS.brk, c = P.c; if (!(range < B.wild) || i < 361) return null; const px = c[i][C], was = c[i - 1][C], [hi, lo] = levels(c, i), [h1, l1] = levels(c, i - 1), d = px > hi && was <= h1 ? 1 : px < lo && was >= l1 ? -1 : 0; if (!d) return null;
  const f = Q.at(i), risk = B.k * P.atr[i]; if (!f || !(f.pos * d > 0) || !(f.volu > 0) || risk / px < RULES.minMove) return null;
  return { play: 'brk', d, entry: px, stop: px - d * risk, risk, range, w: range < B.calm ? 1 : RULES.small, ...MANAGE.claude, tg: [1, 2, 3, 4].map(n => px + d * risk * n), t: c[i][0] + H4, why: [d > 0 ? 'Broke above its highest price of the last 3 days' : 'Broke below its lowest price of the last 3 days', 'More trading than normal in the last 3 days', d > 0 ? 'Already in the upper half of its 20-day range' : 'Already in the lower half of its 20-day range', range < B.calm ? 'A calm coin, so the stop can stay close' : 'A livelier coin, so the trade is small'] };
}
const plan = (play, f, score, why) => { const p = PLAYS[play]; return { play, d: 1, score, entry: f.px, stop: f.px * (1 - p.k * f.vol), w: 1, tg: true, why }; };
const strong = f => f.pos > .5 && f.volu > 0;
export const coinPlan = (sym, f, m) => f && m?.ok && m.rank[sym] <= PLAYS.strong.top && strong(f) ? plan('strong', f, 1 + f.pos, ['One of the ten most traded coins', 'Close to its 20-day high', 'More trading than normal in the last 3 days']) : null;
export const stockPlan = (sym, f, rk) => f && rk[sym] > PLAYS.dip.top && f.ma200 > 0 && f.rsi < PLAYS.dip.rsi ? plan('dip', f, rk[sym], ['One of the strongest stocks of the last 8 months', 'It fell very fast in the last days', 'Still above its 200-day average']) : null;
// Why an open Strong coin trade should be closed now, or null to keep it
export const coinExit = (sym, f, m) => !f || !m ? null : !m.ok ? 'Market mood turned' : !strong(f) || m.rank[sym] > PLAYS.strong.top * 1.5 ? 'Strength faded' : null;
// Why there is no trade on a market right now, in a few words. r = { coin | stock, f = its reading, range = a normal day's range, rank, ok = the mood, hi, lo = highest and lowest of the last 3 days }
const price = x => x.toLocaleString('en-US', { maximumSignificantDigits: x >= 1000 ? 6 : 4 });
export function waits(r) {
  if (r.coin) return !r.f || !(r.range > 0) ? 'Too new, not enough price history' : r.ok && r.rank <= PLAYS.strong.top && strong(r.f) ? 'Strong now, may be bought at the next daily check' : !(r.range < PLAYS.brk.wild) ? `Too wild now: ${(r.range * 100).toFixed(1)}% a day, needs under 6%` : !(r.f.volu > 0) ? 'Quiet, less trading than normal' : r.f.pos > 0 ? `Ready, buys above ${price(r.hi)}` : `Ready, shorts below ${price(r.lo)}`;
  if (r.stock) return !r.f ? 'Too new, not enough price history' : !(r.rank > PLAYS.dip.top) || !(r.f.ma200 > 0) ? 'Not one of the strongest stocks now' : 'Strong, waits for a sharp drop';
  return 'No rule made money here in the tests';
}
