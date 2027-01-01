// Strategy engine. The app, the bot and the past-data test all use this one file,
// so a signal means the same thing everywhere. Candles are [time, open, high, low, close, volume].
export const TF = { '5m': 3e5, '15m': 9e5, '30m': 18e5, '1h': 36e5, '2h': 72e5, '4h': 144e5, '1d': 864e5, '1w': 6048e5 };
const T = 0, O = 1, H = 2, L = 3, C = 4, V = 5;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

export function ema(v, n) { const k = 2 / (n + 1), o = []; let e = v[0]; for (let i = 0; i < v.length; i++) { e = i ? v[i] * k + e * (1 - k) : v[0]; o.push(e); } return o; }
export function sma(v, n) { const o = []; let s = 0; for (let i = 0; i < v.length; i++) { s += v[i]; if (i >= n) s -= v[i - n]; o.push(s / Math.min(i + 1, n)); } return o; }
export function rsi(c, n = 14) { const o = [50]; let g = 0, l = 0; for (let i = 1; i < c.length; i++) { const d = c[i] - c[i - 1], u = Math.max(d, 0), w = Math.max(-d, 0), k = Math.min(i, n); g = (g * (k - 1) + u) / k; l = (l * (k - 1) + w) / k; o.push(l === 0 ? (g === 0 ? 50 : 100) : 100 - 100 / (1 + g / l)); } return o; }
export function atr(c, n = 14) { const o = []; let a = 0; for (let i = 0; i < c.length; i++) { const p = i ? c[i - 1][C] : c[i][O], tr = Math.max(c[i][H], p) - Math.min(c[i][L], p), k = Math.min(i + 1, n); a = (a * (k - 1) + tr) / k; o.push(a); } return o; }

// Weeks start on Monday (the epoch was a Thursday, so shift by four days).
const bucket = (t, ms) => ms === TF['1w'] ? Math.floor((t - 4 * 864e5) / ms) * ms + 4 * 864e5 : Math.floor(t / ms) * ms;
export function resample(c, ms) { const o = []; for (const k of c) { const b = bucket(k[T], ms), z = o.at(-1); if (!z || z[T] !== b) o.push([b, k[O], k[H], k[L], k[C], k[V]]); else { z[H] = Math.max(z[H], k[H]); z[L] = Math.min(z[L], k[L]); z[C] = k[C]; z[V] += k[V]; } } return o; }

const nyFmt = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' });
const nyCache = new Map();
export function nyHour(t) { const h = Math.floor(t / 36e5); let v = nyCache.get(h); if (v === undefined) { v = +nyFmt.format(h * 36e5); nyCache.set(h, v); } return v; }
export function killZone(t) { const h = nyHour(t); return h >= 2 && h < 5 ? 'London' : h >= 7 && h < 11 ? 'New York' : h >= 20 ? 'Asia' : null; }

