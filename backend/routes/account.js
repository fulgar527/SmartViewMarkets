// ── account.js ────────────────────────────────────────
const express  = require('express');
const router   = express.Router();
const supabase = require('../supabaseClient');
const auth     = require('../middleware/auth');

router.get('/', auth, async (req, res) => {
  const uid = req.user.id;
  const [acc, positions, orders, alerts] = await Promise.all([
    supabase.from('accounts').select('*').eq('user_id', uid).single(),
    supabase.from('positions').select('*').eq('user_id', uid),
    supabase.from('orders').select('*').eq('user_id', uid).eq('status', 'pending'),
    supabase.from('alerts').select('*').eq('user_id', uid).eq('triggered', false)
  ]);
  res.json({
    account: acc.data,
    positions: positions.data || [],
    orders: orders.data || [],
    alerts: alerts.data || []
  });
});

router.post('/setup', auth, async (req, res) => {
  const { start_balance } = req.body;
  if (!start_balance || start_balance < 100)
    return res.status(400).json({ error: 'Minimum $100' });
  const { data, error } = await supabase
    .from('accounts').update({ balance: start_balance, start_balance })
    .eq('user_id', req.user.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ account: data });
});

router.post('/reset', auth, async (req, res) => {
  const { start_balance = 10000 } = req.body;
  const uid = req.user.id;
  await Promise.all([
    supabase.from('positions').delete().eq('user_id', uid),
    supabase.from('orders').delete().eq('user_id', uid),
    supabase.from('alerts').delete().eq('user_id', uid),
    supabase.from('accounts').update({ balance: start_balance, start_balance }).eq('user_id', uid)
  ]);
  res.json({ message: 'Account reset', balance: start_balance });
});

router.post('/alerts', auth, async (req, res) => {
  const { pair, direction, price } = req.body;
  if (!pair || !direction || !price) return res.status(400).json({ error: 'Missing fields' });
  const { data, error } = await supabase.from('alerts')
    .insert({ user_id: req.user.id, pair, direction, price }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json({ alert: data });
});

router.delete('/alerts/:id', auth, async (req, res) => {
  await supabase.from('alerts').delete().eq('id', req.params.id).eq('user_id', req.user.id);
  res.json({ message: 'Deleted' });
});

router.patch('/alerts/:id/trigger', auth, async (req, res) => {
  await supabase.from('alerts').update({ triggered: true }).eq('id', req.params.id).eq('user_id', req.user.id);
  res.json({ message: 'Triggered' });
});

module.exports = router;
