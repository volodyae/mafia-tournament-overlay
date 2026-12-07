-- 009_scores_numeric_precision.sql
-- Расширение точности колонок баллов до сотых долей (для Ci по BMF и шага 0.25 в МСЛ/BMFSL)

ALTER TABLE game_player_scores
  ALTER COLUMN ci_score TYPE NUMERIC(5,2),
  ALTER COLUMN lh_score TYPE NUMERIC(5,2),
  ALTER COLUMN win_score TYPE NUMERIC(5,2),
  ALTER COLUMN judge_bonus TYPE NUMERIC(5,2),
  ALTER COLUMN penalty_score TYPE NUMERIC(5,2),
  ALTER COLUMN card_penalty TYPE NUMERIC(5,2),
  ALTER COLUMN total_score TYPE NUMERIC(6,2);