// Everything here at index i uses only candles up to and including i. No looking ahead.
export function prepare(c, tfMs) {
  const n = c.length, cl = c.map(k => k[C]), P = { c, tfMs, n };
  P.e20 = ema(cl, 20); P.e50 = ema(cl, 50); P.e200 = ema(cl, 200); P.rsi = rsi(cl); P.atr = atr(c); P.vol = sma(c.map(k => k[V]), 20);
  const f = ema(cl, 12), s = ema(cl, 26), m = f.map((x, i) => x - s[i]), sg = ema(m, 9); P.hist = m.map((x, i) => x - sg[i]);
  P.mid = sma(cl, 20); P.sd = cl.map((_, i) => { let a = 0, z = Math.max(0, i - 19); for (let j = z; j <= i; j++) a += (cl[j] - P.mid[i]) ** 2; return Math.sqrt(a / (i - z + 1)); });
  // Candle patterns
  P.pat = c.map((k, i) => {
    if (!i) return null; const p = c[i - 1], r = k[H] - k[L] || 1e-12, b = Math.abs(k[C] - k[O]), up = k[C] > k[O], lo = Math.min(k[C], k[O]) - k[L], hi = k[H] - Math.max(k[C], k[O]);
    if (up && p[C] < p[O] && k[C] >= p[O] && k[O] <= p[C] && b > P.atr[i] * .4) return [1, 'Bullish engulfing'];
    if (!up && p[C] > p[O] && k[C] <= p[O] && k[O] >= p[C] && b > P.atr[i] * .4) return [-1, 'Bearish engulfing'];
    if (lo > r * .6 && b < r * .3 && r > P.atr[i] * .8) return [1, 'Hammer'];
    if (hi > r * .6 && b < r * .3 && r > P.atr[i] * .8) return [-1, 'Shooting star'];
    return null;
  });
  // Market structure, liquidity sweeps, fair value gaps and order blocks
  const W = 3; let sh = null, sl = null, tr = 0, day = null, dh = -Infinity, dl = Infinity, pdh = null, pdl = null;
  P.trend = []; P.sh = []; P.sl = []; P.brk = []; P.sweep = []; P.fvgs = []; P.obs = []; P.swings = []; P.pdh = []; P.pdl = [];
  for (let i = 0; i < n; i++) {
    const k = c[i], d = Math.floor(k[T] / 864e5);
    if (d !== day) { if (day !== null) { pdh = dh; pdl = dl; } day = d; dh = -Infinity; dl = Infinity; }
    const j = i - W;
    if (j >= W) {
      let hi = true, lo = true; for (let q = j - W; q <= i; q++) if (q !== j) { if (c[q][H] >= c[j][H]) hi = false; if (c[q][L] <= c[j][L]) lo = false; }
      if (hi) { sh = { i: j, p: c[j][H], broken: false }; P.swings.push({ i: j, p: c[j][H], d: 1 }); }
      if (lo) { sl = { i: j, p: c[j][L], broken: false }; P.swings.push({ i: j, p: c[j][L], d: -1 }); }
    }
    let sw = null, br = null;
    if (tfMs < 864e5) { if (pdl && k[L] < pdl && k[C] > pdl) sw = { d: 1, ext: k[L], name: "yesterday's low", i }; if (pdh && k[H] > pdh && k[C] < pdh) sw = { d: -1, ext: k[H], name: "yesterday's high", i }; }
    if (!sw && sl && !sl.broken && k[L] < sl.p && k[C] > sl.p) sw = { d: 1, ext: k[L], name: 'a recent low', i };
    if (!sw && sh && !sh.broken && k[H] > sh.p && k[C] < sh.p) sw = { d: -1, ext: k[H], name: 'a recent high', i };
    if (sh && !sh.broken && k[C] > sh.p) { br = { d: 1, kind: tr === -1 ? 'CHoCH' : 'BOS', p: sh.p, from: sh.i, i }; sh.broken = true; tr = 1; }
    if (sl && !sl.broken && k[C] < sl.p) { br = { d: -1, kind: tr === 1 ? 'CHoCH' : 'BOS', p: sl.p, from: sl.i, i }; sl.broken = true; tr = -1; }
    if (br) for (let q = i; q > Math.max(0, i - 12); q--) if (Math.sign(c[q][C] - c[q][O]) === -br.d) { P.obs.push({ i: q, at: i, d: br.d, lo: c[q][L], hi: c[q][H] }); break; }
    if (i > 1) { const a = c[i - 2]; if (k[L] > a[H] && k[L] - a[H] > P.atr[i] * .15) P.fvgs.push({ i, d: 1, lo: a[H], hi: k[L] }); if (k[H] < a[L] && a[L] - k[H] > P.atr[i] * .15) P.fvgs.push({ i, d: -1, lo: k[H], hi: a[L] }); }
    dh = Math.max(dh, k[H]); dl = Math.min(dl, k[L]);
    P.trend.push(tr); P.sh.push(sh?.p ?? null); P.sl.push(sl?.p ?? null); P.brk.push(br); P.sweep.push(sw); P.pdh.push(pdh); P.pdl.push(pdl);
  }
  P.fi = []; let a = 0; for (let i = 0; i < n; i++) { while (a < P.fvgs.length && P.fvgs[a].i <= i) a++; P.fi.push(a); }
  P.oi = []; a = 0; for (let i = 0; i < n; i++) { while (a < P.obs.length && P.obs[a].at <= i) a++; P.oi.push(a); }
  P.bias = c.map((k, i) => clamp((k[C] > P.e20[i] ? .35 : -.35) + (P.e20[i] > P.e50[i] ? .35 : -.35) + P.trend[i] * .3, -1, 1));
  return P;
}

