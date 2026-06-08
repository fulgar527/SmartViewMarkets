// ── screener.js ───────────────────────────────────────
const express          = require('express');
const screenerRouter   = express.Router();
const signalRouter     = express.Router();
const watchlistRouter  = express.Router();
const leaderboardRouter = express.Router();
const adminRouter      = express.Router();
const socialRouter     = express.Router();

const supabase         = require('../supabaseClient');
const auth             = require('../middleware/auth');
const adminMw          = require('../middleware/admin');
const screenerService  = require('../services/screenerService');
const signalService    = require('../services/signalService');
const socialService    = require('../services/socialService');

// ── SCREENER ──────────────────────────────────────────
screenerRouter.get('/', async (req, res) => {
  const { minRsi,maxRsi,minChange,maxChange,minVolumeSurge,macdSignal,bbSqueeze,maCrossover,sortBy='volume24h',sortDir='desc',limit=50 } = req.query;
  let rows = screenerService.getCache();
  if (minRsi) rows = rows.filter(r => r.rsi !== null && r.rsi >= parseFloat(minRsi));
  if (maxRsi) rows = rows.filter(r => r.rsi !== null && r.rsi <= parseFloat(maxRsi));
  if (minChange) rows = rows.filter(r => r.change24h >= parseFloat(minChange));
  if (maxChange) rows = rows.filter(r => r.change24h <= parseFloat(maxChange));
  if (minVolumeSurge) rows = rows.filter(r => r.volumeSurge >= parseFloat(minVolumeSurge));
  if (macdSignal === 'bullish') rows = rows.filter(r => r.macd?.hist > 0);
  if (macdSignal === 'bearish') rows = rows.filter(r => r.macd?.hist < 0);
  if (bbSqueeze === 'true') rows = rows.filter(r => r.bb?.squeeze);
  if (maCrossover) rows = rows.filter(r => r.maCrossover === maCrossover || r.maCrossover?.includes(maCrossover));
  rows = rows.sort((a, b) => {
    let av = a[sortBy] ?? 0, bv = b[sortBy] ?? 0;
    if (sortBy === 'rsi') { av = a.rsi||0; bv = b.rsi||0; }
    if (sortBy === 'macdHist') { av = a.macd?.hist||0; bv = b.macd?.hist||0; }
    if (sortBy === 'bbBandwidth') { av = a.bb?.bandwidth||0; bv = b.bb?.bandwidth||0; }
    return sortDir === 'asc' ? av - bv : bv - av;
  });
  res.json({ rows: rows.slice(0, parseInt(limit)), total: rows.length, lastRefresh: screenerService.getLastRefresh() });
});

screenerRouter.get('/pairs', (req, res) => res.json({ pairs: screenerService.getPairs() }));

// ── SIGNALS ───────────────────────────────────────────
signalRouter.get('/', async (req, res) => {
  const { limit=50, direction, type, symbol } = req.query;
  let q = supabase.from('signals').select('*').order('created_at', { ascending: false }).limit(parseInt(limit));
  if (direction) q = q.eq('direction', direction);
  if (type) q = q.eq('type', type);
  if (symbol) q = q.eq('symbol', symbol.toUpperCase());
  const { data } = await q;
  res.json({ signals: data || [] });
});

signalRouter.get('/watchlist', auth, async (req, res) => {
  const { data: wl } = await supabase.from('watchlists').select('symbol').eq('user_id', req.user.id);
  if (!wl?.length) return res.json({ signals: [] });
  const { data } = await supabase.from('signals').select('*').in('symbol', wl.map(w => w.symbol)).order('created_at', { ascending: false }).limit(50);
  res.json({ signals: data || [] });
});

// ── WATCHLIST ─────────────────────────────────────────
watchlistRouter.get('/', auth, async (req, res) => {
  const { data } = await supabase.from('watchlists').select('*').eq('user_id', req.user.id).order('created_at');
  res.json({ watchlist: data || [] });
});

