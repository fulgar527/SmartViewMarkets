const fetch = require('node-fetch');

const PAIRS = [
  'BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','ADAUSDT','DOGEUSDT',
  'AVAXUSDT','DOTUSDT','LINKUSDT','MATICUSDT','LTCUSDT','ATOMUSDT','NEARUSDT',
  'APTUSDT','UNIUSDT','AAVEUSDT','XLMUSDT','VETUSDT','TRXUSDT','SHIBUSDT',
  'FILUSDT','ICPUSDT','ALGOUSDT','HBARUSDT','EGLDUSDT','SANDUSDT','MANAUSDT'
];

let screenerCache = [];
let lastRefresh = null;

const sma = (d,n) => d.map((_,i) => i<n-1?null:d.slice(i-n+1,i+1).reduce((a,b)=>a+b,0)/n);
const ema = (d,n) => { const k=2/(n+1),r=[]; d.forEach((v,i)=>r.push(i===0?v:v*k+r[i-1]*(1-k))); return r; };

function calcRSI(closes, n=14) {
  if (closes.length < n+1) return null;
  const diffs = closes.slice(-(n+1)).map((v,i,a) => i===0?0:v-a[i-1]).slice(1);
  const g = diffs.filter(d=>d>0).reduce((a,b)=>a+b,0)/n;
  const l = Math.abs(diffs.filter(d=>d<0).reduce((a,b)=>a+b,0))/n;
  return l===0 ? 100 : parseFloat((100-100/(1+g/l)).toFixed(2));
}

function calcMACD(closes) {
  if (closes.length < 27) return null;
  const e12=ema(closes,12), e26=ema(closes,26);
  const ml=e12.map((v,i)=>v-e26[i]);
  const sig=ema(ml,9);
  const last=closes.length-1;
  return {
    macd: parseFloat(ml[last].toFixed(4)),
    signal: parseFloat(sig[last].toFixed(4)),
    hist: parseFloat((ml[last]-sig[last]).toFixed(4)),
    crossover: ml[last]>sig[last]&&ml[last-1]<=sig[last-1]?'bullish':ml[last]<sig[last]&&ml[last-1]>=sig[last-1]?'bearish':null
  };
}

function calcBollinger(closes, n=20, k=2) {
  if (closes.length < n) return null;
  const sl=closes.slice(-n), m=sl.reduce((a,b)=>a+b,0)/n;
  const sd=Math.sqrt(sl.reduce((a,b)=>a+(b-m)**2,0)/n);
  const upper=m+k*sd, lower=m-k*sd;
  const price=closes[closes.length-1];
  return {
    upper: parseFloat(upper.toFixed(2)),
    middle: parseFloat(m.toFixed(2)),
    lower: parseFloat(lower.toFixed(2)),
    bandwidth: parseFloat(((upper-lower)/m*100).toFixed(2)),
    pctB: parseFloat(((price-lower)/(upper-lower)*100).toFixed(1)),
    squeeze: ((upper-lower)/m*100) < 5
  };
}

function calcVolumeSurge(volumes) {
  if (volumes.length < 20) return 1;
  const avg = volumes.slice(-20,-1).reduce((a,b)=>a+b,0)/19;
  return avg > 0 ? parseFloat((volumes[volumes.length-1]/avg).toFixed(2)) : 1;
}

function calcMACrossover(closes) {
  const ma20=sma(closes,20), ma50=sma(closes,50);
  const i=closes.length-1;
  if (!ma20[i]||!ma50[i]||!ma20[i-1]||!ma50[i-1]) return null;
  if (ma20[i]>ma50[i]&&ma20[i-1]<=ma50[i-1]) return 'golden_cross';
  if (ma20[i]<ma50[i]&&ma20[i-1]>=ma50[i-1]) return 'death_cross';
  return ma20[i]>ma50[i]?'bullish':'bearish';
}

async function buildRow(symbol) {
  try {
    const [kRes, tRes] = await Promise.all([
      fetch(`https://api.binance.com/api/v3/klines?symbol=${symbol}&interval=1h&limit=100`),
      fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol}`)
    ]);
    const [klines, ticker] = await Promise.all([kRes.json(), tRes.json()]);
    const candles = klines.map(d => ({ close: +d[4], volume: +d[5] }));
    const closes = candles.map(c => c.close);
    const volumes = candles.map(c => c.volume);
    return {
      symbol,
      price: parseFloat(parseFloat(ticker.lastPrice).toFixed(4)),
      change24h: parseFloat(parseFloat(ticker.priceChangePercent).toFixed(2)),
      volume24h: parseFloat(parseFloat(ticker.quoteVolume).toFixed(0)),
      high24h: parseFloat(ticker.highPrice),
      low24h: parseFloat(ticker.lowPrice),
      rsi: calcRSI(closes),
      macd: calcMACD(closes),
      bb: calcBollinger(closes),
      volumeSurge: calcVolumeSurge(volumes),
      maCrossover: calcMACrossover(closes),
      updatedAt: Date.now()
    };
  } catch { return null; }
}

async function refreshAll() {
  console.log('[Screener] Refreshing…');
  const results = [];
  const batches = [];
  for (let i=0; i<PAIRS.length; i+=5) batches.push(PAIRS.slice(i,i+5));
  for (const batch of batches) {
    const rows = await Promise.all(batch.map(buildRow));
    rows.filter(Boolean).forEach(r => results.push(r));
    await new Promise(r => setTimeout(r, 400));
  }
  screenerCache = results;
  lastRefresh = new Date();
  console.log(`[Screener] Done — ${results.length} pairs`);
}

function startRefresh() {
  refreshAll();
  setInterval(refreshAll, 3 * 60 * 1000);
}

module.exports = { startRefresh, getCache: () => screenerCache, getLastRefresh: () => lastRefresh, getPairs: () => PAIRS, buildRow };
