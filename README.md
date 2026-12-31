# TradeLab demo bot
Practice money only. It never places real trades and holds no keys.

- `docs/` the app; `engine.js` has the signals, the trade plan (4 targets, a stop that follows the price) and the money rules; `claude.js` is Claude's strategy; `markets.js` is the market list
- `bot/run.mjs` the bot. On GitHub one run looks at the markets every 5 minutes for about 50 minutes, then the next run takes over
- `bot/sim.mjs` moves an account forward in time. The live bot and the tests share it, and a late look gives the same trades as a punctual one
- `tools/selfcheck.mjs` runs before the bot starts: signals never use future prices, and the money adds up
- `tools/race_test.mjs` replays all five strategies on past prices (`history` and `history5` branches); `tools/claude_test.mjs` replays Claude's alone
- The demo accounts are saved on the `data` branch
