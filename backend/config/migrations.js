const pool = require('./database');

// Версионированные идемпотентные миграции БД MafLegend.
// Каждая миграция выполняется в собственной транзакции и фиксируется в schema_migrations.
// При любой ошибке сервер останавливает старт (fail-fast), не допуская работы на повреждённой схеме.
const MIGRATIONS = [
  {
    version: '010_tournament_scoring_and_overlay',
    name: 'Tournament scoring, cutoff, team mode and overlay JSONB columns',
    sql: `
      CREATE EXTENSION IF NOT EXISTS pgcrypto;
      ALTER TABLE tournaments
        ADD COLUMN IF NOT EXISTS scoring_system VARCHAR(10) NOT NULL DEFAULT 'bmf',
        ADD COLUMN IF NOT EXISTS overlay_theme VARCHAR(24) NOT NULL DEFAULT 'obsidian',
        ADD COLUMN IF NOT EXISTS overlay_settings JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS scene_layouts JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS cutoff_after_game INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS final_multiplier NUMERIC(5,2) NOT NULL DEFAULT 1.00,
        ADD COLUMN IF NOT EXISTS reset_scores_on_cutoff BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS is_team_tournament BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE tournament_players
        ADD COLUMN IF NOT EXISTS is_eliminated_after_cutoff BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS team_name VARCHAR(160),
        ADD COLUMN IF NOT EXISTS custom_photo_url TEXT;
    `
  },
  {
    version: '011_player_aliases',
    name: 'Phonetic and layout aliases table for players',
    sql: `
      CREATE TABLE IF NOT EXISTS player_aliases (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        alias VARCHAR(100) NOT NULL,
        alias_norm VARCHAR(100) NOT NULL UNIQUE,
        source VARCHAR(32) DEFAULT 'import',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_player_aliases_player ON player_aliases(player_id);
    `
  },
  {
    version: '012_account_presets_and_series',
    name: 'Club broadcast presets and tournament series tables',
    sql: `
      CREATE TABLE IF NOT EXISTS account_presets (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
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
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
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
    `
  },
  {
    version: '013_player_photos_library',
    name: 'Player portrait media library (3:3.25) with backfill from players.photo_url',
    sql: `
      CREATE TABLE IF NOT EXISTS player_photos (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
        photo_url TEXT NOT NULL,
        label VARCHAR(100) NOT NULL DEFAULT 'Основной',
        is_primary BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_player_photos_player ON player_photos(player_id);

      INSERT INTO player_photos (id, player_id, photo_url, label, is_primary)
      SELECT gen_random_uuid(), p.id, p.photo_url, 'Основной', TRUE
      FROM players p
      WHERE p.photo_url IS NOT NULL AND p.photo_url <> ''
        AND NOT EXISTS (SELECT 1 FROM player_photos pp WHERE pp.player_id = p.id);
    `
  },
  {
    version: '014_audio_tracks_library',
    name: 'Unified cloud audio library schema',
    sql: `
      CREATE TABLE IF NOT EXISTS audio_tracks (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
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
        ADD COLUMN IF NOT EXISTS bitrate_kbps INTEGER DEFAULT 128,
        ADD COLUMN IF NOT EXISTS owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL;
      ALTER TABLE audio_tracks
        ALTER COLUMN artist TYPE VARCHAR(160),
        ALTER COLUMN title TYPE VARCHAR(200),
        ALTER COLUMN duration_sec TYPE NUMERIC(8,2),
        ALTER COLUMN size_bytes TYPE BIGINT;
      CREATE INDEX IF NOT EXISTS idx_audio_tracks_created ON audio_tracks(created_at DESC);
    `
  },
  {
    version: '015_series_analytics_snapshots',
    name: 'Series studio dossier snapshots storage',
    sql: `
      CREATE TABLE IF NOT EXISTS series_analytics_snapshots (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        series_key VARCHAR(120) NOT NULL UNIQUE,
        title VARCHAR(200) NOT NULL,
        source_url VARCHAR(500),
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `
  },
  {
    version: '016_uploaded_logos_and_hot_indexes',
    name: 'Uploaded logos history table and hot-path indexes for seating, rounds and scores',
    sql: `
      CREATE TABLE IF NOT EXISTS uploaded_logos (
        id SERIAL PRIMARY KEY,
        logo_url TEXT NOT NULL UNIQUE,
        label VARCHAR(200),
        uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_games_tourn_table_num ON games(tournament_id, table_number, game_number);
      CREATE INDEX IF NOT EXISTS idx_game_seating_game ON game_seating(game_id);
      CREATE INDEX IF NOT EXISTS idx_game_seating_player ON game_seating(player_id);
      CREATE INDEX IF NOT EXISTS idx_game_rounds_game_num ON game_rounds(game_id, round_number);
      CREATE INDEX IF NOT EXISTS idx_game_player_scores_game ON game_player_scores(game_id);
      CREATE INDEX IF NOT EXISTS idx_game_player_scores_player ON game_player_scores(player_id);
      CREATE INDEX IF NOT EXISTS idx_tournament_players_tourn_player ON tournament_players(tournament_id, player_id);
    `
  },
  {
    version: '017_payment_ledger_foundation',
    name: 'Unified payment orders and idempotent webhook ledger for subscriptions and donations',
    sql: `
      CREATE TABLE IF NOT EXISTS payment_orders (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tracking_id VARCHAR(96) NOT NULL UNIQUE,
        provider VARCHAR(32) NOT NULL DEFAULT 'sandbox',
        provider_payment_id VARCHAR(128),
        operation_type VARCHAR(32) NOT NULL CHECK (operation_type IN ('subscription', 'subscription_renewal', 'donation')),
        status VARCHAR(24) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'canceled', 'refunded')),
        user_id UUID REFERENCES users(id) ON DELETE SET NULL,
        tournament_id UUID REFERENCES tournaments(id) ON DELETE SET NULL,
        subscription_days INTEGER NOT NULL DEFAULT 0,
        payer_name VARCHAR(120),
        payer_message VARCHAR(500),
        currency VARCHAR(8) NOT NULL DEFAULT 'BYN',
        gross_amount NUMERIC(12,2) NOT NULL CHECK (gross_amount > 0),
        fee_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        net_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        refunded_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        paid_at TIMESTAMPTZ,
        refunded_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_payment_orders_user ON payment_orders(user_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_payment_orders_tourn ON payment_orders(tournament_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_payment_orders_type_status ON payment_orders(operation_type, status);

      CREATE TABLE IF NOT EXISTS payment_webhook_events (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        provider VARCHAR(32) NOT NULL,
        external_event_id VARCHAR(160) NOT NULL,
        tracking_id VARCHAR(96),
        event_type VARCHAR(48) NOT NULL,
        signature_valid BOOLEAN NOT NULL DEFAULT FALSE,
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (provider, external_event_id)
      );
    `
  },
  {
    version: '018_organizations_seasons_awards_and_rbac',
    name: 'Organizations, clubs, federations, series seasons, public visibility, awards overrides & scoped RBAC',
    sql: `
      CREATE TABLE IF NOT EXISTS organizations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        name VARCHAR(160) NOT NULL,
        slug VARCHAR(120) UNIQUE,
        is_personal BOOLEAN NOT NULL DEFAULT FALSE,
        owner_user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        country_code VARCHAR(8),
        city VARCHAR(120),
        logo_url TEXT,
        plan_tier VARCHAR(24) NOT NULL DEFAULT 'solo' CHECK (plan_tier IN ('free', 'solo', 'club', 'federation')),
        subscription_until TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_organizations_owner ON organizations(owner_user_id);

      CREATE TABLE IF NOT EXISTS organization_members (
        organization_id UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
        user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role VARCHAR(24) NOT NULL DEFAULT 'judge' CHECK (role IN ('owner', 'admin', 'judge', 'caster')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (organization_id, user_id)
      );
      CREATE INDEX IF NOT EXISTS idx_org_members_user ON organization_members(user_id);

      CREATE TABLE IF NOT EXISTS federations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code VARCHAR(32) NOT NULL UNIQUE,
        name VARCHAR(160) NOT NULL,
        short_name VARCHAR(40) NOT NULL,
        default_scoring_system VARCHAR(16) NOT NULL DEFAULT 'bmf',
        country_code VARCHAR(8),
        logo_url TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      INSERT INTO federations (code, name, short_name, default_scoring_system) VALUES
        ('bmf',  'Белорусская Федерация Мафии', 'БМФ', 'bmf'),
        ('msl',  'Мафия Синдикат Лига', 'МСЛ', 'msl'),
        ('fiim', 'Федерация Интеллектуальной Игры Мафия', 'ФИИМ', 'bmf'),
        ('fsm',  'Федерация Спортивной Мафии', 'ФСМ', 'bmf')
      ON CONFLICT (code) DO NOTHING;

      CREATE TABLE IF NOT EXISTS clubs (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
        name VARCHAR(160) NOT NULL,
        slug VARCHAR(120) UNIQUE,
        country_code VARCHAR(8),
        city VARCHAR(120),
        logo_url TEXT,
        description TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_clubs_org ON clubs(organization_id);
      CREATE INDEX IF NOT EXISTS idx_clubs_geo ON clubs(country_code, city);

      CREATE TABLE IF NOT EXISTS club_federations (
        club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
        federation_id UUID NOT NULL REFERENCES federations(id) ON DELETE CASCADE,
        status VARCHAR(24) NOT NULL DEFAULT 'member',
        PRIMARY KEY (club_id, federation_id)
      );

      CREATE TABLE IF NOT EXISTS series_seasons (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        series_id UUID NOT NULL REFERENCES tournament_series(id) ON DELETE CASCADE,
        name VARCHAR(140) NOT NULL,
        start_date DATE,
        end_date DATE,
        status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('upcoming', 'active', 'completed')),
        qualify_top_n INTEGER NOT NULL DEFAULT 10,
        sort_order INTEGER NOT NULL DEFAULT 1,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_series_seasons_series ON series_seasons(series_id);

      ALTER TABLE tournament_series
        ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS federation_id UUID REFERENCES federations(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS visibility VARCHAR(16) NOT NULL DEFAULT 'public' CHECK (visibility IN ('private', 'unlisted', 'public'));

      ALTER TABLE tournaments
        ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS season_id UUID REFERENCES series_seasons(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS federation_id UUID REFERENCES federations(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS start_date DATE,
        ADD COLUMN IF NOT EXISTS end_date DATE,
        ADD COLUMN IF NOT EXISTS country_code VARCHAR(8),
        ADD COLUMN IF NOT EXISTS city VARCHAR(120),
        ADD COLUMN IF NOT EXISTS venue_name VARCHAR(200),
        ADD COLUMN IF NOT EXISTS visibility VARCHAR(16) NOT NULL DEFAULT 'public' CHECK (visibility IN ('private', 'unlisted', 'public')),
        ADD COLUMN IF NOT EXISTS awards_overrides JSONB NOT NULL DEFAULT '{}'::jsonb;

      CREATE INDEX IF NOT EXISTS idx_tournaments_org ON tournaments(organization_id);
      CREATE INDEX IF NOT EXISTS idx_tournaments_season ON tournaments(season_id);
      CREATE INDEX IF NOT EXISTS idx_tournaments_visibility_date ON tournaments(visibility, start_date DESC, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_game_seating_game_player ON game_seating(game_id, player_id);

      ALTER TABLE tournament_access
        ADD COLUMN IF NOT EXISTS access_role VARCHAR(20) NOT NULL DEFAULT 'manager' CHECK (access_role IN ('manager', 'judge', 'caster')),
        ADD COLUMN IF NOT EXISTS assigned_tables INTEGER[];

      ALTER TABLE account_presets
        ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id) ON DELETE SET NULL;

      ALTER TABLE players
        ADD COLUMN IF NOT EXISTS home_club_id UUID REFERENCES clubs(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS country_code VARCHAR(8),
        ADD COLUMN IF NOT EXISTS city VARCHAR(120),
        ADD COLUMN IF NOT EXISTS claimed_user_id UUID UNIQUE REFERENCES users(id) ON DELETE SET NULL;

      -- Zero-Data-Loss Backfill 1: Personal Workspace for every existing user
      INSERT INTO organizations (id, name, is_personal, owner_user_id, plan_tier, subscription_until)
      SELECT gen_random_uuid(), 'Организация · ' || u.username, TRUE, u.id,
             CASE WHEN u.role = 'superadmin' THEN 'federation' ELSE 'solo' END,
             u.subscription_until
      FROM users u
      WHERE NOT EXISTS (SELECT 1 FROM organizations o WHERE o.owner_user_id = u.id AND o.is_personal = TRUE);

      INSERT INTO organization_members (organization_id, user_id, role)
      SELECT o.id, o.owner_user_id, 'owner'
      FROM organizations o
      ON CONFLICT (organization_id, user_id) DO NOTHING;

      -- Zero-Data-Loss Backfill 2: Link existing tournaments, series, presets to owner's Personal Organization
      UPDATE tournaments t
      SET organization_id = o.id,
          start_date = COALESCE(t.start_date, (t.created_at AT TIME ZONE 'UTC')::date)
      FROM organizations o
      WHERE t.organization_id IS NULL AND o.owner_user_id = t.owner_id AND o.is_personal = TRUE;

      UPDATE tournament_series ts
      SET organization_id = o.id
      FROM organizations o
      WHERE ts.organization_id IS NULL AND o.owner_user_id = ts.owner_id AND o.is_personal = TRUE;

      UPDATE account_presets ap
      SET organization_id = o.id
      FROM organizations o
      WHERE ap.organization_id IS NULL AND o.owner_user_id = ap.owner_id AND o.is_personal = TRUE;

      -- Zero-Data-Loss Backfill 3: Create default active Season for every existing Series and link its tournaments
      INSERT INTO series_seasons (id, series_id, name, status, qualify_top_n, sort_order)
      SELECT gen_random_uuid(), s.id, 'Основной сезон', CASE WHEN s.status = 'completed' THEN 'completed' ELSE 'active' END, COALESCE(s.qualify_top_n, 10), 1
      FROM tournament_series s
      WHERE NOT EXISTS (SELECT 1 FROM series_seasons ss WHERE ss.series_id = s.id);

      UPDATE tournaments t
      SET season_id = ss.id
      FROM series_seasons ss
      WHERE t.series_id IS NOT NULL AND t.season_id IS NULL AND ss.series_id = t.series_id AND ss.sort_order = 1;
    `
  }
];

