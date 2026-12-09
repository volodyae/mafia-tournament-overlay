-- 012_tournament_cutoff_and_finals.sql
-- Поддержка турниров на 12+ игроков с отсевом до Топ-10, коэффициентом финала и опцией обнуления очков

ALTER TABLE tournaments
  ADD COLUMN IF NOT EXISTS cutoff_after_game INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS final_multiplier NUMERIC(5,2) NOT NULL DEFAULT 1.00,
  ADD COLUMN IF NOT EXISTS reset_scores_on_cutoff BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE tournament_players
  ADD COLUMN IF NOT EXISTS is_eliminated_after_cutoff BOOLEAN NOT NULL DEFAULT FALSE;
