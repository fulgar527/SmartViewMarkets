const WebSocket = require('ws');

const listeners = [];
const subscriptionCounts = {};
const exchangeStreams = {};
const priceCache = {};

function emit(channel, data) {
  listeners.forEach(fn => fn(channel, data));
}

// ── Binance WebSocket ─────────────────────────────────
function connectBinanceTicker(symbol) {
  const key = `binance:${symbol}@ticker`;
  if (exchangeStreams[key]) return;
  const ws = new WebSocket(`wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@ticker`);
  ws.on('message', raw => {
    try {
      const d = JSON.parse(raw);
      const tick = {
        exchange: 'binance', symbol,
        price: parseFloat(d.c),
        open: parseFloat(d.o),
        high: parseFloat(d.h),
        low: parseFloat(d.l),
        volume: parseFloat(d.v),
        change24h: parseFloat(d.p),
        changePercent24h: parseFloat(d.P),
        timestamp: d.T
      };
      priceCache[symbol] = tick;
      emit(`${symbol}@ticker`, tick);
    } catch {}
  });
  ws.on('error', () => {});
  ws.on('close', () => {
    delete exchangeStreams[key];
    setTimeout(() => connectBinanceTicker(symbol), 3000);
  });
  exchangeStreams[key] = ws;
}

function connectBinanceKline(symbol, interval) {
  const channel = `${symbol}@kline_${interval}`;
  const key = `binance:${channel}`;
  if (exchangeStreams[key]) return;
  const ws = new WebSocket(`wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@kline_${interval}`);
  ws.on('message', raw => {
    try {
      const d = JSON.parse(raw);
      const k = d.k;
      emit(channel, {
        exchange: 'binance', symbol, interval,
        t: k.t, open: parseFloat(k.o), high: parseFloat(k.h),
        low: parseFloat(k.l), close: parseFloat(k.c),
        volume: parseFloat(k.v), isClosed: k.x
      });
    } catch {}
  });
  ws.on('error', () => {});
  ws.on('close', () => {
    delete exchangeStreams[key];
    setTimeout(() => connectBinanceKline(symbol, interval), 3000);
  });
  exchangeStreams[key] = ws;
}

const TOP_PAIRS = ['BTCUSDT','ETHUSDT','SOLUSDT','BNBUSDT','XRPUSDT','ADAUSDT','DOGEUSDT','AVAXUSDT','DOTUSDT','LINKUSDT','MATICUSDT','LTCUSDT'];

async function init() {
  // Pre-connect top pairs for screener
  TOP_PAIRS.forEach(sym => connectBinanceTicker(sym));
  console.log('[wsManager] Initialized — connected to Binance');
}

function subscribe(channel) {
  subscriptionCounts[channel] = (subscriptionCounts[channel] || 0) + 1;
  if (subscriptionCounts[channel] > 1) return;
  const [symbol, type] = channel.split('@');
  if (type === 'ticker') connectBinanceTicker(symbol);
  else if (type?.startsWith('kline_')) connectBinanceKline(symbol, type.replace('kline_', ''));
}

function unsubscribe(channel) {
  subscriptionCounts[channel] = Math.max(0, (subscriptionCounts[channel] || 1) - 1);
}

function onData(fn) { listeners.push(fn); }
function getPrice(symbol) { return priceCache[symbol] || null; }
function getAllPrices() { return { ...priceCache }; }

module.exports = { init, subscribe, unsubscribe, onData, getPrice, getAllPrices };
