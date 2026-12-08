-- Миграция 011: Темы и кастомные настройки оверлея для турниров
ALTER TABLE tournaments
  ADD COLUMN IF NOT EXISTS overlay_theme VARCHAR(24) NOT NULL DEFAULT 'obsidian';

ALTER TABLE tournaments
  ADD COLUMN IF NOT EXISTS overlay_settings JSONB NOT NULL DEFAULT '{}'::jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tournaments_overlay_theme_check'
  ) THEN
    ALTER TABLE tournaments
      ADD CONSTRAINT tournaments_overlay_theme_check
      CHECK (overlay_theme IN ('obsidian', 'glass', 'cyber', 'clean'));
  END IF;
END $$;
