const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const Player = require('../models/Player');
const { requireAuth, requireActiveSubscription } = require('../middleware/auth');

// GET /api/players - Получить всех игроков
router.get('/', async (req, res) => {
  try {
    const players = await Player.getAll();
    res.json(players);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/players/leaderboard - Глобальный рейтинг MLR (Байесовский индекс силы 1000+, K=15, нормализация BMF/МСЛ)
router.get('/leaderboard', async (req, res) => {
  try {
    const sys = (req.query.scoring === 'bmf' || req.query.scoring === 'msl') ? req.query.scoring : null;
    const seriesId = req.query.series_id ? String(req.query.series_id).trim() : null;
    const minGames = Math.max(1, parseInt(req.query.min_games, 10) || 1);
    const K_PRIOR = 15;

    const { rows } = await pool.query(
      `WITH raw_cs AS (
         SELECT
           gps.player_id,
           gps.game_id,
           g.tournament_id,
           t.scoring_system,
           gps.total_score,
           gps.win_score,
           gps.judge_bonus,
           gps.lh_score,
           gps.ci_score,
           gres.winner_team,
           gs.role,
           gs.team,
           gr1.mafia_kill_player_id,
           gr1.mafia_miss,
           (gps.total_score
             / (CASE WHEN COALESCE(t.cutoff_after_game, 0) > 0 AND g.game_number > t.cutoff_after_game AND COALESCE(t.final_multiplier, 1) > 0 THEN t.final_multiplier ELSE 1.0 END)
           ) AS base_game_pts
         FROM game_player_scores gps
         INNER JOIN games g ON g.id = gps.game_id
         INNER JOIN tournaments t ON t.id = g.tournament_id
         INNER JOIN game_results gres ON gres.game_id = g.id AND gres.confirmed = TRUE
         LEFT JOIN game_seating gs ON gs.game_id = g.id AND gs.player_id = gps.player_id
         LEFT JOIN game_rounds gr1 ON gr1.game_id = g.id AND gr1.round_number = 1
         WHERE ($1::text IS NULL OR t.scoring_system = $1)
           AND ($2::uuid IS NULL OR t.series_id = $2)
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
       ),
       global_base AS (
         SELECT 0.55::float AS mu
       )
       SELECT
         p.id,
         p.nickname,
         p.photo_url,
         COUNT(DISTINCT cs.tournament_id)::int AS tournaments_count,
         COUNT(DISTINCT cs.game_id)::int AS games_played,
         COUNT(DISTINCT cs.game_id) FILTER (WHERE cs.win_score > 0)::int AS wins,
         ROUND(COALESCE(SUM(cs.total_score), 0)::numeric, 2) AS total_score,
         ROUND((COALESCE(SUM(cs.total_score), 0) / NULLIF(COUNT(DISTINCT cs.game_id), 0))::numeric, 2) AS avg_score,
         ROUND((COALESCE(SUM(cs.norm_score), 0) / NULLIF(COUNT(DISTINCT cs.game_id), 0))::numeric, 3) AS norm_avg,
         ROUND(COALESCE(SUM(cs.judge_bonus), 0)::numeric, 2) AS judge_bonus_sum,
         ROUND(COALESCE(SUM(cs.lh_score + cs.ci_score), 0)::numeric, 2) AS lh_ci_sum,
         MAX(gb.mu)::float AS mu,
         COALESCE(SUM(cs.norm_score), 0)::float AS norm_sum
       FROM players p
       INNER JOIN cs ON cs.player_id = p.id
       CROSS JOIN global_base gb
       GROUP BY p.id, p.nickname, p.photo_url
       HAVING COUNT(DISTINCT cs.game_id) >= $3`,
      [sys, seriesId || null, minGames]
    );

    const list = rows.map((r) => {
      const gp = Number(r.games_played) || 0;
      const w = Number(r.wins) || 0;
      const mu = Number(r.mu) || 0.52;
      const normSum = Number(r.norm_sum) || 0;
      const adjAvg = (normSum + K_PRIOR * mu) / (gp + K_PRIOR);
      const mlr = Math.round(1000 + (adjAvg - mu) * 1000);
      return {
        id: r.id,
        nickname: r.nickname,
        photo_url: r.photo_url,
        tournaments_count: Number(r.tournaments_count) || 0,
        games_played: gp,
        wins: w,
        winrate: gp > 0 ? Number(((w / gp) * 100).toFixed(1)) : 0,
        mlr,
        calibrated: gp >= 10,
        adj_avg: Number(adjAvg.toFixed(3)),
        norm_avg: Number(r.norm_avg) || 0,
        avg_score: Number(r.avg_score) || 0,
        total_score: Number(r.total_score) || 0,
        judge_bonus_sum: Number(r.judge_bonus_sum) || 0,
        lh_ci_sum: Number(r.lh_ci_sum) || 0
      };
    });

    list.sort((a, b) => b.mlr - a.mlr || b.adj_avg - a.adj_avg || b.wins - a.wins || a.nickname.localeCompare(b.nickname, 'ru'));
    list.forEach((it, idx) => { it.rank = idx + 1; });

    res.json({ k_prior: K_PRIOR, leaderboard: list });
  } catch (error) {
    console.error('Error building global leaderboard:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/players/:id/profile - Полная карточка игрока по всем турнирам
router.get('/:id/profile', async (req, res) => {
  try {
    const playerId = req.params.id;
    const pRes = await pool.query('SELECT id, nickname, photo_url, created_at FROM players WHERE id = $1', [playerId]);
    if (!pRes.rows.length) return res.status(404).json({ error: 'Игрок не найден' });
    const player = pRes.rows[0];

    const gamesRes = await pool.query(
      `SELECT
         g.id AS game_id,
         g.game_number,
         COALESCE(g.table_number, 1)::int AS table_number,
         t.id AS tournament_id,
         t.name AS tournament_name,
         t.scoring_system,
         t.cutoff_after_game,
         t.final_multiplier,
         t.created_at AS tournament_date,
         gs.position,
         COALESCE(gs.role, 'civilian') AS role,
         COALESCE(gs.team, 'red') AS team,
         gres.winner_team,
         gps.total_score,
         gps.win_score,
         gps.judge_bonus,
         gps.penalty_score,
         gps.card_penalty,
         gps.lh_score,
         gps.ci_score,
         (gr1.mafia_kill_player_id = $1 AND gr1.mafia_miss = FALSE AND COALESCE(gs.team, 'red') = 'red') AS killed_first_night
       FROM game_player_scores gps
       INNER JOIN games g ON g.id = gps.game_id
       INNER JOIN tournaments t ON t.id = g.tournament_id
       INNER JOIN game_results gres ON gres.game_id = g.id AND gres.confirmed = TRUE
       LEFT JOIN game_seating gs ON gs.game_id = g.id AND gs.player_id = $1
       LEFT JOIN game_rounds gr1 ON gr1.game_id = g.id AND gr1.round_number = 1
       WHERE gps.player_id = $1
       ORDER BY t.created_at DESC, g.game_number DESC`,
      [playerId]
    );

    const rows = gamesRes.rows;
    const roleLabels = { civilian: 'Мирный', sheriff: 'Шериф', mafia: 'Мафия', don: 'Дон' };
    const roles = {
      civilian: { label: 'Мирный', games: 0, wins: 0, pts: 0 },
      sheriff:  { label: 'Шериф',  games: 0, wins: 0, pts: 0 },
      mafia:    { label: 'Мафия',  games: 0, wins: 0, pts: 0 },
      don:      { label: 'Дон',    games: 0, wins: 0, pts: 0 }
    };
    const trnSet = new Set();
    const gameIdsForNorm = rows.map(r => r.game_id);
    const gBenchMap = new Map();
    if (gameIdsForNorm.length > 0) {
      const gbRes = await pool.query(
        `SELECT
           gps.game_id,
           t.scoring_system,
           AVG(gps.total_score / (CASE WHEN COALESCE(t.cutoff_after_game, 0) > 0 AND g.game_number > t.cutoff_after_game AND COALESCE(t.final_multiplier, 1) > 0 THEN t.final_multiplier ELSE 1.0 END))::float AS g_mean,
           COALESCE(STDDEV_POP(gps.total_score / (CASE WHEN COALESCE(t.cutoff_after_game, 0) > 0 AND g.game_number > t.cutoff_after_game AND COALESCE(t.final_multiplier, 1) > 0 THEN t.final_multiplier ELSE 1.0 END)), 0)::float AS g_sd
         FROM game_player_scores gps
         INNER JOIN games g ON g.id = gps.game_id
         INNER JOIN tournaments t ON t.id = g.tournament_id
         WHERE gps.game_id = ANY($1::uuid[])
         GROUP BY gps.game_id, t.scoring_system`,
        [gameIdsForNorm]
      );
      for (const b of gbRes.rows) {
        const minSd = b.scoring_system === 'msl' ? 0.85 : 0.35;
        gBenchMap.set(b.game_id, { mean: Number(b.g_mean) || 0, sd: Math.max(Number(b.g_sd) || 0, minSd) });
      }
    }
    const globalMu = 0.55;
    let wins = 0, totalScore = 0, normSum = 0, judgeSum = 0, lhCiSum = 0, penSum = 0, firstKills = 0;

    for (const r of rows) {
      trnSet.add(r.tournament_id);
      const tot = Number(r.total_score) || 0;
      const cut = parseInt(r.cutoff_after_game, 10) || 0;
      const fMult = (cut > 0 && r.game_number > cut && Number(r.final_multiplier) > 0) ? Number(r.final_multiplier) : 1.0;
      const basePts = tot / fMult;
      const bench = gBenchMap.get(r.game_id) || { mean: r.scoring_system === 'msl' ? 1.35 : 0.55, sd: r.scoring_system === 'msl' ? 0.85 : 0.35 };
      normSum += 0.55 + 0.25 * ((basePts - bench.mean) / bench.sd);
      const won = (Number(r.win_score) || 0) > 0;
      if (won) wins++;
      totalScore += tot;
      judgeSum += Number(r.judge_bonus) || 0;
      lhCiSum += (Number(r.lh_score) || 0) + (Number(r.ci_score) || 0);
      penSum += (Number(r.penalty_score) || 0) + (Number(r.card_penalty) || 0);
      if (r.killed_first_night) firstKills++;
      const rk = roles[r.role] ? r.role : 'civilian';
      roles[rk].games++;
      if (won) roles[rk].wins++;
      roles[rk].pts += tot;
    }

    Object.values(roles).forEach(rb => {
      rb.wr = rb.games > 0 ? Number(((rb.wins / rb.games) * 100).toFixed(1)) : 0;
      rb.avg = rb.games > 0 ? Number((rb.pts / rb.games).toFixed(2)) : 0;
      rb.pts = Number(rb.pts.toFixed(2));
    });

    // Лучшие напарники по одной команде
    const pairsRes = await pool.query(
      `SELECT
         p2.id, p2.nickname, p2.photo_url,
         COUNT(*)::int AS games,
         COUNT(*) FILTER (WHERE gps1.win_score > 0)::int AS wins
       FROM game_seating gs1
       INNER JOIN game_results gr ON gr.game_id = gs1.game_id AND gr.confirmed = TRUE
       INNER JOIN game_player_scores gps1 ON gps1.game_id = gs1.game_id AND gps1.player_id = gs1.player_id
       INNER JOIN game_seating gs2 ON gs2.game_id = gs1.game_id AND gs2.team = gs1.team AND gs2.player_id != gs1.player_id
       INNER JOIN players p2 ON p2.id = gs2.player_id
       WHERE gs1.player_id = $1
       GROUP BY p2.id, p2.nickname, p2.photo_url
       HAVING COUNT(*) >= 2
       ORDER BY (COUNT(*) FILTER (WHERE gps1.win_score > 0)::float / COUNT(*)) DESC, COUNT(*) DESC
       LIMIT 5`,
      [playerId]
    );

    const gp = rows.length;
    const adjAvg = (normSum + 15 * globalMu) / (gp + 15);
    const mlr = gp > 0 ? Math.round(1000 + (adjAvg - globalMu) * 1000) : 1000;
    res.json({
      player,
      summary: {
        mlr,
        calibrated: gp >= 10,
        norm_avg: gp > 0 ? Number((normSum / gp).toFixed(2)) : 0,
        tournaments_count: trnSet.size,
        games_played: gp,
        wins,
        losses: Math.max(0, gp - wins),
        winrate: gp > 0 ? Number(((wins / gp) * 100).toFixed(1)) : 0,
        total_score: Number(totalScore.toFixed(2)),
        avg_score: gp > 0 ? Number((totalScore / gp).toFixed(2)) : 0,
        judge_bonus: Number(judgeSum.toFixed(2)),
        lh_ci: Number(lhCiSum.toFixed(2)),
        penalties: Number(penSum.toFixed(2)),
        first_night_deaths: firstKills
      },
      roles,
      best_partners: pairsRes.rows.map(pr => ({
        ...pr,
        wr: pr.games > 0 ? Number(((pr.wins / pr.games) * 100).toFixed(1)) : 0
      })),
      recent_games: rows.slice(0, 30).map(r => ({
        game_id: r.game_id,
        game_number: r.game_number,
        table_number: r.table_number,
        tournament_id: r.tournament_id,
        tournament_name: r.tournament_name,
        scoring_system: r.scoring_system,
        date: r.tournament_date,
        position: r.position,
        role: r.role,
        role_label: roleLabels[r.role] || 'Мирный',
        won: (Number(r.win_score) || 0) > 0,
        winner_team: r.winner_team,
        total_score: Number(r.total_score) || 0,
        judge_bonus: Number(r.judge_bonus) || 0
      }))
    });
  } catch (error) {
    console.error('Error building player profile:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/players/search?q=nickname - Поиск
router.get('/search', async (req, res) => {
  try {
    const { q } = req.query;
    const players = await Player.search(q || '');
    res.json(players);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/players/:id/photos - Получить все портреты игрока из медиатеки
router.get('/:id/photos', async (req, res) => {
  try {
    const pRes = await pool.query('SELECT id, nickname, photo_url FROM players WHERE id = $1', [req.params.id]);
    if (!pRes.rows.length) return res.status(404).json({ error: 'Игрок не найден' });
    const player = pRes.rows[0];

    let { rows } = await pool.query(
      'SELECT * FROM player_photos WHERE player_id = $1 ORDER BY is_primary DESC, created_at DESC',
      [req.params.id]
    );

    // Если у игрока было старое photo_url, но таблица ещё пуста — синхронизируем на лету
    if (!rows.length && player.photo_url) {
      const ins = await pool.query(
        'INSERT INTO player_photos (id, player_id, photo_url, label, is_primary) VALUES ($1, $2, $3, $4, TRUE) RETURNING *',
        [uuidv4(), player.id, player.photo_url, 'Основной']
      );
      rows = ins.rows;
    }
    res.json({ player, photos: rows });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/players/:id/photos - Добавить новый портрет в медиатеку игрока
router.post('/:id/photos', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const photoUrl = String(req.body?.photo_url || '').trim();
    if (!photoUrl) return res.status(400).json({ error: 'Укажите photo_url портрета' });
    const label = String(req.body?.label || 'Образ').trim().slice(0, 100) || 'Образ';
    const makePrimary = req.body?.is_primary !== false;

    const pChk = await client.query('SELECT id, photo_url FROM players WHERE id = $1', [req.params.id]);
    if (!pChk.rows.length) return res.status(404).json({ error: 'Игрок не найден' });

    await client.query('BEGIN');
    const cntRes = await client.query('SELECT COUNT(*)::int AS cnt FROM player_photos WHERE player_id = $1', [req.params.id]);
    const shouldBePrimary = makePrimary || cntRes.rows[0].cnt === 0 || !pChk.rows[0].photo_url;

    if (shouldBePrimary) {
      await client.query('UPDATE player_photos SET is_primary = FALSE WHERE player_id = $1', [req.params.id]);
      await client.query('UPDATE players SET photo_url = $1 WHERE id = $2', [photoUrl, req.params.id]);
    }

    const ins = await client.query(
      `INSERT INTO player_photos (id, player_id, photo_url, label, is_primary)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [uuidv4(), req.params.id, photoUrl, label, shouldBePrimary]
    );
    await client.query('COMMIT');
    res.status(201).json(ins.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// PUT /api/players/:id/photos/:photoId/primary - Сделать выбранный портрет основным
router.put('/:id/photos/:photoId/primary', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const phRes = await client.query('SELECT * FROM player_photos WHERE id = $1 AND player_id = $2', [req.params.photoId, req.params.id]);
    if (!phRes.rows.length) return res.status(404).json({ error: 'Портрет не найден' });
    const targetUrl = phRes.rows[0].photo_url;

    await client.query('BEGIN');
    await client.query('UPDATE player_photos SET is_primary = FALSE WHERE player_id = $1', [req.params.id]);
    await client.query('UPDATE player_photos SET is_primary = TRUE WHERE id = $1', [req.params.photoId]);
    await client.query('UPDATE players SET photo_url = $1 WHERE id = $2', [targetUrl, req.params.id]);
    await client.query('COMMIT');

    res.json({ success: true, photo_url: targetUrl });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// PUT /api/players/:id/photos/:photoId - Переименовать подпись портрета
router.put('/:id/photos/:photoId', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const label = String(req.body?.label || '').trim().slice(0, 100);
    if (!label) return res.status(400).json({ error: 'Укажите название образа' });
    const upd = await pool.query(
      'UPDATE player_photos SET label = $1 WHERE id = $2 AND player_id = $3 RETURNING *',
      [label, req.params.photoId, req.params.id]
    );
    if (!upd.rows.length) return res.status(404).json({ error: 'Портрет не найден' });
    res.json(upd.rows[0]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/players/:id/photos/:photoId - Удалить портрет из медиатеки
router.delete('/:id/photos/:photoId', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const phRes = await client.query('SELECT * FROM player_photos WHERE id = $1 AND player_id = $2', [req.params.photoId, req.params.id]);
    if (!phRes.rows.length) return res.status(404).json({ error: 'Портрет не найден' });
    const wasPrimary = phRes.rows[0].is_primary;
    const deletedUrl = phRes.rows[0].photo_url;

    await client.query('BEGIN');
    await client.query('DELETE FROM player_photos WHERE id = $1', [req.params.photoId]);
    // Очищаем турнирные переопределения, если они ссылались на удалённый портрет
    await client.query('UPDATE tournament_players SET custom_photo_url = NULL WHERE player_id = $1 AND custom_photo_url = $2', [req.params.id, deletedUrl]);

    let nextPrimaryUrl = null;
    if (wasPrimary) {
      const rem = await client.query('SELECT * FROM player_photos WHERE player_id = $1 ORDER BY created_at DESC LIMIT 1', [req.params.id]);
      if (rem.rows.length) {
        nextPrimaryUrl = rem.rows[0].photo_url;
        await client.query('UPDATE player_photos SET is_primary = TRUE WHERE id = $1', [rem.rows[0].id]);
      }
      await client.query('UPDATE players SET photo_url = $1 WHERE id = $2', [nextPrimaryUrl, req.params.id]);
    }
    await client.query('COMMIT');
    res.json({ deleted: true, next_primary_url: nextPrimaryUrl });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// GET /api/players/:id - Получить игрока по ID
router.get('/:id', async (req, res) => {
  try {
    const player = await Player.getById(req.params.id);
    if (!player) {
      return res.status(404).json({ error: 'Player not found' });
    }
    res.json(player);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/players - Создать игрока
router.post('/', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const player = await Player.create(req.body);
    res.status(201).json(player);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/players/:id - Обновить игрока
router.put('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const player = await Player.update(req.params.id, req.body);
    if (!player) {
      return res.status(404).json({ error: 'Player not found' });
    }
    res.json(player);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/players/:id - Удалить игрока
router.delete('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const player = await Player.delete(req.params.id);
    if (!player) {
      return res.status(404).json({ error: 'Игрок не найден' });
    }
    res.json({ message: 'Player deleted', player });
  } catch (error) {
    if (error && error.code === '23503') {
      return res.status(400).json({
        error: 'Нельзя удалить игрока из базы: он уже участвует в рассадке или результатах игр'
      });
    }
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
