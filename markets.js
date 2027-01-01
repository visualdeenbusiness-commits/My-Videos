// Every market in the app. s = price feed name, t = short name, n = full name, g = group.
const list = (g, x, f) => x.trim().split('\n').map(l => { const [t, ...n] = l.trim().split(' '); return { s: f(t), t, n: n.join(' '), g }; });
export const MARKETS = [
  ...list('coin', `BTC Bitcoin
ETH Ethereum
SOL Solana
BNB BNB
XRP XRP
DOGE Dogecoin
ADA Cardano
LINK Chainlink
AVAX Avalanche
TRX Tron
SUI Sui
ZEC Zcash
HYPE Hyperliquid
NEAR Near
LTC Litecoin
BCH Bitcoin Cash
DOT Polkadot
UNI Uniswap
AAVE Aave
TAO Bittensor
PEPE Pepe
SHIB Shiba Inu
HBAR Hedera
XLM Stellar
ENA Ethena
WLD Worldcoin
PUMP Pump
ICP Internet Computer
APT Aptos
ARB Arbitrum
ATOM Cosmos
FIL Filecoin
INJ Injective
ONDO Ondo
ALGO Algorand
STRK Starknet
TRUMP Official Trump
FET Fetch.ai
XPL Plasma
ASTER Aster
ZRO LayerZero
QNT Quant
WLFI World Liberty Financial
DASH Dash
TIA Celestia
PENGU Pudgy Penguins
RENDER Render
POL Polygon
OP Optimism
JST JUST
ETHFI ether.fi
APE ApeCoin
ETC Ethereum Classic
PENDLE Pendle
CAKE PancakeSwap`, t => t + 'USDT'),
  ...list('stock', `NVDA Nvidia
GOOGL Google
AAPL Apple
MSFT Microsoft
AMZN Amazon
META Meta
TSLA Tesla
SPCX SpaceX
AMD AMD
NFLX Netflix
MU Micron
AVGO Broadcom
TSM TSMC
INTC Intel
SNDK SanDisk
COIN Coinbase
MSTR Strategy
CRCL Circle
PLTR Palantir
HOOD Robinhood
ORCL Oracle
QCOM Qualcomm
ARM Arm
BABA Alibaba
SPY S&P 500 fund
QQQ Nasdaq 100 fund`, t => t + 'BUSDT'),
  { s: 'PAXGUSDT', t: 'GOLD', n: 'Gold, one ounce', g: 'more' }, { s: 'xyz:SILVER', t: 'SILVER', n: 'Silver, one ounce', g: 'more' }, { s: 'xyz:CL', t: 'OIL', n: 'US crude oil', g: 'more' }, { s: 'EURUSDT', t: 'EURO', n: 'Euro in dollars', g: 'more' }
];
export const M = Object.fromEntries(MARKETS.map(m => [m.s, m])), GROUPS = { coin: 'Coins', stock: 'Stocks', more: 'Gold and more' };
// Two free public feeds: Binance for most, Hyperliquid for silver and oil. Rows are [time, open, high, low, close, volume, volume in dollars].
export const isHL = s => s.startsWith('xyz:'), HL = 'https://api.hyperliquid.xyz/info';
export const rows = k => k.map(q => [q[0], +q[1], +q[2], +q[3], +q[4], +q[5], +q[7]]), hlRows = a => a.map(k => [k.t, +k.o, +k.h, +k.l, +k.c, +k.v, k.v * k.c]);
export const hlAsk = (coin, interval, startTime, endTime = Date.now()) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'candleSnapshot', req: { coin, interval, startTime, endTime } }) });