// Direction of a bigger chart, from its last FINISHED candle at time t.
export function biasAt(P, t) { let a = 0, b = P.n - 1, r = -1; while (a <= b) { const m = (a + b) >> 1; if (P.c[m][T] + P.tfMs <= t) { r = m; a = m + 1; } else b = m - 1; } return r < 5 ? 0 : P.bias[r]; }

export const STRATEGIES = {
  ict: { name: 'ICT + Smart Money', note: 'Waits for a sweep of yesterday’s high or low, a change of structure, then a return into a fair value gap. It only goes with the 20-day trend.', from: 'Michael J. Huddleston, known online as the Inner Circle Trader. These are his ideas, written as fixed rules.' },
  trend: { name: 'Trend + Indicators', note: 'Trades pullbacks on the 4 hour and day charts, in the direction of the day and week charts, using EMA, RSI and MACD. It only goes with the 20-day trend.', from: 'Classic chart trading. RSI is from J. Welles Wilder, MACD from Gerald Appel.' },
  all: { name: 'Everything Combined', note: 'Needs the bigger charts, indicators, candles and smart money to agree on the 4 hour or day chart.', from: 'A mix of the two above, made for this app.' },
  swing: { name: 'Slow Trend Breakout', note: 'Buys a new 20-day high (or sells a new 20-day low) when Bitcoin leans the same way. Its stop follows the price from the start.', from: 'Richard Donchian’s 20-day breakout, which Richard Dennis later taught to his Turtle traders.' },
  news: { name: 'News', note: 'Waits for big news and checks if the price really jumps. If it does, it goes with the move on the coin or stock in the news. If the price stays calm, it does nothing.', from: 'Your own idea, turned into rules.' },
  quick: { name: 'Quick', note: 'Fast trades on the 5 minute to 2 hour charts. Jump: one of the most traded coins suddenly rises far more than in a normal hour, close to its 20-day high. Quick breakout: a calm coin leaves its range while trading picks up. Both only go the way Bitcoin is leaning. A trade that is not winning after 6 hours is closed, and winners keep running.', from: 'Made by Claude from tests on 112 coins since 2020. The idea behind it, buying sudden strength, is old and is called momentum.' },
  claude: { name: 'Claude', note: 'Three kinds of trades. Breakout: a calm coin leaves its range on the 4-hour chart while trading picks up. Strong coin: a big coin near its 20-day high. Stock dip: a sharp drop in one of the strongest stocks. The stop stays close and winners are left to run.', from: 'Made by Claude from three known ideas: breakouts, momentum and buying dips in strong stocks.' }
};

