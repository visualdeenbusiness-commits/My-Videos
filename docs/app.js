import * as E from './engine.js';
const REPO = 'visualdeenbusiness-commits/My-Videos', RAW = `https://raw.githubusercontent.com/${REPO}/data/`;
const NAMES = { BTCUSDT: 'Bitcoin', ETHUSDT: 'Ethereum', SOLUSDT: 'Solana', BNBUSDT: 'BNB', XRPUSDT: 'XRP', DOGEUSDT: 'Dogecoin', ADAUSDT: 'Cardano', LINKUSDT: 'Chainlink', AVAXUSDT: 'Avalanche', SPX: 'S&P 500' };
const SY = Object.keys(NAMES), COINS = SY.filter(s => s !== 'SPX'), TFS = Object.keys(E.TF), $ = s => document.querySelector(s), v = $('#v');
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const tick = s => s === 'SPX' ? 'S&P 500' : s.replace('USDT', ''), th = s => esc(tick(s));
const fp = x => x == null ? '–' : x >= 1000 ? x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : x >= 1 ? x.toFixed(3) : x.toFixed(5);
const usd = x => (x < 0 ? '-' : '') + '$' + Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), sg = x => (x >= 0 ? '+' : '') + x.toFixed(2) + '%', cl = x => x >= 0 ? 'up' : 'dn', pl = x => `<span class="${cl(x)}">${x >= 0 ? '+' : ''}${usd(x)}</span>`;
const when = t => new Date(t).toLocaleString('en-US', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });
const store = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }, keep = (k, x) => { try { localStorage.setItem(k, JSON.stringify(x)); } catch { } };
let toastT; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2800); };
const px = {}, chg = {}; let page = store('tl_pend', 0) ? 'robot' : 'market', sym = 'BTCUSDT', tf = '1h', show = store('tl_show', { ema: true, zones: true, struct: true }), bot = null, spx = null, test = null, sel = 'swing', side = 1, lev = 5, draft = null, botErr = '';
let moreLog = false, fview = 'bot', fhist = false; let W = store('tl_wallet', null) || { ...E.newAccount(100, Date.now()), spot: {} }; const saveW = () => keep('tl_wallet', W);

// ---- Live data ----
const HOSTS = ['https://data-api.binance.vision', 'https://api.binance.com', 'https://api-gcp.binance.com']; let host = 0;
async function api(p) { for (let i = 0; i < HOSTS.length; i++) { try { const r = await fetch(HOSTS[host] + p, { signal: AbortSignal.timeout(9000) }); if (r.ok) { $('#net').textContent = 'Live'; return r.json(); } } catch { } host = (host + 1) % HOSTS.length; } $('#net').textContent = 'No live prices'; throw new Error('offline'); }
const cc = {}; async function candles(s, f) {
  const k = s + f; if (cc[k] && Date.now() - cc[k].at < 45e3) return cc[k].c; let c;
  if (s === 'SPX') { if (!spx) await loadSpx(); const z = spx; c = f === '4h' ? E.resample(z['1h'], E.TF[f]) : f === '1w' ? E.resample(z['1d'], E.TF[f]) : z[f]; if (f === '1d') c = c.map(q => [Math.floor(q[0] / 864e5) * 864e5, ...q.slice(1)]); }
  else c = (await api(`/api/v3/klines?symbol=${s}&interval=${f}&limit=1000`)).map(q => [q[0], +q[1], +q[2], +q[3], +q[4], +q[5]]);
  cc[k] = { at: Date.now(), c }; return c;
}
async function loadSpx() { const r = await fetch(RAW + 'spx.json?t=' + Math.floor(Date.now() / 12e4)); if (!r.ok) throw new Error('S&P data'); spx = await r.json(); const d = spx['1d'], z = spx['5m'].at(-1)[4], day = Math.floor(spx['5m'].at(-1)[0] / 864e5), prev = d.filter(k => Math.floor(k[0] / 864e5) < day).at(-1); px.SPX = z; if (prev) chg.SPX = (z / prev[4] - 1) * 100; }
let keyErr = ''; let pend = store('tl_pend', 0);
// With a key saved on this phone, settings go straight to GitHub. Without one, GitHub's own page opens.
async function send(o) {
  const key = store('tl_gh', ''), body = JSON.stringify(o); pend = Date.now(); keep('tl_pend', pend);
  if (!key) { window.open(`https://github.com/${REPO}/issues/new?title=${encodeURIComponent('Bot settings')}&body=${encodeURIComponent(body)}`, '_blank'); draw(); return scrollTo(0, 0); }
  let why = ''; try { const r = await fetch(`https://api.github.com/repos/${REPO}/issues`, { method: 'POST', headers: { Authorization: 'Bearer ' + key, Accept: 'application/vnd.github+json' }, body: JSON.stringify({ title: 'Bot settings', body }) }); if (!r.ok) why = r.status === 401 ? 'GitHub does not know this key. It was copied wrong, deleted or has expired. Remove it below and paste it again.' : r.status === 404 || (r.status === 403 && r.headers.get('x-ratelimit-remaining') !== '0') ? 'The key is real, but it is not allowed to send. On GitHub, edit the key: choose the My-Videos repository, and set Issues to Read and write.' : `GitHub is busy (${r.status}). Try again in a few minutes.`; } catch { why = 'Could not send. Check your internet and press it again.'; }
  keyErr = why; if (why) { pend = 0; keep('tl_pend', 0); toast('Not sent. See the note at the top.'); } else toast('Sent to the bot'); draw(); scrollTo(0, 0);
}
const keyBox = () => store('tl_gh', '') ? '<p class="mu sm">One-tap buttons are on. Your settings go to the bot without opening GitHub.</p><button class="mini" data-act="nokey">Remove the key from this phone</button>' : '<label for="gk">One-tap key (optional)</label><input id="gk" type="password" autocomplete="off" placeholder="github_pat_..." style="width:100%;background:var(--pan2);border:1px solid var(--ln);border-radius:8px;padding:11px 12px;font-size:16px"><button class="btn q" style="margin-top:8px" data-act="key">Save key on this phone</button><p class="mu sm">Without a key, a GitHub page opens and you press the green button there. The key stays on this phone and is sent only to GitHub.</p>';
async function loadBot() { try { let r = pend ? await fetch(`https://api.github.com/repos/${REPO}/contents/state.json?ref=data`, { cache: 'no-store', headers: { Accept: 'application/vnd.github.raw+json' } }).catch(() => null) : null; if (!r?.ok) r = await fetch(RAW + 'state.json?t=' + Math.floor(Date.now() / 3e4)); if (!r.ok) throw 0; bot = await r.json(); botErr = ''; if (pend && bot.log?.some(l => l.kind === 'set' && l.t > pend)) { pend = 0; keep('tl_pend', 0); draft = null; toast('The bot has your settings'); } } catch { botErr = 'The bot’s account could not be loaded. Check your internet and try again.'; } }
async function tickers() { try { const r = await api('/api/v3/ticker/24hr?symbols=' + encodeURIComponent(JSON.stringify(COINS))); for (const t of r) { px[t.symbol] = +t.lastPrice; chg[t.symbol] = +t.priceChangePercent; } live(); } catch { } }
let ws, wsAt = 0; function stream() { try { ws = new WebSocket('wss://data-stream.binance.vision/stream?streams=' + COINS.map(s => s.toLowerCase() + '@miniTicker').join('/')); ws.onmessage = e => { const d = JSON.parse(e.data).data; if (!d?.s) return; px[d.s] = +d.c; chg[d.s] = (d.c / d.o - 1) * 100; wsAt = Date.now(); $('#net').textContent = 'Live'; schedule(); }; ws.onclose = () => setTimeout(stream, 5000); } catch { } }
let q = 0; const schedule = () => { if (!q) q = setTimeout(() => { q = 0; live(); }, 400); };

