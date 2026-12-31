// Downloads past candles for testing strategies. Runs on GitHub.
// The lists include coins and companies that faded, so tests are not flattered by today's winners.
import { writeFileSync, mkdirSync } from 'node:fs'; import { gzipSync } from 'node:zlib';
mkdirSync('out', { recursive: true }); const log = [], sleep = ms => new Promise(s => setTimeout(s, ms)), t0 = Date.now();
const get = async (u, tries = 4, opt = {}) => { for (let i = 0; i < tries; i++) { try { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0', ...(opt.headers || {}) }, signal: AbortSignal.timeout(20000), ...opt }); if (r.ok) return r; if (r.status === 400) return null; log.push(`${r.status} ${u.slice(0, 120)}`); } catch (e) { log.push(`${e.message} ${u.slice(0, 120)}`); } await sleep(1500 * (i + 1)); } return null; };
const save = (n, rows) => { if (!rows.length) return log.push(`${n}: nothing`); writeFileSync(`out/${n}.json.gz`, gzipSync(JSON.stringify(rows))); log.push(`${n}: ${rows.length}, ${new Date(rows[0][0]).toISOString().slice(0, 10)} to ${new Date(rows.at(-1)[0]).toISOString().slice(0, 10)}`); };
const B = 'https://data-api.binance.vision/api/v3'; let slot = 0; const gate = async () => { const n = Date.now(); slot = Math.max(slot + 48, n); await sleep(slot - n); };
async function klines(s, tf, from, qv) { let t = from, rows = []; while (true) { await gate(); const r = await get(`${B}/klines?symbol=${s}&interval=${tf}&limit=1000&startTime=${Math.floor(t)}`); if (!r) break; const k = await r.json(); if (!Array.isArray(k) || !k.length) break; for (const c of k) if (c[6] < Date.now()) rows.push([c[0], +c[1], +c[2], +c[3], +c[4], qv ? Math.round(+c[7]) : +(+c[5]).toFixed(2)]); if (k.length < 1000) break; t = k.at(-1)[0] + 1; } return rows; }
const pool = async (list, n, f) => { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await f(q.shift()); })); };

// What is tradable today, and how busy it is
const ex = await (await get(`${B}/exchangeInfo?permissions=SPOT`))?.json().catch(() => null), tk = await (await get(`${B}/ticker/24hr`))?.json().catch(() => null);
if (ex && tk) { const v = new Map(tk.map(x => [x.symbol, x])); writeFileSync('out/binance_now.json', JSON.stringify(ex.symbols.filter(s => s.quoteAsset === 'USDT').map(s => [s.symbol, s.status, Math.round(+v.get(s.symbol)?.quoteVolume || 0), +v.get(s.symbol)?.lastPrice || 0]).sort((a, b) => b[2] - a[2]))); }

const C = 'BTC ETH BNB SOL XRP DOGE ADA LINK AVAX TRX DOT LTC BCH NEAR SUI TON SHIB UNI ATOM HBAR XLM ICP APT ARB FIL PEPE AAVE ETC OP INJ TAO WLD ENA ONDO ZEC RENDER FET JUP SEI TIA POL VET ALGO CRV LDO PENDLE PAXG WIF BONK FLOKI TRUMP STX IMX EOS MATIC IOTA NEO QTUM ZIL ONT DASH XTZ THETA WAVES LUNA LUNC FTM FTT CHZ ENJ SAND MANA AXS GALA SUSHI YFI SNX COMP MKR GRT ZRX BAT ICX OMG KSM RUNE EGLD 1INCH CAKE DYDX APE XMR SRM HNT HOT KAVA ANKR JASMY'.split(' ');
await pool(C, 6, async s => save(`${s}_4h`, await klines(s + 'USDT', '4h', Date.parse('2017-08-01'), true)));
await pool(C.slice(0, 50), 6, async s => save(`${s}_1h`, await klines(s + 'USDT', '1h', Date.parse('2023-10-01'), true)));
await pool(['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'], 5, async s => save(s, await klines(s, '15m', Date.now() - 3.2 * 365 * 864e5)));
log.push(`coins done ${Math.round((Date.now() - t0) / 1000)}s`);