// Rules the strategies share. Each number was picked on 2024 and 2025 prices.
//   calm     markets that move less than this in a normal day get the full risk; this is where the four chart strategies made money
//   wild     between calm and this the setups are weaker, so those trades get a small part of the risk (`small`); above it there is no trade, because all four lost there
//   minMove  the stop must be at least this far away, or fees eat the trade
//   most     the most of the account one trade may use. A single trade never takes more than an eighth (`room`) of the free money, so the next signals find room too
//   least    the smallest trade as a part of the account: 5% while more than half of the money is free, 2% after that, and 1% when less than a quarter is left. So no signal is missed
export const RULES = { calm: .045, wild: .06, small: .2, minMove: .014, most: .15, room: 8, least: [[.5, .05], [.25, .02], [-9, .01]] };
// The charts each strategy trades. ICT lost on the 5 and 15 minute charts. Trend and Combined earned nothing below the 4-hour chart in all the years from 2020 to 2026.
export const USES = { ict: ['30m', '1h', '4h', '1d'], trend: ['4h', '1d'], all: ['4h', '1d'], swing: ['5m', '15m', '30m', '1h', '4h', '1d'] };
// ---- The 20-day trend ----
const H4 = 144e5, DAYS20 = 120;
// Last candle that had finished by time t (-1 when there is none)
export const lastAt = (c, ms, t) => { let a = 0, b = c.length - 1, r = -1; while (a <= b) { const m = (a + b) >> 1; if (c[m][T] + ms <= t) { r = m; a = m + 1; } else b = m - 1; } return r; };
// Where a price sits between the lowest (-1) and the highest (1) of the last n candles up to j
export const place = (c, j, n, px) => { if (j + 1 < n) return NaN; let h = -Infinity, l = Infinity; for (let i = j - n + 1; i <= j; i++) { if (c[i][H] > h) h = c[i][H]; if (c[i][L] < l) l = c[i][L]; } return h > l ? (px - l) / (h - l) * 2 - 1 : 0; };
// Bitcoin's side: its last finished 4-hour close in its own 20-day range
export const btcSide = (b4, t) => { const j = lastAt(b4, H4, t); return j < 0 ? NaN : place(b4, j, DAYS20, b4[j][C]); };
// Does a trade go with the coin's own 20-day side and with Bitcoin's?
export const withTrend = (c4, b4, t, px, d) => place(c4, lastAt(c4, H4, t), DAYS20, px) * d > 0 && btcSide(b4, t) * d > 0;
// The same for any market: stocks, gold and the others only need their own side
export const leans = (coin, c4, b4, t, px, d) => coin && b4 ? withTrend(c4, b4, t, px, d) : place(c4, lastAt(c4, H4, t), DAYS20, px) * d > 0;
// Strategies that only go with the 20-day trend: the price must be in the trade's half of its own 20-day range, and for coins Bitcoin must be in the same half.
// From 2020 to 2026 ICT made money with the trend and lost it against the trend. Combined was no better with this check, so it goes without.
export const WITH = ['ict', 'trend', 'swing'];
const chartOf = ms => Object.keys(TF).find(f => TF[f] === ms);
// How a trade is managed: arm = targets to reach before the stop starts to follow, trail = how many steps behind the best price it stays
export const MANAGE = { ict: { arm: 1, trail: 1.5 }, trend: { arm: 1, trail: 1.5 }, all: { arm: 1, trail: 1.5 }, swing: { arm: 0, trail: 1 }, news: { arm: 1, trail: 1.5 }, claude: { arm: 2, trail: 1.5 }, quick: { arm: 3, trail: 2 } };
// How long trades lasted in the test of 2024 to 2026, in hours: half had ended after the first number, three in four after the second.
// Trend and Combined still have numbers for small charts, for trades that were opened before those charts were dropped.
export const HOLD = {
  ict: { '30m': [20, 43], '1h': [30, 62], '4h': [109, 219], '1d': [544, 1268] }, trend: { '15m': [8, 19], '1h': [27, 80], '4h': [70, 168], '1d': [609, 1288] }, all: { '30m': [6, 13], '1h': [20, 48], '4h': [63, 143], '1d': [281, 549] },
  swing: { '5m': [89, 197], '15m': [76, 151], '30m': [83, 161], '1h': [170, 336], '4h': [161, 289], any: [121, 257] }, news: { any: [42, 96] }, quick: { jump: [6, 48], '15m': [6, 42], '1h': [6, 33], '2h': [6, 49] }, claude: { '4h': [49, 112], '1d': [66, 144] }
};
// A normal day's range as a share of the price, from the last FINISHED day at time t
export function dayRange(day, t) { let a = 0, b = day.n - 1, r = -1; while (a <= b) { const m = (a + b) >> 1; if (day.c[m][T] + 864e5 <= t) { r = m; a = m + 1; } else b = m - 1; } return r < 14 ? Infinity : day.atr[r] / day.c[r][C]; }

export function ictSetup(P, i, o = {}) {
  const look = o.look || 24, k = P.c[i];
  for (let s = i - 1; s > Math.max(3, i - look); s--) {
    const sw = P.sweep[s]; if (!sw) continue; const d = sw.d; let m = -1;
    for (let q = s; q <= i; q++) { if (d > 0 ? P.c[q][L] < sw.ext : P.c[q][H] > sw.ext) { m = -2; break; } if (m < 0 && P.brk[q]?.d === d) m = q; }
    if (m < 0 || m >= i) continue;
    const zones = [];
    for (let z = P.fi[i] - 1; z >= 0 && P.fvgs[z].i >= s; z--) if (P.fvgs[z].d === d && P.fvgs[z].i < i) zones.push({ ...P.fvgs[z], name: 'fair value gap' });
    for (let z = P.oi[i] - 1; z >= 0 && P.obs[z].at >= m; z--) if (P.obs[z].d === d && P.obs[z].at < i) zones.push({ ...P.obs[z], i: P.obs[z].at, name: 'order block' });
    for (const z of zones) {
      let used = false; for (let q = Math.max(z.i, m) + 1; q < i; q++) if (d > 0 ? P.c[q][L] <= z.hi : P.c[q][H] >= z.lo) { used = true; break; }
      if (used) continue;
      if (d > 0 ? (k[L] <= z.hi && k[C] >= z.lo) : (k[H] >= z.lo && k[C] <= z.hi)) return { d, sweep: sw, shift: P.brk[m], zone: z, kz: killZone(k[T]) };
    }
  }
  return null;
}