// ---- Your own demo wallet ----
const used = () => W.pos.reduce((s, p) => s + p.margin, 0), spotVal = () => Object.entries(W.spot).reduce((s, [k, z]) => s + z.qty * (px[k] ?? z.cost / z.qty), 0), wEq = () => E.equity(W, px) + spotVal(), free = () => Math.max(0, W.cash - used());
function guard() { for (const p of [...W.pos]) { const x = px[p.sym]; if (!x) continue; const now = Date.now(), t = E.checkExit(W, p, [now, x, x, x, x], now); if (t) { toast(`${tick(t.sym)} closed: ${t.how}`); saveW(); if (page === 'futures') draw(); } } }
async function catchUp() { for (const p of [...W.pos]) try { if (p.sym === 'SPX') continue; const age = Date.now() - p.last, f = age < 5e7 ? ['1m', 6e4] : age < 25e7 ? ['5m', 3e5] : ['1h', 36e5]; const c = await api(`/api/v3/klines?symbol=${p.sym}&interval=${f[0]}&limit=1000&startTime=${p.last}`); for (const k of c) { const t = E.checkExit(W, p, k.slice(0, 6).map(Number), Math.min(Date.now(), k[0] + f[1])); if (t) { toast(`While you were away, ${tick(t.sym)} closed: ${t.how}`); break; } } } catch { } saveW(); }