const Y = 'AAPL MSFT GOOGL AMZN META NVDA TSLA AMD NFLX AVGO INTC CSCO ORCL CRM ADBE QCOM TXN MU IBM JPM BAC GS V MA PYPL WMT COST HD NKE MCD SBUX KO PEP PG JNJ PFE MRK LLY UNH XOM CVX BA CAT GE F GM DIS T VZ COIN MSTR PLTR UBER SNAP BABA TSM SHOP HOOD SMCI ARM ^GSPC ^NDX ^DJI ^RUT SPY QQQ IWM GLD SLV USO TLT EEM FXI XLE XLF XLK GC=F SI=F CL=F BZ=F NG=F HG=F PL=F PA=F ZC=F ZW=F ZS=F KC=F CC=F SB=F EURUSD=X GBPUSD=X JPY=X AUDUSD=X CHF=X CAD=X'.split(' ');
async function yahoo(sym, i, r) { const x = await get(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${i}&${r}`, 3); if (!x) return []; const d = (await x.json()).chart?.result?.[0]; if (!d?.timestamp) return []; const q = d.indicators.quote[0]; return d.timestamp.map((t, j) => [t * 1000, q.open[j], q.high[j], q.low[j], q.close[j], q.volume[j] || 0]).filter(k => k[1] > 0 && k[2] > 0 && k[3] > 0 && k[4] > 0).map(k => [k[0], ...k.slice(1, 5).map(z => +z.toPrecision(8)), k[5]]); }
const nm = s => s.replace(/[\^]/g, '').replace(/=/g, '_');
await pool(Y, 3, async s => { save(`Y_${nm(s)}_1d`, await yahoo(s, '1d', `period1=946684800&period2=${Math.floor(Date.now() / 1000)}`)); await sleep(250); save(`Y_${nm(s)}_1h`, await yahoo(s, '1h', 'range=729d')); await sleep(250); });
for (const [n, q] of [['SPX_1h', ['1h', 'range=729d']], ['SPX_1d', ['1d', 'range=10y']], ['SPX_15m', ['15m', 'range=59d']]]) save(n, await yahoo('^GSPC', ...q));
log.push(`stocks done ${Math.round((Date.now() - t0) / 1000)}s`);

// Can a web page read live stock prices anywhere for free? Look at who answers and whether browsers are allowed.
const O = { Origin: 'https://visualdeenbusiness-commits.github.io' }, P = [];
for (const [n, u, o] of [
  ['hyperliquid dexs', 'https://api.hyperliquid.xyz/info', { method: 'POST', headers: { ...O, 'Content-Type': 'application/json' }, body: '{"type":"perpDexs"}' }],
  ['hyperliquid xyz mids', 'https://api.hyperliquid.xyz/info', { method: 'POST', headers: { ...O, 'Content-Type': 'application/json' }, body: '{"type":"allMids","dex":"xyz"}' }],
  ['kraken stock tokens', 'https://api.kraken.com/0/public/AssetPairs?asset_class_base=tokenized_asset', { headers: O }],
  ['kraken AAPLx', 'https://api.kraken.com/0/public/Ticker?pair=AAPLxUSD&asset_class=tokenized_asset', { headers: O }],
  ['coinbase AAPL', 'https://api.exchange.coinbase.com/products/AAPL-USD/ticker', { headers: O }],
  ['yahoo cors', 'https://query1.finance.yahoo.com/v8/finance/chart/AAPL?interval=5m&range=1d', { headers: O }]
]) try { const r = await fetch(u, { ...o, headers: { 'User-Agent': 'Mozilla/5.0', ...o.headers }, signal: AbortSignal.timeout(15000) }), b = await r.text(); P.push({ n, status: r.status, cors: r.headers.get('access-control-allow-origin'), body: b.slice(0, 6000) }); } catch (e) { P.push({ n, error: e.message }); }
writeFileSync('out/probe.json', JSON.stringify(P, null, 1));
writeFileSync('out/log.txt', log.join('\n')); console.log(log.join('\n'));
