-- 014_audio_tracks.sql
-- Облачная фонотека судей (MP3 128 kbps + чистые метаданные Исполнитель — Название)
CREATE TABLE IF NOT EXISTS audio_tracks (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    filename VARCHAR(255) NOT NULL UNIQUE,
    display_name VARCHAR(255) NOT NULL,
    artist VARCHAR(140),
    title VARCHAR(180),
    duration_sec INTEGER DEFAULT 0,
    size_bytes INTEGER DEFAULT 0,
    bitrate_kbps INTEGER DEFAULT 128,
    owner_id UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_audio_tracks_created ON audio_tracks(created_at DESC);
