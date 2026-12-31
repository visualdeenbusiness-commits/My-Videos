// Downloads past candles for the backtest. Runs on GitHub.
import { writeFileSync, mkdirSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
mkdirSync('out', { recursive: true });
const log = [];
const get = async (u) => { for (let i = 0; i < 4; i++) { try { const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } }); if (r.ok) return r; log.push(`${r.status} ${u.slice(0, 110)}`); } catch (e) { log.push(`${e.message} ${u.slice(0, 110)}`); } await new Promise(s => setTimeout(s, 2000 * (i + 1))); } return null; };
const save = (n, rows) => { writeFileSync(`out/${n}.json.gz`, gzipSync(JSON.stringify(rows))); log.push(`${n}: ${rows.length} rows, ${rows.length ? new Date(rows[0][0]).toISOString() + ' to ' + new Date(rows.at(-1)[0]).toISOString() : ''}`); };
for (const s of ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT']) {
  let t = Date.now() - 3.2 * 365 * 864e5, rows = [];
  while (true) {
    const r = await get(`https://data-api.binance.vision/api/v3/klines?symbol=${s}&interval=15m&limit=1000&startTime=${Math.floor(t)}`);
    if (!r) break; const k = await r.json(); if (!k.length) break;
    for (const c of k) if (c[6] < Date.now()) rows.push([c[0], +c[1], +c[2], +c[3], +c[4], +(+c[5]).toFixed(2)]);
    if (k.length < 1000) break; t = k.at(-1)[0] + 1;
  }
  save(s, rows);
}
for (const [n, q] of [['SPX_1h', 'interval=1h&range=729d'], ['SPX_1d', 'interval=1d&range=10y'], ['SPX_15m', 'interval=15m&range=59d']]) {
  const r = await get(`https://query1.finance.yahoo.com/v8/finance/chart/%5EGSPC?${q}`); if (!r) continue;
  const d = (await r.json()).chart.result[0], q0 = d.indicators.quote[0];
  save(n, d.timestamp.map((t, i) => [t * 1000, q0.open[i], q0.high[i], q0.low[i], q0.close[i], q0.volume[i] || 0]).filter(x => x[1] && x[4]));
}
writeFileSync('out/log.txt', log.join('\n')); console.log(log.join('\n'));
