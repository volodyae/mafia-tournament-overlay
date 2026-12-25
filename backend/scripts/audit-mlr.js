#!/usr/bin/env node
const pool = require('../config/database');

async function main() {
  try {
    console.log('=== 1. TOURNAMENTS SUMMARY (CONFIRMED GAMES) ===');
    const tRes = await pool.query(`
      SELECT
        t.id,
        t.name,
        t.scoring_system,
        t.total_games,
        t.total_tables,
        t.cutoff_after_game,
        t.final_multiplier,
        COUNT(DISTINCT g.id) FILTER (WHERE gr.confirmed = TRUE)::int AS confirmed_games,
        COUNT(DISTINCT gps.player_id) FILTER (WHERE gr.confirmed = TRUE)::int AS scored_players,
        ROUND(AVG(gps.total_score) FILTER (WHERE gr.confirmed = TRUE)::numeric, 3) AS avg_total_score,
        ROUND(STDDEV_POP(gps.total_score) FILTER (WHERE gr.confirmed = TRUE)::numeric, 3) AS sd_total_score,
        ROUND(AVG(gps.judge_bonus) FILTER (WHERE gr.confirmed = TRUE)::numeric, 3) AS avg_judge_bonus,
        ROUND(AVG(gps.lh_score + gps.ci_score) FILTER (WHERE gr.confirmed = TRUE)::numeric, 3) AS avg_lh_ci
      FROM tournaments t
      LEFT JOIN games g ON g.tournament_id = t.id
      LEFT JOIN game_results gr ON gr.game_id = g.id
      LEFT JOIN game_player_scores gps ON gps.game_id = g.id
      GROUP BY t.id
      HAVING COUNT(DISTINCT g.id) FILTER (WHERE gr.confirmed = TRUE) > 0
      ORDER BY t.created_at DESC
    `);
    console.table(tRes.rows);

    console.log('\n=== 2. PER-SYSTEM GAME_SD & Z-SCORE DISTRIBUTION ===');
    const sysRes = await pool.query(`
      WITH raw_cs AS (
        SELECT
          gps.player_id,
          gps.game_id,
          t.scoring_system,
          (gps.total_score / (CASE WHEN COALESCE(t.cutoff_after_game, 0) > 0 AND g.game_number > t.cutoff_after_game AND COALESCE(t.final_multiplier, 1) > 0 THEN t.final_multiplier ELSE 1.0 END)) AS base_pts
        FROM game_player_scores gps
        INNER JOIN games g ON g.id = gps.game_id
        INNER JOIN tournaments t ON t.id = g.tournament_id
        INNER JOIN game_results gr ON gr.game_id = g.id AND gr.confirmed = TRUE
      ),
      per_game AS (
        SELECT
          game_id,
          scoring_system,
          COUNT(*)::int AS seats_scored,
          AVG(base_pts) AS g_mean,
          STDDEV_POP(base_pts) AS raw_sd,
          MAX(base_pts) - MIN(base_pts) AS pts_spread
        FROM raw_cs
        GROUP BY game_id, scoring_system
      )
      SELECT
        scoring_system,
        COUNT(*)::int AS games_cnt,
        MIN(seats_scored)::int AS min_seats,
        MAX(seats_scored)::int AS max_seats,
        ROUND(AVG(g_mean)::numeric, 3) AS avg_game_mean,
        ROUND(AVG(raw_sd)::numeric, 3) AS avg_raw_sd,
        ROUND(MIN(raw_sd)::numeric, 3) AS min_raw_sd,
        ROUND(MAX(raw_sd)::numeric, 3) AS max_raw_sd,
        ROUND(AVG(pts_spread)::numeric, 3) AS avg_spread
      FROM per_game
      GROUP BY scoring_system
    `);
    console.table(sysRes.rows);

    console.log('\n=== 3. CURRENT LEADERBOARD TOP-25 WITH SYSTEM BREAKDOWN ===');
    const lbRes = await pool.query(`
      WITH raw_cs AS (
        SELECT
          gps.player_id,
          gps.game_id,
          g.tournament_id,
          t.scoring_system,
          gps.total_score,
          gps.win_score,
          (gps.total_score / (CASE WHEN COALESCE(t.cutoff_after_game, 0) > 0 AND g.game_number > t.cutoff_after_game AND COALESCE(t.final_multiplier, 1) > 0 THEN t.final_multiplier ELSE 1.0 END)) AS base_game_pts
        FROM game_player_scores gps
        INNER JOIN games g ON g.id = gps.game_id
        INNER JOIN tournaments t ON t.id = g.tournament_id
        INNER JOIN game_results gres ON gres.game_id = g.id AND gres.confirmed = TRUE
      ),
      game_stats AS (
        SELECT
          rc.*,
          AVG(rc.base_game_pts) OVER (PARTITION BY rc.game_id) AS game_mean,
          GREATEST(COALESCE(STDDEV_POP(rc.base_game_pts) OVER (PARTITION BY rc.game_id), 0), CASE WHEN rc.scoring_system = 'msl' THEN 0.85 ELSE 0.35 END) AS game_sd
        FROM raw_cs rc
      ),
      cs AS (
        SELECT
          gs_row.*,
          (0.55 + 0.25 * ((gs_row.base_game_pts - gs_row.game_mean) / gs_row.game_sd)) AS norm_score
        FROM game_stats gs_row
      )
      SELECT
        p.nickname,
        STRING_AGG(DISTINCT cs.scoring_system, '+') AS sys,
        COUNT(DISTINCT cs.game_id)::int AS gp,
        COUNT(DISTINCT cs.game_id) FILTER (WHERE cs.win_score > 0)::int AS wins,
        ROUND(SUM(cs.total_score)::numeric, 2) AS raw_pts,
        ROUND(AVG(cs.norm_score)::numeric, 3) AS norm_avg,
        ROUND((1000 + (((SUM(cs.norm_score) + 15 * 0.55) / (COUNT(DISTINCT cs.game_id) + 15)) - 0.55) * 1000)::numeric, 0) AS current_mlr
      FROM players p
      INNER JOIN cs ON cs.player_id = p.id
      GROUP BY p.id, p.nickname
      ORDER BY current_mlr DESC, wins DESC
      LIMIT 25
    `);
    console.table(lbRes.rows);

    await pool.end();
  } catch (err) {
    console.error('Audit error:', err);
    try { await pool.end(); } catch (_) {}
    process.exit(1);
  }
}

main();