// ---- Pages ----
const IC = { market: 'M4 19V9M10 19V5M16 19v-7M22 19H2', trade: 'M3 16l5-6 4 4 8-9M15 5h5v5', spot: 'M7 4v14M7 18l-3-3M7 18l3-3M17 20V6M17 6l-3 3M17 6l3 3', futures: 'M13 2L5 13h6l-1 9 8-12h-6z', portfolio: 'M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 7l12-4v4M17 13.5h.01' }, NM = { market: 'Market', trade: 'Live Trade', spot: 'Spot', futures: 'Futures', portfolio: 'Portfolio' };
$('#nav').innerHTML = Object.keys(IC).map(k => `<button data-page="${k}"><svg viewBox="0 0 24 24"><path d="${IC[k]}"/></svg>${NM[k]}</button>`).join('');
function go(p) { page = p; draft = null; draw(); scrollTo(0, 0); if (botPage()) loadBot().then(() => page === p && draw()); }
const botPage = () => page === 'portfolio' || page === 'robot' || (page === 'futures' && fview === 'bot'), SHORT = { ict: 'ICT', trend: 'Trend', all: 'Combined', swing: 'Slow' };
function draw() { document.querySelectorAll('nav button, #rb').forEach(b => b.classList.toggle('on', b.dataset.page === page)); killChart(); ({ market, trade, spot, futures, portfolio, robot })[page](); live(); }
const picker = (all = SY) => `<select id="sym" aria-label="Choose a market">${all.map(s => `<option value="${s}" ${s === sym ? 'selected' : ''}>${th(s)} · ${esc(NAMES[s])}</option>`).join('')}</select>`;
function live() { document.querySelectorAll('[data-px]').forEach(e => { e.textContent = fp(px[e.dataset.px]); }); document.querySelectorAll('[data-chg]').forEach(e => { const c = chg[e.dataset.chg]; if (c == null) return; e.textContent = sg(c); if (e.classList.contains('chg')) { e.dataset.ok = 1; e.classList.toggle('neg', c < 0); } else e.className = cl(c); }); document.querySelectorAll('[data-pnl]').forEach(e => { const [w, i] = e.dataset.pnl.split('|'), p = (w === 'me' ? W : bot?.accounts[w])?.pos[i]; if (p && px[p.sym]) { const g = (px[p.sym] - p.entry) * p.qty * p.d; e.innerHTML = e.dataset.roi ? `<span class="${cl(g)}">${sg(g / p.margin * 100)}</span>` : pl(g); } }); const t = $('#open'); if (t && bot) { const g = Object.values(bot.accounts).reduce((q, a) => q + E.equity(a, px) - a.cash, 0); t.innerHTML = pl(g); } const y = $('#tot'); if (y && bot) y.textContent = usd(Object.values(bot.accounts).reduce((q, a) => q + E.equity(a, px), 0)); const e = $('#eq'); if (e) e.textContent = usd(wEq()); guard(); liveCandle(); }

function market() { v.innerHTML = `<p class="mu sm">Tap a market to see its chart and signals.</p>` + SY.map(s => `<button class="coin" data-coin="${s}"><span><b>${th(s)}</b><br><span class="mu sm">${s === 'SPX' ? 'US stock index, about 5–30 min late' : esc(NAMES[s])}</span></span><span class="p" data-px="${s}">–</span><span class="chg" data-chg="${s}">–</span></button>`).join(''); }

