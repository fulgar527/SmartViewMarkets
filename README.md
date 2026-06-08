# SmartView Markets
## Full-Stack Trading Platform — Node.js + React + Supabase

Same structure as HealthTrack. Deploy on Hostinger the same way.

---

## 📁 Project Structure

```
SmartViewMarkets/
├── backend/
│   ├── server.js              ← Main server (HTTP + WebSocket)
│   ├── supabaseClient.js      ← Supabase singleton
│   ├── .env.example           ← Copy to .env and fill values
│   ├── package.json
│   ├── middleware/
│   │   ├── auth.js            ← JWT verification
│   │   └── admin.js           ← Admin role guard
│   ├── routes/
│   │   ├── auth.js            ← Register, login, OAuth
│   │   ├── account.js         ← Balance, alerts, reset
│   │   ├── trades.js          ← Market, limit, SL/TP, close
│   │   ├── market.js          ← Klines, ticker, search
│   │   ├── screener.js        ← Market screener API
│   │   ├── signals.js         ← Trading signals API
│   │   ├── watchlist.js       ← Watchlist CRUD
│   │   ├── leaderboard.js     ← Leaderboard
│   │   ├── admin.js           ← Admin dashboard
│   │   └── social.js          ← Social trading
│   └── services/
│       ├── wsManager.js       ← Binance WebSocket manager
│       ├── screenerService.js ← Scans 28 pairs every 3 min
│       └── signalService.js   ← Detects trading signals
│
├── frontend/
│   ├── index.html             ← Entry point (like HealthTrack)
│   ├── app.js                 ← All React components (Babel)
│   └── style.css              ← All styles
│
└── database/
    └── schema.sql             ← Complete Supabase schema
```

---

## 🚀 Step-by-Step Deployment (Hostinger VPS)

### Step 1 — Supabase Setup
1. Go to https://supabase.com → Create new project
2. SQL Editor → paste `database/schema.sql` → Run
3. Authentication → Providers → Enable **Email**, **Google**, **GitHub**
4. Set Redirect URL: `https://yourdomain.com/auth/callback`
5. Copy: **Project URL**, **Anon Key**, **Service Role Key**

### Step 2 — Upload to Hostinger VPS

```bash
# SSH into VPS
ssh root@your-vps-ip

# Install Node.js 18 (if not already installed)
curl -fsSL https://deb.nodesource.com/setup_18.x | bash -
apt install -y nodejs

# Upload project
scp -r SmartViewMarkets/ root@your-vps-ip:/var/www/

# Install dependencies
cd /var/www/SmartViewMarkets/backend
npm install
```

### Step 3 — Configure Environment

```bash
cp .env.example .env
nano .env
```

Fill in:
```env
SUPABASE_URL=https://xxx.supabase.co
SUPABASE_ANON_KEY=eyJ...
SUPABASE_SERVICE_KEY=eyJ...
JWT_SECRET=any-long-random-string
PORT=3000
NODE_ENV=production
FRONTEND_URL=https://yourdomain.com
```

### Step 4 — Run with PM2

```bash
npm install -g pm2
cd /var/www/SmartViewMarkets/backend
pm2 start server.js --name smartview
pm2 save
pm2 startup
```

### Step 5 — Nginx Config

```nginx
server {
    listen 80;
    server_name yourdomain.com www.yourdomain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_read_timeout 86400;
    }
}
```

```bash
ln -s /etc/nginx/sites-available/smartview /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx
```

### Step 6 — SSL (free)

```bash
apt install certbot python3-certbot-nginx -y
certbot --nginx -d yourdomain.com -d www.yourdomain.com
```

### Step 7 — Make yourself admin

In Supabase SQL Editor:
```sql
UPDATE public.profiles SET role = 'admin' WHERE email = 'your@email.com';
```

---

## 🧪 Local Development (VS Code)

```bash
# Backend
cd backend
cp .env.example .env    # fill in Supabase keys
npm install
npm run dev             # starts on http://localhost:3000

# Frontend is served by the backend at http://localhost:3000
# Just open that URL in browser — no build step needed
```

To test the frontend separately open `frontend/index.html` with VS Code Live Server — but note API calls will fail without the backend running.

---

## 📡 API Overview

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | No | Create account |
| POST | `/api/auth/login` | No | Sign in |
| GET  | `/api/account` | Yes | Full account state |
| POST | `/api/trades/market` | Yes | Market buy/sell |
| POST | `/api/trades/limit` | Yes | Place limit order |
| PATCH| `/api/trades/positions/:id/sltp` | Yes | Set SL/TP |
| POST | `/api/trades/positions/:id/close` | Yes | Close position |
| GET  | `/api/market/klines/:symbol` | No | OHLCV candles |
| GET  | `/api/screener` | No | Market screener |
| GET  | `/api/signals` | No | Trading signals |
| GET  | `/api/watchlist` | Yes | User watchlist |
| GET  | `/api/leaderboard` | No | Top traders |
| GET  | `/api/social/feed` | No | Social posts |

---

## 🔌 WebSocket

Connect to: `ws://yourdomain.com/ws`

Subscribe:
```json
{ "type": "subscribe", "channels": ["BTCUSDT@ticker", "ETHUSDT@kline_15m"] }
```

Receive:
```json
{ "channel": "BTCUSDT@ticker", "data": { "price": 98234.50, "changePercent24h": 2.34 } }
```

---

## 💡 Already have HealthTrack on the same VPS?

Run SmartView on a different port (e.g. 3001):
```env
PORT=3001
```

Add a separate Nginx server block pointing to port 3001.
```nginx
server {
    listen 80;
    server_name markets.yourdomain.com;
    location / { proxy_pass http://localhost:3001; ... }
}
```
