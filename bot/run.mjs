// One visit of the demo bot: read settings, manage open trades, look for new ones, save. Practice money only.
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import * as E from '../docs/engine.js'; import * as X from '../docs/claude.js'; import { MARKETS, M, HL, isHL, rows, hlRows, hlAsk } from '../docs/markets.js';
const DIR = process.env.DATA_DIR || 'data', NOW = Date.now(), DAY = 864e5, REPO = process.env.GITHUB_REPOSITORY, TOKEN = process.env.GITHUB_TOKEN;
const ALL = MARKETS.map(m => m.s), ALL_TF = ['15m', '1h', '4h', '1d'], KEYS = Object.keys(E.STRATEGIES), CLASSIC = KEYS.filter(k => k !== 'claude'), MAX_OPEN = 5;
const DEF = { on: true, balance: 100, lev: 10, risk: 5, tfs: ALL_TF, strats: KEYS, syms: ALL };
const num = (x, a, b, d) => Number.isFinite(+x) ? Math.min(b, Math.max(a, +x)) : d, pick = (x, all, d) => { const r = Array.isArray(x) ? all.filter(y => x.includes(y)) : []; return r.length ? r : d; };
export const clean = (s, old = DEF) => ({ on: typeof s.on === 'boolean' ? s.on : old.on, balance: num(s.balance, 10, 1e6, old.balance), lev: Math.round(num(s.lev, 1, 50, old.lev)), risk: num(s.risk, .25, 10, old.risk), tfs: pick(s.tfs, ALL_TF, old.tfs || ALL_TF), strats: pick(s.strats, KEYS, old.strats), syms: pick(s.syms, ALL, old.syms) });
const log = (...a) => console.log(...a), nm = s => M[s]?.t || s.replace('USDT', '');
async function get(u, o = {}) { let e; for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { ...o, headers: { 'User-Agent': 'Mozilla/5.0', ...o.headers }, signal: AbortSignal.timeout(15000) }); if (r.ok) return await r.json(); e = new Error(r.status + ' ' + u.split('?')[0]); } catch (x) { e = x; } await new Promise(s => setTimeout(s, (+process.env.WAIT || 1500) * (i + 1))); } throw e; }
const kl = async (s, tf, n = 600, from) => isHL(s) ? hlRows(await get(HL, hlAsk(s, tf, Math.floor(from ?? NOW - n * (E.TF[tf] || 6e4)), NOW))) : rows(await get(`https://data-api.binance.vision/api/v3/klines?symbol=${s}&interval=${tf}&limit=${n}${from ? '&startTime=' + Math.floor(from) : ''}`));
const pool = async (list, n, f) => { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await f(q.shift()); })); };
const done = (c, ms) => c.filter(k => k[0] + ms <= NOW);

const st = existsSync(`${DIR}/state.json`) ? JSON.parse(readFileSync(`${DIR}/state.json`)) : { v: 3, settings: DEF, accounts: {}, seen: {}, signals: [], started: NOW };
st.settings = clean(st.settings); st.errors = []; st.log ??= []; delete st.scan; const note = (m, kind = '') => { st.log.unshift({ t: NOW, m, kind }); log(m); };
if ((st.v || 1) < 3) { st.v = 3; st.settings.strats = KEYS; st.settings.syms = ALL; note(`New: Claude's strategy joined the race. The bot now watches ${ALL.length} markets.`, 'set'); }
const fresh = () => { st.accounts = {}; st.seen = {}; st.signals = []; st.started = NOW; delete st.cl; };

