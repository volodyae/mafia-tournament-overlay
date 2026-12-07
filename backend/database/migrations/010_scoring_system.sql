-- 010_scoring_system.sql
-- Выбор системы оценивания турнира: BMF или МСЛ (Мафия с Левшой)

ALTER TABLE tournaments
  ADD COLUMN IF NOT EXISTS scoring_system VARCHAR(10) NOT NULL DEFAULT 'bmf';

ALTER TABLE tournaments
  DROP CONSTRAINT IF EXISTS tournaments_scoring_system_check;

ALTER TABLE tournaments
  ADD CONSTRAINT tournaments_scoring_system_check
  CHECK (scoring_system IN ('bmf', 'msl'));
