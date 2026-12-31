// The default demo settings (all charts, 10x, 5% risk) on past prices.
import { readFileSync, writeFileSync } from 'node:fs'; import { run } from './backtest.mjs';
const d = x => Date.parse(x), A = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'], j = JSON.parse(readFileSync('docs/backtest.json'));
j.mine = ['ict', 'trend', 'all', 'swing'].map(st => { const [a, b] = [['2024-01-01', '2026-01-01'], ['2026-01-01', '2026-12-31']].map(([x, y]) => run(process.argv[2], A, ['15m', '1h', '4h', '1d'], st, d(x), d(y), { lev: 10, risk: 5 })); return { st, a: Math.round(a.end), b: Math.round(b.end), win: Math.round(b.win), n: b.n, dd: Math.round(b.dd) }; }); writeFileSync('docs/backtest.json', JSON.stringify(j)); console.log(j.mine);
