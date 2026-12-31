// News for the app and the bot: where it comes from, which headlines matter, and which markets they touch.
// Only public news feeds are read. Whether a headline really mattered is decided by the price, never by the words alone.
export const FEEDS = [
  { id: 'coindesk', n: 'CoinDesk', k: 'crypto', u: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  { id: 'cointelegraph', n: 'Cointelegraph', k: 'crypto', u: 'https://cointelegraph.com/rss' },
  { id: 'theblock', n: 'The Block', k: 'crypto', u: 'https://www.theblock.co/rss.xml' },
  { id: 'decrypt', n: 'Decrypt', k: 'crypto', u: 'https://decrypt.co/feed' },
  { id: 'cnbc', n: 'CNBC', k: 'market', u: 'https://www.cnbc.com/id/100003114/device/rss/rss.html' },
  { id: 'cnbcfin', n: 'CNBC', k: 'market', u: 'https://www.cnbc.com/id/10000664/device/rss/rss.html' },
  { id: 'cnbctech', n: 'CNBC', k: 'market', u: 'https://www.cnbc.com/id/19854910/device/rss/rss.html' },
  { id: 'cnbceco', n: 'CNBC', k: 'market', u: 'https://www.cnbc.com/id/20910258/device/rss/rss.html' },
  { id: 'cnbcworld', n: 'CNBC', k: 'world', u: 'https://www.cnbc.com/id/100727362/device/rss/rss.html' },
  { id: 'mw', n: 'MarketWatch', k: 'market', u: 'https://feeds.content.dowjones.io/public/rss/mw_topstories' },
  { id: 'mwb', n: 'MarketWatch', k: 'market', u: 'https://feeds.content.dowjones.io/public/rss/mw_bulletins' },
  { id: 'wsj', n: 'WSJ', k: 'market', u: 'https://feeds.content.dowjones.io/public/rss/RSSMarketsMain' },
  { id: 'wsjworld', n: 'WSJ', k: 'world', u: 'https://feeds.content.dowjones.io/public/rss/RSSWorldNews' },
  { id: 'sa', n: 'Seeking Alpha', k: 'market', u: 'https://seekingalpha.com/market_currents.xml' },
  { id: 'live', n: 'investingLive', k: 'market', u: 'https://investinglive.com/feed/news' },
  { id: 'bbc', n: 'BBC', k: 'world', u: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
  { id: 'fed', n: 'Federal Reserve', k: 'fed', u: 'https://www.federalreserve.gov/feeds/press_monetary.xml' }
];
export const CALENDAR = 'https://nfs.faireconomy.media/ff_calendar_thisweek.json';

// ---- Reading a feed ----
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…' };
export const plain = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&#x([0-9a-f]+);/gi, (_, x) => String.fromCodePoint(parseInt(x, 16) || 32)).replace(/&#(\d+);/g, (_, x) => String.fromCodePoint(+x || 32)).replace(/&(\w+);/g, (m, x) => ENT[x] ?? m).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (x, ...names) => { for (const t of names) { const m = x.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'i')); if (m) return plain(m[1]); } return ''; };
// Only web links, without the tracking parts
const tidy = u => { try { const x = new URL(u.replace(/^http:/, 'https:')); if (x.protocol !== 'https:') return ''; for (const k of [...x.searchParams.keys()]) if (/^(utm_|at_|mod$|__source|cmpid|ref$|feed)/.test(k)) x.searchParams.delete(k); return x.href.slice(0, 300); } catch { return ''; } };
export function parse(xml, f, now) {
  const out = []; for (const x of String(xml).match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) || []) {
    const t = Date.parse(tag(x, 'pubDate', 'published', 'updated', 'dc:date')), h = tag(x, 'title').replace(/^(breaking( news)?|just in|update \d*|exclusive)\s*[:|-]\s*/i, '').replace(/\s+[-|–]\s+(CNBC|MarketWatch|WSJ|BBC News)$/i, ''); let u = tag(x, 'link') || (x.match(/<link[^>]*href="([^"]+)"/i) || [])[1] || '';
    if (!h || !Number.isFinite(t) || t > now + 6e5) continue; out.push({ t: Math.min(t, now), h: h.slice(0, 180), u: tidy(u), f: f.id });
  } return out;
}

// ---- Which markets a headline names ---- (c = only trust this word in crypto news, m = only in market news)
const A = [
  ['BTCUSDT', /\b(bitcoin(?!['’]?s? cash)|btc)\b/i], ['ETHUSDT', /\b(ethereum(?! classic)|ether|ETH)\b/i], ['SOLUSDT', /\bSolana\b|\bSOL\b/], ['BNBUSDT', /\bBNB\b/], ['XRPUSDT', /\bXRP\b|\bRipple(?!s)\b/], ['DOGEUSDT', /\bDogecoin\b|\bDOGE\b/, 'c'], ['ADAUSDT', /\bCardano\b|\bADA\b/, 'c'], ['LINKUSDT', /\bChainlink\b/], ['AVAXUSDT', /\bAVAX\b|\bAvalanche\b/, 'c'], ['TRXUSDT', /\bTRX\b|\bTron\b|\bTRON\b|\bJustin Sun\b/, 'c'], ['SUIUSDT', /\bSui\b|\bSUI\b/, 'c'], ['ZECUSDT', /\bZcash\b|\bZEC\b/], ['HYPEUSDT', /\bHyperliquid\b|\bHYPE\b/], ['NEARUSDT', /\bNEAR\b|\bNear Protocol\b/, 'c'], ['LTCUSDT', /\bLitecoin\b|\bLTC\b/], ['BCHUSDT', /\bBitcoin Cash\b|\bBCH\b/], ['DOTUSDT', /\bPolkadot\b/], ['UNIUSDT', /\bUniswap\b/], ['AAVEUSDT', /\bAave\b|\bAAVE\b/], ['TAOUSDT', /\bBittensor\b|\bTAO\b/, 'c'], ['PEPEUSDT', /\bPEPE\b|\bPepe\b/, 'c'], ['SHIBUSDT', /\bShiba Inu\b|\bSHIB\b/, 'c'], ['HBARUSDT', /\bHedera\b|\bHBAR\b/], ['XLMUSDT', /\bStellar\b|\bXLM\b/, 'c'], ['ENAUSDT', /\bEthena\b/], ['WLDUSDT', /\bWorldcoin\b|\bWLD\b/], ['PUMPUSDT', /\bPump\.fun\b|\bPUMP\b/, 'c'], ['ICPUSDT', /\bInternet Computer\b|\bICP\b/, 'c'], ['APTUSDT', /\bAptos\b/], ['ARBUSDT', /\bArbitrum\b/], ['ATOMUSDT', /\bCosmos (Hub|Labs)\b|\bATOM\b/, 'c'], ['FILUSDT', /\bFilecoin\b/], ['INJUSDT', /\bInjective\b/, 'c'], ['ONDOUSDT', /\bOndo\b/], ['ALGOUSDT', /\bAlgorand\b/],
  ['NVDABUSDT', /\bNvidia\b|\bJensen Huang\b/i], ['GOOGLBUSDT', /\b(Google|Alphabet)\b/], ['AAPLBUSDT', /\bApple\b|\bTim Cook\b/], ['MSFTBUSDT', /\bMicrosoft\b/], ['AMZNBUSDT', /\bAmazon\b(?! (rain|river|forest))/], ['METABUSDT', /\bMeta\b(?! ?(verse|planet))|\bZuckerberg\b/], ['TSLABUSDT', /\bTesla\b/], ['SPCXBUSDT', /\bSpaceX\b/], ['AMDBUSDT', /\bAMD\b/], ['NFLXBUSDT', /\bNetflix\b/], ['MUBUSDT', /\bMicron\b/], ['AVGOBUSDT', /\bBroadcom\b/], ['TSMBUSDT', /\bTSMC\b|\bTaiwan Semiconductor\b/], ['INTCBUSDT', /\bIntel\b/], ['SNDKBUSDT', /\bSan ?[Dd]isk\b/], ['COINBUSDT', /\bCoinbase\b/], ['MSTRBUSDT', /\bMicroStrategy\b|\bSaylor\b|\bStrategy(?=['’]s|,? (buys?|bought|acquires?|acquired|adds?|added|purchas\w+|sells?|sold|raises?|stops?|pauses?|resumes?|shares|stock|holds|now holds|expands|to buy|makes|posts|reports))/], ['CRCLBUSDT', /\bCircle(?=['’]s? | (stock|shares|Internet|launches|to|reports|posts|gets|wins|mints|files|partners|unveils|CEO))/], ['PLTRBUSDT', /\bPalantir\b/], ['HOODBUSDT', /\bRobinhood\b/], ['ORCLBUSDT', /\bOracle\b/, 'm'], ['QCOMBUSDT', /\bQualcomm\b/], ['ARMBUSDT', /\bArm(?= (Holdings|shares|stock|CEO))|\bArm Holdings\b/], ['BABABUSDT', /\bAlibaba\b/],
  ['xyz:CL', /\b(OPEC\+?|oil prices?|crude( oil)?|WTI|Brent)\b/i], ['PAXGUSDT', /\bgold (prices?|hits?|falls?|rises?|jumps?|surges?|slumps?|plunges?|tumbles?|slides?|record|futures)\b|\bspot gold\b/i], ['xyz:SILVER', /\bsilver (prices?|hits?|falls?|rises?|jumps?|surges?|slumps?|plunges?|tumbles?|slides?|record|futures)\b/i]
];
// ---- What kind of news it is ---- each line: [topic, words that must be there, more words that must be there, how big (3 = big, 2 = worth showing), who it can move]
const PLACE = /\b(Cuba|Havana|Greenland|Iran|Iranian|Tehran|Israel|Israeli|Russia|Russian|Ukraine|Ukrainian|Kyiv|Moscow|Kremlin|Putin|China|Chinese|Beijing|Taiwan|North Korea|Venezuela|NATO|Hormuz|Red Sea|Houthis?|Hezbollah|Hamas|Gaza|Lebanon|Syria|Iraq|Pakistan|India|Saudi|Pentagon|Trump|Netanyahu|U\.?S\.?|American?)\b/, ABROAD = /\b(UK|U\.K\.|Britain|British|euro ?zone|ECB|Europe|European|German|Germany|France|French|Italy|Spain|China|Chinese|Japan|Japanese|BOJ|India|Indian|Canada|Canadian|Australia|Australian|RBA|New Zealand|Turkey|Brazil|Mexico|Korea|Swiss|Sweden|Norway|South Africa|Argentina|Indonesia|Philippines|Thailand|Malaysia|Singapore|Pakistan)\b/;
const MOVE = /\b(ris(e|es|ing)|rose|dips?|dipped|tops?|ticks?|sinks?|unchanged|inch(es|ed)?|falls?|fell|jump(s|ed)?|surg(e|es|ed)|drops?|dropped|slow(s|ed|er)?|cool(s|ed|er)?|hot(ter)?|unexpected(ly)?|above|below|beats?|miss(es|ed)?|adds?|added|lost|climb(s|ed)?|eas(e|es|ed)|accelerat\w+|shr[ai]nks?|weaker|stronger|higher|lower|hits?|comes? in|came in|sharply|vs\.?|expected|estimates?|forecasts?)\b/i;
const HACK = /\b(hack(ed|ers?|s)?|exploit(ed|s|er)?|stolen|steals?|stole|drain(ed|s)?|breach(ed)?|theft|heist)\b/i, CRY = /\b(crypto\w*|bitcoin|btc|ether(eum)?|stablecoins?|tokens?|blockchain|digital assets?|altcoins?|defi|coins?|perps|USDT|USDC)\b/i;
const RULES = [
  ['us', /\b(Fed|Federal Reserve|FOMC|Powell|Warsh)\b/, /\b(cuts?|hikes?|raises?|holds?|keeps|leaves|slash(es)?|decision|emergency|unchanged|resigns?|steps? down|fires?|fired|ousts?|ousted|removes?|surprise|minutes)\b/i, 3, 'all'],
  ['us', /\b(Fed|Federal Reserve|FOMC)\b/, null, 2, 'all'],
  ['us', /\b(CPI|PCE|PPI|inflation|consumer prices|wholesale prices|jobs report|nonfarm|payrolls?|unemployment|jobless claims|GDP|retail sales|ISM)\b/i, MOVE, 3, 'all', ABROAD],
  ['us', /\b(Treasury|10-year) yields?\b/i, /\b(jump(s|ed)?|surg(e|es|ed)|spik(e|es|ed)|soar(s|ed)?|plung(e|es|ed)|tumbl(e|es|ed)|above|record|highest)\b/i, 2, 'all'],
  ['us', /\btariffs?\b|\btrade (war|deal|truce)\b|\bexport (controls?|curbs?|bans?)\b|\bchip (ban|curbs?)\b/i, /\b(Trump|White House|Congress|passes|China|Beijing|EU|announces?|impos(e|es|ed)|threatens?|raises?|hikes?|pauses?|suspends?|delays?|strikes? down|Supreme Court|deal|agree(s|d|ment)?|retaliat\w+|\d+%)\b/i, 3, 'all'],
  ['us', /\btariffs?\b|\btrade war\b|\bsanctions\b|\bexport (controls?|curbs?|bans?)\b/i, null, 2, 'all'],
  ['us', /\bTrump\b/, /\b(signs?|signed|executive order|bans?|threatens?|fires|orders)\b/i, 2, 'all'],
  ['us', /\b(government shutdown|debt ceiling|credit rating|Moody['’]s|bank (failure|run|collapse)|FDIC seizes)\b/i, null, 2, 'all'],
  ['world', /\b(war|missiles?|air ?strikes?|strikes?|bomb(s|ed|ing)?|invad(es?|ed|ing)|invasion|attack(s|ed|ing)?|cease-?fire|truce|nuclear|blockade|drones?|military)\b/i, /\b(declares? war|launch(es|ed)|begins?|strikes? (on|against|at)|struck|drops? bombs?|bomb(s|ed)|invad(es?|ed)|invasion|nuclear|cease-?fire|truce|peace (deal|agreement|plan|talks)|Hormuz|closes|closed|blockade|retaliat\w+|attacks? (on|U\.?S|Israel|Iran|Saudi)|(consider|weigh|plan|threaten|order|prepar)\w*)\b/i, 3, 'all', null, PLACE],
  ['world', /\b(war|missiles?|air ?strikes?|strikes?|bomb(s|ed|ing)?|invad(es?|ed|ing)|invasion|cease-?fire|truce|nuclear|blockade|troops)\b/i, null, 2, 'all', null, PLACE],
  ['world', /\b(assassinat\w+|coup|martial law|state of emergency)\b/i, null, 3, 'all'],
  ['world', /\b(OPEC\+?|oil prices?|[Oo]il|crude|Brent|WTI)\b/, /\b(cuts?|hikes?|raises?|surg(e|es|ed)|jump(s|ed)?|plung(e|es|ed)|tumbl(e|es|ed)|soar(s|ed)?|slump(s|ed)?|spik(e|es|ed)|bounces?)\b/i, 2, null],
  ['crypto', HACK, null, 3, null, null, null, 'crypto', 1],
  ['crypto', HACK, /\$\s?\d+(\.\d+)?\s?(M|B|million|billion)\b|\bexchange\b|\bBybit\b|\bBinance\b|\bCoinbase\b|\bbridge\b/i, 3, 'coin', null, null, 'crypto'],
  ['crypto', /\b(halts?|pauses?|suspends?|freezes?|stops?)\b.{0,24}\b(withdrawals?|trading|redemptions?|producing blocks)\b|\binsolven\w+|\bbankrupt\w*|\bchapter 11\b|\bdepeg\w*|\bloses? (its )?(dollar )?peg\b/i, null, 3, 'coin', null, null, 'crypto'],
  ['crypto', /\b(Saylor|MicroStrategy)\b|\bStrategy(?=['’]s bitcoin| (buys?|bought|acquires?|acquired|adds?|added|purchas\w+|sells?|sold|raises?|stops?|pauses?|resumes?|to buy|now holds))/, null, 3, 'coin'],
  ['crypto', /\b(SEC|CFTC|DOJ|Treasury|Congress|Senate|House|White House|Trump|Supreme Court|judge|court|lawmakers|regulators?|Fed)\b/, /\b(approv\w+|reject\w*|den(y|ies|ied)|sues?|sued|charges?|charged|settles?|settled|dismiss\w*|pass(es|ed)?|signs?|signed|bans?|banned|order(s|ed)?|reserve|pardon\w*|clears?|freezes?|halts?)\b/i, 3, 'coin', null, null, 'crypto'],
  ['crypto', /\b(China|EU|Europe\w*|UK|Korea\w*|Japan\w*|India\w*|Russia\w*|Putin|Hong Kong|Singapore|Brazil|SEC|CFTC|Congress|Senate|House|regulators?|judge|court|central bank|Clarity Act|GENIUS Act)\b/, /\b(approv\w+|reject\w*|sues?|charges?|bans?|blocks?|signs?|law|rules?|bill|licen[sc]\w+|takeover|restrict\w*|tax|vote\w*)\b/i, 2, 'coin', null, null, 'crypto'],
  ['crypto', /\bETFs?\b/, /\b(approv\w+|reject\w*|launch\w*|record|inflows?|outflows?|files?|filed|delays?|debut\w*|begins?|shutters?|clos(es|ing))\b/i, 2, null, null, null, 'crypto'],
  ['crypto', /\b(bitcoin|crypto) reserve\b|\bnational reserve\b/i, null, 3, 'coin', null, null, 'crypto'],
  ['crypto', /\bliquidat(ed|ions?)\b/i, /\$\s?\d+(\.\d+)?\s?(M|B|million|billion)\b/i, 2, 'coin', null, null, 'crypto'],
  ['crypto', /\b(BlackRock|Fidelity|JPMorgan|Morgan Stanley|Goldman|Vanguard|Visa|Mastercard|PayPal|Stripe|Tether|USDT|Circle|Binance|Coinbase|Kraken|Grayscale|Bitmine|Metaplanet|Mt\. ?Gox|21Shares)\b/, /\b(launch\w*|buys?|bought|adds?|lists?|listed|delists?|partners?|acquires?|invests?|bans?|files?|sells?|sold|moves?|rolls? out|opens?|cuts?|lays? off|clos(es|ing))\b/i, 2, null, null, null, 'crypto'],
  ['crypto', /\b(outage|halted|goes? down|offline|hard fork|mainnet|token unlock|unlock|airdrop|delist\w*|listing|lists|upgrade|acquires?|acquisition|partners?|partnership|raises \$|buyback|burn|settle\w*|lawsuit|jumps?|soars?|plunges?|tumbles?|crash(es|ed)?|surges?)\b/i, null, 2, null, null, null, 'crypto', 1],
  ['stocks', /\b(earnings|results|revenue|guidance|sales|profit|deliveries|forecasts?|outlook)\b/i, /\b(beats?|miss(es|ed)?|cuts?|raises?|warns?|tops?|falls?|fell|weak\w*|strong\w*|record|jump(s|ed)?|plung\w+|soar\w*|disappoint\w*|above|below|surg\w+|slump\w*)\b/i, 3, null, null, null, null, 1],
  ['stocks', /\b(CEO|CFO|chief executive|founder|chairman)\b/i, /\b(steps? down|resigns?|ousted|fired|leav(es|ing)|dies|died|arrested|replaced|successor|sells?|sold)\b/i, 3, null, null, null, null, 1],
  ['stocks', /\b(shares|stock)\b/i, /\b(plung\w+|soar\w*|tumbl\w+|surg\w+|sink(s|ing)?|crash\w*|jump(s|ed)?|slump\w*|slid(e|es)|drops?|pops?|halted)\b/i, 3, null, null, null, null, 1],
  ['stocks', /\b(acquires?|acquired|to buy|to acquire|acquisition|merger|takeover|stock split|recall\w*|antitrust|banned|bans?|blocks?|bankrupt\w*|to join the S&P)\b/i, null, 3, null, null, null, null, 1],
  ['stocks', /\b(sales|probe|investigat\w+|lawsuit|sues?|sued|fined?|deal|contract|stake|layoffs?|job cuts|buyback|dividend|downgrad\w+|upgrad\w+|unveils?|launch\w*|delays?|outage|export|tariffs?|invest(s|ing|ment)?|orders?|chips?|supply|partners?|partnership|raises?|cuts?|hack\w*|breach\w*|stol(e|en)|CEO|results|earnings)\b/i, null, 2, null, null, null, null, 1],
  ['stocks', /\b([Ss]tocks?|[Ss]tock market|Dow|S&P 500|Nasdaq|Wall Street|[Ff]utures)\b/, /\b(crash(es|ed)?|plung(e|es|ed)|plummet\w*|tumbl(e|es|ed)|sinks?|slump(s|ed)?|slides?|sell-?off|rout|worst (day|week)|circuit breaker|soar(s|ed)?|surg(e|es|ed)|best (day|week)|record high)\b/i, 2, 'stock']
];
// Opinions, guesses and advice are not news
const NOISE = /\b(price predictions?|predictions for|here['’]?s (why|what|how|where|who)|what to (know|watch|expect)|what (you|\w+ \w+) need to know|why (is|are|did|does|has|have|you|i|it|the|this|we|wealth|coinbase)|how (to|the|a|an|do|does|much|long|bitcoin|will|trump|elon|ai|china|kindly)|should (you|i|we)|is it (time|too late)|best .{0,30}(to buy|stocks|coins|companies|accounts)|of the best|top \d+|\d+ (stocks|coins|things|reasons|charts|ways|altcoins|cryptos|predictions)|opinion|podcast|recap|newsletter|roundup|news wrap|session wrap|market news|kick-?start\w*|risk report|economic calendar|week ahead|day ahead|things (to|that)|the year in|year in review|takeaways|most.read|losses (hit|more than)|analysts? (say|says|predict|predicts|see|sees|warns?|expects?)|(could|may|might|can) (hit|reach|soar|rally|fall|drop|surge|climb|crash|become|top|go|be the|weaken|deepen|need)|technical analysis|chart (of|shows|suggests)|explained|explainer|review:|interview|sponsored|press release|giveaway|quiz|Q&A|live updates|live market updates|watch:|watch live|in (pictures|photos)|obituary|my (husband|wife|father|mother|brother|sister|parents|late|financial)|retire(ment|es)?|mortgage|credit card|recipe|travel|cramer|stocks? (making|to watch)|movers|premarket|after-?hours movers|earnings (preview|call transcript|call presentation)|presents at|conference call|our (portfolio|stocks|next moves)|polymarket|kalshi|prediction markets?|(death|suspicious) bets|tightrope|tell BBC|democrats|republicans|midterms|2028|\d+ of the|apologi[sz]es)\b|\?$|^(analysis|watch|video|live|opinion):|: (ives|analysts?|strategist)$/i;

const isStock = s => /BUSDT$/.test(s) && s !== 'BNBUSDT' && s !== 'SHIBUSDT', isCoin = s => /USDT$/.test(s) && !isStock(s) && s !== 'PAXGUSDT';
export function judge(h, kind) {
  if (NOISE.test(h)) return null; const crypto = kind === 'crypto', syms = []; for (const [s, re, only] of A) if ((only !== 'c' || crypto || /\b(crypto|token|coin|blockchain)\b/i.test(h)) && (only !== 'm' || !crypto) && re.test(h)) syms.push(s);
  if (kind === 'fed') return /discount rate meetings|tentative/i.test(h) ? null : { topic: 'us', big: /\bFOMC statement\b|\bemergency\b|^Minutes of the Federal Open/i.test(h) ? 3 : 2, wide: 'all', syms: [] };
  const coin = syms.some(isCoin);
  let best = null; for (const [topic, a, b, big, wide, not, place, only, named] of RULES) {
    if (only === 'crypto' && !coin && !CRY.test(h)) continue; if (named && !(topic === 'stocks' ? syms.some(isStock) : coin)) continue;
    if (!a.test(h) || (b && !b.test(h)) || (not && not.test(h)) || (place && !place.test(h))) continue; if (!best || big > best.big) best = { topic, big, wide: wide || null }; }
  if (!best) { if (!syms.length) return null; best = { topic: crypto ? 'crypto' : 'stocks', big: 1, wide: null }; }
  // One Fed official talking is not a Fed decision
  if (best.big === 3 && best.topic === 'us' && /\b(officials?|Fed President|Fed Governor|Fed['’]s [A-Z])/.test(h) && !/\b(chair|minutes|decision|emergency)\b/i.test(h)) best.big = 2;
  if (syms.length > 4) syms.length = 4; return { ...best, syms };
}

// ---- The same story from several places counts once ----
const STOP = new Set('that this with from have will after over into more than about their says said amid what when where they been were would could which while under year years week month today first last next also just most some such only here there its his her out for the and are was has had not but you all new now per via back off how why who may can one two'.split(' '));
export const words = h => new Set(h.toLowerCase().replace(/['’]s\b/g, '').replace(/[^a-z0-9$%. ]+/g, ' ').split(/\s+/).map(w => w.replace(/^[.$]+|[.]+$/g, '').replace(/(ies|es|s|ed|ing)$/, '')).filter(w => w.length > 2 && !STOP.has(w)));
export function same(a, b) { const x = words(a), y = words(b); let n = 0; for (const w of x) if (y.has(w)) n++; const m = Math.min(x.size, y.size); return n >= 3 && (n / m >= .55 || (n >= 4 && n / m >= .4)); }

// ---- Planned news: official dates for 2027 from the Federal Reserve and the US Bureau of Labor Statistics, New York time ----
const LIST = [['US jobs report', 8, 30, '01-08 02-05 03-05 04-02 05-07 06-04 07-02 08-06 09-03 10-08 11-05 12-03'], ['US inflation (CPI)', 8, 30, '01-13 02-11 03-10 04-13 05-12 06-10 07-14 08-11 09-14 10-14 11-10 12-10'], ['Fed interest rate decision', 14, 0, '01-27 03-17 04-28 06-09 07-28 09-15 11-17']];
const nyf = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' });
export const ny = (d, h, m) => { const g = Date.parse(`${d}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`); return g + (+nyf.format(g + 4 * 36e5) === h ? 4 : 5) * 36e5; };
const FIXED = LIST.flatMap(([n, h, m, l]) => l.split(' ').map(d => ({ t: ny('2027-' + d, h, m), n, big: 3 })));
const EASY = [[/^(core )?cpi|consumer price/i, 'US inflation (CPI)'], [/non-?farm employment change|employment situation/i, 'US jobs report'], [/federal funds rate|fomc statement/i, 'Fed interest rate decision'], [/fomc press conference/i, 'Fed press conference'], [/fomc meeting minutes/i, 'Fed meeting report'], [/unemployment rate|average hourly earnings/i, 'US jobs report'], [/(advance|prelim|final) gdp/i, 'US economic growth (GDP)'], [/core pce/i, 'US inflation (PCE)'], [/ppi/i, 'US factory prices (PPI)'], [/unemployment claims/i, 'US jobless claims'], [/retail sales/i, 'US shop sales'], [/ism services/i, 'US services survey (ISM)'], [/ism manufacturing/i, 'US factory survey (ISM)'], [/jolts/i, 'US job openings'], [/fed chair|president trump/i, null]];
// The free weekly calendar adds this week's other big US dates, with what is expected
export function calendar(rows) { const o = []; for (const r of Array.isArray(rows) ? rows : []) { if (r.country !== 'USD' || r.impact !== 'High') continue; const t = Date.parse(r.date); if (!Number.isFinite(t)) continue; const e = EASY.find(x => x[0].test(r.title)), n = (e && e[1]) || plain(r.title).slice(0, 60), old = o.find(x => x.t === t && x.n === n); if (old) { if (!old.f && r.forecast) { old.f = plain(r.forecast).slice(0, 12); old.p = plain(r.previous).slice(0, 12); } continue; } o.push({ t, n, big: /Fed interest|inflation|jobs report/.test(n) ? 3 : 2, ...(r.forecast && { f: plain(r.forecast).slice(0, 12) }), ...(r.previous && { p: plain(r.previous).slice(0, 12) }) }); } return o; }
export function planned(week, from, days = 45) { const L = [...(week || [])]; for (const x of FIXED) if (!L.some(y => y.n === x.n && Math.abs(y.t - x.t) < 864e5)) L.push(x); return L.filter(x => x.t >= from && x.t < from + days * 864e5).sort((a, b) => a.t - b.t); }

// Markets to watch for one story: the ones it names, or the big ones when it can move everything
export const WIDE = { coin: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT'], stock: ['SPYBUSDT', 'QQQBUSDT'] };
export function watch(x) { const s = [...x.syms]; if (x.wide === 'coin') for (const y of ['BTCUSDT', 'ETHUSDT']) s.includes(y) || s.push(y); if (x.wide === 'stock') for (const y of WIDE.stock) s.includes(y) || s.push(y); if (x.wide === 'all') for (const y of ['BTCUSDT', 'SPYBUSDT', 'PAXGUSDT', ...(x.topic === 'world' ? ['xyz:CL'] : [])]) s.includes(y) || s.push(y); return s.slice(0, 4); }
export const TOPICS = { crypto: 'Crypto', us: 'US economy', stocks: 'Stocks', world: 'World' };
