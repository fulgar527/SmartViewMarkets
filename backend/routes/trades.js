const express      = require('express');
const router       = express.Router();
const supabase     = require('../supabaseClient');
const auth         = require('../middleware/auth');
const fetch        = require('node-fetch');
const socialService = require('../services/socialService');

async function getLivePrice(pair) {
  const r = await fetch(`https://api.binance.com/api/v3/ticker/price?symbol=${pair}`);
  const d = await r.json();
  return parseFloat(d.price);
}

// ── Trade history ─────────────────────────────────────
router.get('/history', auth, async (req, res) => {
  const limit = parseInt(req.query.limit) || 50;
  const { data } = await supabase.from('trades').select('*')
    .eq('user_id', req.user.id).order('executed_at', { ascending: false }).limit(limit);
  res.json({ trades: data || [] });
});

// ── Market order ──────────────────────────────────────
router.post('/market', auth, async (req, res) => {
  const { pair, side, amount_usd } = req.body;
  if (!pair || !side || !amount_usd) return res.status(400).json({ error: 'pair, side, amount_usd required' });
  const uid = req.user.id;
  let price;
  try { price = await getLivePrice(pair); } catch { return res.status(502).json({ error: 'Cannot fetch price' }); }
  const qty = amount_usd / price;
  const { data: acc } = await supabase.from('accounts').select('*').eq('user_id', uid).single();
  if (!acc) return res.status(404).json({ error: 'Account not found' });

  if (side === 'buy') {
    if (amount_usd > acc.balance) return res.status(400).json({ error: 'Insufficient balance' });
    await supabase.from('accounts').update({ balance: acc.balance - amount_usd }).eq('user_id', uid);
    const { data: existing } = await supabase.from('positions').select('*').eq('user_id', uid).eq('pair', pair).single();
    if (existing) {
      const nq = existing.qty + qty;
      const ne = (existing.qty * existing.entry_price + qty * price) / nq;
      await supabase.from('positions').update({ qty: nq, entry_price: ne }).eq('id', existing.id);
    } else {
      await supabase.from('positions').insert({ user_id: uid, pair, qty, entry_price: price });
    }
    await supabase.from('trades').insert({ user_id: uid, pair, side: 'BUY', price, qty, amount_usd, trade_type: 'market' });
    // Mirror to copy followers
    await socialService.mirrorTrade(uid, { pair, price, side: 'buy' }).catch(() => {});
    res.json({ message: `Bought ${qty.toFixed(6)} ${pair} @ $${price}`, price, qty });
  } else {
    const { data: pos } = await supabase.from('positions').select('*').eq('user_id', uid).eq('pair', pair).single();
    if (!pos) return res.status(400).json({ error: 'No position for ' + pair });
    const sellQty = Math.min(qty, pos.qty);
    const pnl = (price - pos.entry_price) * sellQty;
    await supabase.from('accounts').update({ balance: acc.balance + sellQty * price }).eq('user_id', uid);
    await supabase.from('trades').insert({ user_id: uid, pair, side: 'SELL', price, qty: sellQty, amount_usd: sellQty * price, pnl, trade_type: 'market' });
    const rem = pos.qty - sellQty;
    if (rem < 0.000001) await supabase.from('positions').delete().eq('id', pos.id);
    else await supabase.from('positions').update({ qty: rem }).eq('id', pos.id);
    res.json({ message: `Sold @ $${price}`, pnl, price });
  }
});

// ── Limit order ───────────────────────────────────────
router.post('/limit', auth, async (req, res) => {
  const { pair, side, amount_usd, limit_price } = req.body;
  if (!pair || !side || !amount_usd || !limit_price) return res.status(400).json({ error: 'All fields required' });
  const uid = req.user.id;
  if (side === 'buy') {
    const { data: acc } = await supabase.from('accounts').select('balance').eq('user_id', uid).single();
    if (amount_usd > acc.balance) return res.status(400).json({ error: 'Insufficient balance' });
  }
  const qty = amount_usd / limit_price;
  const { data, error } = await supabase.from('orders')
    .insert({ user_id: uid, pair, side, amount_usd, qty, limit_price }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json({ order: data });
});

router.delete('/limit/:id', auth, async (req, res) => {
  await supabase.from('orders').update({ status: 'cancelled' }).eq('id', req.params.id).eq('user_id', req.user.id);
  res.json({ message: 'Cancelled' });
});

// ── SL/TP ────────────────────────────────────────────
router.patch('/positions/:id/sltp', auth, async (req, res) => {
  const { stop_loss, take_profit } = req.body;
  const { data, error } = await supabase.from('positions')
    .update({ stop_loss: stop_loss || null, take_profit: take_profit || null })
    .eq('id', req.params.id).eq('user_id', req.user.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ position: data });
});

