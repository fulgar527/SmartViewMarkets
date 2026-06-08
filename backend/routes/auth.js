const express  = require('express');
const router   = express.Router();
const supabase = require('../supabaseClient');
const auth     = require('../middleware/auth');

// ── Register ──────────────────────────────────────────
router.post('/register', async (req, res) => {
  const { email, password, username, start_balance = 10000 } = req.body;
  if (!email || !password || !username)
    return res.status(400).json({ error: 'Email, password and username required' });
  if (username.length < 3 || username.length > 20)
    return res.status(400).json({ error: 'Username must be 3–20 characters' });

  // Check username taken
  const { data: existing } = await supabase
    .from('profiles').select('id').eq('username', username).single();
  if (existing) return res.status(409).json({ error: 'Username already taken' });

  const { data, error } = await supabase.auth.admin.createUser({
    email, password,
    user_metadata: { username, start_balance },
    email_confirm: false
  });
  if (error) return res.status(400).json({ error: error.message });

  const { data: session, error: signErr } = await supabase.auth.signInWithPassword({ email, password });
  if (signErr) return res.status(400).json({ error: signErr.message });

  res.status(201).json({
    message: 'Account created',
    token: session.session.access_token,
    user: { id: data.user.id, email, username }
  });
});

// ── Login ─────────────────────────────────────────────
router.post('/login', async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password)
    return res.status(400).json({ error: 'Email and password required' });

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return res.status(401).json({ error: 'Invalid email or password' });

  const { data: profile } = await supabase
    .from('profiles').select('username, role, avatar_url').eq('id', data.user.id).single();

  res.json({
    token: data.session.access_token,
    user: {
      id: data.user.id,
      email: data.user.email,
      username: profile?.username,
      role: profile?.role || 'user',
      avatar_url: profile?.avatar_url
    }
  });
});

// ── OAuth URL ─────────────────────────────────────────
router.post('/oauth/url', async (req, res) => {
  const { provider } = req.body;
  if (!['google', 'github'].includes(provider))
    return res.status(400).json({ error: 'Invalid provider' });
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: `${process.env.FRONTEND_URL}/auth/callback` }
  });
  if (error) return res.status(500).json({ error: error.message });
  res.json({ url: data.url });
});

// ── OAuth callback ────────────────────────────────────
router.post('/oauth/callback', async (req, res) => {
  const { code } = req.body;
  if (!code) return res.status(400).json({ error: 'Code required' });
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return res.status(400).json({ error: error.message });
  const { data: profile } = await supabase
    .from('profiles').select('username, role, avatar_url').eq('id', data.user.id).single();
  res.json({
    token: data.session.access_token,
    user: { id: data.user.id, email: data.user.email, username: profile?.username, role: profile?.role, avatar_url: profile?.avatar_url }
  });
});

// ── Get current user ──────────────────────────────────
router.get('/me', auth, async (req, res) => {
  const { data: profile } = await supabase
    .from('profiles').select('*').eq('id', req.user.id).single();
  res.json({ user: { ...req.user, ...profile } });
});

// ── Logout ────────────────────────────────────────────
router.post('/logout', auth, async (req, res) => {
  await supabase.auth.admin.signOut(req.token).catch(() => {});
  res.json({ message: 'Logged out' });
});

// ── Update profile ────────────────────────────────────
router.put('/profile', auth, async (req, res) => {
  const { username } = req.body;
  if (username) {
    const { data: taken } = await supabase
      .from('profiles').select('id').eq('username', username).neq('id', req.user.id).single();
    if (taken) return res.status(409).json({ error: 'Username taken' });
  }
  const updates = {};
  if (username) updates.username = username;
  const { data, error } = await supabase
    .from('profiles').update(updates).eq('id', req.user.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json({ profile: data });
});

module.exports = router;