// Full reading for one candle. day and week are prepared bigger charts.
export function read(P, i, day, week) {
  const k = P.c[i], t = k[T] + P.tfMs, a = P.atr[i], parts = [], add = (g, s, x) => parts.push({ g, s: Math.round(s), x });
  const bd = day ? biasAt(day, t) : P.bias[i], bw = week ? biasAt(week, t) : 0, w = x => x > .3 ? 'up' : x < -.3 ? 'down' : 'mixed';
  add('Day chart', bd * 18, `Day chart is ${w(bd)}`); add('Week chart', bw * 12, `Week chart is ${w(bw)}`);
  const tr = (P.e20[i] > P.e50[i] ? 1 : -1) + (P.e50[i] > P.e200[i] ? 1 : -1) + (k[C] > P.e200[i] ? 1 : -1);
  add('Trend (EMA)', tr * 5, tr >= 3 ? 'EMA 20, 50 and 200 all point up' : tr <= -3 ? 'EMA 20, 50 and 200 all point down' : 'EMAs are mixed');
  const r = P.rsi[i], rs = r > 75 ? -4 : r < 25 ? 4 : clamp((r - 50) / 3, -6, 6); add('RSI', rs, `RSI is ${r.toFixed(0)}${r > 75 ? ', overbought' : r < 25 ? ', oversold' : ''}`);
  const mh = P.hist[i], up = i && mh > P.hist[i - 1]; add('MACD', (mh > 0 ? 4 : -4) + (up ? 4 : -4), `MACD momentum is ${up ? 'rising' : 'falling'}`);
  const pt = P.pat[i] || (i && P.pat[i - 1]) || null; add('Candles', pt ? pt[0] * 9 : 0, pt ? pt[1] : 'No clear candle pattern');
  add('Structure', P.trend[i] * 10, P.trend[i] > 0 ? 'Making higher highs' : P.trend[i] < 0 ? 'Making lower lows' : 'No structure yet');
  const x = ictSetup(P, i); add('ICT', x ? x.d * (x.kz && x.kz !== 'Asia' ? 22 : 16) : 0, x ? `Swept ${x.sweep.name}, structure shifted, price back in a${x.zone.name[0] === 'o' ? 'n' : ''} ${x.zone.name}${x.kz ? `, ${x.kz} session` : ''}` : 'No complete ICT setup');
  return { score: clamp(parts.reduce((s, p) => s + p.s, 0), -100, 100), parts, ict: x, bd, bw, atr: a, price: k[C], t };
}

