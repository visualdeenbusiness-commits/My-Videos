// The demo bot: read settings, watch open trades, look for new ones, save. Practice money only.
// On GitHub it keeps going for about 50 minutes, looking every 5 minutes, and the next run takes over (LOOP_MIN). Without LOOP_MIN it looks once.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
import * as E from '../docs/engine.js'; import * as X from '../docs/claude.js'; import { MARKETS, M, HL, isHL, rows, hlRows, hlAsk } from '../docs/markets.js'; import { scan, order, advance, exits, CHARTS, CLASSIC, DAY } from './sim.mjs';
const DIR = process.env.DATA_DIR || 'data', REPO = process.env.GITHUB_REPOSITORY, TOKEN = process.env.GITHUB_TOKEN, SHA = process.env.GITHUB_SHA, LOOP = +process.env.LOOP_MIN || 0, STEP = 3e5, MIN = 6e4;
const ALL = MARKETS.map(m => m.s), KEYS = Object.keys(E.STRATEGIES), DEF = { on: true, balance: 100, lev: 10, risk: 5, tfs: CHARTS, strats: KEYS, syms: ALL };
const num = (x, a, b, d) => Number.isFinite(+x) ? Math.min(b, Math.max(a, +x)) : d, pick = (x, all, d) => { const r = Array.isArray(x) ? all.filter(y => x.includes(y)) : []; return r.length ? r : d; };
export const clean = (s, old = DEF) => ({ on: typeof s.on === 'boolean' ? s.on : old.on, balance: num(s.balance, 10, 1e6, old.balance), lev: Math.round(num(s.lev, 1, 50, old.lev)), risk: num(s.risk, .25, 10, old.risk), tfs: pick(s.tfs, CHARTS, old.tfs || CHARTS), strats: pick(s.strats, KEYS, old.strats), syms: pick(s.syms, ALL, old.syms) });
const nm = s => M[s]?.t || s.replace('USDT', ''), sleep = ms => new Promise(r => setTimeout(r, ms)), money = x => `${x >= 0 ? '+' : '-'}$${Math.abs(x).toFixed(2)}`;
async function get(u, o = {}) { let e; for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { ...o, headers: { 'User-Agent': 'Mozilla/5.0', ...o.headers }, signal: AbortSignal.timeout(15000) }); if (r.ok) return await r.json(); e = new Error(r.status + ' ' + u.split('?')[0]); } catch (x) { e = x; } await sleep((+process.env.WAIT || 1500) * (i + 1)); } throw e; }
const pool = async (list, n, f) => { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await f(q.shift()); })); };
const gh = (p, o = {}) => fetch(`https://api.github.com/repos/${REPO}${p}`, { ...o, headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json', ...o.headers }, signal: AbortSignal.timeout(15000) });

let NOW = Date.now(), changed = true;
const st = existsSync(`${DIR}/state.json`) ? JSON.parse(readFileSync(`${DIR}/state.json`)) : { v: 4, settings: DEF, accounts: {}, signals: [], started: NOW };
st.settings = clean(st.settings); st.log ??= []; st.signals ??= [];
const note = (m, kind = '', t = NOW) => { if (kind === 'look' && st.log[0]?.kind === 'look') st.log.shift(); else if (kind !== 'look') changed = true; st.log.unshift({ t, m, kind }); console.log(new Date(t).toISOString().slice(5, 16), m); };
const fresh = () => { st.accounts = {}; st.signals = []; st.started = NOW; st.last = {}; delete st.cl; };
upgrade();
// Older saved accounts get the new trade plan: four targets, a stop that follows the price, and leverage that fits the stop
function upgrade() {
  if ((st.v || 1) >= 4) return; st.v = 4; st.settings.tfs = CHARTS; st.settings.strats = KEYS; st.settings.syms = ALL; st.last = Object.fromEntries(ALL.map(s => [s, st.at || NOW])); delete st.seen; delete st.done; st.signals = [];
  for (const [k, a] of Object.entries(st.accounts)) for (const p of a.pos) {
    const r = p.trail || Math.abs(p.entry - p.stop); p.r = r; p.s0 = p.trail ? p.entry - p.d * p.trail : p.stop; p.hit = 0; p.target = null; p.best ??= p.entry;
    if (k === 'claude') { const u = r / (X.PLAYS[p.play]?.k || 5); p.tg = [1, 2, 3, 4].map(n => p.entry + p.d * u * n); } else { const m = E.MANAGE[k]; p.tg = [1, 2, 3, 4].map(n => p.entry + p.d * r * n); p.arm = m.arm; p.trail = m.trail * r; }
    const n = p.qty * p.entry, sd = r / p.entry, lo = a.start * E.RULES.minMargin, free = a.cash - a.pos.reduce((q, x) => q + x.margin, 0); let lev = Math.max(1, Math.min(p.lev, Math.floor(1 / (sd * 1.25 + .01)))); if (n / lev < lo) lev = Math.max(1, Math.min(lev, Math.floor(n / lo)));
    if (lev < p.lev && n / lev - p.margin <= free) { p.lev = lev; p.margin = n / lev; p.liq = p.entry * (1 - p.d * (1 / lev - E.COST.maint)); } if (p.margin < lo * .98) p.tiny = true;
  }
  // Trades already finished under the first rules: their stop and target follow from how they ended (the target was two steps away)
  for (const [, a] of Object.entries(st.accounts)) for (const t of a.trades) if (t.s0 == null) { const u = t.how === 'Take profit' ? Math.abs(t.exit - t.entry) / 2 : Math.abs(t.exit - t.entry); t.r = u; t.s0 = t.stop = t.entry - t.d * u; t.tg = [1, 2, 3, 4].map(n => t.entry + t.d * u * n); t.hit = t.how === 'Take profit' ? 2 : 0; }
  note('New: every trade now has 4 targets and a stop that follows the price. The bot also watches 5 and 30 minute charts.', 'set');
}

// ---- Prices, kept in memory between looks ----
const H = {}, WANT = { '5m': 700, '15m': 700, '30m': 700, '1h': 700, '4h': 1000, '1d': 1000 };
const kl = async (s, tf, n, from) => isHL(s) ? hlRows(await get(HL, hlAsk(s, tf, Math.floor(from ?? NOW - n * (E.TF[tf] || MIN)), NOW))) : rows(await get(`https://data-api.binance.vision/api/v3/klines?symbol=${s}&interval=${tf}&limit=${n}${from ? '&startTime=' + Math.floor(from) : ''}`));
async function refresh(s) { const h = H[s] ??= {}; await Promise.all(CHARTS.map(async f => {
  const ms = E.TF[f], old = h[f], last = old?.length ? old.at(-1)[0] : 0; if (old && f !== '5m' && NOW < last + 2 * ms) return;
  const n = old ? Math.min(1000, Math.ceil((NOW - last) / ms) + 1) : WANT[f], k = await kl(s, f, n); if (!k.length) { if (old) return; throw new Error('no prices'); } if (f === '5m') h.px = k.at(-1)[4];
  const done = k.filter(c => c[0] + ms <= NOW); if (!done.length) { h[f] ??= []; return; } const keep = old ? old.filter(c => c[0] < done[0][0]) : []; h[f] = [...keep, ...done].slice(-WANT[f] - 50);
})); }
// One-minute candles since a moment, for exits
async function minutes(s, from) { const out = []; let t = Math.floor(from / MIN) * MIN; for (let i = 0; i < 40; i++) { const k = await kl(s, '1m', 1000, t); out.push(...k); if (k.length < 1000) break; t = k.at(-1)[0] + MIN; } return out.filter(c => c[0] >= from && c[0] + MIN <= NOW).map(c => [c, c[0] + MIN]); }

// ---- Settings arrive from the app as a GitHub issue. Only the repo owner's own issues count. ----
async function inbox() { const owner = REPO.split('/')[0], r = await gh(`/issues?state=open&creator=${owner}&sort=created&direction=asc&per_page=50`); if (!r.ok) throw new Error(r.status); return (await r.json()).filter(i => i.title.startsWith('Bot settings') && !i.pull_request && i.user.login === owner); }
async function settings() {
  for (const i of await inbox()) {
    let msg; try { const m = i.body.match(/\{[\s\S]*\}/), s = JSON.parse(m[0]), n = clean(s, st.settings), again = n.balance !== st.settings.balance; if (n.on && !st.settings.on) st.last = {}; st.settings = n; if (s.reset === true || again) fresh(); msg = `Done. Bot is ${n.on ? 'ON' : 'OFF'}: ${n.strats.length} strategies, $${n.balance} each, up to ${n.lev}x, ${n.risk}% risk, charts ${n.tfs.join(', ')}.`; } catch { msg = 'These settings could not be read, so nothing changed.'; }
    note(msg, 'set'); for (const [p, m, b] of [['/comments', 'POST', { body: msg }], ['', 'PATCH', { state: 'closed' }]]) await gh(`/issues/${i.number}${p}`, { method: m, body: JSON.stringify(b) });
  }
}

// ---- One look at the markets ----
async function look() {
  NOW = Date.now(); st.errors = []; if (TOKEN && REPO) try { await settings(); } catch (e) { st.errors.push('Settings: ' + e.message); }
  const S = st.settings; for (const k of S.strats) st.accounts[k] ??= E.newAccount(S.balance, NOW); const accs = Object.entries(st.accounts), held = new Set(accs.flatMap(([, a]) => a.pos.map(p => p.sym))), px = {}, ok = new Set(); st.last ??= {}; for (const s in st.last) if (!S.syms.includes(s)) delete st.last[s]; const stops = () => accs.map(([, a]) => a.pos.map(p => p.stop + ':' + p.hit)).join(), before = stops();
  await pool(new Set([...S.syms, ...held]), 12, async s => { try { await refresh(s); px[s] = H[s].px; ok.add(s); } catch (e) { st.errors.push(`${nm(s)}: ${e.message}`); } });
  // Every signal since the last look, in the order it came. A late look therefore gives the same trades as a punctual one.
  const ev = [], strats = S.strats.filter(k => CLASSIC.includes(k)); for (const s of S.syms) if (ok.has(s)) { const from = Math.max(st.last[s] ?? NOW - STEP, NOW - 2 * DAY); ev.push(...scan(s, H[s]['1d'], Object.fromEntries(S.tfs.map(f => [f, H[s][f]])), from, NOW, strats)); st.last[s] = NOW; }
  ev.sort(order); const need = {}; for (const [, a] of accs) for (const p of a.pos) need[p.sym] = Math.min(need[p.sym] ?? Infinity, p.last); for (const e of ev) need[e.s] = Math.min(need[e.s] ?? Infinity, e.t);
  const fine = {}; await pool(Object.keys(need), 12, async s => { try { fine[s] = await minutes(s, need[s]); } catch (e) { st.errors.push(`${nm(s)} minutes: ${e.message}`); } });
  const small = function* (s, a, b) { for (const x of fine[s] || []) if (x[0][0] >= a && x[1] <= b) yield x; }, notes = []; let opened = 0, skipped = 0;
  const closed = (k, t) => notes.push([t.close, `${E.STRATEGIES[k].name} closed ${nm(t.sym)}: ${t.how}${t.hit ? ` after target ${t.hit}` : ''}, ${money(t.pnl)}`, t.pnl >= 0 ? 'up' : 'dn']);
  const signal = (k, s, f, g, t, res, price) => { if (res === 'Opened') { opened++; notes.push([t, `${E.STRATEGIES[k].name} opened a ${g.d > 0 ? 'long' : 'short'} on ${nm(s)} (${f})`, 'up']); return; } if (/Already in|Not a market/.test(res)) return; skipped++; if (!st.signals.some(x => x.k === k && x.s === s && x.d === g.d && t - x.t < DAY)) st.signals.unshift({ k, s, tf: f, d: g.d, t, entry: price, stop: g.stop, tg: g.tg || g.marks, why: g.why, ict: g.ict, res }); };
  for (const [k, a] of accs) if (k !== 'claude') advance(a, ev.filter(e => e.k === k), NOW, S, small, (what, x, res) => what === 'close' ? closed(k, x) : signal(k, x.s, x.f, x.g, x.t, res, x.g.entry));
  const cl = st.accounts.claude; if (cl) { exits(cl, NOW, small, (_, t) => closed('claude', t)); try { claude(cl, px, closed, signal); } catch (e) { st.errors.push("Claude's strategy: " + e.message); } }
  for (const [k, a] of accs) for (const p of [...a.pos]) if (p.tiny && px[p.sym]) closed(k, E.closePos(a, p, px[p.sym], NOW, 'Too small to keep')); // left over from the first version
  if (stops() !== before) changed = true; for (const n of notes.sort((a, b) => a[0] - b[0])) note(n[1], n[2], n[0]);
  const n = Object.keys(px).length; if (!notes.length) note(S.on ? `Checked ${n} markets on ${S.tfs.length} charts. ${skipped ? 'Found setups, but there was no room.' : 'No new setup.'}` : 'The bot is off, so no new trades.', 'look');
  for (const [, a] of accs) { const e = +E.equity(a, px).toFixed(4), l = a.curve.at(-1); if (notes.length || !l || NOW - l[0] >= 14 * MIN) a.curve.push([NOW, e]); if (a.curve.length > 1500) a.curve = a.curve.filter((_, i) => i % 2 === 0 || i > 1300); trim(a); }
  st.log = st.log.slice(0, 80); st.signals = st.signals.sort((a, b) => b.t - a.t).slice(0, 40); st.px = { ...st.px, ...px }; st.at = NOW; delete st.done;
  console.log('Looked at', n, 'markets,', ev.length, 'signals.', accs.map(([k, a]) => `${k} $${E.equity(a, px).toFixed(2)} (${a.pos.length})`).join(', '), st.errors.length ? st.errors : ''); return { n, again: S.on || accs.some(([, a]) => a.pos.length) };
}
// Old trades keep their numbers but lose the chart details, so the file stays small. Very old ones are only counted.
function trim(a) { a.trades.sort((x, y) => x.close - y.close); const L = a.trades.length; for (let i = 0; i < L - 120; i++) for (const q of ['why', 'mv', 'ict']) delete a.trades[i][q]; if (L > 400) { a.past ??= { w: 0, l: 0 }; for (const t of a.trades.splice(0, L - 400)) t.pnl > 0 ? a.past.w++ : a.past.l++; } }

// Claude's strategy: one careful decision a day, right after the daily candle closes. Its stops are watched on every look.
function claude(cl, px, closed, signal) {
  const S = st.settings, day = Math.floor(NOW / DAY); if (st.cl?.day === day || !(cl.pos.length || (S.on && S.strats.includes('claude')))) return;
  const F = {}, K = {}, pre = JSON.parse(readFileSync(new URL('../docs/prehistory.json', import.meta.url))), weekday = t => { const w = new Date(t).getUTCDay(); return w > 0 && w < 6; }, stocks = weekday((day - 1) * DAY);
  for (const m of MARKETS) { const h = H[m.s]; if (!h || !px[m.s]) continue;
    if (m.g === 'coin') { const c = h['4h'] || []; if (c.length > 360 && NOW - c.at(-1)[0] < 3 * 144e5) F[m.t] = X.prepCoin(c.map(k => [k[0], k[1], k[2], k[3], k[4], k[6]])).at(c.length - 1); }
    else if (stocks && pre[m.t]) { const live = (h['1d'] || []).slice(1).filter(k => weekday(k[0])).map(k => [k[0] / DAY, k[4]]), c = [...pre[m.t].filter(k => k[0] < live[0]?.[0]), ...live]; if (c.at(-1)[0] === day - 1) K[m.t] = X.prepStock(c).at(c.length - 1); } }
  const mood = X.mood(F), rk = X.stockRank(K), picks = []; if (!mood) throw new Error('not enough coin prices for the market mood');
  for (const p of [...cl.pos]) { const m = M[p.sym]; if (!m || !px[p.sym]) continue; const why = m.g === 'coin' ? X.coinExit({ ...p, coin: m.t }, F[m.t], mood, NOW) : X.stockExit(K[m.t]); if (why) closed('claude', E.closePos(cl, p, px[p.sym], NOW, why)); }
  const c = []; for (const m of MARKETS) { if (!S.syms.includes(m.s)) continue; const g = m.g === 'coin' ? X.coinPlan(m.t, F[m.t], mood) : X.stockPlan(m.t, K[m.t], rk); if (g) c.push([m, g]); }
  for (const [m, g] of c.sort((a, b) => b[1].score - a[1].score)) { const s = m.s, base = (F[m.t] || K[m.t]).px, moved = (px[s] - base) * g.d / Math.abs(base - g.stop); let res = 'Opened'; if (cl.pos.some(p => p.sym === s)) continue;
    const heat = cl.pos.reduce((q, p) => q + Math.max(0, (p.entry - p.stop) * p.d) * p.qty, 0) / cl.cash * 100, risk = Math.min(g.risk, X.LIMITS.heat - heat); g.stop += px[s] - base; g.marks = X.marks(g, px[s]);
    if (!S.on || !S.strats.includes('claude')) res = 'Bot is off'; else if (moved > .5 || moved < -.7) res = 'Price already moved'; else if (cl.pos.length >= X.LIMITS.maxPos || risk < g.risk * .35) res = 'Account is full';
    else { const p = E.openPos(cl, s, g, px[s], NOW, { lev: S.lev, risk, autoLev: true, minM: cl.start * E.RULES.minMargin, tf: X.PLAYS[g.play].name }); if (p) p.play = g.play; else res = 'Not enough free balance'; }
    signal('claude', s, X.PLAYS[g.play].name, g, NOW, res, px[s]); picks.push([s, g.play, g.d, res]); }
  st.cl = { day, at: NOW, healthy: mood.healthy, sick: mood.sick, btc: +mood.z20.toFixed(2), rising: Math.round((mood.breadth + 1) * 50), coins: Object.keys(F).length, stocks: Object.keys(K).length, picks }; changed = true;
}

// ---- Saving, and staying alive on GitHub ----
const save = () => { mkdirSync(DIR, { recursive: true }); writeFileSync(`${DIR}/state.json`, JSON.stringify(st, (_, v) => typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(10) : v)); };
let pushed = 0; function push() {
  if (!TOKEN || !REPO || !LOOP || (!changed && Date.now() - pushed < 14 * MIN)) return; const git = (...a) => execFileSync('git', a, { cwd: DIR, stdio: 'pipe', timeout: 60000 });
  try { rmSync(`${DIR}/.git`, { recursive: true, force: true }); git('init', '-q', '-b', 'data'); git('add', 'state.json'); git('-c', 'user.name=bot', '-c', 'user.email=bot@users.noreply.github.com', 'commit', '-qm', 'Demo accounts'); git('push', '-qf', `https://x-access-token:${TOKEN}@github.com/${REPO}`, 'data'); pushed = Date.now(); changed = false; } catch { console.log('Could not save to GitHub this time. Trying again at the next look.'); }
}
// Queue the next run early. GitHub starts it as soon as this one ends, whatever the reason.
let queued = false; async function queue() { if (queued || !LOOP || !TOKEN) return; try { const r = await gh('/actions/workflows/bot.yml/dispatches', { method: 'POST', body: '{"ref":"main"}' }); queued = r.ok; console.log(r.ok ? 'Next run is waiting.' : `Could not queue the next run (${r.status}).`); } catch (e) { console.log('Could not queue the next run:', e.message); } }
async function newer() { if (!SHA) return false; try { const r = await gh('/commits/main', { headers: { Accept: 'application/vnd.github.sha' } }), x = r.ok ? (await r.text()).trim() : SHA; return x.length === 40 && x !== SHA; } catch { return false; } }

export { look, save, st };
if (!process.env.NO_RUN) {
  const t0 = Date.now(); let r; if (st.settings.on || Object.values(st.accounts).some(a => a.pos.length)) await queue();
  for (;;) {
    r = await look(); save(); push(); if (!LOOP || !r.again) break; await queue(); if (Date.now() - t0 > LOOP * MIN || await newer()) break;
    const next = Math.floor(Date.now() / STEP) * STEP + STEP + 7000; let stop = false; while (Date.now() < next && !stop) { await sleep(Math.min(20000, Math.max(500, next - Date.now()))); if (Date.now() < next) try { if ((await inbox()).length) stop = true; } catch { } }
  }
  if (changed && LOOP) { await sleep(5000); push(); } process.exit(r.n ? 0 : 1);
}
