// Claude's strategy: four small, separately tested edges and a "market mood" switch.
//   1 Strength  coins near their 20-day high with rising volume, only while the whole market is healthy
//   2 Leader dip  a sharp 1-2 day drop in one of the strongest stocks
//   3 Coin dip  a short pullback in a rising coin while Bitcoin's long trend is up
//   4 Weak drift  short coins that are weak but not yet oversold, only while the market is unhealthy
// Every rule was chosen on data up to 2025. Candles are [time, open, high, low, close, volume in dollars].
const DAY = 864e5, C = 4, V = 5, clip = (x, a, b) => Math.max(a, Math.min(b, x));
// k = how many normal days' moves away the safety stop sits; risk = % of the account lost if it is hit
export const PLAYS = {
  strength: { name: 'Strength', d: 1, risk: 3.75, k: 5, why: 'Near its 20-day high with rising volume in a healthy market' },
  leader: { name: 'Leader dip', d: 1, risk: 3, k: 6.7, why: 'Sharp short dip in one of the strongest stocks' },
  dip: { name: 'Coin dip', d: 1, risk: 2.25, k: 6.6, days: 7, why: 'Short pullback in a rising coin while Bitcoin’s long trend is up' },
  weak: { name: 'Weak drift', d: -1, risk: 1.5, k: 5, why: 'Weak coin in an unhealthy market, but not oversold yet' }
};
export const LIMITS = { maxPos: 12, heat: 45, topCoins: 10, topStocks: .8 };
// Marks on the chart, one to four normal days' moves away. They show progress; these trades close by rule, because fixed targets and trailing stops did worse in every test.
export const marks = (g, px) => [1, 2, 3, 4].map(n => px + g.d * n * Math.abs(px - g.stop) / PLAYS[g.play].k);

// RSI(2) on closes spaced one day apart, ending at i
export function rsi2(px, i, step) { let n = Math.min(40, Math.floor(i / step)), g = 0, l = 0, k = 0; for (let j = n; j > 0; j--) { const d = px[i - (j - 1) * step] - px[i - j * step], q = Math.min(++k, 2); g = (g * (q - 1) + Math.max(d, 0)) / q; l = (l * (q - 1) + Math.max(-d, 0)) / q; } return l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l); }
const vols = (px, half, per, warm) => { const o = new Float64Array(px.length), a = 1 - Math.pow(.5, 1 / half); let s = 0, w = 0; for (let i = 1; i < px.length; i++) { const r = Math.log(px[i] / px[i - 1]); s = s * (1 - a) + r * r * a; w = w * (1 - a) + a; o[i] = i >= warm ? Math.sqrt(s / w * per) : NaN; } return o; };

// Coins: 4-hour candles in, readings for any candle out
export function prepCoin(c) {
  const n = c.length, px = c.map(k => k[C]), P = { c, n, px, vol: vols(px, 66, 6, 60) }, sum = f => { const o = new Float64Array(n + 1); for (let i = 0; i < n; i++) o[i + 1] = o[i] + f(i); return o; };
  const sp = sum(i => px[i]), sv = sum(i => c[i][V]), sl = sum(i => Math.log(c[i][V] + 1)), av = (s, i, k) => (s[i + 1] - s[i + 1 - k]) / k;
  P.at = i => {
    if (i < 360 || !(P.vol[i] > 0)) return null; let h = -Infinity, l = Infinity; for (let j = i - 119; j <= i; j++) { h = Math.max(h, c[j][2]); l = Math.min(l, c[j][3]); }
    const z = d => Math.log(px[i] / px[i - d * 6]) / (P.vol[i] * Math.sqrt(d));
    return { px: px[i], vol: P.vol[i], pos: h > l ? (px[i] - l) / (h - l) * 2 - 1 : 0, volu: Math.log(av(sv, i, 18) + 1) - Math.log(av(sv, i, 180) + 1), ma50: px[i] / av(sp, i, 300) - 1, liq: av(sl, i, 180), z20: z(20), z80: i >= 480 ? z(80) : null, rsi: rsi2(px, i, 6) };
  }; return P;
}
// Stocks: one close per trading day
export function prepStock(d) {
  const px = d.map(k => k[1]), n = px.length, vol = vols(px, 11, 1, 20), s = new Float64Array(n + 1); for (let i = 0; i < n; i++) s[i + 1] = s[i] + px[i];
  return { d, n, px, at: i => i < 200 ? null : { px: px[i], vol: vol[i], rsi: rsi2(px, i, 1), ma200: px[i] / ((s[i + 1] - s[i - 199]) / 200) - 1, r160: Math.log(px[i] / px[i - 160]) } };
}
// The mood: Bitcoin's trend and how many coins are above their own 50-day average
export function mood(coins) { const L = Object.entries(coins).filter(x => x[1]), b = coins.BTC; if (!b || L.length < 5) return null; const breadth = L.filter(x => x[1].ma50 > 0).length / L.length * 2 - 1, rank = {}; L.sort((x, y) => y[1].liq - x[1].liq).forEach((x, i) => { rank[x[0]] = i + 1; }); return { z20: b.z20, z80: b.z80, breadth, rank, healthy: b.z20 > 0 && breadth > 0, sick: b.z20 < 0 && breadth < 0 }; }
export function stockRank(stocks) { const L = Object.entries(stocks).filter(x => x[1]).sort((a, b) => a[1].r160 - b[1].r160), o = {}; L.forEach((x, i) => { o[x[0]] = (i + 1) / L.length; }); return o; }

const isStrong = (f, m, s) => m.healthy && f.pos > .5 && f.volu > 0, isWeak = (f, m) => m.sick && f.pos < 0 && f.pos > -.6;
const plan = (play, f, score) => { const p = PLAYS[play]; return { play, d: p.d, score, stop: f.px * (1 - p.d * p.k * f.vol), target: null, risk: p.risk, why: [p.why] }; };
export function coinPlan(sym, f, m) {
  if (!f || !m || m.rank[sym] > LIMITS.topCoins) return null;
  if (isStrong(f, m)) return plan('strength', f, 1 + f.pos + Math.min(f.volu, 1) * .5);
  if (f.rsi < 15 && f.ma50 > 0 && m.z80 > 0 && m.breadth > -.2) return plan('dip', f, .9 + (15 - f.rsi) * .01);
  if (isWeak(f, m)) return plan('weak', f, .5 - f.pos * .1 - f.volu * .2);
  return null;
}
export const stockPlan = (sym, f, rk) => f && rk[sym] > LIMITS.topStocks && f.ma200 > 0 && f.rsi < 10 ? plan('leader', f, rk[sym] + (10 - f.rsi) * .02) : null;
// Why an open trade should be closed now, or null to keep it
export function coinExit(p, f, m, t) {
  if (!f || !m) return null; const far = m.rank[p.coin] > LIMITS.topCoins * 1.5;
  if (p.play === 'strength') return !m.healthy ? 'Market mood turned' : f.pos < .5 || f.volu < 0 || far ? 'Strength faded' : null;
  if (p.play === 'weak') return !m.sick ? 'Market mood turned' : !isWeak(f, m) || far ? 'Weakness ended' : null;
  if (p.play === 'dip') return f.rsi > 60 ? 'Bounce done' : t - p.t >= PLAYS.dip.days * DAY - 36e5 ? 'Time limit' : null;
  return null;
}
export const stockExit = f => f && f.rsi > 60 ? 'Bounce done' : null;