let chart, ser, cur, ro; function killChart() { ro?.disconnect(); chart?.remove(); chart = ser = cur = null; }
const verdict = s => s >= 70 ? ['Strong buy', 'up'] : s >= 35 ? ['Buy', 'up'] : s <= -70 ? ['Strong sell', 'dn'] : s <= -35 ? ['Sell', 'dn'] : ['Wait', 'mu'];
function trade() {
  v.innerHTML = `${picker()}<div class="row sp" style="margin-top:10px"><span class="big" data-px="${sym}">–</span><span data-chg="${sym}"></span></div>
  <div class="chips">${TFS.map(f => `<button data-tf="${f}" class="${f === tf ? 'on' : ''}">${f}</button>`).join('')}</div><div id="ch"></div>
  <div class="chips">${[['ema', 'EMA lines'], ['zones', 'Gaps and order blocks'], ['struct', 'Sweeps and shifts']].map(([k, n]) => `<button data-show="${k}" class="${show[k] ? 'on' : ''}">${n}</button>`).join('')}</div>
  <h2>Every timeframe</h2><div class="grid6" id="tfs">${TFS.map(f => `<button data-tf="${f}" class="${f === tf ? 'on' : ''}">${f}<b>…</b></button>`).join('')}</div><div id="sig" class="pan mu">Reading the chart…</div>`;
  loadTrade(sym, tf);
}
async function loadTrade(s, f) {
  const ok = () => page === 'trade' && s === sym && f === tf; let day, week;
  try { const c = await candles(s, f), d = await candles(s, '1d'); if (!ok()) return; day = E.prepare(d, 864e5); week = E.prepare(E.resample(d, 6048e5), 6048e5); const P = E.prepare(c, E.TF[f]); drawChart(P, s); sigCard(P, day, week, f); }
  catch (e) { if (ok()) $('#sig').innerHTML = 'Live prices did not load. Check your internet or VPN, then pick the market again.'; return; }
  for (const z of TFS) candles(s, z).then(c => { if (!ok()) return; const P = E.prepare(c, E.TF[z]), i = last(P), r = E.read(P, i, day, week), b = document.querySelector(`#tfs [data-tf="${z}"] b`), w = verdict(r.score); if (b) { b.textContent = w[0].replace('Strong ', '') + (Math.abs(r.score) >= 70 ? '!' : ''); b.className = w[1]; } }).catch(() => { });
}
const last = P => P.c.at(-1)[0] + P.tfMs > Date.now() ? P.n - 2 : P.n - 1;
function sigCard(P, day, week, f) {
  const i = last(P), r = E.read(P, i, day, week), w = verdict(r.score), d = Math.sign(r.score), hits = Object.keys(E.STRATEGIES).map(k => [k, E.signal(P, i, day, week, k)]).filter(x => x[1]);
  $('#sig').className = 'pan'; $('#sig').innerHTML = `<div class="row sp"><b style="font-size:20px" class="${w[1]}">${w[0]}</b><span class="mu sm">Score ${r.score > 0 ? '+' : ''}${r.score} of 100 on ${f}</span></div>
  ${w[0] === 'Wait' ? '<p class="mu sm">The signs do not agree, so there is no trade here.</p>' : `<div class="kv"><span>Entry near</span><span>${fp(r.price)}</span><span>Stop loss</span><span class="dn">${fp(r.price - d * r.atr * 2)}</span><span>Target</span><span class="up">${fp(r.price + d * r.atr * 4)}</span></div>`}
  <p class="sm">${hits.length ? hits.map(([k, g]) => `<b class="${g.d > 0 ? 'up' : 'dn'}">${E.STRATEGIES[k].name} entry: ${g.d > 0 ? 'long' : 'short'}</b>, stop ${fp(g.stop)}`).join('<br>') : '<span class="mu">No strategy has a new entry on the last finished candle.</span>'}</p>
  ${r.parts.map(p => `<div class="part"><span class="mu">${p.g}</span><span>${esc(p.x)}</span><span class="${p.s > 0 ? 'up' : p.s < 0 ? 'dn' : 'mu'}">${p.s > 0 ? '+' : ''}${p.s}</span></div>`).join('')}<p class="mu sm">The score counts how many signs agree. It is not a chance of winning.</p>`;
}
function drawChart(P, s) {
  killChart(); const box = $('#ch'), tz = -new Date().getTimezoneOffset() * 60, X = t => t / 1000 + tz, c = P.c, pr = px[s] ?? c.at(-1)[4], dp = pr >= 1000 ? 2 : pr >= 1 ? 3 : 5;
  chart = LightweightCharts.createChart(box, { width: box.clientWidth, height: 330, layout: { background: { color: 'transparent' }, textColor: '#8c9aa8', fontSize: 11 }, grid: { vertLines: { color: '#18212a' }, horzLines: { color: '#18212a' } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: P.tfMs < 864e5, rightOffset: 6 }, crosshair: { mode: 0 } });
  ser = chart.addCandlestickSeries({ upColor: '#2ebd85', downColor: '#f6465d', wickUpColor: '#2ebd85', wickDownColor: '#f6465d', borderVisible: false, priceFormat: { type: 'price', precision: dp, minMove: 10 ** -dp } });
  ser.setData(c.map(k => ({ time: X(k[0]), open: k[1], high: k[2], low: k[3], close: k[4] }))); cur = { s, k: [...c.at(-1)], X, ms: P.tfMs };
  if (show.ema) for (const [a, col] of [[P.e20, '#62b6ff'], [P.e50, '#e7a94b'], [P.e200, '#b48ae8']]) chart.addLineSeries({ color: col, lineWidth: 1, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false }).setData(a.map((y, i) => ({ time: X(c[i][0]), value: y })));
  if (show.struct) { const m = []; for (let i = Math.max(0, P.n - 160); i < P.n; i++) { const b = P.brk[i], w = P.sweep[i]; if (b?.kind === 'CHoCH') m.push({ time: X(c[i][0]), position: b.d > 0 ? 'belowBar' : 'aboveBar', color: b.d > 0 ? '#2ebd85' : '#f6465d', shape: b.d > 0 ? 'arrowUp' : 'arrowDown', text: 'Shift' }); else if (w?.name.startsWith('yes')) m.push({ time: X(c[i][0]), position: w.d > 0 ? 'belowBar' : 'aboveBar', color: '#e7a94b', shape: 'circle', text: 'Sweep' }); } ser.setMarkers(m); }
  chart.timeScale().setVisibleLogicalRange({ from: P.n - 75, to: P.n + 6 });
  const open = (a, idx) => a.filter(z => { for (let j = z[idx] + 1; j < P.n; j++) if (z.d > 0 ? c[j][3] <= z.lo : c[j][2] >= z.hi) return false; return z[idx] > P.n - 200; }).slice(-4), zones = show.zones ? [...open(P.fvgs, 'i').map(z => ({ ...z, n: 'Gap' })), ...open(P.obs, 'at').map(z => ({ ...z, n: 'Order block' }))] : [];
  const ov = document.createElement('canvas'); ov.className = 'ov'; box.append(ov);
  const paint = () => { if (!chart) return; const r = devicePixelRatio, w = box.clientWidth, g = ov.getContext('2d'); ov.width = w * r; ov.height = 330 * r; ov.style.width = w + 'px'; ov.style.height = '330px'; g.scale(r, r); const end = w - chart.priceScale('right').width(); g.save(); g.beginPath(); g.rect(0, 0, end, 330 - chart.timeScale().height()); g.clip(); g.font = '10px system-ui'; for (const z of zones) { const x = chart.timeScale().logicalToCoordinate(z.i), a = ser.priceToCoordinate(z.hi), b = ser.priceToCoordinate(z.lo); if (x == null || a == null || b == null) continue; const col = z.d > 0 ? '46,189,133' : '246,70,93', x0 = Math.max(0, x); g.fillStyle = `rgba(${col},${z.n === 'Gap' ? .13 : .22})`; g.fillRect(x0, a, end - x0, Math.max(2, b - a)); g.fillStyle = `rgba(${col},.95)`; g.fillText(z.n, x0 + 4, a - 3); } g.restore(); };
  let raf = 0; const re = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); }; chart.timeScale().subscribeVisibleLogicalRangeChange(re); chart.subscribeCrosshairMove(re); ro = new ResizeObserver(() => { chart?.applyOptions({ width: box.clientWidth }); re(); }); ro.observe(box); cur.re = re; setTimeout(re, 60);
}
function liveCandle() { if (!cur || !ser || cur.s === 'SPX' || !px[cur.s]) return; const p = px[cur.s], k = cur.k; if (Date.now() >= k[0] + cur.ms) return; k[4] = p; k[2] = Math.max(k[2], p); k[3] = Math.min(k[3], p); ser.update({ time: cur.X(k[0]), open: k[1], high: k[2], low: k[3], close: k[4] }); cur.re(); }

