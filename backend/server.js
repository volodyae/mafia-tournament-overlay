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
app.use(cors());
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
app.use('/uploads', express.static(path.join(__dirname, '../frontend/uploads')));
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

async function ensureLatestSchema() {
  try {
    await pool.query(`
      ALTER TABLE tournaments
        ADD COLUMN IF NOT EXISTS scoring_system VARCHAR(10) NOT NULL DEFAULT 'bmf',
        ADD COLUMN IF NOT EXISTS overlay_theme VARCHAR(24) NOT NULL DEFAULT 'obsidian',
        ADD COLUMN IF NOT EXISTS overlay_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS cutoff_after_game INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS final_multiplier NUMERIC(5,2) NOT NULL DEFAULT 1.00,
        ADD COLUMN IF NOT EXISTS reset_scores_on_cutoff BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS is_team_tournament BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE tournament_players
        ADD COLUMN IF NOT EXISTS is_eliminated_after_cutoff BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS team_name VARCHAR(160);
      CREATE INDEX IF NOT EXISTS idx_games_tourn_table_num ON games(tournament_id, table_number, game_number);
      CREATE TABLE IF NOT EXISTS player_aliases (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        alias VARCHAR(100) NOT NULL,
        alias_norm VARCHAR(100) NOT NULL UNIQUE,
        source VARCHAR(32) DEFAULT 'import',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_player_aliases_player ON player_aliases(player_id);

      CREATE TABLE IF NOT EXISTS account_presets (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(120) NOT NULL,
        scoring_system VARCHAR(16) NOT NULL DEFAULT 'bmf',
        overlay_theme VARCHAR(32) NOT NULL DEFAULT 'obsidian',
        overlay_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
        scene_layouts JSONB NOT NULL DEFAULT '{}'::jsonb,
        is_default BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_account_presets_owner ON account_presets(owner_id);

      CREATE TABLE IF NOT EXISTS tournament_series (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        name VARCHAR(140) NOT NULL,
        scoring_system VARCHAR(16) NOT NULL DEFAULT 'bmf',
        preset_id UUID REFERENCES account_presets(id) ON DELETE SET NULL,
        qualify_top_n INTEGER NOT NULL DEFAULT 10,
        count_best_stages INTEGER NOT NULL DEFAULT 0,
        status VARCHAR(20) NOT NULL DEFAULT 'active',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_tournament_series_owner ON tournament_series(owner_id);

      ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS series_id UUID REFERENCES tournament_series(id) ON DELETE SET NULL;
      ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS stage_weight NUMERIC(5,2) NOT NULL DEFAULT 1.00;
      CREATE INDEX IF NOT EXISTS idx_tournaments_series ON tournaments(series_id);

      CREATE TABLE IF NOT EXISTS player_photos (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        photo_url TEXT NOT NULL,
        label VARCHAR(100) NOT NULL DEFAULT 'Основной',
        is_primary BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_player_photos_player ON player_photos(player_id);
      ALTER TABLE tournament_players ADD COLUMN IF NOT EXISTS custom_photo_url TEXT;

      INSERT INTO player_photos (player_id, photo_url, label, is_primary)
      SELECT p.id, p.photo_url, 'Основной', TRUE
      FROM players p
      WHERE p.photo_url IS NOT NULL AND p.photo_url <> ''
        AND NOT EXISTS (SELECT 1 FROM player_photos pp WHERE pp.player_id = p.id);
      CREATE TABLE IF NOT EXISTS audio_tracks (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        filename VARCHAR(255) NOT NULL UNIQUE,
        display_name VARCHAR(255) NOT NULL,
        artist VARCHAR(160),
        title VARCHAR(200),
        duration_sec NUMERIC(8,2) DEFAULT 0,
        size_bytes BIGINT DEFAULT 0,
        bitrate_kbps INTEGER DEFAULT 128,
        owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
        uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE audio_tracks
        ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
        ALTER COLUMN artist TYPE VARCHAR(160),
        ALTER COLUMN title TYPE VARCHAR(200),
        ALTER COLUMN duration_sec TYPE NUMERIC(8,2),
        ALTER COLUMN size_bytes TYPE BIGINT;
      CREATE INDEX IF NOT EXISTS idx_audio_tracks_created ON audio_tracks(created_at DESC);
      ALTER TABLE tournaments ADD COLUMN IF NOT EXISTS scene_layouts JSONB NOT NULL DEFAULT '{}'::jsonb;
      CREATE TABLE IF NOT EXISTS series_analytics_snapshots (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        series_key VARCHAR(120) NOT NULL UNIQUE,
        title VARCHAR(200) NOT NULL,
        source_url VARCHAR(500),
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);
    console.log('✅ Database schema verified (010-015 ready)');
  } catch (e) {
    console.warn('⚠️ Schema auto-check warning:', e.message);
  }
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

startServer();

module.exports = { app, io };