// ── Close position ────────────────────────────────────
router.post('/positions/:id/close', auth, async (req, res) => {
  const uid = req.user.id;
  const { data: pos } = await supabase.from('positions').select('*').eq('id', req.params.id).eq('user_id', uid).single();
  if (!pos) return res.status(404).json({ error: 'Position not found' });
  let price;
  try { price = await getLivePrice(pos.pair); } catch { return res.status(502).json({ error: 'Cannot fetch price' }); }
  const pnl = (price - pos.entry_price) * pos.qty;
  const { data: acc } = await supabase.from('accounts').select('balance').eq('user_id', uid).single();
  await supabase.from('accounts').update({ balance: acc.balance + pos.qty * price }).eq('user_id', uid);
  await supabase.from('positions').delete().eq('id', pos.id);
  await supabase.from('trades').insert({ user_id: uid, pair: pos.pair, side: 'SELL', price, qty: pos.qty, amount_usd: pos.qty * price, pnl, trade_type: 'close' });
  res.json({ message: 'Position closed', pnl, price });
});

// ── Check limit orders (called by frontend poll) ──────
router.post('/check-orders', auth, async (req, res) => {
  const { prices } = req.body;
  const uid = req.user.id;
  const { data: orders } = await supabase.from('orders').select('*').eq('user_id', uid).eq('status', 'pending');
  if (!orders?.length) return res.json({ filled: [] });
  const filled = [];
  for (const o of orders) {
    const price = prices[o.pair]; if (!price) continue;
    const triggered = (o.side === 'buy' && price <= o.limit_price) || (o.side === 'sell' && price >= o.limit_price);
    if (!triggered) continue;
    const { data: acc } = await supabase.from('accounts').select('*').eq('user_id', uid).single();
    if (o.side === 'buy') {
      if (o.amount_usd > acc.balance) { await supabase.from('orders').update({ status: 'cancelled' }).eq('id', o.id); continue; }
      await supabase.from('accounts').update({ balance: acc.balance - o.amount_usd }).eq('user_id', uid);
      const { data: ex } = await supabase.from('positions').select('*').eq('user_id', uid).eq('pair', o.pair).single();
      if (ex) { const nq=ex.qty+o.qty,ne=(ex.qty*ex.entry_price+o.qty*o.limit_price)/nq; await supabase.from('positions').update({qty:nq,entry_price:ne}).eq('id',ex.id); }
      else await supabase.from('positions').insert({ user_id:uid,pair:o.pair,qty:o.qty,entry_price:o.limit_price });
      await supabase.from('trades').insert({ user_id:uid,pair:o.pair,side:'BUY',price:o.limit_price,qty:o.qty,amount_usd:o.amount_usd,trade_type:'limit' });
    } else {
      const { data: pos } = await supabase.from('positions').select('*').eq('user_id', uid).eq('pair', o.pair).single();
      if (!pos) { await supabase.from('orders').update({ status: 'cancelled' }).eq('id', o.id); continue; }
      const pnl = (o.limit_price - pos.entry_price) * Math.min(o.qty, pos.qty);
      await supabase.from('accounts').update({ balance: acc.balance + o.qty * o.limit_price }).eq('user_id', uid);
      await supabase.from('trades').insert({ user_id:uid,pair:o.pair,side:'SELL',price:o.limit_price,qty:o.qty,amount_usd:o.qty*o.limit_price,pnl,trade_type:'limit' });
      const rem = pos.qty - o.qty;
      if (rem < 0.000001) await supabase.from('positions').delete().eq('id', pos.id);
      else await supabase.from('positions').update({ qty: rem }).eq('id', pos.id);
    }
    await supabase.from('orders').update({ status: 'filled' }).eq('id', o.id);
    filled.push(o.id);
  }
  res.json({ filled });
});

module.exports = router;