const wallet = () => `<div class="pan"><div class="row sp"><span class="mu sm">Your demo wallet</span><button class="mini" data-act="bal">Change balance</button></div><div class="big" id="eq">${usd(wEq())}</div><span class="mu sm">Free to use: ${usd(free())}</span></div>`;
function spot() {
  if (sym === 'SPX') sym = 'BTCUSDT'; const h = Object.entries(W.spot);
  v.innerHTML = `${wallet()}${picker(COINS)}<div class="row sp" style="margin:10px 0"><span class="big" data-px="${sym}">–</span><span data-chg="${sym}"></span></div>
  <label for="amt">Amount in dollars</label><input id="amt" type="number" inputmode="decimal" min="1" placeholder="For example 25"><div class="two" style="margin-top:12px"><button class="btn g" data-act="buy">Buy ${th(sym)}</button><button class="btn r" data-act="sell">Sell ${th(sym)}</button></div>
  <h2>Your coins</h2>${h.length ? h.map(([s, z]) => { const val = z.qty * (px[s] ?? z.cost / z.qty); return `<div class="pan row sp"><span><b>${th(s)}</b><br><span class="mu sm">${z.qty.toPrecision(5)} bought for ${usd(z.cost)}</span></span><span style="text-align:right">${usd(val)}<br>${pl(val - z.cost)}</span></div>`; }).join('') : '<p class="mu">You have no coins yet. Buy some above to start practising.</p>'}`;
}
const posCard = (p, tag, btn = '', who = '') => `<div class="pos"><div class="row"><span class="side ${p.d > 0 ? 'l' : 's'}">${p.d > 0 ? 'Long' : 'Short'}</span><b>${th(p.sym)}</b><span class="mu sm">${p.lev}x</span><span class="mu sm" style="margin-left:auto">${who}</span></div>
  <div class="row sp" style="margin:8px 0 10px"><span><span class="mu sm">Profit or loss</span><br><b class="pnl" data-pnl="${tag}">–</b></span><span style="text-align:right"><span class="mu sm">ROI</span><br><b class="pnl" data-pnl="${tag}" data-roi="1">–</b></span></div>
  <div class="g3"><span><i>Size</i>${usd(p.qty * p.entry)}</span><span><i>Margin</i>${usd(p.margin)}</span><span><i>Opened</i>${when(p.t)}</span><span><i>Entry</i>${fp(p.entry)}</span><span><i>Price now</i><em data-px="${p.sym}">–</em></span><span><i>Liquidation</i>${fp(p.liq)}</span><span><i>Stop loss</i>${Math.abs(p.stop - p.liq) > 1e-9 ? fp(p.stop) : 'None'}</span><span><i>Target</i>${p.target ? fp(p.target) : p.trail ? 'Follows trend' : 'None'}</span></div>${btn}</div>`;
