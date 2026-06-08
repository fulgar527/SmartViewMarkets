require('dotenv').config();
const express    = require('express');
const http       = require('http');
const WebSocket  = require('ws');
const cors       = require('cors');
const helmet     = require('helmet');
const rateLimit  = require('express-rate-limit');
const path       = require('path');

// ── Routes ────────────────────────────────────────────
const authRoutes        = require('./routes/auth');
const accountRoutes     = require('./routes/account');
const tradeRoutes       = require('./routes/trades');
const marketRoutes      = require('./routes/market');
const screenerRoutes    = require('./routes/screener');
const signalRoutes      = require('./routes/signals');
const watchlistRoutes   = require('./routes/watchlist');
const leaderboardRoutes = require('./routes/leaderboard');
const adminRoutes       = require('./routes/admin');
const socialRoutes      = require('./routes/social');

// ── Services ──────────────────────────────────────────
const wsManager       = require('./services/wsManager');
const screenerService = require('./services/screenerService');
const signalService   = require('./services/signalService');

const app    = express();
const server = http.createServer(app);

// ── WebSocket Server ──────────────────────────────────
const wss = new WebSocket.Server({ server, path: '/ws' });

wss.on('connection', (clientWs) => {
  clientWs.subscriptions = new Set();
  clientWs.isAlive = true;
  clientWs.on('pong', () => { clientWs.isAlive = true; });

  clientWs.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw);
      if (msg.type === 'subscribe') {
        (msg.channels || []).forEach(ch => {
          clientWs.subscriptions.add(ch);
          wsManager.subscribe(ch);
        });
      }
      if (msg.type === 'unsubscribe') {
        (msg.channels || []).forEach(ch => {
          clientWs.subscriptions.delete(ch);
        });
      }
    } catch {}
  });

  clientWs.on('close', () => {
    clientWs.subscriptions.forEach(ch => wsManager.unsubscribe(ch, wss));
  });

  clientWs.on('error', () => {});
});

// Heartbeat
setInterval(() => {
  wss.clients.forEach(ws => {
    if (!ws.isAlive) { ws.terminate(); return; }
    ws.isAlive = false;
    ws.ping();
  });
}, 30000);

// Broadcast live data to subscribed clients
wsManager.onData((channel, data) => {
  wss.clients.forEach(client => {
    if (client.readyState === WebSocket.OPEN && client.subscriptions.has(channel)) {
      client.send(JSON.stringify({ channel, data }));
    }
  });
});

// ── Middleware ────────────────────────────────────────
app.use(helmet({ contentSecurityPolicy: false }));
app.use(cors({
  origin: process.env.FRONTEND_URL || '*',
  credentials: true
}));
app.use(express.json());

// Rate limiting
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, max: 20, message: { error: 'Too many requests' } }));
app.use('/api',      rateLimit({ windowMs: 60 * 1000, max: 200 }));

// ── Serve Frontend ────────────────────────────────────
app.use(express.static(path.join(__dirname, '../frontend')));

// ── API Routes ────────────────────────────────────────
app.use('/api/auth',        authRoutes);
app.use('/api/account',     accountRoutes);
app.use('/api/trades',      tradeRoutes);
app.use('/api/market',      marketRoutes);
app.use('/api/screener',    screenerRoutes);
app.use('/api/signals',     signalRoutes);
app.use('/api/watchlist',   watchlistRoutes);
app.use('/api/leaderboard', leaderboardRoutes);
app.use('/api/admin',       adminRoutes);
app.use('/api/social',      socialRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    time: new Date(),
    wsClients: wss.clients.size,
    version: '1.0.0'
  });
});

// ── SPA fallback ──────────────────────────────────────
app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// ── Start ─────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
server.listen(PORT, async () => {
  console.log(`\n⚡ SmartView Markets running on port ${PORT}`);
  console.log(`   Frontend: http://localhost:${PORT}`);
  console.log(`   API:      http://localhost:${PORT}/api`);
  console.log(`   WS:       ws://localhost:${PORT}/ws\n`);

  // Start background services
  await wsManager.init();
  screenerService.startRefresh();
  signalService.startWorker();
});

module.exports = { wss };