watchlistRouter.post('/', auth, async (req, res) => {
  const { symbol, exchange='binance' } = req.body;
  if (!symbol) return res.status(400).json({ error: 'Symbol required' });
  const { data: ex } = await supabase.from('watchlists').select('id').eq('user_id', req.user.id).eq('symbol', symbol.toUpperCase()).single();
  if (ex) return res.status(409).json({ error: 'Already in watchlist' });
  const { data, error } = await supabase.from('watchlists').insert({ user_id: req.user.id, symbol: symbol.toUpperCase(), exchange }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json({ item: data });
});

watchlistRouter.delete('/:symbol', auth, async (req, res) => {
  await supabase.from('watchlists').delete().eq('user_id', req.user.id).eq('symbol', req.params.symbol.toUpperCase());
  res.json({ message: 'Removed' });
});

// ── LEADERBOARD ───────────────────────────────────────
leaderboardRouter.get('/', async (req, res) => {
  const { data } = await supabase.from('leaderboard').select('*').limit(20);
  res.json({ leaderboard: data || [] });
});

// ── ADMIN ─────────────────────────────────────────────
adminRouter.use(auth, adminMw);

adminRouter.get('/stats', async (req, res) => {
  const [u, t, p] = await Promise.all([
    supabase.from('profiles').select('id', { count: 'exact', head: true }),
    supabase.from('trades').select('id', { count: 'exact', head: true }),
    supabase.from('positions').select('id', { count: 'exact', head: true })
  ]);
  res.json({ total_users: u.count||0, total_trades: t.count||0, open_positions: p.count||0 });
});

adminRouter.get('/users', async (req, res) => {
  const { data } = await supabase.from('profiles').select('*, accounts(balance, start_balance)').order('created_at', { ascending: false });
  res.json({ users: data || [] });
});

adminRouter.patch('/users/:id/role', async (req, res) => {
  const { role } = req.body;
  if (!['user','admin'].includes(role)) return res.status(400).json({ error: 'Invalid role' });
  const { data } = await supabase.from('profiles').update({ role }).eq('id', req.params.id).select().single();
  res.json({ profile: data });
});

adminRouter.delete('/users/:id', async (req, res) => {
  await supabase.auth.admin.deleteUser(req.params.id);
  res.json({ message: 'Deleted' });
});

// ── SOCIAL ────────────────────────────────────────────
socialRouter.get('/feed',         async (req,res) => { try{res.json({posts: await socialService.getFeed(req.query)});}catch(e){res.status(500).json({error:e.message})}});
socialRouter.post('/posts',       auth, async (req,res) => { try{res.status(201).json({post: await socialService.createPost(req.user.id,req.body)});}catch(e){res.status(400).json({error:e.message})}});
socialRouter.delete('/posts/:id', auth, async (req,res) => { try{await socialService.deletePost(req.user.id,req.params.id);res.json({message:'Deleted'});}catch(e){res.status(400).json({error:e.message})}});
socialRouter.post('/posts/:id/like',     auth, async (req,res) => { try{res.json(await socialService.likePost(req.user.id,req.params.id));}catch(e){res.status(400).json({error:e.message})}});
socialRouter.get('/posts/:id/comments',  async (req,res) => { try{res.json({comments: await socialService.getComments(req.params.id)});}catch(e){res.status(500).json({error:e.message})}});
socialRouter.post('/posts/:id/comments', auth, async (req,res) => { try{res.status(201).json({comment: await socialService.addComment(req.user.id,req.params.id,req.body.text)});}catch(e){res.status(400).json({error:e.message})}});
socialRouter.get('/traders',              async (req,res) => { try{res.json({traders: await socialService.getTopTraders()});}catch(e){res.status(500).json({error:e.message})}});
socialRouter.get('/following',      auth, async (req,res) => { try{res.json({following: await socialService.getFollowing(req.user.id)});}catch(e){res.status(500).json({error:e.message})}});
socialRouter.post('/follow/:id',    auth, async (req,res) => { try{res.status(201).json(await socialService.followTrader(req.user.id,req.params.id));}catch(e){res.status(400).json({error:e.message})}});
socialRouter.delete('/follow/:id',  auth, async (req,res) => { try{await socialService.unfollowTrader(req.user.id,req.params.id);res.json({message:'Unfollowed'});}catch(e){res.status(400).json({error:e.message})}});
socialRouter.patch('/follow/:id',   auth, async (req,res) => { try{res.json(await socialService.updateCopyPercent(req.user.id,req.params.id,req.body.copy_percent));}catch(e){res.status(400).json({error:e.message})}});

module.exports = { screenerRouter, signalRouter, watchlistRouter, leaderboardRouter, adminRouter, socialRouter };
