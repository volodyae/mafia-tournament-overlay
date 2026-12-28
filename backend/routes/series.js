const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { requireAuth, requireActiveSubscription } = require('../middleware/auth');

async function loadAccessibleSeries(seriesId, user) {
  const { rows } = await pool.query(
    `SELECT s.*, ap.name AS preset_name
     FROM tournament_series s
     LEFT JOIN account_presets ap ON ap.id = s.preset_id
     WHERE s.id = $1 AND (s.owner_id = $2 OR $3 = 'superadmin')`,
    [seriesId, user.id, user.role]
  );
  return rows[0] || null;
}

// Список всех серий турниров аккаунта со сводной статистикой этапов
router.get('/', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const params = req.user.role === 'superadmin' ? [] : [req.user.id];
    const whereSql = req.user.role === 'superadmin' ? '' : 'WHERE s.owner_id = $1';
    const { rows } = await pool.query(
      `SELECT s.*,
              ap.name AS preset_name,
              COUNT(DISTINCT t.id)::int AS tournaments_count,
              COUNT(DISTINCT g.id) FILTER (WHERE gr.confirmed = TRUE)::int AS confirmed_games_count
       FROM tournament_series s
       LEFT JOIN account_presets ap ON ap.id = s.preset_id
       LEFT JOIN tournaments t ON t.series_id = s.id
       LEFT JOIN games g ON g.tournament_id = t.id
       LEFT JOIN game_results gr ON gr.game_id = g.id
       ${whereSql}
       GROUP BY s.id, ap.name
       ORDER BY s.created_at DESC`,
      params
    );
    res.json(rows);
  } catch (err) {
    console.error('GET /api/series error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Создать новую серию / сезон
router.post('/', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0, 140);
    if (!name) return res.status(400).json({ error: 'Укажите название серии турниров' });
    const scoring = req.body?.scoring_system === 'msl' ? 'msl' : 'bmf';
    const qualifyTopN = Math.max(2, Math.min(60, parseInt(req.body?.qualify_top_n, 10) || 10));
    const countBestStages = Math.max(0, Math.min(50, parseInt(req.body?.count_best_stages, 10) || 0));
    const rawPreset = req.body?.preset_id ? String(req.body.preset_id).trim() : '';
    let validPresetId = null;
    if (rawPreset && rawPreset !== '__none__') {
      const pChk = await pool.query('SELECT id FROM account_presets WHERE id = $1 AND owner_id = $2', [rawPreset, req.user.id]);
      if (pChk.rows.length) validPresetId = pChk.rows[0].id;
    }

    const id = uuidv4();
    const orgLookup = await pool.query('SELECT id FROM organizations WHERE owner_user_id = $1 ORDER BY is_personal DESC, created_at ASC LIMIT 1', [req.user.id]);
    const orgId = orgLookup.rows[0]?.id || null;
    const ins = await pool.query(
      `INSERT INTO tournament_series (id, owner_id, organization_id, name, scoring_system, preset_id, qualify_top_n, count_best_stages)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [id, req.user.id, orgId, name, scoring, validPresetId, qualifyTopN, countBestStages]
    );
    const curYear = new Date().getFullYear();
    const defSeasonName = String(req.body?.season_name || ('Сезон ' + curYear)).trim().slice(0, 140);
    await pool.query(
      `INSERT INTO series_seasons (id, series_id, name, status, qualify_top_n, sort_order)
       VALUES ($1, $2, $3, 'active', $4, 1)`,
      [uuidv4(), id, defSeasonName, qualifyTopN]
    );

    // Если передан массив tournament_ids для мгновенной привязки существующих этапов
    if (Array.isArray(req.body?.tournament_ids) && req.body.tournament_ids.length) {
      await pool.query(
        `UPDATE tournaments SET series_id = $1 WHERE id = ANY($2::uuid[]) AND (owner_id = $3 OR $4 = 'superadmin')`,
        [id, req.body.tournament_ids, req.user.id, req.user.role]
      );
    }

    res.status(201).json(ins.rows[0]);
  } catch (err) {
    console.error('POST /api/series error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Обновить параметры серии и состав её турниров
router.put('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const series = await loadAccessibleSeries(req.params.id, req.user);
    if (!series) return res.status(404).json({ error: 'Серия не найдена' });

    const nextName = req.body?.name !== undefined ? (String(req.body.name).trim().slice(0, 140) || series.name) : series.name;
    const nextScoring = req.body?.scoring_system ? (req.body.scoring_system === 'msl' ? 'msl' : 'bmf') : series.scoring_system;
    const nextQualify = req.body?.qualify_top_n !== undefined ? Math.max(2, Math.min(60, parseInt(req.body.qualify_top_n, 10) || 10)) : series.qualify_top_n;
    const nextBest = req.body?.count_best_stages !== undefined ? Math.max(0, Math.min(50, parseInt(req.body.count_best_stages, 10) || 0)) : series.count_best_stages;
    const nextStatus = req.body?.status === 'completed' ? 'completed' : 'active';

    let nextPreset = series.preset_id;
    if (req.body?.preset_id !== undefined) {
      if (!req.body.preset_id || req.body.preset_id === '__none__') nextPreset = null;
      else {
        const pChk = await pool.query('SELECT id FROM account_presets WHERE id = $1 AND owner_id = $2', [req.body.preset_id, req.user.id]);
        nextPreset = pChk.rows.length ? pChk.rows[0].id : null;
      }
    }

    const upd = await pool.query(
      `UPDATE tournament_series
       SET name = $1, scoring_system = $2, preset_id = $3, qualify_top_n = $4, count_best_stages = $5, status = $6, updated_at = CURRENT_TIMESTAMP
       WHERE id = $7 RETURNING *`,
      [nextName, nextScoring, nextPreset, nextQualify, nextBest, nextStatus, series.id]
    );

    if (Array.isArray(req.body?.tournament_ids)) {
      await pool.query('UPDATE tournaments SET series_id = NULL WHERE series_id = $1', [series.id]);
      if (req.body.tournament_ids.length) {
        await pool.query(
          `UPDATE tournaments SET series_id = $1 WHERE id = ANY($2::uuid[]) AND (owner_id = $3 OR $4 = 'superadmin')`,
          [series.id, req.body.tournament_ids, req.user.id, req.user.role]
        );
      }
    }

    res.json(upd.rows[0]);
  } catch (err) {
    console.error('PUT /api/series/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Удалить серию (сами турниры НЕ удаляются, у них просто очищается series_id)
router.delete('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const series = await loadAccessibleSeries(req.params.id, req.user);
    if (!series) return res.status(404).json({ error: 'Серия не найдена' });
    await pool.query('DELETE FROM tournament_series WHERE id = $1', [series.id]);
    res.json({ deleted: true, id: series.id });
  } catch (err) {
    console.error('DELETE /api/series/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Сводная таблица сезона (кубковый зачёт по всем этапам с поддержкой Best-N этапов и весов)
router.get('/:id/standings', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const series = await loadAccessibleSeries(req.params.id, req.user);
    if (!series) return res.status(404).json({ error: 'Серия не найдена' });

    const stagesRes = await pool.query(
      `SELECT t.id, t.name, t.total_games, t.total_tables, t.scoring_system, t.stage_weight, t.created_at,
              COUNT(DISTINCT g.id) FILTER (WHERE gr.confirmed = TRUE)::int AS confirmed_games
       FROM tournaments t
       LEFT JOIN games g ON g.tournament_id = t.id
       LEFT JOIN game_results gr ON gr.game_id = g.id
       WHERE t.series_id = $1
       GROUP BY t.id
       ORDER BY t.created_at ASC`,
      [series.id]
    );
    const stages = stagesRes.rows;
    if (!stages.length) {
      return res.json({ series, stages: [], standings: [] });
    }

    const stageIds = stages.map(s => s.id);
    const weightMap = new Map(stages.map(s => [s.id, Number(s.stage_weight) || 1]));

    const scoresRes = await pool.query(
      `SELECT
         g.tournament_id,
         p.id AS player_id,
         p.nickname,
         p.photo_url,
         COUNT(DISTINCT g.id)::int AS games_played,
         COALESCE(SUM(gps.total_score), 0)::numeric AS raw_score,
         COALESCE(SUM(gps.total_score - gps.win_score), 0)::numeric AS extra_score,
         COUNT(DISTINCT g.id) FILTER (WHERE gps.win_score > 0)::int AS wins,
         COUNT(DISTINCT g.id) FILTER (WHERE gps.win_score > 0 AND gs.role IN ('don', 'sheriff'))::int AS wins_don_sheriff,
         COUNT(DISTINCT g.id) FILTER (WHERE gr1.mafia_kill_player_id = p.id AND gr1.mafia_miss = FALSE AND gs.team = 'red')::int AS first_night_deaths
       FROM games g
       INNER JOIN game_results gres ON gres.game_id = g.id AND gres.confirmed = TRUE
       INNER JOIN game_player_scores gps ON gps.game_id = g.id
       INNER JOIN players p ON p.id = gps.player_id
       LEFT JOIN game_seating gs ON gs.game_id = g.id AND gs.player_id = p.id
       LEFT JOIN game_rounds gr1 ON gr1.game_id = g.id AND gr1.round_number = 1
       WHERE g.tournament_id = ANY($1::uuid[])
       GROUP BY g.tournament_id, p.id, p.nickname, p.photo_url`,
      [stageIds]
    );

    const byPlayer = new Map();
    for (const r of scoresRes.rows) {
      let rec = byPlayer.get(r.player_id);
      if (!rec) {
        rec = {
          player_id: r.player_id,
          nickname: r.nickname,
          photo_url: r.photo_url,
          stages_played: 0,
          games_played: 0,
          wins: 0,
          wins_don_sheriff: 0,
          first_night_deaths: 0,
          total_extra: 0,
          stage_scores: {}
        };
        byPlayer.set(r.player_id, rec);
      }
      const w = weightMap.get(r.tournament_id) || 1;
      const weighted = Math.round(Number(r.raw_score) * w * 100) / 100;
      rec.stage_scores[r.tournament_id] = {
        raw: Math.round(Number(r.raw_score) * 100) / 100,
        weighted,
        games: Number(r.games_played) || 0
      };
      rec.stages_played += 1;
      rec.games_played += Number(r.games_played) || 0;
      rec.wins += Number(r.wins) || 0;
      rec.wins_don_sheriff += Number(r.wins_don_sheriff) || 0;
      rec.first_night_deaths += Number(r.first_night_deaths) || 0;
      rec.total_extra = Math.round((rec.total_extra + Number(r.extra_score) * w) * 100) / 100;
    }

    const bestLimit = Number(series.count_best_stages) || 0;
    const standings = Array.from(byPlayer.values()).map(p => {
      const vals = Object.entries(p.stage_scores).map(([tid, obj]) => ({ tid, ...obj }));
      vals.sort((a, b) => b.weighted - a.weighted);
      const counted = bestLimit > 0 ? vals.slice(0, bestLimit) : vals;
      const countedSet = new Set(counted.map(c => c.tid));
      const seriesScore = Math.round(counted.reduce((acc, c) => acc + c.weighted, 0) * 100) / 100;
      const winRate = p.games_played > 0 ? Math.round((p.wins / p.games_played) * 1000) / 10 : 0;
      return {
        ...p,
        series_score: seriesScore,
        win_rate: winRate,
        counted_stage_ids: Array.from(countedSet)
      };
    });

    standings.sort((a, b) =>
      (b.series_score - a.series_score) ||
      (b.total_extra - a.total_extra) ||
      (b.wins - a.wins) ||
      (b.wins_don_sheriff - a.wins_don_sheriff) ||
      (b.first_night_deaths - a.first_night_deaths) ||
      a.nickname.localeCompare(b.nickname, 'ru')
    );

    standings.forEach((row, idx) => {
      row.rank = idx + 1;
      row.qualified = idx < (Number(series.qualify_top_n) || 10);
    });

    res.json({ series, stages, standings });
  } catch (err) {
    console.error('GET /api/series/:id/standings error:', err);
    res.status(500).json({ error: err.message });
  }
});

// Сгенерировать турнир Гранд-финала из Топ-N лидеров серии в 1 клик
router.post('/:id/create-grand-final', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const series = await loadAccessibleSeries(req.params.id, req.user);
    if (!series) return res.status(404).json({ error: 'Серия не найдена' });

    const topN = Math.max(10, Math.min(30, parseInt(req.body?.top_n, 10) || Number(series.qualify_top_n) || 10));
    const totalGames = Math.max(1, Math.min(200, parseInt(req.body?.total_games, 10) || (topN > 10 ? 20 : 10)));
    const totalTables = Math.max(1, Math.min(30, parseInt(req.body?.total_tables, 10) || 1));
    const cutoffAfter = topN > 10 ? (parseInt(req.body?.cutoff_after_game, 10) || 12) : 0;
    const finalName = String(req.body?.name || (series.name + ' | Финал')).trim().slice(0, 140);

    // Вычисляем текущих лидеров серии
    const scoresRes = await client.query(
      `SELECT g.tournament_id, t.stage_weight, gps.player_id,
              COALESCE(SUM(gps.total_score), 0)::numeric AS raw_score,
              COALESCE(SUM(gps.total_score - gps.win_score), 0)::numeric AS extra_score,
              COUNT(DISTINCT g.id) FILTER (WHERE gps.win_score > 0)::int AS wins
       FROM tournaments t
       INNER JOIN games g ON g.tournament_id = t.id
       INNER JOIN game_results gr ON gr.game_id = g.id AND gr.confirmed = TRUE
       INNER JOIN game_player_scores gps ON gps.game_id = g.id
       WHERE t.series_id = $1
       GROUP BY g.tournament_id, t.stage_weight, gps.player_id`,
      [series.id]
    );

    const agg = new Map();
    for (const r of scoresRes.rows) {
      const cur = agg.get(r.player_id) || { pid: r.player_id, stages: [], extra: 0, wins: 0 };
      const w = Number(r.stage_weight) || 1;
      cur.stages.push(Number(r.raw_score) * w);
      cur.extra += Number(r.extra_score) * w;
      cur.wins += Number(r.wins) || 0;
      agg.set(r.player_id, cur);
    }

    const bestLimit = Number(series.count_best_stages) || 0;
    const ranked = Array.from(agg.values()).map(item => {
      item.stages.sort((a, b) => b - a);
      const slice = bestLimit > 0 ? item.stages.slice(0, bestLimit) : item.stages;
      return { pid: item.pid, total: slice.reduce((s, v) => s + v, 0), extra: item.extra, wins: item.wins };
    }).sort((a, b) => (b.total - a.total) || (b.extra - a.extra) || (b.wins - a.wins));

    const finalistsIds = ranked.slice(0, topN).map(r => r.pid);
    if (!finalistsIds.length) {
      return res.status(400).json({ error: 'В серии пока нет подтверждённых игр для отбора финалистов' });
    }

    // Подтягиваем пресет серии или дефолтный пресет клуба
    let overlayTheme = 'obsidian';
    let overlaySettings = {};
    let sceneLayouts = {};
    const pRes = series.preset_id
      ? await client.query('SELECT * FROM account_presets WHERE id = $1 LIMIT 1', [series.preset_id])
      : await client.query('SELECT * FROM account_presets WHERE owner_id = $1 AND is_default = TRUE LIMIT 1', [req.user.id]);
    if (pRes.rows.length) {
      overlayTheme = pRes.rows[0].overlay_theme || 'obsidian';
      overlaySettings = pRes.rows[0].overlay_settings || {};
      sceneLayouts = pRes.rows[0].scene_layouts || {};
    }

    await client.query('BEGIN');
    const newTid = uuidv4();
    await client.query(
      `INSERT INTO tournaments (id, name, total_games, total_tables, owner_id, scoring_system, overlay_theme, overlay_settings, scene_layouts, series_id, cutoff_after_game)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11)`,
      [newTid, finalName, totalGames, totalTables, req.user.id, series.scoring_system || 'bmf', overlayTheme, JSON.stringify(overlaySettings), JSON.stringify(sceneLayouts), series.id, cutoffAfter]
    );

    for (let tNum = 1; tNum <= totalTables; tNum++) {
      for (let gNum = 1; gNum <= totalGames; gNum++) {
        await client.query(
          'INSERT INTO games (id, tournament_id, game_number, table_number, series_name) VALUES ($1, $2, $3, $4, NULL)',
          [uuidv4(), newTid, gNum, tNum]
        );
      }
    }

    for (const pid of finalistsIds) {
      await client.query(
        'INSERT INTO tournament_players (id, tournament_id, player_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
        [uuidv4(), newTid, pid]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ tournament_id: newTid, name: finalName, finalists_count: finalistsIds.length });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /api/series/:id/create-grand-final error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// Собрать аналитический слепок для эфирного Досье Студии напрямую из собственной БД MafLegend по всем играм серии
router.post('/:id/sync-analytics', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const series = await loadAccessibleSeries(req.params.id, req.user);
    if (!series) return res.status(404).json({ error: 'Серия не найдена' });

    const gamesRes = await pool.query(
      `SELECT g.id AS game_id, g.game_number, g.tournament_id, t.name AS tournament_name, t.created_at AS game_date,
              gr.winner_team,
              gr1.mafia_kill_player_id, gr1.mafia_miss
       FROM tournaments t
       INNER JOIN games g ON g.tournament_id = t.id
       INNER JOIN game_results gr ON gr.game_id = g.id AND gr.confirmed = TRUE
       LEFT JOIN game_rounds gr1 ON gr1.game_id = g.id AND gr1.round_number = 1
       WHERE t.series_id = $1
       ORDER BY t.created_at ASC, g.game_number ASC`,
      [series.id]
    );
    if (!gamesRes.rows.length) {
      return res.status(400).json({ error: 'В турнирах этой серии ещё нет завершённых подтверждённых игр' });
    }

    const gameIds = gamesRes.rows.map(g => g.game_id);
    const seatRes = await pool.query(
      `SELECT gs.game_id, gs.position, gs.player_id, gs.role, gs.team,
              p.nickname, p.photo_url,
              COALESCE(gps.total_score, 0)::numeric AS total_score,
              COALESCE(gps.win_score, 0)::numeric AS win_score,
              COALESCE(gps.judge_bonus, 0)::numeric AS judge_bonus,
              COALESCE(gps.penalty_score, 0)::numeric AS penalty_score,
              COALESCE(gps.card_penalty, 0)::numeric AS card_penalty,
              COALESCE(gps.lh_score, 0)::numeric AS lh_score,
              COALESCE(gps.ci_score, 0)::numeric AS ci_score
       FROM game_seating gs
       INNER JOIN players p ON p.id = gs.player_id
       LEFT JOIN game_player_scores gps ON gps.game_id = gs.game_id AND gps.player_id = gs.player_id
       WHERE gs.game_id = ANY($1::uuid[])
       ORDER BY gs.position ASC`,
      [gameIds]
    );

    const seatsByGame = new Map();
    for (const s of seatRes.rows) {
      if (!seatsByGame.has(s.game_id)) seatsByGame.set(s.game_id, []);
      seatsByGame.get(s.game_id).push(s);
    }

    const ROLE_MAP = { civilian: 'civilian', sheriff: 'sheriff', mafia: 'mafia', don: 'don' };
    const rawGames = [];
    const tournSet = new Set();
    for (const g of gamesRes.rows) {
      const seats = seatsByGame.get(g.game_id) || [];
      if (seats.length < 10) continue;
      tournSet.add(g.tournament_id);
      rawGames.push({
        game_id: g.game_id,
        club_id: g.tournament_id,
        club_name: g.tournament_name,
        date: g.game_date ? new Date(g.game_date).toISOString().slice(0, 10) : '',
        winner: g.winner_team === 'black' ? 'black' : (g.winner_team === 'red' ? 'red' : 'draw'),
        first_shot_pid: (!g.mafia_miss && g.mafia_kill_player_id) ? g.mafia_kill_player_id : null,
        players: seats.map(s => ({
          ext_key: 'ml_' + s.player_id,
          matched_player_id: s.player_id,
          nickname: s.nickname,
          photo_url: s.photo_url || '',
          slot: Number(s.position) || 1,
          role: ROLE_MAP[s.role] || 'civilian',
          team: (s.role === 'mafia' || s.role === 'don') ? 'black' : 'red',
          won: Number(s.win_score) > 0,
          total_score: Number(s.total_score) || 0,
          dop_score: Number(s.judge_bonus) + Number(s.lh_score) + Number(s.ci_score),
          minus_score: Math.abs(Number(s.penalty_score) + Number(s.card_penalty)),
          lh_score: Number(s.lh_score) || 0,
          first_shot: (!g.mafia_miss && g.mafia_kill_player_id === s.player_id)
        }))
      });
    }

    const seriesKey = 'ml_series_' + series.id;
    const payload = {
      series_key: seriesKey,
      series_title: series.name,
      source_url: 'internal://series/' + series.id,
      tournaments_count: tournSet.size,
      games_count: rawGames.length,
      raw_games: rawGames,
      synced_at: new Date().toISOString()
    };

    await pool.query(
      `INSERT INTO series_analytics_snapshots (id, series_key, series_title, source_url, tournaments_count, games_count, players_count, payload, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, CURRENT_TIMESTAMP)
       ON CONFLICT (series_key) DO UPDATE SET
         series_title = EXCLUDED.series_title,
         tournaments_count = EXCLUDED.tournaments_count,
         games_count = EXCLUDED.games_count,
         players_count = EXCLUDED.players_count,
         payload = EXCLUDED.payload,
         updated_at = CURRENT_TIMESTAMP`,
      [
        uuidv4(),
        seriesKey,
        series.name,
        payload.source_url,
        tournSet.size,
        rawGames.length,
        new Set(rawGames.flatMap(g => g.players.map(p => p.matched_player_id))).size,
        JSON.stringify(payload)
      ]
    );

    res.json({ synced: true, series_key: seriesKey, tournaments_count: tournSet.size, games_count: rawGames.length });
  } catch (err) {
    console.error('POST /api/series/:id/sync-analytics error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
