-- ============================================================
-- SMARTVIEW MARKETS — Complete Supabase Schema
-- Run this entire file in Supabase SQL Editor
-- ============================================================

-- ── Profiles (extends auth.users) ─────────────────────
CREATE TABLE IF NOT EXISTS public.profiles (
  id         UUID REFERENCES auth.users(id) ON DELETE CASCADE PRIMARY KEY,
  username   TEXT UNIQUE NOT NULL,
  email      TEXT NOT NULL,
  avatar_url TEXT,
  role       TEXT DEFAULT 'user' CHECK (role IN ('user','admin')),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Accounts (paper trading balance) ──────────────────
CREATE TABLE IF NOT EXISTS public.accounts (
  id            UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id       UUID REFERENCES public.profiles(id) ON DELETE CASCADE UNIQUE,
  balance       NUMERIC(18,2) DEFAULT 10000.00,
  start_balance NUMERIC(18,2) DEFAULT 10000.00,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ── Positions ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.positions (
  id           UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id      UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  pair         TEXT NOT NULL,
  qty          NUMERIC(24,8) NOT NULL,
  entry_price  NUMERIC(18,4) NOT NULL,
  stop_loss    NUMERIC(18,4),
  take_profit  NUMERIC(18,4),
  opened_at    TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_positions_user ON public.positions(user_id);

-- ── Orders (pending limit orders) ─────────────────────
CREATE TABLE IF NOT EXISTS public.orders (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id     UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  pair        TEXT NOT NULL,
  side        TEXT NOT NULL CHECK (side IN ('buy','sell')),
  amount_usd  NUMERIC(18,2) NOT NULL,
  qty         NUMERIC(24,8) NOT NULL,
  limit_price NUMERIC(18,4) NOT NULL,
  status      TEXT DEFAULT 'pending' CHECK (status IN ('pending','filled','cancelled')),
  created_at  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON public.orders(user_id);

-- ── Trades (history) ──────────────────────────────────
CREATE TABLE IF NOT EXISTS public.trades (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id     UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  pair        TEXT NOT NULL,
  side        TEXT NOT NULL,
  price       NUMERIC(18,4) NOT NULL,
  qty         NUMERIC(24,8) NOT NULL,
  amount_usd  NUMERIC(18,2) NOT NULL,
  pnl         NUMERIC(18,2),
  trade_type  TEXT DEFAULT 'market' CHECK (trade_type IN ('market','limit','stop_loss','take_profit','close','copy')),
  copy_from   UUID REFERENCES public.profiles(id),
  executed_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_trades_user    ON public.trades(user_id);
CREATE INDEX IF NOT EXISTS idx_trades_created ON public.trades(executed_at DESC);

-- ── Price Alerts ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.alerts (
  id         UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id    UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  pair       TEXT NOT NULL,
  direction  TEXT NOT NULL CHECK (direction IN ('above','below')),
  price      NUMERIC(18,4) NOT NULL,
  triggered  BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Watchlists ─────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.watchlists (
  id         UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id    UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  symbol     TEXT NOT NULL,
  exchange   TEXT DEFAULT 'binance',
  asset_type TEXT DEFAULT 'crypto',
  note       TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, symbol)
);
CREATE INDEX IF NOT EXISTS idx_watchlists_user ON public.watchlists(user_id);

-- ── Signals (algorithmic) ─────────────────────────────
CREATE TABLE IF NOT EXISTS public.signals (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  symbol      TEXT NOT NULL,
  type        TEXT NOT NULL,
  direction   TEXT NOT NULL CHECK (direction IN ('bullish','bearish','neutral')),
  title       TEXT NOT NULL,
  description TEXT,
  price       NUMERIC(18,4),
  strength    INT DEFAULT 1 CHECK (strength BETWEEN 1 AND 3),
  meta        JSONB,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_signals_symbol  ON public.signals(symbol);
CREATE INDEX IF NOT EXISTS idx_signals_created ON public.signals(created_at DESC);

-- ── Signal subscriptions ──────────────────────────────
CREATE TABLE IF NOT EXISTS public.signal_subscriptions (
  id          UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id     UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  signal_type TEXT NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, signal_type)
);

-- ── Social posts ───────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.social_posts (
  id           UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id      UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  symbol       TEXT NOT NULL,
  asset_type   TEXT DEFAULT 'crypto',
  direction    TEXT NOT NULL CHECK (direction IN ('long','short','neutral')),
  entry_price  NUMERIC(18,6),
  target_price NUMERIC(18,6),
  stop_loss    NUMERIC(18,6),
  timeframe    TEXT,
  reasoning    TEXT,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_social_posts_user    ON public.social_posts(user_id);
CREATE INDEX IF NOT EXISTS idx_social_posts_created ON public.social_posts(created_at DESC);

-- ── Social likes ──────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.social_likes (
  id         UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id    UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  post_id    UUID REFERENCES public.social_posts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, post_id)
);

-- ── Social comments ───────────────────────────────────
CREATE TABLE IF NOT EXISTS public.social_comments (
  id         UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id    UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  post_id    UUID REFERENCES public.social_posts(id) ON DELETE CASCADE,
  text       TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ── Copy trading follows ───────────────────────────────
CREATE TABLE IF NOT EXISTS public.copy_follows (
  id           UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  follower_id  UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  trader_id    UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  copy_percent NUMERIC(5,2) DEFAULT 10 CHECK (copy_percent BETWEEN 1 AND 100),
  active       BOOLEAN DEFAULT TRUE,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(follower_id, trader_id)
);

-- ── Broker credentials ─────────────────────────────────
CREATE TABLE IF NOT EXISTS public.broker_credentials (
  id         UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id    UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  broker     TEXT NOT NULL CHECK (broker IN ('alpaca','binance')),
  api_key    TEXT NOT NULL,
  api_secret TEXT NOT NULL,
  is_live    BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, broker)
);

-- ══════════════════════════════════════════════════════
-- ROW LEVEL SECURITY
-- ══════════════════════════════════════════════════════

ALTER TABLE public.profiles           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.positions          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trades             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alerts             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.watchlists         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signals            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.signal_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_posts       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_likes       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.social_comments    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.copy_follows       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.broker_credentials ENABLE ROW LEVEL SECURITY;

-- Profiles: public read, own write
CREATE POLICY "Public profiles viewable"   ON public.profiles FOR SELECT USING (true);
CREATE POLICY "Users update own profile"   ON public.profiles FOR UPDATE USING (auth.uid() = id);

-- Own data only
CREATE POLICY "Own account"     ON public.accounts    FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Own positions"   ON public.positions   FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Own orders"      ON public.orders      FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Own trades"      ON public.trades      FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Own alerts"      ON public.alerts      FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Own watchlists"  ON public.watchlists  FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Own broker creds" ON public.broker_credentials FOR ALL USING (auth.uid() = user_id);
CREATE POLICY "Own signal subs" ON public.signal_subscriptions FOR ALL USING (auth.uid() = user_id);

-- Signals: public read
CREATE POLICY "Public signals"  ON public.signals FOR SELECT USING (true);

-- Social: public read, own write
CREATE POLICY "Public posts"    ON public.social_posts    FOR SELECT USING (true);
CREATE POLICY "Own posts write" ON public.social_posts    FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Own posts delete" ON public.social_posts   FOR DELETE USING (auth.uid() = user_id);
CREATE POLICY "Public likes"    ON public.social_likes    FOR SELECT USING (true);
CREATE POLICY "Own likes"       ON public.social_likes    FOR ALL   USING (auth.uid() = user_id);
CREATE POLICY "Public comments" ON public.social_comments FOR SELECT USING (true);
CREATE POLICY "Own comments"    ON public.social_comments FOR ALL   USING (auth.uid() = user_id);
CREATE POLICY "Own follows"     ON public.copy_follows    FOR ALL   USING (auth.uid() = follower_id);
CREATE POLICY "View followers"  ON public.copy_follows    FOR SELECT USING (auth.uid() = trader_id);

-- ══════════════════════════════════════════════════════
-- VIEWS
-- ══════════════════════════════════════════════════════

-- Leaderboard
CREATE OR REPLACE VIEW public.leaderboard AS
SELECT
  p.id, p.username, p.avatar_url,
  a.start_balance, a.balance,
  COALESCE(SUM(t.pnl), 0)    AS realized_pnl,
  COUNT(t.id)                 AS total_trades,
  a.balance - a.start_balance + COALESCE(SUM(t.pnl), 0) AS total_pnl
FROM public.profiles p
JOIN public.accounts a ON a.user_id = p.id
LEFT JOIN public.trades t ON t.user_id = p.id
GROUP BY p.id, p.username, p.avatar_url, a.start_balance, a.balance
ORDER BY total_pnl DESC;

-- ══════════════════════════════════════════════════════
-- TRIGGERS
-- ══════════════════════════════════════════════════════

-- Auto-create profile + account on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, username, email)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'username', split_part(NEW.email,'@',1)),
    NEW.email
  );
  INSERT INTO public.accounts (user_id, balance, start_balance)
  VALUES (
    NEW.id,
    COALESCE((NEW.raw_user_meta_data->>'start_balance')::numeric, 10000),
    COALESCE((NEW.raw_user_meta_data->>'start_balance')::numeric, 10000)
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

CREATE OR REPLACE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- updated_at trigger
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER set_profiles_updated_at BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE TRIGGER set_accounts_updated_at BEFORE UPDATE ON public.accounts FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ══════════════════════════════════════════════════════
-- MAKE YOURSELF ADMIN (run separately after signing up)
-- ══════════════════════════════════════════════════════
-- UPDATE public.profiles SET role = 'admin' WHERE email = 'your@email.com';
