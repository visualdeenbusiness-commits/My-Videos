# TradeLab demo bot
Practice money only. It never places real trades and holds no keys.

- `docs/` the app, the strategy engine (`engine.js`), Claude's strategy (`claude.js`) and the market list (`markets.js`)
- `bot/run.mjs` one visit of the bot; GitHub runs it about every 15 minutes
- `tools/` tests on past prices. `node tools/claude_test.mjs <folder>` replays Claude's strategy on the `history` branch
- The demo accounts are saved on the `data` branch