const trades = a => a.length ? a.map(t => `<div class="pos"><div class="row"><span class="side ${t.d > 0 ? 'l' : 's'}">${t.d > 0 ? 'Long' : 'Short'}</span><b>${th(t.sym)}</b><span class="mu sm">${t.lev}x</span><span class="mu sm" style="margin-left:auto">${t.k ? SHORT[t.k] : ''}${t.tf ? ' ' + t.tf : ''}</span></div><div class="row sp" style="margin-top:6px"><span class="sm mu">${fp(t.entry)} to ${fp(t.exit)}<br>${esc(t.how)}, ${when(t.close)}</span><span style="text-align:right"><b>${pl(t.pnl)}</b><br><span class="sm ${cl(t.pnl)}">${sg(t.pnl / t.margin * 100)}</span></span></div></div>`).join('') : '<p class="mu">No finished trades yet.</p>';
const seg = (k, a) => `<div class="seg">${a.map(([v, n, on]) => `<button data-seg="${k}" data-v="${v}" class="${on ? 'on' : ''}">${n}</button>`).join('')}</div>`;
function botTrades() {
  if (!bot) return `<p class="mu">${botErr || 'Loading the bot’s trades…'}</p>`;
  const A = Object.entries(bot.accounts), n = A.reduce((q, [, a]) => q + a.pos.length, 0), H = A.flatMap(([k, a]) => a.trades.map(t => ({ ...t, k }))).sort((x, y) => y.close - x.close);
  return `<div class="row sp" style="margin:4px 0 12px"><span class="mu">Open profit or loss</span><b class="pnl" id="open">–</b></div>${seg('hist', [['', `Open trades (${n})`, !fhist], ['1', `Finished (${H.length})`, fhist]])}
  ${fhist ? trades(H.slice(0, 60)) : n ? A.flatMap(([k, a]) => a.pos.map((p, i) => posCard(p, k + '|' + i, '', `${SHORT[k]}${p.tf ? ' ' + p.tf : ''}`))).join('') : '<p class="mu">No open trades right now. The bot opens one when a strategy sees a setup.</p>'}`;
}
function futures() {
  const top = seg('fview', [['bot', 'Bot trades', fview === 'bot'], ['me', 'My trades', fview === 'me']]); if (fview === 'bot') { v.innerHTML = top + botTrades(); return; }
  if (sym === 'SPX') sym = 'BTCUSDT';
  v.innerHTML = `${top}${wallet()}${picker(COINS)}<div class="row sp" style="margin:10px 0"><span class="big" data-px="${sym}">–</span><span data-chg="${sym}"></span></div>
  <label for="lev">Leverage: <b id="lv">${lev}x</b></label><input id="lev" type="range" min="1" max="50" value="${lev}"><p class="mu sm" id="lw"></p>
  <label for="amt">Margin in dollars</label><input id="amt" type="number" inputmode="decimal" min="1" placeholder="For example 10"><div class="two"><div><label for="sl">Stop loss price (optional)</label><input id="sl" type="number" inputmode="decimal"></div><div><label for="tp">Target price (optional)</label><input id="tp" type="number" inputmode="decimal"></div></div>
  <div class="two" style="margin-top:14px"><button class="btn g" data-act="long">Long (goes up)</button><button class="btn r" data-act="short">Short (goes down)</button></div>
  <h2>Open trades</h2>${W.pos.length ? W.pos.map((p, i) => posCard(p, 'me|' + i, `<button class="btn q" data-close="${i}">Close trade</button>`)).join('') : '<p class="mu">You have no open trades.</p>'}<h2>Finished trades</h2>${trades(W.trades.slice(-30).reverse())}`; warn();
}
const warn = () => { const e = $('#lw'); if (e) e.textContent = `A move of about ${((1 / lev - E.COST.maint) * 100).toFixed(1)}% against you loses the whole margin.`; };
function order(d) {
  const m = +$('#amt').value, e = px[sym] * (1 + d * E.COST.slip), sl = +$('#sl').value, tp = +$('#tp').value; if (!px[sym]) return toast('Waiting for a live price'); if (!(m >= 1)) return toast('Type a margin of at least $1');
  const n = m * lev, fee = n * E.COST.fee; if (m + fee > free()) return toast(`You have ${usd(free())} free`); if (sl && (e - sl) * d <= 0) return toast(d > 0 ? 'For a long, the stop loss goes below the price' : 'For a short, the stop loss goes above the price'); if (tp && (tp - e) * d <= 0) return toast(d > 0 ? 'For a long, the target goes above the price' : 'For a short, the target goes below the price');
  const liq = e * (1 - d * (1 / lev - E.COST.maint)), t = Date.now(); W.cash -= fee; W.pos.push({ sym, d, entry: e, qty: n / e, margin: m, lev, stop: sl && (sl - liq) * d > 0 ? sl : liq, target: tp || null, trail: 0, best: e, liq, t, last: t, fees: fee, why: [] }); saveW(); toast(`${d > 0 ? 'Long' : 'Short'} ${tick(sym)} opened`); draw();
}
function spotOrder(b) {
  const a = +$('#amt').value, p = px[sym], f = E.COST.fee * 2; if (!p) return toast('Waiting for a live price'); if (!(a >= 1)) return toast('Type an amount of at least $1'); const z = W.spot[sym];
  if (b) { if (a > free()) return toast(`You have ${usd(free())} free`); W.cash -= a; W.spot[sym] = { qty: (z?.qty || 0) + a * (1 - f) / p, cost: (z?.cost || 0) + a }; } else { if (!z) return toast(`You have no ${tick(sym)} to sell`); const have = z.qty * p, s = Math.min(a, have), r = s / have; W.cash += s * (1 - f); if (r > .999) delete W.spot[sym]; else { z.qty *= 1 - r; z.cost *= 1 - r; } }
  saveW(); toast(b ? `Bought ${tick(sym)}` : `Sold ${tick(sym)}`); draw();
}

