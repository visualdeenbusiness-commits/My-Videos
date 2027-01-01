# TradeLab demo bot
Practice money only. It never places real trades and holds no keys.

- `docs/` the app; `engine.js` has the signals, the trade plan (4 targets, a stop that follows the price), the 20-day trend check, the money rules, the usual length of a trade and the sudden-move rule; `claude.js` is Claude's strategy (breakouts, strong coins and stock dips) and says why a market has no trade; `quick.js` is the Quick strategy (sudden jumps of single coins and breakouts on short charts); `news.js` lists the public news feeds, picks the headlines that matter and knows the planned US news; `markets.js` is the market list
- `bot/run.mjs` the bot. On GitHub one run looks at the markets every 5 minutes for about 50 minutes, then the next run takes over
- `bot/news.mjs` the news desk: reads the feeds every 2 minutes, measures what the price did after each story, and acts only when a sudden price move and a matching headline come together
- `bot/sim.mjs` moves an account forward in time. The live bot and the tests share it, and a late look gives the same trades as a punctual one
- `tools/selfcheck.mjs` runs before the bot starts: signals never use future prices, the money adds up, no signal is missed, and news touches only the right trades
- `tools/race_test.mjs` replays all seven strategies on past prices (`history`, `history5` and `history5b` branches); `tools/claude_test.mjs` replays Claude's year by year since 2018; `tools/news_check.mjs` shows what the headline rules make of today's news; `tools/scan_check.mjs` lists every signal of the last hours on live prices
- The demo accounts are saved on the `data` branch
