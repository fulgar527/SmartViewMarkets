// ── signalService.js ──────────────────────────────────
const supabase = require('../supabaseClient');
const screenerService = require('./screenerService');

const lastSignalMap = {};
function shouldEmit(symbol, type, cooldownMs = 4*60*60*1000) {
  const key = `${symbol}:${type}`;
  const last = lastSignalMap[key];
  if (!last || Date.now()-last > cooldownMs) { lastSignalMap[key]=Date.now(); return true; }
  return false;
}

async function analyzeRow(row) {
  const { symbol, rsi, macd, bb, volumeSurge, maCrossover, change24h, price } = row;
  const signals = [];
  if (maCrossover==='golden_cross'&&shouldEmit(symbol,'golden_cross'))
    signals.push({symbol,type:'golden_cross',direction:'bullish',title:`Golden Cross — ${symbol}`,description:'MA20 crossed above MA50. Bullish trend confirmation.',price,strength:2});
  if (maCrossover==='death_cross'&&shouldEmit(symbol,'death_cross'))
    signals.push({symbol,type:'death_cross',direction:'bearish',title:`Death Cross — ${symbol}`,description:'MA20 crossed below MA50. Bearish trend confirmation.',price,strength:2});
  if (rsi!==null&&rsi<30&&shouldEmit(symbol,'rsi_oversold'))
    signals.push({symbol,type:'rsi_oversold',direction:'bullish',title:`RSI Oversold — ${symbol}`,description:`RSI at ${rsi}. Potential reversal zone.`,price,strength:rsi<20?3:1,meta:{rsi}});
  if (rsi!==null&&rsi>70&&shouldEmit(symbol,'rsi_overbought'))
    signals.push({symbol,type:'rsi_overbought',direction:'bearish',title:`RSI Overbought — ${symbol}`,description:`RSI at ${rsi}. Pullback risk.`,price,strength:rsi>80?3:1,meta:{rsi}});
  if (macd?.crossover==='bullish'&&shouldEmit(symbol,'macd_bullish'))
    signals.push({symbol,type:'macd_bullish',direction:'bullish',title:`MACD Bullish Cross — ${symbol}`,description:'MACD crossed above signal. Momentum turning positive.',price,strength:2});
  if (macd?.crossover==='bearish'&&shouldEmit(symbol,'macd_bearish'))
    signals.push({symbol,type:'macd_bearish',direction:'bearish',title:`MACD Bearish Cross — ${symbol}`,description:'MACD crossed below signal. Momentum turning negative.',price,strength:2});
  if (bb?.squeeze&&shouldEmit(symbol,'bb_squeeze',8*60*60*1000))
    signals.push({symbol,type:'bb_squeeze',direction:'neutral',title:`BB Squeeze — ${symbol}`,description:`Bollinger Bands tight (${bb.bandwidth}% width). Big move incoming.`,price,strength:2});
  if (volumeSurge>=3&&shouldEmit(symbol,'volume_surge'))
    signals.push({symbol,type:'volume_surge',direction:'bullish',title:`Volume Surge — ${symbol}`,description:`Volume is ${volumeSurge}× above average. Strong interest.`,price,strength:volumeSurge>5?3:2});
  if (bb&&bb.pctB>100&&change24h>3&&shouldEmit(symbol,'breakout_up'))
    signals.push({symbol,type:'breakout_up',direction:'bullish',title:`Breakout Up — ${symbol}`,description:`Breaking above upper Bollinger Band (+${change24h}% today).`,price,strength:3});
  if (bb&&bb.pctB<0&&change24h<-3&&shouldEmit(symbol,'breakout_down'))
    signals.push({symbol,type:'breakout_down',direction:'bearish',title:`Breakout Down — ${symbol}`,description:`Breaking below lower Bollinger Band (${change24h}% today).`,price,strength:3});
  for (const sig of signals) {
    try { await supabase.from('signals').insert({...sig, meta: sig.meta?JSON.stringify(sig.meta):null, created_at: new Date().toISOString()}); } catch {}
  }
  return signals;
}

let running = false;
function startWorker() {
  if (running) return;
  running = true;
  setTimeout(async () => {
    const run = async () => {
      const rows = screenerService.getCache();
      let count = 0;
      for (const row of rows) { const s = await analyzeRow(row); count += s.length; }
      if (count) console.log(`[Signals] Generated ${count} signals`);
    };
    run();
    setInterval(run, 5*60*1000);
  }, 90*1000);
  console.log('[SignalWorker] Started');
}

module.exports = { startWorker };
