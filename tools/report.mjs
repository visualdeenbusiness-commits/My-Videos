// Fixed settings, two periods. 2026 was never used to choose anything.
import { writeFileSync } from 'node:fs'; import { run } from './backtest.mjs';
const dir = process.argv[2], d = x => Date.parse(x), A = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'], R = [];
for (const [grp, syms, tfs] of [['Coins', A, ['15m', '1h', '4h']], ['S&P 500', ['SPX'], ['1h']]]) for (const st of ['ict', 'trend', 'all', 'swing']) for (const tf of tfs) {
  const row = { grp, st, tf }; for (const [n, a, b] of [['y2425', '2024-01-01', '2026-01-01'], ['y26', '2026-01-01', '2026-12-31']]) { const r = run(dir, syms, tf, st, d(a), d(b), { lev: 5, risk: 1 }); row[n] = Object.fromEntries(['n', 'win', 'pf', 'ret', 'dd', 'liq'].map(k => [k, +r[k].toFixed(2)])); }
  R.push(row); const f = r => `n=${r.n} win=${r.win.toFixed(0)}% pf=${r.pf} ret=${r.ret.toFixed(1)}% dd=${r.dd.toFixed(0)}%`; console.log(grp, st, tf, '| 24-25', f(row.y2425), '| 2026', f(row.y26));
}
const hold = {}; for (const s of A) { const { data } = await import('./backtest.mjs'); const b = data(dir, s, '1h').base, i = b.findIndex(k => k[0] >= d('2026-01-01')); hold[s] = +((b.at(-1)[4] / b[i][1] - 1) * 100).toFixed(1); }
writeFileSync('docs/backtest.json', JSON.stringify({ made: Date.now(), note: 'Start $100, 5x leverage, 1% risk per trade, fees included', hold, rows: R })); console.log('Just holding in 2026:', hold);