// Turns a reading into an entry plan, or null when there is nothing to do.
export function signal(P, i, day, week, strat = 'ict', o = {}) {
  if (i < 210 || !(o.uses || USES)[strat]?.includes(P.f ??= chartOf(P.tfMs))) return null; const range = dayRange(day, P.c[i][T] + P.tfMs); if (range > (o.wild ?? RULES.wild)) return null;
  const k = P.c[i], a = P.atr[i], man = MANAGE[strat], plan = g => g.risk / g.entry < (o.minMove ?? RULES.minMove) ? null : { ...g, ...man, range, w: range > RULES.calm ? RULES.small : 1, tg: [1, 2, 3, 4].map(n => g.entry + g.d * g.risk * n) }; let d = 0, stop = 0, why = '', R = null, ict = null;
  if (strat === 'ict') {
    const x = ictSetup(P, i, o); if (!x || x.shift.kind !== 'CHoCH' || x.zone.name !== 'fair value gap' || (P.tfMs < 864e5 && !x.sweep.name.startsWith('yes'))) return null;
    d = x.d; stop = x.sweep.ext - d * a * .2; ict = { z: [x.zone.lo, x.zone.hi, P.c[x.zone.i][T]], s: [x.sweep.ext, P.c[x.sweep.i][T]], m: [x.shift.p, P.c[x.shift.i][T]] };
  } else if (strat === 'trend') {
    const t = k[T] + P.tfMs, bd = biasAt(day, t), bw = biasAt(week, t); d = Math.sign(bd); if (!d || bd * d < .6 || bw * d < (o.minWeek ?? 0)) return null;
    if ((P.e50[i] - P.e200[i]) * d <= 0) return null;
    let dip = false; for (let q = i - 6; q < i; q++) if (d > 0 ? P.rsi[q] < 42 : P.rsi[q] > 58) dip = true;
    const turn = (P.hist[i] - P.hist[i - 1]) * d > 0 && (k[C] - P.e20[i]) * d > 0 && (P.c[i - 1][C] - P.e20[i - 1]) * d <= 0; if (!dip || !turn) return null;
    let e = d > 0 ? Infinity : -Infinity; for (let q = i - 8; q <= i; q++) e = d > 0 ? Math.min(e, P.c[q][L]) : Math.max(e, P.c[q][H]); stop = e - d * a * .2;
  } else if (strat === 'swing') {
    const t = k[T] + P.tfMs, N = o.days || 20; let a0 = 0, b0 = day.n - 1, q = -1; while (a0 <= b0) { const m = (a0 + b0) >> 1; if (day.c[m][T] + 864e5 <= t) { q = m; a0 = m + 1; } else b0 = m - 1; } if (q < 60) return null;
    let hh = -Infinity, ll = Infinity; for (let z = q - N + 1; z <= q; z++) { hh = Math.max(hh, day.c[z][H]); ll = Math.min(ll, day.c[z][L]); }
    const pc = P.c[i - 1][C]; if (k[C] > hh && pc <= hh) d = 1; else if (k[C] < ll && pc >= ll && !o.longOnly) d = -1; else return null;
    if (o.minBias != null && biasAt(day, t) * d < o.minBias) return null;
    const dist = day.atr[q] * (o.trail || 2); R = read(P, i, day, week);
    return plan({ d, entry: k[C], stop: k[C] - d * dist, risk: dist, score: R.score, t, why: [d > 0 ? `Broke above the ${N}-day high` : `Broke below the ${N}-day low`, ...R.parts.filter(p => p.s * d > 0 && /chart|EMA/.test(p.x)).slice(0, 3).map(p => p.x)] });
  } else {
    R = read(P, i, day, week); const th = o.th || 70; d = Math.sign(R.score); if (Math.abs(R.score) < th || Math.abs(read(P, i - 1, day, week).score) >= th) return null; stop = k[C] - d * a * 2;
  }
  R = R || read(P, i, day, week);
  const risk = Math.max(Math.abs(k[C] - stop), a * (o.minStop || 1)); if (risk > a * 5) return null; stop = k[C] - d * risk;
  why = R.parts.filter(p => p.s * d > 0 && !/mixed/.test(p.x)).sort((p, q) => Math.abs(q.s) - Math.abs(p.s)).slice(0, 4).map(p => p.x);
  return plan({ d, entry: k[C], stop, risk, score: R.score, why, t: k[T] + P.tfMs, ...(ict && { ict }) });
}

