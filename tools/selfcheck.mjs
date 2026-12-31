// Proves signals never peek at future candles, and the money maths adds up.
import assert from 'node:assert'; import * as E from '../docs/engine.js';
let s = 7; const rnd = () => (s = s * 16807 % 2147483647) / 2147483647; let p = 100, c = [];
for (let i = 0; i < 3000; i++) { const o = p; p *= 1 + (rnd() - .5) * .02; c.push([i * 36e5, o, Math.max(o, p) * (1 + rnd() * .004), Math.min(o, p) * (1 - rnd() * .004), p, rnd() * 100]); }
const mk = a => [E.prepare(a, 36e5), E.prepare(E.resample(a, 864e5), 864e5), E.prepare(E.resample(a, 6048e5), 6048e5)], full = mk(c); let sig = 0; const by = {};
for (let i = 300; i < 2900; i += 1) for (const st of ['ict', 'trend', 'all', 'swing']) { const g = E.signal(full[0], i, full[1], full[2], st); if (g || i % 97 === 0) { if (g) { sig++; by[st] = (by[st] || 0) + 1; } if (i % 5 === 0 || st === 'swing' || i % 97 === 0) assert.deepEqual(E.signal(...(m => [m[0], i, m[1], m[2]])(mk(c.slice(0, i + 1))), st), g, `peeks ahead at ${i} ${st}`); } }
for (const d of [1, -1]) for (const [k, how] of [[d > 0 ? [0, 100, 101, 97, 98] : [0, 100, 103, 99, 102], 'Stop loss'], [d > 0 ? [0, 100, 105, 99.5, 104] : [0, 100, 100.5, 95, 96], 'Take profit'], [d > 0 ? [0, 70, 71, 60, 65] : [0, 130, 140, 129, 135], 'Liquidated']]) {
  const a = E.newAccount(100, 0), q = E.openPos(a, 'X', { d, stop: 100 - 2 * d, target: 100 + 4 * d }, 100, 0, { lev: 5, risk: 2 }); const t = E.checkExit(a, q, k, 9e5);
  assert.equal(t.how, how); assert.ok(Math.abs(a.cash - 100 - t.pnl) < 1e-9, 'cash and profit disagree'); assert.ok(t.pnl >= -q.margin - q.fees - .01); if (how === 'Stop loss') assert.ok(Math.abs(t.pnl + 2) < .1, 'risk per trade wrong ' + t.pnl);
}
console.log('OK', sig, 'signals checked', by); assert.equal(Object.keys(by).length, 4);
// Claude's strategy: the same readings must come out when the future is cut off
import * as X from '../docs/claude.js'; import { MARKETS } from '../docs/markets.js';
const big = E.resample(c.concat(c.map((k, i) => [k[0] + 3000 * 36e5, ...k.slice(1)])), 144e5), fullC = X.prepCoin(big), days = big.filter((_, i) => i % 6 === 5).map((k, i) => [i, k[4]]), fullS = X.prepStock(days); let seen = 0;
for (let i = 400; i < big.length - 5; i += 37) { assert.deepEqual(X.prepCoin(big.slice(0, i + 1)).at(i), fullC.at(i)); seen++; } for (let i = 200; i < days.length - 2; i += 9) { assert.deepEqual(X.prepStock(days.slice(0, i + 1)).at(i), fullS.at(i)); seen++; }
{ const a = E.newAccount(100, 0), f = { px: 100, vol: .05, pos: .9, volu: .3, ma50: .1, rsi: 60 }, m = { rank: { X: 1 }, healthy: true, sick: false, z80: 1, breadth: .5 }, g = X.coinPlan('X', f, m), p = E.openPos(a, 'X', g, 100, 0, { lev: 10, risk: g.risk, autoLev: true }); assert.ok(p.stop > p.liq, 'the stop must come before liquidation'); const t = E.checkExit(a, p, [0, 100, 100, 60, 65], 144e5); assert.equal(t.how, 'Stop loss'); assert.ok(Math.abs(t.pnl + g.risk) < .15, 'risk per trade wrong ' + t.pnl); }
assert.equal(new Set(MARKETS.map(m => m.s)).size, MARKETS.length); console.log('OK Claude', seen, 'readings checked,', MARKETS.length, 'markets');
