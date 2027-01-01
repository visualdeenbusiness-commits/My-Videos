// The bot's news desk. It reads the feeds, measures what the price did after each story, and finds the story behind a sudden move.
// A headline alone never touches a trade. Only a real sudden move with a matching headline does.
import * as N from '../docs/news.js'; import * as E from '../docs/engine.js'; import { M } from '../docs/markets.js'; import { take } from './sim.mjs';
const UA = 'TradeLabDemo/1.0 (+https://visualdeenbusiness-commits.github.io/My-Videos/)', MIN = 6e4, HOUR = 36e5, KEEP = 60, mem = {}; let next = 0;
const key = s => { let x = 5381; for (let i = 0; i < s.length; i++) x = (x * 33 ^ s.charCodeAt(i)) >>> 0; return x.toString(36); };

// Reads the feeds at most every two minutes, asking each one only for what changed. Returns how many stories are new.
export async function read(st, now) {
  if (now < next) return 0; next = now + 2 * MIN - 5000; st.news ??= []; if (st.nv !== 1) { st.nv = 1; st.news = []; delete st.jat; } const got = []; let ok = 0, fresh = 0;
  await Promise.all(N.FEEDS.map(async d => { const m = mem[d.id] ??= {}; try {
    const r = await fetch(d.u, { headers: { 'User-Agent': UA, Accept: 'application/rss+xml, application/xml, text/xml, */*', ...(m.etag && { 'If-None-Match': m.etag }), ...(m.mod && { 'If-Modified-Since': m.mod }) }, signal: AbortSignal.timeout(12000) });
    if (r.status === 304) { ok++; return; } if (!r.ok) return; const L = N.parse(await r.text(), d, now); if (!L.length) return; ok++; m.etag = r.headers.get('etag'); m.mod = r.headers.get('last-modified'); for (const x of L) got.push({ ...x, d });
  } catch { } }));
  if (now - (st.cal?.at || 0) > 3 * HOUR) try { const r = await fetch(N.CALENDAR, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) }), j = r.ok ? await r.json() : null; if (Array.isArray(j)) st.cal = { at: now, w: N.calendar(j) }; } catch { }
  for (const x of got.sort((a, b) => a.t - b.t)) {
    if (x.t < now - 48 * HOUR || (st.news.length >= KEEP && x.t < st.news.at(-1).t)) continue; const old = st.news.find(o => Math.abs(o.t - x.t) < 24 * HOUR && (o.h === x.h || N.same(o.h, x.h))); if (old) { if (!old.f.includes(x.d.n) && old.f.length < 6) old.f.push(x.d.n); continue; }
    const j = N.judge(x.h, x.d.k); if (!j || j.big < 2) continue; st.news.push({ id: key(x.h), t: x.t, h: x.h, u: x.u, f: [x.d.n], topic: j.topic, big: j.big, wide: j.wide, syms: j.syms }); fresh++;
  }
  // Planned news counts as a story from the minute it is due
  for (const e of N.planned(st.cal?.w, now - 2 * HOUR, .2)) if (e.t <= now && !st.news.some(o => o.id === 'c' + e.t.toString(36) + key(e.n))) { st.news.push({ id: 'c' + e.t.toString(36) + key(e.n), t: e.t, h: `Just out: ${e.n}${e.f ? ` (expected ${e.f}${e.p ? `, last time ${e.p}` : ''})` : ''}`, u: '', f: ['Calendar'], topic: 'us', big: 3, wide: 'all', syms: [] }); fresh++; }
  st.news = st.news.sort((a, b) => b.t - a.t).slice(0, KEEP); st.feeds = { ok, all: N.FEEDS.length, at: now }; return fresh;
}

// The last finished 5-minute price at a moment, or null when the candles do not reach back that far
const at = (c, t) => { if (!c?.length || c[0][0] > t) return null; let a = 0, b = c.length - 1, r = -1; while (a <= b) { const m = (a + b) >> 1; if (c[m][0] + 3e5 <= t) { r = m; a = m + 1; } else b = m - 1; } return r < 0 ? null : c[r][4]; };
// What the price did 15 minutes, 1 hour and 4 hours after each story: { market: [price at the news, %, %, %] }
export function react(st, H, now) {
  let n = 0; for (const x of st.news || []) {
    if (x.done) continue; x.rx ??= {}; let open = false; for (const s of N.watch(x)) {
      const c = H[s]?.['5m'], p0 = x.rx[s]?.[0] ?? at(c, x.t); if (p0 == null) { if (now - x.t < 5 * HOUR) open = true; continue; } const r = x.rx[s] ??= [p0, null, null, null];
      [15, 60, 240].forEach((m, i) => { if (r[i + 1] != null || now < x.t + m * MIN) return; const p = at(c, x.t + m * MIN); if (p != null) { r[i + 1] = +((p / p0 - 1) * 100).toFixed(2); n++; } }); if (r[3] == null) open = true;
    } if (!open || now - x.t > 6 * HOUR) x.done = 1;
  } return n;
}