async function ensureMigrationsTable(dbClient) {
  await dbClient.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(64) PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

async function getMigrationStatus(targetPool = pool) {
  const client = await targetPool.connect();
  try {
    await ensureMigrationsTable(client);
    const res = await client.query('SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC');
    const appliedMap = new Map(res.rows.map(r => [r.version, r]));
    return MIGRATIONS.map(m => ({
      version: m.version,
      name: m.name,
      applied: appliedMap.has(m.version),
      applied_at: appliedMap.get(m.version)?.applied_at || null
    }));
  } finally {
    client.release();
  }
}

async function runPendingMigrations(targetPool = pool) {
  const client = await targetPool.connect();
  let appliedCount = 0;
  try {
    // Глобальная транзакционная блокировка на время миграций, чтобы 2 воркера не гонялись друг с другом
    await client.query('SELECT pg_advisory_lock(84729104)');
    try {
      await ensureMigrationsTable(client);
      const existingRes = await client.query('SELECT version FROM schema_migrations');
      const appliedSet = new Set(existingRes.rows.map(r => r.version));

      for (const mig of MIGRATIONS) {
        if (appliedSet.has(mig.version)) continue;
        await client.query('BEGIN');
        try {
          await client.query(mig.sql);
          await client.query(
            'INSERT INTO schema_migrations (version, name) VALUES ($1, $2)',
            [mig.version, mig.name]
          );
          await client.query('COMMIT');
          appliedCount++;
          console.log(`✅ Migration applied: ${mig.version} (${mig.name})`);
        } catch (migErr) {
          await client.query('ROLLBACK');
          throw new Error(`Migration ${mig.version} failed and was rolled back: ${migErr.message}`);
        }
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock(84729104)').catch(() => {});
    }
    return { total: MIGRATIONS.length, appliedNow: appliedCount };
  } finally {
    client.release();
  }
}

module.exports = {
  MIGRATIONS,
  getMigrationStatus,
  runPendingMigrations
};