// Settings arrive from the app as a GitHub issue. Only the repo owner's own issues count.
if (TOKEN && REPO) try {
  const owner = REPO.split('/')[0], H = { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json' };
  const list = (await get(`https://api.github.com/repos/${REPO}/issues?state=open&creator=${owner}&sort=created&direction=asc&per_page=50`, { headers: H })).filter(i => i.title.startsWith('Bot settings') && !i.pull_request && i.user.login === owner);
  for (const i of list) {
    let msg; try { const m = i.body.match(/\{[\s\S]*\}/), s = JSON.parse(m[0]), n = clean(s, st.settings), money = n.balance !== st.settings.balance; st.settings = n; if (s.reset === true || money) fresh(); msg = `Done. Bot is ${n.on ? 'ON' : 'OFF'}: ${n.strats.length} strategies, $${n.balance} each, ${n.lev}x, ${n.risk}% risk, charts ${n.tfs.join(', ')}.`; } catch { msg = 'These settings could not be read, so nothing changed.'; }
    note(msg, 'set'); for (const [p, m, b] of [['/comments', 'POST', { body: msg }], ['', 'PATCH', { state: 'closed' }]]) await fetch(`https://api.github.com/repos/${REPO}/issues/${i.number}${p}`, { method: m, headers: H, body: JSON.stringify(b) });
  }
} catch (e) { st.errors.push('Settings: ' + e.message); }

const S = st.settings; for (const k of S.strats) st.accounts[k] ??= E.newAccount(S.balance, NOW);
const accs = Object.entries(st.accounts), cl = st.accounts.claude, held = new Set(accs.flatMap(([, a]) => a.pos.map(p => p.sym))), px = {}, D = {};
const clDay = Math.floor(NOW / DAY), clDue = !!cl && st.cl?.day !== clDay && (cl.pos.length > 0 || (S.on && S.strats.includes('claude')));

// Prices. A market that fails is skipped this time, never guessed.
await pool(new Set([...S.syms, ...held]), 8, async s => { try {
  const m = M[s] || { g: 'coin' }, need = S.tfs.filter(f => f !== '1d'); if (clDue && m.g === 'coin' && !need.includes('4h')) need.push('4h');
  const [day, ...c] = await Promise.all([kl(s, '1d', 1000), ...need.map(f => kl(s, f, f === '4h' ? 1000 : 600))]); if (!day.length) throw new Error('no prices');
  const d = { day, tf: Object.fromEntries(need.map((f, i) => [f, c[i]])), fine: [] };
  if (held.has(s)) { let t = Math.min(...accs.flatMap(([, a]) => a.pos.filter(p => p.sym === s).map(p => p.last))); for (let n = 0; n < 40; n++) { const k = await kl(s, '1m', 1000, t); d.fine.push(...k); if (k.length < 1000) break; t = k.at(-1)[0] + 6e4; } }
  D[s] = d; px[s] = day.at(-1)[4];
} catch (e) { st.errors.push(`${nm(s)}: ${e.message}`); } });

const say = (k, t) => note(`${E.STRATEGIES[k].name} closed ${nm(t.sym)}: ${t.how}, ${t.pnl >= 0 ? '+' : '-'}$${Math.abs(t.pnl).toFixed(2)}`, t.pnl >= 0 ? 'up' : 'dn');
// 1. Exits, replaying every minute since the last visit so a late visit still gets the right price
for (const [k, a] of accs) for (const p of [...a.pos]) { const d = D[p.sym]; if (!d) continue; for (const c of done(d.fine, 6e4)) if (c[0] >= p.last) { const t = E.checkExit(a, p, c, c[0] + 6e4); if (t) { if (p.play) t.play = p.play; say(k, t); break; } } }

// 2. The four classic strategies: new trades only from candles that have just finished
let opened = 0, skipped = 0; const record = (k, s, f, g, res) => { st.signals.unshift({ k, s, tf: f, d: g.d, t: NOW, entry: px[s], stop: g.stop, target: g.target ?? null, why: g.why, res }); if (res === 'Opened') { opened++; note(`${E.STRATEGIES[k].name} opened a ${g.d > 0 ? 'long' : 'short'} on ${nm(s)} (${f})`, 'up'); } else skipped++; };
for (const s of S.syms) { const d = D[s]; if (!d) continue;
  const day = E.prepare(d.day, DAY), week = E.prepare(E.resample(d.day, 7 * DAY), 7 * DAY);
  for (const f of [...S.tfs].reverse()) { const ms = E.TF[f], c = done(f === '1d' ? d.day : d.tf[f] || [], ms); if (c.length < 212) continue; const P = E.prepare(c, ms), i = c.length - 1;
    for (const k of S.strats.filter(k => CLASSIC.includes(k))) { const g = E.signal(P, i, day, week, k), key = k + s + f; if (!g || st.seen[key] === g.t || NOW - g.t > ms) continue; st.seen[key] = g.t;
      const a = st.accounts[k], moved = (px[s] - g.entry) * g.d / g.risk; let res = 'Opened';
      if (!S.on) res = 'Bot is off'; else if (g.risk / px[s] < .0028) res = 'Move too small to pay the fees'; else if (moved > .5 || moved < -.7) res = 'Price already moved'; else if (a.pos.some(p => p.sym === s)) res = 'Already in a trade'; else if (a.pos.length >= MAX_OPEN) res = `${MAX_OPEN} trades already open`;
      else { if (g.target != null) g.target = px[s] + g.d * Math.abs(px[s] - g.stop) * 2; if (!E.openPos(a, s, g, px[s], NOW, { ...S, tf: f })) res = 'Not enough balance'; }
      record(k, s, f, g, res); } } }

// 3. Claude's strategy: one careful decision a day, right after the daily candle closes. Its stops are still watched on every visit.
if (clDue) try {
  const F = {}, K = {}, pre = JSON.parse(readFileSync(new URL('../docs/prehistory.json', import.meta.url))), weekday = t => { const w = new Date(t).getUTCDay(); return w > 0 && w < 6; }, stocksToday = weekday((clDay - 1) * DAY);
  for (const m of MARKETS) { const d = D[m.s]; if (!d) continue;
    if (m.g === 'coin') { const c = done(d.tf['4h'] || [], 144e5); if (c.length > 360 && NOW - c.at(-1)[0] < 3 * 144e5) F[m.t] = X.prepCoin(c.map(k => [k[0], k[1], k[2], k[3], k[4], k[6]])).at(c.length - 1); }
    else if (stocksToday && pre[m.t]) { const live = done(d.day, DAY).slice(1).filter(k => weekday(k[0])).map(k => [k[0] / DAY, k[4]]), c = [...pre[m.t].filter(k => k[0] < live[0]?.[0]), ...live]; if (c.at(-1)[0] === clDay - 1) K[m.t] = X.prepStock(c).at(c.length - 1); } }
  const mood = X.mood(F), rk = X.stockRank(K), picks = []; if (!mood) throw new Error('not enough coin prices for the market mood');
  for (const p of [...cl.pos]) { const m = M[p.sym]; if (!m || !px[p.sym]) continue; const why = m.g === 'coin' ? X.coinExit({ ...p, coin: m.t }, F[m.t], mood, NOW) : X.stockExit(K[m.t]); if (why) { const t = E.closePos(cl, p, px[p.sym], NOW, why); t.play = p.play; say('claude', t); } }
  const c = []; for (const m of MARKETS) { if (!S.syms.includes(m.s)) continue; const g = m.g === 'coin' ? X.coinPlan(m.t, F[m.t], mood) : X.stockPlan(m.t, K[m.t], rk); if (g) c.push([m, g]); }
  for (const [m, g] of c.sort((a, b) => b[1].score - a[1].score)) { const s = m.s, base = (F[m.t] || K[m.t]).px, moved = (px[s] - base) * g.d / Math.abs(base - g.stop); let res = 'Opened';
    if (cl.pos.some(p => p.sym === s)) continue;
    const heat = cl.pos.reduce((q, p) => q + Math.max(0, (p.entry - p.stop) * p.d) * p.qty, 0) / cl.cash * 100, risk = Math.min(g.risk, X.LIMITS.heat - heat);
    if (!S.on || !S.strats.includes('claude')) res = 'Bot is off'; else if (moved > .5 || moved < -.7) res = 'Price already moved'; else if (cl.pos.length >= X.LIMITS.maxPos || risk < g.risk * .35) res = 'Account is full';
    else { g.stop += px[s] - base; const p = E.openPos(cl, s, g, px[s], NOW, { lev: S.lev, risk, autoLev: true, tf: X.PLAYS[g.play].name }); if (p) p.play = g.play; else res = 'Not enough balance'; }
    record('claude', s, X.PLAYS[g.play].name, g, res); picks.push([s, g.play, g.d, res]); }
  st.cl = { day: clDay, at: NOW, healthy: mood.healthy, sick: mood.sick, btc: +mood.z20.toFixed(2), rising: Math.round((mood.breadth + 1) * 50), coins: Object.keys(F).length, stocks: Object.keys(K).length, picks };
} catch (e) { st.errors.push("Claude's strategy: " + e.message); }

const n = Object.keys(px).length; if (!S.on) note('Visited. The bot is off, so no new trades.', 'look'); else if (!opened) note(`Checked ${n} markets on ${S.tfs.length} charts. ${skipped ? `${skipped} setups, but no room or too late.` : 'No new setup.'}`, 'look');
for (const [, a] of accs) { a.curve.push([NOW, +E.equity(a, px).toFixed(4)]); if (a.curve.length > 1500) a.curve = a.curve.filter((_, i) => i % 2 === 0 || i > 1300); a.trades = a.trades.slice(-400); }
st.log = st.log.slice(0, 80); st.signals = st.signals.slice(0, 100); st.px = { ...st.px, ...px }; st.at = NOW; mkdirSync(DIR, { recursive: true }); rmSync(`${DIR}/spx.json`, { force: true });
writeFileSync(`${DIR}/state.json`, JSON.stringify(st));
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `again=${S.on || accs.some(([, a]) => a.pos.length) ? 'yes' : 'no'}\n`);
log('Saved.', accs.map(([k, a]) => `${k} $${E.equity(a, px).toFixed(2)} (${a.pos.length} open)`).join(', '), `${n} markets`, st.errors);
process.exit(n ? 0 : 1);
