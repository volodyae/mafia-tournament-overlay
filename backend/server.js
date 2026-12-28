const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
require('dotenv').config({ path: require('path').join(__dirname, '.env') });

const app = express();
app.set('trust proxy', 1);
const path = require('path');
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: process.env.CORS_ORIGIN || '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE']
  }
});

// Middleware
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.path.startsWith('/admin/')) {
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  }
  if (/\.svg$/i.test(req.path) && req.path.startsWith('/uploads/')) {
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
  }
  next();
});
app.use(cors({
  origin: process.env.CORS_ORIGIN || '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
}));
app.use(express.json({ limit: '10mb' }));
// Лёгкий пинг для cron-job.org (без обращения к БД, чтобы Neon мог спать)
app.get('/healthz', (req, res) => res.status(200).type('text/plain').send('OK'));

app.use(express.static(path.join(__dirname, '../frontend'), {
  setHeaders: (res, filePath) => {
    if (/\.(html|js|css)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'no-cache');
    } else if (/\.(svg|png|jpg|jpeg|webp|mp3|ogg|wav)$/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=604800');
    }
  }
}));

// Делаем io доступным для routes
app.set('io', io);

// Import routes
const authRouter = require('./routes/auth');
const playersRouter = require('./routes/players');
const tournamentsRouter = require('./routes/tournaments');
const gamesRouter = require('./routes/games');
const uploadRouter = require('./routes/upload');
const audioRouter = require('./routes/audio');
const importRouter = require('./routes/import');
const presetsRouter = require('./routes/presets');
const seriesRouter = require('./routes/series');
const seriesStatsRouter = require('./routes/seriesStats');
const organizationsRouter = require('./routes/organizations');

// API Routes
app.use('/api/auth', authRouter);
app.use('/api/players', playersRouter);
app.use('/api/tournaments', tournamentsRouter);
app.use('/api/games', gamesRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/audio', audioRouter);
app.use('/api/import', importRouter);
app.use('/api/presets', presetsRouter);
app.use('/api/series', seriesRouter);
app.use('/api/series-stats', seriesStatsRouter);
app.use('/api/organizations', organizationsRouter);
app.use('/uploads', express.static(path.join(__dirname, '../frontend/uploads'), {
  setHeaders: (res, filePath) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (/\.svg$/i.test(filePath)) {
      res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
    }
  }
}));
app.use('/audio', express.static(path.join(__dirname, '../frontend/audio'), { maxAge: '7d' }));

// WebSocket setup
const gameEvents = require('./socket/gameEvents');
gameEvents(io);

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'OK', message: 'Server is running' });
});

const pool = require('./config/database');

// Auto-create superadmin from env vars (for hosting without shell access)

const { runPendingMigrations } = require('./config/migrations');

async function ensureLatestSchema() {
  // Строгая версионированная миграция: любая ошибка пробрасывается наверх в startServer() и блокирует запуск
  const summary = await runPendingMigrations(pool);
  console.log(`✅ Database schema verified (${summary.total} migrations tracked, ${summary.appliedNow} newly applied)`);
}

async function autoCreateSuperadmin() {
    const username = process.env.SUPERADMIN_USERNAME;
    const password = process.env.SUPERADMIN_PASSWORD;
    if (!username || !password) return;

    try {
        const bcrypt = require('bcrypt');

        const existing = await pool.query('SELECT id FROM users WHERE username = $1', [username]);
        if (existing.rows.length > 0) {
            console.log(`Superadmin "${username}" already exists, skipping`);
            return;
        }

        const { v4: uuidv4 } = require('uuid');
        const hash = await bcrypt.hash(password, 10);
        await pool.query(
            'INSERT INTO users (id, username, password_hash, role, is_active) VALUES ($1, $2, $3, $4, true)',
            [uuidv4(), username, hash, 'superadmin']
        );
        console.log(`Superadmin "${username}" created automatically`);
    } catch (err) {
        console.error('Auto-create superadmin error:', err.message);
    }
}

async function startServer() {
  try {
    await pool.query('SELECT NOW()');
    console.log('✅ Database connection verified');

    await ensureLatestSchema();
    await autoCreateSuperadmin();

    const PORT = process.env.PORT || 3000;
    const HOST = '0.0.0.0';
    server.keepAliveTimeout = 65000;
    server.headersTimeout = 66000;

    server.listen(PORT, HOST, () => {
      console.log(`🚀 Server running on http://${HOST}:${PORT}`);
      console.log(`📺 Overlay: http://<YOUR_LAN_IP>:${PORT}/overlay/index.html`);
      console.log(`🎮 Admin: http://<YOUR_LAN_IP>:${PORT}/admin/index.html`);
      console.log(`⚡ WebSocket server ready`);
    });
  } catch (error) {
    console.error('❌ Failed to start server:', error.message);
    console.error('Please check your database configuration in .env file');
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = { app, server, io, ensureLatestSchema };