// Account value at the end of each day, from the bot's own record
function days() { const D = {}, key = t => new Date(t).toLocaleDateString('en-CA'); for (const [k, a] of Object.entries(bot.accounts)) { let prev = a.start; const by = {}; for (const [t, e] of [...a.curve, [Date.now(), E.equity(a, px)]]) by[key(t)] = e; for (const d of Object.keys(by).sort()) { (D[d] ??= {})[k] = by[d] - prev; prev = by[d]; } } return Object.entries(D).sort((a, b) => b[0].localeCompare(a[0])); }
const cell = x => x == null ? '<td class="mu">–</td>' : `<td class="${Math.abs(x) < .005 ? 'mu' : cl(x)}">${Math.abs(x) < .005 ? '0.00' : (x > 0 ? '+' : '') + x.toFixed(2)}</td>`;
function portfolio() {
  if (!bot) { v.innerHTML = `<p class="mu">${botErr || 'Loading the bot’s accounts…'}</p>`; return; }
  const A = Object.entries(bot.accounts), ks = A.map(a => a[0]), start = A.reduce((q, [, a]) => q + a.start, 0), now = A.reduce((q, [, a]) => q + E.equity(a, px), 0), g = now - start, D = days(), sum = o => Object.values(o).reduce((q, x) => q + x, 0), today = D.length ? sum(D[0][1]) : 0;
  v.innerHTML = `<p class="mu" style="margin:8px 0 0">Total demo balance</p><div class="big" id="tot">${usd(now)}</div><div class="two" style="margin:8px 0 18px"><span><span class="mu sm">Today</span><br><b>${pl(today)}</b></span><span><span class="mu sm">Since the start</span><br><b>${pl(g)}</b> <span class="sm ${cl(g)}">${sg(g / start * 100)}</span></span></div>
  <h2>Each strategy</h2><table><tr><th>Started with ${usd(A[0]?.[1].start ?? 0)}</th><th>Now</th><th>Profit</th><th>Won / lost</th></tr>${A.map(([k, a]) => { const e = E.equity(a, px), p = e - a.start, w = a.trades.filter(t => t.pnl > 0).length; return `<tr><td>${E.STRATEGIES[k].name}</td><td>${usd(e)}</td><td class="${cl(p)}">${sg(p / a.start * 100)}</td><td><span class="up">${w}</span> / <span class="dn">${a.trades.length - w}</span></td></tr>`; }).join('')}</table>
  <h2>Profit or loss each day ($)</h2><table><tr><th>Day</th>${ks.map(k => `<th>${SHORT[k]}</th>`).join('')}<th>Total</th></tr>${D.slice(0, 31).map(([d, o]) => `<tr><td>${new Date(d + 'T12:00').toLocaleDateString('en-US', { day: 'numeric', month: 'short' })}</td>${ks.map(k => cell(o[k])).join('')}${cell(sum(o))}</tr>`).join('')}<tr><td><b>Average</b></td>${ks.map(k => cell(D.reduce((q, [, o]) => q + (o[k] || 0), 0) / D.length)).join('')}${cell(g / D.length)}</tr></table><p class="mu sm">Open trades are counted at the price right now.</p>`;
}
function robot() {
  if (!bot) { v.innerHTML = `<p class="mu">${botErr || 'Loading the bot…'}</p>`; return; }
  const S = bot.settings, min = Math.round((Date.now() - bot.at) / 6e4), D = draft ||= structuredClone(S), tfs = S.tfs || [S.tf]; D.tfs ||= [D.tf]; const chip = (k, val, n, on) => `<button data-set="${k}" data-v="${val}" class="${on ? 'on' : ''}">${n}</button>`;
  v.innerHTML = `<h2 style="margin-top:6px;font-size:20px">Bot is <span class="${S.on ? 'up' : 'dn'}">${S.on ? 'on' : 'off'}</span></h2><p class="mu sm">${S.on ? `${S.strats.length} strategies running on ${tfs.join(', ')}. ${usd(S.balance)} each, ${S.lev}x, ${S.risk}% risk.` : 'It opens no new trades.'} Last visit ${min < 2 ? 'just now' : min < 90 ? min + ' minutes ago' : Math.round(min / 60) + ' hours ago'}.</p>
  ${keyErr ? `<div class="pan" style="border:1px solid var(--dn)"><b>Your settings were not sent</b><p class="sm">${keyErr}</p></div>` : ''}${pend ? `<div class="pan" style="border:1px solid var(--ac)">${Date.now() - pend < 24e4 ? '<b>Waiting for the bot</b><p class="mu sm">It usually answers in about a minute.</p>' : '<b>Nothing arrived yet</b><p class="mu sm">If a GitHub page opened, press the green button there. Otherwise press the start button again.</p>'}<button class="mini" data-act="unpend">Hide this</button></div>` : ''}
  <button class="btn g" data-send="all">Start all 4 strategies</button><button class="btn q" style="margin-top:10px" data-send="off">Stop the bot</button>
  <h2>Settings</h2><label for="sb" style="margin-top:0">Balance for each strategy ($)</label><input id="sb" type="number" inputmode="decimal" min="10" value="${D.balance}"><label for="slv">Leverage: <b id="slt">${D.lev}x</b></label><input id="slv" type="range" min="1" max="50" value="${D.lev}">
  <label>Risk on each trade</label><div class="chips">${[.5, 1, 2, 5].map(x => chip('risk', x, x + '%', D.risk === x)).join('')}</div><label>Charts to trade</label><div class="chips">${['15m', '1h', '4h', '1d'].map(x => chip('tfs', x, x, D.tfs.includes(x))).join('')}</div>
  <details><summary>Choose strategies and coins</summary><div class="chips">${Object.entries(E.STRATEGIES).map(([k, z]) => chip('strats', k, z.name, D.strats.includes(k))).join('')}</div><div class="chips">${SY.map(s => chip('syms', s, th(s), D.syms.includes(s))).join('')}</div></details>
  <button class="btn" style="margin-top:14px" data-send="on">Save these settings</button><p class="mu sm">Changing the balance starts the accounts again.</p>
  <h2>What the bot is doing</h2>${(bot.log || []).slice(0, moreLog ? 60 : 5).map(l => `<div class="row sp sm" style="padding:7px 0;align-items:flex-start;border-bottom:1px solid var(--ln)"><span class="${l.kind === 'up' || l.kind === 'dn' ? l.kind : l.kind === 'look' ? 'mu' : ''}">${esc(l.m)}</span><span class="mu" style="white-space:nowrap">${when(l.t)}</span></div>`).join('')}<button class="mini" style="margin-top:10px" data-act="log">${moreLog ? 'Show less' : 'Show more'}</button>
  <h2>These settings on past prices</h2>${test?.mine ? `<p class="mu sm">$100 start, 10x, 5% risk, all four charts, 5 coins, fees included.</p><table><tr><th>Strategy</th><th>After 2024–25</th><th>After 2026</th><th>Won</th></tr>${test.mine.map(r => `<tr><td>${E.STRATEGIES[r.st].name}</td><td class="${cl(r.a - 100)}">$${r.a}</td><td class="${cl(r.b - 100)}">$${r.b}</td><td>${r.win}%</td></tr>`).join('')}</table><p class="mu sm">Each column starts again from $100. Past results do not promise future ones.</p>` : '<p class="mu">Loading…</p>'}
  <details><summary>One-tap key</summary>${keyBox()}</details><button class="btn q" style="margin-top:16px" data-send="reset">Reset the accounts to the start</button>`;
}
document.addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
  if (d.page) go(d.page); else if (d.seg) { if (d.seg === 'fview') fview = d.v; else fhist = !!d.v; draw(); if (botPage()) loadBot().then(() => botPage() && draw()); } else if (d.coin) { sym = d.coin; go('trade'); } else if (d.tf) { tf = d.tf; const y = scrollY; draw(); scrollTo(0, y); } else if (d.show) { show[d.show] = !show[d.show]; keep('tl_show', show); const y = scrollY; draw(); scrollTo(0, y); }
  else if (d.sel) { sel = d.sel; const y = scrollY; draw(); scrollTo(0, y); } else if (d.close != null) { const p = W.pos[d.close]; if (!px[p.sym]) return toast('Waiting for a live price'); const t = E.closePos(W, p, px[p.sym], Date.now(), 'Closed by you'); saveW(); toast(`Closed: ${usd(t.pnl)}`); draw(); }
  else if (d.set) { const x = d.set === 'risk' ? +d.v : d.v; if (Array.isArray(draft[d.set])) { const a = draft[d.set]; if (a.includes(x)) { if (a.length === 1) return toast('Keep at least one'); draft[d.set] = a.filter(z => z !== x); } else a.push(x); b.classList.toggle('on'); } else { draft[d.set] = x; document.querySelectorAll(`[data-set="${d.set}"]`).forEach(z => z.classList.toggle('on', z === b)); } }
  else if (d.send) { if (d.send === 'reset' && !confirm('Start all bot accounts again? Their trades and results will be cleared.')) return; const o = { ...draft, ...(d.send === 'all' ? { strats: Object.keys(E.STRATEGIES) } : {}), on: d.send !== 'off', reset: d.send === 'reset' }; delete o.tf; if (!(o.balance >= 10)) return toast('The balance must be $10 or more'); b.disabled = true; send(o); }
  else if (d.act === 'key') { const t = $('#gk').value.trim(); if (!/^github_pat_\w{20,}$/.test(t)) return toast('That is not the right key. It starts with github_pat_'); keep('tl_gh', t); toast('Saved. Start and Stop now work right here'); draw(); }
  else if (d.act === 'nokey') { keep('tl_gh', ''); draw(); }
  else if (d.act === 'unpend') { pend = 0; keep('tl_pend', 0); draw(); } else if (d.act === 'log') { moreLog = !moreLog; const y = scrollY; draw(); scrollTo(0, y); }
  else if (d.act === 'bal') { const x = prompt('New demo balance in dollars. This clears your own demo coins and trades.', '100'); if (x === null) return; const n = +x; if (!(n >= 1 && n <= 1e7)) return toast('Type a number from 1 to 10,000,000'); W = { ...E.newAccount(n, Date.now()), spot: {} }; saveW(); draw(); }
  else if (d.act === 'buy' || d.act === 'sell') spotOrder(d.act === 'buy'); else if (d.act === 'long' || d.act === 'short') order(d.act === 'long' ? 1 : -1);
});
document.addEventListener('change', e => { if (e.target.id === 'sym') { sym = e.target.value; draw(); } });
document.addEventListener('input', e => { const t = e.target; if (t.id === 'lev') { lev = +t.value; $('#lv').textContent = lev + 'x'; warn(); } if (t.id === 'slv') { draft.lev = +t.value; $('#slt').textContent = draft.lev + 'x'; } if (t.id === 'sb') draft.balance = +t.value; });

draw(); fetch('backtest.json').then(r => r.json()).then(j => { test = j; }).catch(() => { });
await catchUp(); tickers(); stream(); loadBot(); loadSpx().then(live).catch(() => { });
setInterval(() => { if (Date.now() - wsAt > 15e3) tickers(); }, 10e3); setInterval(() => { loadSpx().then(live).catch(() => { }); }, 3e5);
setInterval(() => { if (botPage() && document.activeElement?.tagName !== 'INPUT') loadBot().then(() => { if (botPage() && page !== 'robot') { const y = scrollY; draw(); scrollTo(0, y); } }); if (page === 'trade' && !document.hidden) { const [s, f] = [sym, tf]; loadTrade(s, f); } }, 6e4);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { catchUp(); tickers(); if (botPage()) loadBot().then(() => botPage() && draw()); } });
setInterval(() => { if (pend && !document.hidden && Date.now() - pend < 6e5) loadBot().then(() => { if (page === 'robot' && scrollY < 300) draw(); }); }, 15e3);
