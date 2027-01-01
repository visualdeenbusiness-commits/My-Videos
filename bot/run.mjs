// The demo bot: read settings, watch open trades, look for new ones, save. Practice money only.
// On GitHub it keeps going for about 50 minutes, looking every 5 minutes, and the next run takes over (LOOP_MIN). Without LOOP_MIN it looks once.
import { readFileSync, writeFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'; import { execFileSync } from 'node:child_process';
import * as E from '../docs/engine.js'; import * as X from '../docs/claude.js'; import * as K from '../docs/quick.js'; import { MARKETS, M, HL, isHL, rows, hlRows, hlAsk } from '../docs/markets.js'; import { scan, order, advance, daily, CHARTS, CLASSIC, DAY } from './sim.mjs'; import * as Desk from './news.mjs';
const DIR = process.env.DATA_DIR || 'data', REPO = process.env.GITHUB_REPOSITORY, TOKEN = process.env.GITHUB_TOKEN, SHA = process.env.GITHUB_SHA, LOOP = +process.env.LOOP_MIN || 0, STEP = 3e5, MIN = 6e4;
const ALL = MARKETS.map(m => m.s), KEYS = Object.keys(E.STRATEGIES), DEF = { on: true, balance: 100, lev: 10, risk: 1.5, news: 'hurt', tfs: CHARTS, strats: KEYS, syms: ALL };
// What version 7 added. It is switched on for a bot that was already running
const NEW7 = new Set(['quick', '2h', ...'STRK TRUMP FET XPL ASTER ZRO QNT WLFI DASH TIA PENGU RENDER POL OP JST ETHFI APE ETC PENDLE CAKE'.split(' ').map(t => t + 'USDT')]);
const num = (x, a, b, d) => Number.isFinite(+x) ? Math.min(b, Math.max(a, +x)) : d, pick = (x, all, d) => { const r = Array.isArray(x) ? all.filter(y => x.includes(y)) : []; return r.length ? r : d; };
export const clean = (s, old = DEF) => ({ on: typeof s.on === 'boolean' ? s.on : old.on, balance: num(s.balance, 10, 1e6, old.balance), lev: Math.round(num(s.lev, 1, 50, old.lev)), risk: num(s.risk, .25, 10, old.risk), news: ['hurt', 'all'].includes(s.news) ? s.news : old.news || 'hurt', tfs: pick(s.tfs, CHARTS, old.tfs || CHARTS), strats: pick(s.strats, KEYS, old.strats), syms: pick(s.syms, ALL, old.syms) });
const nm = s => M[s]?.t || s.replace('USDT', ''), sleep = ms => new Promise(r => setTimeout(r, ms)), money = x => `${x >= 0 ? '+' : '-'}$${Math.abs(x).toFixed(2)}`;
async function get(u, o = {}) { let e; for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { ...o, headers: { 'User-Agent': 'Mozilla/5.0', ...o.headers }, signal: AbortSignal.timeout(15000) }); if (r.ok) return await r.json(); e = new Error(r.status + ' ' + u.split('?')[0]); } catch (x) { e = x; } await sleep((+process.env.WAIT || 1500) * (i + 1)); } throw e; }
const pool = async (list, n, f) => { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await f(q.shift()); })); };
const gh = (p, o = {}) => fetch(`https://api.github.com/repos/${REPO}${p}`, { ...o, headers: { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json', ...o.headers }, signal: AbortSignal.timeout(15000) });

let NOW = Date.now(), changed = true;
const st = existsSync(`${DIR}/state.json`) ? JSON.parse(readFileSync(`${DIR}/state.json`)) : { v: 8, settings: DEF, accounts: {}, signals: [], started: NOW };
st.settings = clean(st.settings); st.log ??= []; st.signals ??= [];
const note = (m, kind = '', t = NOW) => { if (kind === 'look' && st.log[0]?.kind === 'look') st.log.shift(); else if (kind !== 'look') changed = true; st.log.unshift({ t, m, kind }); console.log(new Date(t).toISOString().slice(5, 16), m); };
const fresh = () => { st.accounts = {}; st.signals = []; st.started = NOW; st.last = {}; delete st.cl; };
upgrade();
// The second race: smaller trades, no limit on open trades, and a News strategy. Everyone starts again.
// Version 6: Claude got new rules (closer stops, 4-hour breakouts), so only its account starts again. The other five keep running.
// Version 7: the Quick strategy joins, with 20 more coins and the 2-hour chart. Every running account goes on as it is.
// Version 8: after a check on seven years of prices, ICT, Trend and Slow only go with the 20-day trend, and Trend and Combined leave the small charts. The accounts go on, and open trades keep their stops.
function upgrade() {
  if ((st.v || 1) < 5) { st.settings = { ...DEF, on: st.settings.on }; fresh(); note('New race: all six strategies start again with $100. Trades are smaller now, so every signal can be taken, and a News strategy joins.', 'set'); }
  else if (st.v < 6) { delete st.accounts.claude; delete st.cl; st.signals = st.signals.filter(x => x.k !== 'claude'); note(`Claude starts again from $${st.settings.balance} with better rules: closer stops, bigger rewards and breakouts on the 4-hour chart. The other five keep running.`, 'set'); }
  if (st.v === 5 || st.v === 6) { const S = st.settings, add = (L, all) => all.filter(x => L.includes(x) || NEW7.has(x)); S.strats = add(S.strats, KEYS); S.tfs = add(S.tfs, CHARTS); S.syms = add(S.syms, ALL); note(`New: the Quick strategy joins with $${S.balance}, the bot watches ${S.syms.length} markets, and trades are bigger. The other strategies keep running.`, 'set'); }
  if (st.v >= 5 && st.v < 8) note('Better rules: ICT, Trend and Slow now only go with the 20-day trend, and Trend and Combined only use the 4 hour and day charts. All accounts keep running.', 'set');
  st.v = 8;
}

// ---- Prices, kept in memory between looks ----
const H = {}, WANT = { '5m': 1000, '15m': 700, '30m': 700, '1h': 700, '2h': 700, '4h': 1000, '1d': 1000 };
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
  NOW = Date.now(); st.errors = []; if (TOKEN && REPO) try { await settings(); } catch (e) { st.errors.push('Settings: ' + e.message); } await news();
  const S = st.settings; for (const k of S.strats) st.accounts[k] ??= E.newAccount(S.balance, NOW); const accs = Object.entries(st.accounts), held = new Set(accs.flatMap(([, a]) => a.pos.map(p => p.sym))), px = {}, ok = new Set(); st.last ??= {}; for (const s in st.last) if (!S.syms.includes(s)) delete st.last[s]; const stops = () => accs.map(([, a]) => a.pos.map(p => p.stop + ':' + p.hit)).join(), before = stops();
  const quick = S.strats.includes('quick'), from = {}; await pool(new Set([...S.syms, ...held, ...(quick || S.strats.includes('news') ? ['BTCUSDT'] : [])]), 12, async s => { try { await refresh(s); px[s] = H[s].px; ok.add(s); } catch (e) { st.errors.push(`${nm(s)}: ${e.message}`); } });
  // Every signal since the last look, in the order it came. A late look therefore gives the same trades as a punctual one.
  const ev = [], b4 = ok.has('BTCUSDT') ? H.BTCUSDT['4h'] : null, strats = S.strats.filter(k => k !== 'news'); for (const s of S.syms) if (ok.has(s)) { from[s] = Math.max(st.last[s] ?? NOW - STEP, NOW - 2 * DAY); ev.push(...scan(s, H[s]['1d'], Object.fromEntries(S.tfs.map(f => [f, H[s][f]])), from[s], NOW, strats, b4, H[s]['4h'])); st.last[s] = NOW; }
  if (b4) st.btc = +K.btcSide(b4, NOW).toFixed(2); // which way Bitcoin leans, for the app
  // Jumps need all coins side by side
  if (quick && b4 && S.tfs.includes('5m')) ev.push(...K.jumpSignals(S.syms.filter(s => ok.has(s) && M[s].g === 'coin' && H[s]['5m'].length > 600).map(s => ({ s, c5: H[s]['5m'], h1: H[s]['1h'], D: E.prepare(H[s]['1d'], DAY), from: from[s] })), b4, NOW, NOW));
  ev.sort(order); const need = {}; for (const [, a] of accs) for (const p of a.pos) need[p.sym] = Math.min(need[p.sym] ?? Infinity, p.last); for (const e of ev) need[e.s] = Math.min(need[e.s] ?? Infinity, e.t);
  const fine = {}; await pool(Object.keys(need), 12, async s => { try { fine[s] = await minutes(s, need[s]); } catch (e) { st.errors.push(`${nm(s)} minutes: ${e.message}`); } });
  const small = function* (s, a, b) { for (const x of fine[s] || []) if (x[0][0] >= a && x[1] <= b) yield x; }, notes = []; let opened = 0, skipped = 0;
  const closed = (k, t) => notes.push([t.close, `${E.STRATEGIES[k].name} closed ${nm(t.sym)}: ${t.how}${t.hit ? ` after target ${t.hit}` : ''}, ${money(t.pnl)}`, t.pnl >= 0 ? 'up' : 'dn']);
  const signal = (k, s, f, g, t, res, price) => { if (res === 'Opened') { opened++; notes.push([t, `${E.STRATEGIES[k].name} opened a ${g.d > 0 ? 'long' : 'short'} on ${nm(s)} (${f})`, 'up']); return; } if (/Already|Not a market|Enough trades/.test(res)) return; skipped++; if (!st.signals.some(x => x.k === k && x.s === s && x.d === g.d && t - x.t < DAY)) st.signals.unshift({ k, s, tf: f, d: g.d, t, entry: price, stop: g.stop, tg: g.tg, why: g.why, ict: g.ict, news: g.news, play: g.play, res }); };
  for (const [k, a] of accs) advance(a, ev.filter(e => e.k === k), NOW, S, small, (what, x, res) => what === 'close' ? closed(k, x) : signal(k, x.s, x.f, x.g, x.t, res, x.g.entry));
  const cl = st.accounts.claude; if (cl) try { claude(cl, px, closed, signal); } catch (e) { st.errors.push("Claude's strategy: " + e.message); }
  if (Desk.react(st, H, NOW)) changed = true; Desk.watchMoves(st, H, [...S.syms].filter(s => ok.has(s)), NOW); if (Desk.act(st, px, NOW, { closed, signal, note, nm, side: (s, p, d) => !b4 || K.withTrend(H[s]['4h'], b4, NOW, p, d) })) changed = true;
  if (stops() !== before) changed = true; for (const n of notes.sort((a, b) => a[0] - b[0])) note(n[1], n[2], n[0]);
  const n = Object.keys(px).length; if (!notes.length) note(S.on ? `Checked ${n} markets on ${S.tfs.length} charts. ${skipped ? 'Found a setup it could not take.' : 'No new setup.'}` : 'The bot is off, so no new trades.', 'look');
  for (const [, a] of accs) { const e = +E.equity(a, px).toFixed(4), l = a.curve.at(-1); if (notes.length || !l || NOW - l[0] >= 14 * MIN) a.curve.push([NOW, +e.toFixed(2)]); trim(a); }
  st.log = st.log.slice(0, 80); st.signals = st.signals.sort((a, b) => b.t - a.t).slice(0, 40); st.px = { ...st.px, ...px }; st.at = NOW; delete st.done;
  console.log('Looked at', n, 'markets,', ev.length, 'signals.', accs.map(([k, a]) => `${k} $${E.equity(a, px).toFixed(2)} (${a.pos.length})`).join(', '), st.errors.length ? st.errors : ''); return { n, again: S.on || accs.some(([, a]) => a.pos.length) };
}
// ---- News ----
async function news() { try { const n = await Desk.read(st, Date.now()); if (n) changed = true; if (st.feeds && st.feeds.ok < st.feeds.all / 2) st.errors.push(`News: only ${st.feeds.ok} of ${st.feeds.all} sources answered`); return n; } catch (e) { st.errors.push('News: ' + e.message); return 0; } }
// Old trades keep their numbers but lose the chart details, so the file stays small. Very old ones are only counted.
function trim(a) {
  // The balance history: every look for a day, then one an hour, after ten days one every three hours
  const seen = new Set(); a.curve = a.curve.filter(([t], i) => { const age = NOW - t, k = age < DAY ? t : Math.floor(t / (age < 10 * DAY ? 36e5 : 108e5)); if (i && i < a.curve.length - 1 && seen.has(k)) return false; seen.add(k); return true; });
  a.trades.sort((x, y) => x.close - y.close); const L = a.trades.length; for (let i = 0; i < L - 60; i++) for (const q of ['why', 'mv', 'ict', 'news']) delete a.trades[i][q]; for (const t of a.trades) if (t.mv?.length > 14) { const n = t.mv.length; t.mv = t.mv.filter((_, i) => i === n - 1 || i % Math.ceil(n / 12) === 0); } if (L > 400) { a.past ??= { w: 0, l: 0 }; for (const t of a.trades.splice(0, L - 400)) t.pnl > 0 ? a.past.w++ : a.past.l++; } }

// What Claude reads: every coin from its 4-hour candles, every stock from its weekday closes
const PRE = JSON.parse(readFileSync(new URL('../docs/prehistory.json', import.meta.url))), weekday = t => { const w = new Date(t).getUTCDay(); return w > 0 && w < 6; };
function readings(day) {
  const F = {}, K = {}; for (const m of MARKETS) { const h = H[m.s]; if (!h?.px) continue;
    if (m.g === 'coin') { const c = h['4h'] || []; if (c.length > 360 && NOW - c.at(-1)[0] < 3 * 144e5) F[m.t] = X.prepCoin(c).at(c.length - 1); }
    else if (PRE[m.t]) { const live = (h['1d'] || []).slice(1).filter(k => weekday(k[0])), c = [...PRE[m.t].filter(k => k[0] < live[0]?.[0] / DAY), ...live.map(k => [k[0] / DAY, k[4]])], f = c.length > 200 ? X.prepStock(c).at(c.length - 1) : null; if (f && c.at(-1)[0] >= day - 4) K[m.t] = { ...f, day: c.at(-1)[0], low: Math.min(...live.slice(-X.PLAYS.dip.low).map(k => k[3])) }; } }
  return { F, K };
}
// Claude's breakouts come with the other signals. Strong coins and stock dips are decided once a day, right after the daily candle closes.
function claude(cl, px, closed, signal) {
  const S = st.settings, day = Math.floor(NOW / DAY), on = S.on && S.strats.includes('claude'), { F, K } = readings(day), first = st.cl?.day !== day && (cl.pos.length || on);
  if (first) { const picks = [], fresh = Object.fromEntries(Object.entries(K).filter(([, f]) => f.day === day - 1)), r = daily(cl, { F, K: fresh, px }, NOW, { ...S, on }, (what, x, res) => { if (what === 'close') return closed('claude', x); signal('claude', x.s, x.f, x.g, x.t, res, x.g.entry); if (res !== 'Already in a trade') picks.push([x.s, x.g.play, x.g.d, res]); });
    if (!r) throw new Error('not enough coin prices for the market mood'); st.cl = { day, at: NOW, ok: r.m.ok, btc: +r.m.z20.toFixed(2), rising: Math.round((r.m.breadth + 1) * 50), coins: Object.keys(F).length, stocks: Object.keys(K).length, picks }; changed = true; }
  // Why there is no trade on each of the other markets, for the list in the app
  const m = X.mood(F), rk = X.stockRank(K); st.why = {}; for (const s of S.syms) { const M1 = M[s], p = cl.pos.find(q => q.sym === s), h = H[s]; if (!M1 || !h?.px) continue; const c = h['4h'] || [], D = (h['1d'] || []).length > 15 ? E.dayRange(E.prepare(h['1d'], DAY), NOW) : NaN, [hi, lo] = c.length > 30 ? X.levels(c, c.length) : [0, 0];
    st.why[s] = p ? 'In a trade' : X.waits({ coin: M1.g === 'coin', stock: M1.g === 'stock' && !/^(SPY|QQQ)$/.test(M1.t), range: D, f: M1.g === 'coin' ? F[M1.t] : K[M1.t], rank: M1.g === 'coin' ? m?.rank[M1.t] : rk[M1.t], ok: m?.ok, hi, lo }); }
}

// ---- Saving, and staying alive on GitHub ----
const save = () => { mkdirSync(DIR, { recursive: true }); writeFileSync(`${DIR}/state.json`, JSON.stringify(st, (_, v) => typeof v === 'number' && !Number.isInteger(v) ? +v.toPrecision(9) : v)); };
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
    const next = Math.floor(Date.now() / STEP) * STEP + STEP + 7000; let stop = false; while (Date.now() < next && !stop) { await sleep(Math.min(20000, Math.max(500, next - Date.now()))); if (Date.now() < next) try { if ((await inbox()).length) stop = true; } catch { } if (!stop) await news(); }
  }
  if (changed && LOOP) { await sleep(5000); push(); } process.exit(r.n ? 0 : 1);
}
