// Strategy engine. The app, the bot and the past-data test all use this one file,
// so a signal means the same thing everywhere. Candles are [time, open, high, low, close, volume].
export const TF = { '5m': 3e5, '15m': 9e5, '1h': 36e5, '4h': 144e5, '1d': 864e5, '1w': 6048e5 };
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
  ict: { name: 'ICT + Smart Money', note: 'Waits for a liquidity sweep, a structure shift, then a return into a fair value gap or order block.' },
  trend: { name: 'Trend + Indicators', note: 'Trades pullbacks in the direction of the day and week charts using EMA, RSI and MACD.' },
  all: { name: 'Everything Combined', note: 'Needs the bigger charts, indicators, candles and smart money to agree.' },
  swing: { name: 'Slow Trend Breakout', note: 'Buys a new 20-day high (or sells a new 20-day low), then follows the move with a moving stop. Few trades.' },
  claude: { name: 'Claude', note: 'Reads the mood of the whole market first. Then it runs four small plays: strong coins with rising volume, short dips in the strongest stocks, short dips in rising coins, and shorts on weak coins when the market is sick. It decides once a day.' }
};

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
  if (i < 210) return null;
  const k = P.c[i], a = P.atr[i], rr = o.rr || 2; let d = 0, stop = 0, why = '', R = null;
  if (strat === 'ict') {
    const x = ictSetup(P, i, o); if (!x) return null; const bd = biasAt(day, k[T] + P.tfMs);
    if (bd * x.d < (o.minBias ?? .3)) return null; if (o.kz && (!x.kz || x.kz === 'Asia')) return null;
    d = x.d; stop = x.sweep.ext - d * a * .2;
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
    return { d, entry: k[C], stop: k[C] - d * dist, target: null, trail: dist, risk: dist, score: R.score, t, why: [d > 0 ? `Broke above the ${N}-day high` : `Broke below the ${N}-day low`, ...R.parts.filter(p => p.s * d > 0 && /chart|EMA/.test(p.x)).slice(0, 3).map(p => p.x)] };
  } else {
    R = read(P, i, day, week); const th = o.th || 70; d = Math.sign(R.score); if (Math.abs(R.score) < th || Math.abs(read(P, i - 1, day, week).score) >= th) return null; stop = k[C] - d * a * 2;
  }
  R = R || read(P, i, day, week);
  const risk = Math.max(Math.abs(k[C] - stop), a * (o.minStop || 1)); if (risk > a * 5) return null; stop = k[C] - d * risk;
  why = R.parts.filter(p => p.s * d > 0 && !/mixed/.test(p.x)).sort((p, q) => Math.abs(q.s) - Math.abs(p.s)).slice(0, 4).map(p => p.x);
  return { d, entry: k[C], stop, target: k[C] + d * risk * rr, risk, score: R.score, why, t: k[T] + P.tfMs };
}

// ---- Demo account ----
export const COST = { fee: .0005, slip: .0002, funding: .0001, maint: .005 }; // per side, per side, per 8 hours, exchange maintenance margin
export function openPos(acc, sym, s, price, t, o) {
  const d = s.d, e = price * (1 + d * COST.slip), stopD = Math.abs(e - s.stop) / e; if (stopD <= 0 || (e - s.stop) * d <= 0) return null;
  const used = acc.pos.reduce((q, p) => q + p.margin, 0), free = acc.cash - used, eq = acc.cash;
  // autoLev: use less than the chosen leverage when the stop is far away, so the stop always comes before liquidation
  const lev = o.autoLev ? Math.max(1, Math.min(o.lev, Math.floor(1 / (stopD * 1.25 + .01)))) : o.lev, notional = Math.min(eq * o.risk / 100 / (stopD + 2 * COST.fee), Math.min(free * .95, eq * .5) * lev); if (notional < 5) return null;
  const liq = e * (1 - d * (1 / lev - COST.maint)), fee = notional * COST.fee;
  const p = { sym, d, entry: e, qty: notional / e, margin: notional / lev, lev, stop: s.stop, target: s.target ?? null, trail: s.trail || 0, best: e, liq, t, last: t, fees: fee, why: s.why, score: s.score };
  acc.cash -= fee; acc.pos.push(p); if (o.tf) p.tf = o.tf; return p;
}
export function closePos(acc, p, price, t, how) {
  const px = how === 'Liquidated' || how === 'Take profit' ? price : price * (1 - p.d * COST.slip); let g = (px - p.entry) * p.qty * p.d;
  const fee = p.qty * px * COST.fee, fund = p.qty * p.entry * COST.funding * (t - p.t) / 288e5; if (how === 'Liquidated') g = -p.margin; else acc.cash -= fee; acc.cash += g - fund;
  const pnl = g - p.fees - fund - (how === 'Liquidated' ? 0 : fee); acc.pos = acc.pos.filter(q => q !== p); const tr = { sym: p.sym, d: p.d, entry: p.entry, exit: px, qty: p.qty, lev: p.lev, open: p.t, close: t, pnl, how, why: p.why, margin: p.margin, tf: p.tf }; acc.trades.push(tr); return tr;
}
// Checks one candle for an exit. If both stop and target were touched, the stop counts (the cautious choice).
export function checkExit(acc, p, k, end) {
  const adverse = p.d > 0 ? k[L] : k[H], best = p.d > 0 ? k[H] : k[L], hit = x => (adverse - x) * p.d <= 0, gap = x => (k[O] - x) * p.d <= 0 ? k[O] : x; p.last = end;
  const liqFirst = (p.liq - p.stop) * p.d > 0;
  if (liqFirst && hit(p.liq)) return closePos(acc, p, p.liq, end, 'Liquidated');
  if (hit(p.stop)) { const px = gap(p.stop); return (px - p.liq) * p.d <= 0 ? closePos(acc, p, p.liq, end, 'Liquidated') : closePos(acc, p, px, end, (p.stop - p.entry) * p.d > 0 ? 'Moving stop' : 'Stop loss'); }
  if (p.target != null && (best - p.target) * p.d >= 0) return closePos(acc, p, p.target, end, 'Take profit');
  if (p.trail) { if ((best - p.best) * p.d > 0) p.best = best; const ns = p.best - p.d * p.trail; if ((ns - p.stop) * p.d > 0) p.stop = ns; }
  return null;
}
export const newAccount = (cash, t) => ({ start: cash, cash, pos: [], trades: [], curve: [[t, cash]] });
export const equity = (acc, px) => acc.cash + acc.pos.reduce((s, p) => s + ((px[p.sym] ?? p.entry) - p.entry) * p.qty * p.d, 0);
export function stats(trades, start) {
  const w = trades.filter(t => t.pnl > 0), g = w.reduce((s, t) => s + t.pnl, 0), l = -trades.filter(t => t.pnl <= 0).reduce((s, t) => s + t.pnl, 0);
  let e = start, pk = start, dd = 0; for (const t of [...trades].sort((a, b) => a.close - b.close)) { e += t.pnl; pk = Math.max(pk, e); dd = Math.max(dd, (pk - e) / pk); }
  return { n: trades.length, win: trades.length ? w.length / trades.length * 100 : 0, pf: l ? g / l : g ? 99 : 0, ret: (e / start - 1) * 100, dd: dd * 100, end: e };
}
