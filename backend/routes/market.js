// ── market.js ─────────────────────────────────────────
const express  = require('express');
const router   = express.Router();
const fetch    = require('node-fetch');
const wsManager = require('../services/wsManager');

router.get('/klines/:symbol', async (req, res) => {
  const { interval = '15m', limit = 200 } = req.query;
  try {
    const r = await fetch(`https://api.binance.com/api/v3/klines?symbol=${req.params.symbol.toUpperCase()}&interval=${interval}&limit=${limit}`);
    const raw = await r.json();
    res.json({ candles: raw.map(d => ({ t:d[0],open:+d[1],high:+d[2],low:+d[3],close:+d[4],volume:+d[5] })) });
  } catch { res.status(502).json({ error: 'Failed' }); }
});

router.get('/ticker/:symbol', async (req, res) => {
  const live = wsManager.getPrice(req.params.symbol.toUpperCase());
  if (live) return res.json({ ticker: live });
  try {
    const r = await fetch(`https://api.binance.com/api/v3/ticker/24hr?symbol=${req.params.symbol.toUpperCase()}`);
    const d = await r.json();
    res.json({ ticker: { symbol: d.symbol, price: parseFloat(d.lastPrice), changePercent24h: parseFloat(d.priceChangePercent), volume: parseFloat(d.quoteVolume) } });
  } catch { res.status(502).json({ error: 'Failed' }); }
});

router.get('/prices', (req, res) => res.json({ prices: wsManager.getAllPrices() }));

router.get('/search', async (req, res) => {
  const { q } = req.query;
  if (!q) return res.status(400).json({ error: 'q required' });
  try {
    const r = await fetch('https://api.binance.com/api/v3/exchangeInfo');
    const d = await r.json();
    const matches = d.symbols.filter(s => s.status === 'TRADING' && s.quoteAsset === 'USDT' && s.symbol.includes(q.toUpperCase())).slice(0, 15).map(s => ({ symbol: s.symbol, base: s.baseAsset, quote: s.quoteAsset }));
    res.json({ results: matches });
  } catch { res.status(502).json({ error: 'Search failed' }); }
});

module.exports = router;
