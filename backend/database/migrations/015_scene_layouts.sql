-- 015_scene_layouts.sql
-- Хранение конфигурации 4 ТВ-сцен турнира (нормализованные координаты 0..1 для 1080p / 2K / 4K + дизайн рамок и Перерыва)
ALTER TABLE tournaments
  ADD COLUMN IF NOT EXISTS scene_layouts JSONB NOT NULL DEFAULT '{}'::jsonb;