// ---- Sudden moves, for the news ----
// Within an hour the price went at least a third of a normal day's range and five times as far as its usual noise. One market can have one such move every four hours.
// Following every such move lost money in the tests. The ones worth following had heavy trading too (`vol` times the normal), and only the first `crowd` markets of a wave.
export const JUMP = { win: 12, z: 5, share: .35, rest: 48, look: 576, vol: 5, crowd: 5 };
export function jumps(c, day, from, to, last = 0) { // c = finished 5-minute candles
  const J = JUMP, n = c.length, out = [], S = new Float64Array(n); for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.log(c[i][C] / c[i - 1][C]) ** 2; const vol = (a, b) => { let s = 0; for (let q = a; q < b; q++) s += c[q][V]; return s / (b - a); };
  for (let i = J.look + J.win; i < n; i++) {
    const t = c[i][T] + 3e5, a = i - J.win; if (t <= from || t > to || t - last < J.rest * 3e5) continue; const r = Math.log(c[i][C] / c[a][C]), z = Math.abs(r) / Math.sqrt((S[a] - S[a - J.look]) / J.look * J.win); if (!(z >= J.z)) continue;
    const range = dayRange(day, t); if (!(Math.abs(r) >= J.share * range)) continue; const u = vol(a + 1 - 288, a + 1); out.push({ t, d: Math.sign(r), r, z, range, px: c[i][C], vol: u > 0 ? vol(a + 1, i + 1) / u : 0 }); last = t;
  } return out;
}
// The trade that goes with a sudden move: the stop is one normal day away. null when that is too close to pay for the fees.
export const jumpPlan = (j, px) => j.range < RULES.minMove ? null : { d: j.d, entry: px, stop: px * (1 - j.d * j.range), risk: px * j.range, range: j.range, w: 1, ...MANAGE.news, tg: [1, 2, 3, 4].map(n => px * (1 + j.d * j.range * n)), t: j.t };