// New sudden moves since the last look, for every market
export function watchMoves(st, H, syms, now) {
  // The very first look also marks what moved the market in the last two days, without touching any trade
  st.jumps ??= []; const first = st.jat == null, from = first ? now - 48 * HOUR : Math.max(st.jat, now - HOUR); let n = 0;
  for (const s of syms) { const h = H[s]; if (!h?.['5m']?.length || !h['1d']?.length) continue; const last = st.jumps.reduce((q, j) => j.s === s ? Math.max(q, j.t) : q, 0); for (const j of E.jumps(h['5m'], E.prepare(h['1d'], 864e5), from, now, last)) { st.jumps.unshift({ s, ...j }); n++; } }
  if (first) for (const j of [...st.jumps].sort((a, b) => leads(a) - leads(b) || a.t - b.t)) if (now - j.t > HOUR && !j.n) { const x = story(st, j, j.t + HOUR); if (x) { j.n = x.id; moved(x, j); } }
  st.jat = now; st.jumps = st.jumps.filter(j => now - j.t < 24 * HOUR).sort((a, b) => b.t - a.t).slice(0, 80); return n;
}
const group = s => M[s]?.g, LEAD = { coin: ['BTCUSDT'], stock: ['SPYBUSDT', 'QQQBUSDT'] }, leads = j => (LEAD[group(j.s)] || []).includes(j.s) ? 0 : 1;
// Notes on a story that it moved the market. Returns true the first time.
const moved = (x, j) => { const v = +j.vol.toFixed(1); if (x.mv) { x.mv.v = Math.max(x.mv.v || 0, v); return false; } x.mv = { t: j.t, s: j.s, r: +(j.r * 100).toFixed(2), v }; return true; };
const names = (x, s) => x.syms.includes(s) || (s === 'xyz:CL' && x.topic === 'world' && x.big === 3);
// The best headline behind a sudden move, or null. A story counts when it names this market. Otherwise the leading market must have jumped the same way:
// then its story counts, or for the leader itself any story that can move everything.
export function story(st, j, now) {
  const g = group(j.s), L = LEAD[g] || [], lead = L.includes(j.s), first = lead ? j : (st.jumps || []).find(q => L.includes(q.s) && q.d === j.d && Math.abs(q.t - j.t) <= HOUR), all = (st.news || []).filter(x => x.big >= 2 && x.t <= now && x.t >= j.t - 3 * HOUR);
  const best = l => l.map(x => [x, x.big + (names(x, j.s) ? 1.5 : 0) + Math.min(x.f.length, 4) * .5 - Math.abs(j.t - x.t) / HOUR]).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  const own = all.filter(x => names(x, j.s)), wide = first ? all.filter(x => x.big === 3 && x.t > j.t - 1.5 * HOUR && (x.wide === 'all' || x.wide === g)) : [];
  if (lead) return best([...new Set([...own, ...wide])]); return best(own) || (first?.n && st.news.find(x => x.id === first.n)) || best(wide);
}
export const brief = x => ({ id: x.id, h: x.h, u: x.u, f: x.f[0], t: x.t });
// Which open trades a sudden move touches: every coin when Bitcoin jumps, every stock when the S&P 500 or Nasdaq fund jumps, otherwise only that market
export const touches = (j, s) => s === j.s || ((LEAD[group(j.s)] || []).includes(j.s) && group(s) === group(j.s));
// A sudden move with a matching headline: close the trades it hurts, then let the News strategy go with it. Tested on 269 sudden Bitcoin moves:
// closing every trade would have cost three quarters of the profit, closing only the hurt ones about a tenth. The setting `news: 'all'` closes everything.
// Sudden stock moves made nothing on average, so a stock is traded only on its own company's news, and small.
export function act(st, px, now, { closed, signal, note, nm, side = () => true }) {
  const S = st.settings, acc = st.accounts.news; let done = 0;
  for (const j of [...(st.jumps || [])].sort((a, b) => leads(a) - leads(b) || a.t - b.t)) {
    if (j.n || now - j.t > HOUR) continue; const x = story(st, j, now); if (!x) continue; j.n = x.id; done++; let shut = 0, opened = 0; const pct = `${j.d > 0 ? 'up' : 'down'} ${Math.abs(j.r * 100).toFixed(1)}%`;
    if (moved(x, j)) note(`Big news: ${x.h}. ${nm(j.s)} went ${pct} in an hour.`, 'news');
    for (const [k, a] of Object.entries(st.accounts)) if (S.news === 'all' || k !== 'news') for (const p of [...a.pos]) if (px[p.sym] && p.t < j.t && touches(j, p.sym) && (S.news === 'all' || p.d !== j.d)) { const t = E.closePos(a, p, px[p.sym], now, 'Closed on news'); t.news = brief(x); closed(k, t); shut++; }
    // A move against the 20-day side of the coin or of Bitcoin often turns back, so the News strategy leaves it alone
    const against = group(j.s) === 'coin' && px[j.s] && !side(j.s, px[j.s], j.d); if (against && x.mv?.s === j.s) x.mv.a = 1;
    if (acc && S.on && S.strats.includes('news') && px[j.s] && !against && (group(j.s) === 'coin' || names(x, j.s)) && j.vol >= E.JUMP.vol && Math.log(px[j.s] / j.px) * j.d > -.3 * Math.abs(j.r)) {
      const g = E.jumpPlan(j, px[j.s]); if (g) { g.news = brief(x); g.why = [`${nm(j.s)} went ${pct} in an hour, ${j.z.toFixed(0)} times its usual move`, `Trading was ${j.vol.toFixed(0)} times heavier than normal`]; const f = N.TOPICS[x.topic], res = take(acc, { t: now, k: 'news', s: j.s, f, g }, S); if (res === 'Opened') { opened++; (x.sig ??= []).push([j.s, j.d]); } signal('news', j.s, f, g, now, res, px[j.s]); }
    }
    if (shut) x.shut = (x.shut || 0) + shut; const old = st.alert, mine = old?.id === x.id; if (!old || mine || now - old.t > 6e5 || shut || opened) st.alert = { t: mine ? old.t : now, id: x.id, h: x.h, s: x.mv.s, r: x.mv.r, shut: x.shut || 0, sig: x.sig?.length || 0 };
  } return done;
}
