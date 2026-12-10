-- 013_player_aliases.sql
-- Память альтернативных написаний ников (Infinity <-> Инфинити, Bender <-> Бендер)
CREATE TABLE IF NOT EXISTS player_aliases (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    alias VARCHAR(100) NOT NULL,
    alias_norm VARCHAR(100) NOT NULL UNIQUE,
    source VARCHAR(32) DEFAULT 'import',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_player_aliases_player ON player_aliases(player_id);