// ---- Demo account ----
export const COST = { fee: .0005, slip: .0002, funding: .0001, maint: .005 }; // per side, per side, per 8 hours, exchange maintenance margin
// Size of one trade. The risk decides how big it is, the stop decides the leverage (so the stop always comes before liquidation),
// and the margin stays between the smallest and largest allowed. It gets smaller when many trades are open, so the next signal still finds money.
// Returns null when there is not enough free balance.
export function fit(eq, free, stopD, o) {
  const lev0 = o.autoLev ? Math.max(1, Math.min(o.lev, Math.floor(1 / (stopD * 1.25 + .01)))) : o.lev; let lev = lev0, n = eq * o.risk / 100 / (stopD + 2 * COST.fee), m = n / lev;
  const lo = o.minM || 0, hi = Math.min(Math.max(eq * (o.maxM || .5), lo), free * .95), cap = o.room ? Math.min(hi, Math.max(lo, free / o.room)) : hi; if (hi <= 0 || hi < lo) return null;
  // Below the smallest margin the leverage goes down, so the trade uses more margin but risks the same
  if (m < lo) { lev = Math.max(1, Math.floor(n / lo + 1e-9)); m = n / lev; if (m > cap) { lev = Math.min(lev0, Math.ceil(n / cap - 1e-9)); m = n / lev; } if (m < lo) { m = lo; n = m * lev; } }
  if (m > cap) { m = cap; n = m * lev; }
  if (n < 5) { lev = Math.max(1, Math.min(lev0, Math.ceil(5 / (lo || 5)))); m = Math.max(lo, 5 / lev); n = m * lev; } return m > hi ? null : { n, m, lev }; // the exchange takes nothing below $5
}
export function openPos(acc, sym, s, price, t, o) {
  const d = s.d, e = price * (1 + d * COST.slip), r = Math.abs(e - s.stop), stopD = r / e; if (stopD <= 0 || (e - s.stop) * d <= 0) return null;
  const z = fit(acc.cash, acc.cash - acc.pos.reduce((q, p) => q + p.margin, 0), stopD, o); if (!z) return null;
  const fee = z.n * COST.fee, p = { sym, d, entry: e, qty: z.n / e, margin: z.m, lev: z.lev, stop: s.stop, s0: s.stop, r, tg: s.tg ? [1, 2, 3, 4].map(n => e + d * r * n) : s.marks || null, hit: 0, target: s.target ?? null, trail: s.trail ? s.trail * r : 0, arm: s.arm || 0, best: e, liq: e * (1 - d * (1 / z.lev - COST.maint)), t, last: t, fees: fee, why: s.why, score: s.score };
  acc.cash -= fee; acc.pos.push(p); if (o.tf) p.tf = o.tf; if (s.ict) p.ict = s.ict; if (s.w) p.w = s.w; if (s.news) p.news = s.news; if (s.play) p.play = s.play; if (s.soon) p.soon = s.soon; if (s.till) p.till = s.till; return p;
}
export function closePos(acc, p, price, t, how) {
  const px = how === 'Liquidated' || how === 'Take profit' ? price : price * (1 - p.d * COST.slip); let g = (px - p.entry) * p.qty * p.d;
  const fee = p.qty * px * COST.fee, fund = p.qty * p.entry * COST.funding * (t - p.t) / 288e5; if (how === 'Liquidated') g = -p.margin; else acc.cash -= fee; acc.cash += g - fund;
  const cost = p.fees + fund + (how === 'Liquidated' ? 0 : fee), pnl = g - cost; acc.pos = acc.pos.filter(q => q !== p);
  const tr = { sym: p.sym, d: p.d, entry: p.entry, exit: px, qty: p.qty, lev: p.lev, open: p.t, close: t, pnl, how, why: p.why, margin: p.margin, tf: p.tf, cost, stop: p.stop, liq: p.liq, best: p.best }; for (const k of ['s0', 'r', 'tg', 'hit', 'mv', 'ict', 'play', 'target', 'w', 'news']) if (p[k] != null) tr[k] = p[k];
  acc.trades.push(tr); return tr;
}
// Moves the stop and keeps a short record of where it was, for the chart
export function moveStop(p, x, t) { p.stop = x; const m = p.mv ??= [], l = m.length ? m.at(-1)[1] : p.s0 ?? x; if (!m.length || Math.abs(x - l) >= (p.r || 0) * .25) { m.push([t, x]); if (m.length > 40) m.splice(1, 1); } }
// Checks one candle for an exit. If both stop and target were touched, the stop counts (the cautious choice).
export function checkExit(acc, p, k, end) {
  const adverse = p.d > 0 ? k[L] : k[H], best = p.d > 0 ? k[H] : k[L], hit = x => (adverse - x) * p.d <= 0, gap = x => (k[O] - x) * p.d <= 0 ? k[O] : x; p.last = end;
  const liqFirst = (p.liq - p.stop) * p.d > 0;
  if (liqFirst && hit(p.liq)) return closePos(acc, p, p.liq, end, 'Liquidated');
  if (hit(p.stop)) { const px = gap(p.stop); return (px - p.liq) * p.d <= 0 ? closePos(acc, p, p.liq, end, 'Liquidated') : closePos(acc, p, px, end, p.mv?.length || (p.stop - p.entry) * p.d > 0 ? 'Trailing stop' : 'Stop loss'); }
  if (p.target != null && (best - p.target) * p.d >= 0) return closePos(acc, p, p.target, end, 'Take profit');
  if ((best - p.best) * p.d > 0) p.best = best; if (p.tg) while (p.hit < p.tg.length && (best - p.tg[p.hit]) * p.d >= 0) p.hit++;
  // Quick trades: out after a few hours when the trade is not winning, and some have a last moment too
  if (p.soon && !p.ok && end - p.t >= p.soon) { if ((k[C] - p.entry) * p.d <= 0) return closePos(acc, p, k[C], end, `Not winning after ${p.soon / 36e5} hours`); p.ok = 1; } if (p.till && end - p.t >= p.till) return closePos(acc, p, k[C], end, `Held for ${p.till / 864e5} days`);
  // After the first target the stop goes to the entry (plus fees) and then follows the price
  if (p.trail && (p.hit || 0) >= (p.arm || 0)) { let ns = p.best - p.d * p.trail; const be = p.entry * (1 + p.d * .0015); if (p.arm && (be - ns) * p.d > 0) ns = be; if ((ns - p.stop) * p.d > 0) moveStop(p, ns, end); }
  return null;
}
export const newAccount = (cash, t) => ({ start: cash, cash, pos: [], trades: [], curve: [[t, cash]] });
export const equity = (acc, px) => acc.cash + acc.pos.reduce((s, p) => s + ((px[p.sym] ?? p.entry) - p.entry) * p.qty * p.d, 0);
export function stats(trades, start) {
  const w = trades.filter(t => t.pnl > 0), g = w.reduce((s, t) => s + t.pnl, 0), l = -trades.filter(t => t.pnl <= 0).reduce((s, t) => s + t.pnl, 0);
  let e = start, pk = start, dd = 0; for (const t of [...trades].sort((a, b) => a.close - b.close)) { e += t.pnl; pk = Math.max(pk, e); dd = Math.max(dd, (pk - e) / pk); }
  return { n: trades.length, win: trades.length ? w.length / trades.length * 100 : 0, pf: l ? g / l : g ? 99 : 0, ret: (e / start - 1) * 100, dd: dd * 100, end: e };
}
