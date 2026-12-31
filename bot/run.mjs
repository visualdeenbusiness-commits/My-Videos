// One visit of the demo bot: read settings, manage open trades, look for new ones, save. Practice money only.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import * as E from '../docs/engine.js';
import { open, waiting, keyId, goodKey } from './inbox.mjs';
const DIR = process.env.DATA_DIR || 'data', NOW = Date.now(), REPO = process.env.GITHUB_REPOSITORY, TOKEN = process.env.GITHUB_TOKEN;
export const COINS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT', 'LINKUSDT', 'AVAXUSDT', 'SPX'];
const DEF = { on: true, balance: 100, lev: 5, risk: 1, tf: '1h', strats: ['swing', 'ict', 'trend', 'all'], syms: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'] };
const num = (x, a, b, d) => Number.isFinite(+x) ? Math.min(b, Math.max(a, +x)) : d, pick = (x, all, d) => { const r = Array.isArray(x) ? all.filter(y => x.includes(y)) : []; return r.length ? r : d; };
export const clean = (s, old = DEF) => ({ on: typeof s.on === 'boolean' ? s.on : old.on, balance: num(s.balance, 10, 1e6, old.balance), lev: Math.round(num(s.lev, 1, 50, old.lev)), risk: num(s.risk, .25, 10, old.risk), tf: ['15m', '1h', '4h'].includes(s.tf) ? s.tf : old.tf, strats: pick(s.strats, Object.keys(E.STRATEGIES), old.strats), syms: pick(s.syms, COINS, old.syms) });
const log = (...a) => console.log(...a);
async function get(u, h = {}) { let e; for (let i = 0; i < 3; i++) { try { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0', ...h }, signal: AbortSignal.timeout(15000) }); if (r.ok) return await r.json(); e = new Error(r.status + ' ' + u.split('?')[0]); } catch (x) { e = x; } await new Promise(s => setTimeout(s, (+process.env.WAIT || 1500) * (i + 1))); } throw e; }
const kl = async (s, i, q = '&limit=1000') => (await get(`https://data-api.binance.vision/api/v3/klines?symbol=${s}&interval=${i}${q}`)).map(k => [k[0], +k[1], +k[2], +k[3], +k[4], +k[5]]);
async function yf(i, r) { const d = (await get(`https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?interval=${i}&range=${r}`)).chart.result[0], q = d.indicators.quote[0]; return d.timestamp.map((t, j) => [t * 1000, ...['open', 'high', 'low', 'close'].map(k => q[k][j] == null ? null : +q[k][j].toFixed(2)), q.volume[j] || 0]).filter(k => k[1] && k[4]); }
const done = (c, ms) => c.filter(k => k[0] + ms <= NOW);

const read = (f, d) => existsSync(`${DIR}/${f}`) ? JSON.parse(readFileSync(`${DIR}/${f}`)) : d;
const st = read('state.json', { v: 1, settings: DEF, accounts: {}, seen: {}, signals: [], started: NOW });
st.settings = clean(st.settings); st.errors = []; st.log ??= []; st.scan = {}; const note = (m, kind = '') => { st.log.unshift({ t: NOW, m, kind }); log(m); };
const fresh = () => { st.accounts = {}; st.seen = {}; st.signals = []; st.started = NOW; };

st.keys ??= []; st.cmdAt ??= 0;
const apply = s => { const n = clean(s, st.settings), money = n.balance !== st.settings.balance; st.settings = n; if (s.reset === true || money) fresh(); return `Done. Bot is ${n.on ? 'ON' : 'OFF'}: $${n.balance} demo, ${n.lev}x, ${n.risk}% risk, ${n.tf} chart.`; };
// Buttons pressed in the app
try { const got = []; for (const m of await waiting()) { const x = await open(m, st.keys, st.cmdAt); if (x) got.push(x); }
  for (const x of got.sort((a, b) => a.at - b.at)) { if (!st.keys.length) st.keys.push(x.id); if (!st.keys.includes(x.id) || x.at <= st.cmdAt) continue; st.cmdAt = x.at; note(apply(x.settings), 'set'); }
} catch (e) { st.errors.push('Buttons: ' + e.message); }
// Backup: settings can also arrive as a GitHub issue. Only the repo owner's own issues count.
if (TOKEN && REPO) try {
  const owner = REPO.split('/')[0], H = { Authorization: `Bearer ${TOKEN}`, Accept: 'application/vnd.github+json' };
  const list = (await get(`https://api.github.com/repos/${REPO}/issues?state=open&creator=${owner}&sort=created&direction=asc&per_page=50`, H)).filter(i => i.title.startsWith('Bot settings') && !i.pull_request && i.user.login === owner);
  for (const i of list) {
    let msg; try { const s = JSON.parse(i.body.match(/\{[\s\S]*\}/)[0]); if (goodKey(s.key)) st.keys = [...st.keys.filter(k => k !== keyId(s.key)), keyId(s.key)].slice(-5); msg = apply(s); } catch { msg = 'These settings could not be read, so nothing changed.'; }
    note(msg, 'set'); for (const [p, m, b] of [['/comments', 'POST', { body: msg }], ['', 'PATCH', { state: 'closed' }]]) await fetch(`https://api.github.com/repos/${REPO}/issues/${i.number}${p}`, { method: m, headers: H, body: JSON.stringify(b) });
  }
} catch (e) { st.errors.push('Settings: ' + e.message); }

const S = st.settings, ms = E.TF[S.tf]; for (const k of S.strats) st.accounts[k] ??= E.newAccount(S.balance, NOW);
const px = {}, need = new Set([...S.syms, ...Object.values(st.accounts).flatMap(a => a.pos.map(p => p.sym))]), D = {};
let spx = read('spx.json', null);
try { spx = { at: NOW, '5m': await yf('5m', '5d'), '15m': await yf('15m', '1mo'), '1h': await yf('1h', '1y'), '1d': await yf('1d', '5y') }; } catch (e) { st.errors.push('S&P 500: ' + e.message); }
for (const s of need) try {
  if (s === 'SPX') { if (!spx) throw new Error('no data'); D[s] = { fine: spx['5m'], fms: 3e5, tf: S.tf === '15m' ? spx['15m'] : S.tf === '4h' ? E.resample(spx['1h'], 144e5) : spx['1h'], day: spx['1d'].map(k => [Math.floor(k[0] / 864e5) * 864e5, ...k.slice(1)]), open: NOW - spx['5m'].at(-1)[0] < 9e5 }; px[s] = spx['5m'].at(-1)[4]; continue; }
  const last = Math.min(NOW - 6e4, ...Object.values(st.accounts).flatMap(a => a.pos.filter(p => p.sym === s).map(p => p.last))); let fine = [], t = last;
  for (let n = 0; n < 30; n++) { const k = await kl(s, '1m', `&limit=1000&startTime=${Math.floor(t)}`); fine.push(...k); if (k.length < 1000) break; t = k.at(-1)[0] + 6e4; }
  const [tf, day] = await Promise.all([kl(s, S.tf), kl(s, '1d')]); D[s] = { fine, fms: 6e4, tf, day, open: true }; px[s] = tf.at(-1)[4];
} catch (e) { st.errors.push(`${s}: ${e.message}`); }

// 1. Exits, replaying every minute since the last visit so a late visit still gets the right price
for (const [name, a] of Object.entries(st.accounts)) for (const p of [...a.pos]) { const d = D[p.sym]; if (!d) continue; for (const k of done(d.fine, d.fms)) if (k[0] >= p.last) { const t = E.checkExit(a, p, k, k[0] + d.fms); if (t) { note(`${E.STRATEGIES[name].name} closed ${t.sym.replace('USDT', '')}: ${t.how}, ${t.pnl >= 0 ? '+' : '-'}$${Math.abs(t.pnl).toFixed(2)}`, t.pnl >= 0 ? 'up' : 'dn'); break; } } }

// 2. New trades, only from candles that have just finished
let found = 0;
for (const s of S.syms) { const d = D[s]; if (!d) continue;
  const c = done(d.tf, ms), P = E.prepare(c, ms), day = E.prepare(d.day, 864e5), week = E.prepare(E.resample(d.day, 6048e5), 6048e5), i = c.length - 1; st.scan[s] = E.read(P, i, day, week).score;
  for (const k of S.strats) { const g = E.signal(P, i, day, week, k), key = k + s; if (!g || st.seen[key] === g.t || NOW - g.t > ms) continue; st.seen[key] = g.t;
    const a = st.accounts[k], moved = (px[s] - g.entry) * g.d / g.risk; let res = 'Opened';
    if (!S.on) res = 'Bot is off'; else if (!d.open) res = 'Market closed'; else if (moved > .5 || moved < -.7) res = 'Price already moved'; else if (a.pos.some(p => p.sym === s)) res = 'Already in a trade'; else if (a.pos.length >= 3) res = '3 trades already open';
    else { if (g.target != null) g.target = px[s] + g.d * Math.abs(px[s] - g.stop) * 2; if (!E.openPos(a, s, g, px[s], NOW, S)) res = 'Not enough balance'; }
    st.signals.unshift({ k, s, tf: S.tf, d: g.d, t: NOW, entry: px[s], stop: g.stop, target: g.target, score: g.score, why: g.why, res }); note(`${E.STRATEGIES[k].name} saw a ${g.d > 0 ? 'long' : 'short'} on ${s.replace('USDT', '')}: ${res}`, res === 'Opened' ? 'up' : ''); found++; } }

for (const a of Object.values(st.accounts)) { a.curve.push([NOW, +E.equity(a, px).toFixed(4)]); if (a.curve.length > 1500) a.curve = a.curve.filter((_, i) => i % 2 === 0 || i > 1300); a.trades = a.trades.slice(-400); }
const nS = Object.keys(st.scan).length; if (!found) note(S.on ? `Checked ${nS} markets on the ${S.tf} chart. No setup yet.` : 'Visited. The bot is off, so no new trades.', 'look');
st.log = st.log.slice(0, 80); st.signals = st.signals.slice(0, 100); st.px = px; st.at = NOW; mkdirSync(DIR, { recursive: true });
writeFileSync(`${DIR}/state.json`, JSON.stringify(st)); if (spx) writeFileSync(`${DIR}/spx.json`, JSON.stringify(spx));
log('Saved.', Object.entries(st.accounts).map(([k, a]) => `${k} $${E.equity(a, px).toFixed(2)} (${a.pos.length} open)`).join(', '), st.errors);
if (Object.keys(px).length === 0) process.exit(1);
