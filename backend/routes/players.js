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

// Единый математический движок глобального рейтинга MLR (v2.2):
// 1) Внутриигровая Z-нормализация по всем 10 участникам партии (устраняет разницу шкал BMF и МСЛ и множителей финала);
// 2) Защита от дублей JOIN и вырожденных ничьих (minSd: 1.10 для МСЛ, 0.45 для BMF; clamp Z в [-2.5, +2.5]);
// 3) Итерация учёта силы соперников за столом (Strength of Schedule, SOS_WEIGHT = 0.35);
// 4) Байесовское сглаживание дистанции (K_PRIOR = 12 игр, центр 1000 MLR, масштаб 220 пт / 1 sigma).
const MLR_K_PRIOR = 12;
const MLR_SCALE = 220;
const MLR_SOS_WEIGHT = 0.35;

async function computeGlobalMlrDataset(dbPool, { scoring = null, seriesId = null } = {}) {
  const { rows: scoreRows } = await dbPool.query(
    `SELECT
       gps.game_id,
       gps.player_id,
       g.tournament_id,
       t.scoring_system,
       gps.total_score::float AS total_score,
       gps.win_score::float AS win_score,
       gps.judge_bonus::float AS judge_bonus,
       (gps.lh_score + gps.ci_score)::float AS lh_ci,
       (gps.total_score / (
         CASE WHEN COALESCE(t.cutoff_after_game, 0) > 0
               AND g.game_number > t.cutoff_after_game
               AND COALESCE(t.final_multiplier, 1) > 0
              THEN t.final_multiplier ELSE 1.0 END
       ))::float AS base_pts
     FROM game_player_scores gps
     INNER JOIN games g ON g.id = gps.game_id
     INNER JOIN tournaments t ON t.id = g.tournament_id
     INNER JOIN game_results gr ON gr.game_id = g.id AND gr.confirmed = TRUE
     WHERE ($1::text IS NULL OR t.scoring_system = $1)
       AND ($2::uuid IS NULL OR t.series_id = $2)`,
    [scoring || null, seriesId || null]
  );

  // Дедупликация на случай исторических артефактов (строго 1 запись на пару game_id + player_id)
  const byGame = new Map();
  for (const r of scoreRows) {
    let gMap = byGame.get(r.game_id);
    if (!gMap) {
      gMap = new Map();
      byGame.set(r.game_id, gMap);
    }
    if (!gMap.has(r.player_id)) gMap.set(r.player_id, r);
  }

  // Шаг 1: расчёт внутриигрового Z-индекса относительно среднего и SD стола
  const gameRecords = []; // { gameId, entries: [{ row, z0 }] }
  const pInitSum = new Map();
  const pGamesCnt = new Map();

  for (const [gameId, gMap] of byGame.entries()) {
    const entries = Array.from(gMap.values());
    if (!entries.length) continue;
    const n = entries.length;
    let sum = 0;
    for (const e of entries) sum += e.base_pts;
    const mean = sum / n;
    let varSum = 0;
    for (const e of entries) {
      const d = e.base_pts - mean;
      varSum += d * d;
    }
    const rawSd = Math.sqrt(varSum / n);
    const minSd = entries[0].scoring_system === 'msl' ? 1.10 : 0.45;
    const sd = Math.max(rawSd, minSd);

    const comp = [];
    for (const e of entries) {
      const rawZ = (e.base_pts - mean) / sd;
      const z0 = Math.max(-2.5, Math.min(2.5, rawZ));
      comp.push({ row: e, z0 });
      pInitSum.set(e.player_id, (pInitSum.get(e.player_id) || 0) + z0);
      pGamesCnt.set(e.player_id, (pGamesCnt.get(e.player_id) || 0) + 1);
    }
    gameRecords.push({ gameId, entries: comp });
  }

  // Шаг 2: первичный байесовский уровень каждого игрока Z^(0)
  const playerZ0 = new Map();
  for (const [pid, zSum] of pInitSum.entries()) {
    const gp = pGamesCnt.get(pid) || 0;
    playerZ0.set(pid, zSum / (gp + MLR_K_PRIOR));
  }

  // Шаг 3: учёт силы стола (Strength of Schedule) и агрегация по игрокам
  const aggByPlayer = new Map();
  const perGameAdjZ = new Map(); // `${gameId}|${playerId}` -> zAdj

  for (const gr of gameRecords) {
    let tableZSum = 0;
    for (const item of gr.entries) {
      tableZSum += (playerZ0.get(item.row.player_id) || 0);
    }
    const tableStrength = tableZSum / gr.entries.length;

    for (const item of gr.entries) {
      const r = item.row;
      const zAdj = item.z0 + MLR_SOS_WEIGHT * tableStrength;
      perGameAdjZ.set(r.game_id + '|' + r.player_id, zAdj);

      let st = aggByPlayer.get(r.player_id);
      if (!st) {
        st = {
          tournaments: new Set(),
          games_played: 0,
          wins: 0,
          total_score: 0,
          judge_bonus_sum: 0,
          lh_ci_sum: 0,
          z_adj_sum: 0
        };
        aggByPlayer.set(r.player_id, st);
      }
      st.tournaments.add(r.tournament_id);
      st.games_played += 1;
      if (r.win_score > 0) st.wins += 1;
      st.total_score += r.total_score;
      st.judge_bonus_sum += r.judge_bonus;
      st.lh_ci_sum += r.lh_ci;
      st.z_adj_sum += zAdj;
    }
  }

  return { aggByPlayer, perGameAdjZ };
}

// GET /api/players/leaderboard - Глобальный кросс-турнирный рейтинг игроков (индекс MLR с учётом числа игр и силы стола)
router.get('/leaderboard', async (req, res) => {
  try {
    const sys = (req.query.scoring === 'bmf' || req.query.scoring === 'msl') ? req.query.scoring : null;
    const seriesId = req.query.series_id ? String(req.query.series_id).trim() : null;
    const minGames = Math.max(1, parseInt(req.query.min_games, 10) || 1);

    const { aggByPlayer } = await computeGlobalMlrDataset(pool, { scoring: sys, seriesId });
    const qualifiedIds = [];
    for (const [pid, st] of aggByPlayer.entries()) {
      if (st.games_played >= minGames) qualifiedIds.push(pid);
    }

    if (qualifiedIds.length === 0) {
      return res.json({ k_prior: MLR_K_PRIOR, leaderboard: [] });
    }

    const pRes = await pool.query(
      'SELECT id, nickname, photo_url FROM players WHERE id = ANY($1::uuid[])',
      [qualifiedIds]
    );

    const list = pRes.rows.map((p) => {
      const st = aggByPlayer.get(p.id);
      const gp = st.games_played;
      const w = st.wins;
      const adjZ = st.z_adj_sum / (gp + MLR_K_PRIOR);
      const meanZ = gp > 0 ? (st.z_adj_sum / gp) : 0;
      const normAvg = 0.55 + 0.25 * meanZ;
      const adjAvg = 0.55 + 0.25 * adjZ;
      const mlr = Math.round(1000 + MLR_SCALE * adjZ);
      return {
        id: p.id,
        nickname: p.nickname,
        photo_url: p.photo_url,
        tournaments_count: st.tournaments.size,
        games_played: gp,
        wins: w,
        winrate: gp > 0 ? Number(((w / gp) * 100).toFixed(1)) : 0,
        mlr,
        calibrated: gp >= 10,
        adj_avg: Number(adjAvg.toFixed(3)),
        norm_avg: Number(normAvg.toFixed(3)),
        avg_score: gp > 0 ? Number((st.total_score / gp).toFixed(2)) : 0,
        total_score: Number(st.total_score.toFixed(2)),
        judge_bonus_sum: Number(st.judge_bonus_sum.toFixed(2)),
        lh_ci_sum: Number(st.lh_ci_sum.toFixed(2))
      };
    });

    list.sort((a, b) => b.mlr - a.mlr || b.adj_avg - a.adj_avg || b.wins - a.wins || a.nickname.localeCompare(b.nickname, 'ru'));
    list.forEach((it, idx) => { it.rank = idx + 1; });

    res.json({ k_prior: MLR_K_PRIOR, leaderboard: list });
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
    const { aggByPlayer, perGameAdjZ } = await computeGlobalMlrDataset(pool);
    const globalPlayerAgg = aggByPlayer.get(playerId) || null;
    let wins = 0, totalScore = 0, normSum = 0, judgeSum = 0, lhCiSum = 0, penSum = 0, firstKills = 0;
    const seenProfileGames = new Set();

    for (const r of rows) {
      if (seenProfileGames.has(r.game_id)) continue;
      seenProfileGames.add(r.game_id);
      trnSet.add(r.tournament_id);
      const tot = Number(r.total_score) || 0;
      const zAdj = perGameAdjZ.get(r.game_id + '|' + playerId) || 0;
      normSum += 0.55 + 0.25 * zAdj;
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

    const gp = seenProfileGames.size;
    const adjZ = globalPlayerAgg ? (globalPlayerAgg.z_adj_sum / (globalPlayerAgg.games_played + MLR_K_PRIOR)) : 0;
    const mlr = gp > 0 ? Math.round(1000 + MLR_SCALE * adjZ) : 1000;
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
    await cleanupUnreferencedLocalUpload(deletedUrl);
    res.json({ deleted: true, next_primary_url: nextPrimaryUrl });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

async function cleanupUnreferencedLocalUpload(rawUrl) {
  try {
    const url = String(rawUrl || '').trim();
    if (!url.startsWith('/uploads/')) return;
    const fileBase = require('path').basename(url);
    if (!fileBase || fileBase.includes('..')) return;
    const canonical = '/uploads/' + fileBase;
    const refRes = await pool.query(
      `SELECT (
         EXISTS (SELECT 1 FROM players WHERE photo_url = $1) OR
         EXISTS (SELECT 1 FROM player_photos WHERE photo_url = $1) OR
         EXISTS (SELECT 1 FROM tournament_players WHERE custom_photo_url = $1) OR
         EXISTS (SELECT 1 FROM uploaded_logos WHERE logo_url = $1)
       ) AS in_use`,
      [canonical]
    );
    if (refRes.rows[0]?.in_use) return;
    const fullPath = require('path').join(__dirname, '../../frontend/uploads', fileBase);
    const fsMod = require('fs');
    if (fsMod.existsSync(fullPath)) fsMod.unlinkSync(fullPath);
  } catch (_) {}
}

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
    const prevPhotosRes = await pool.query('SELECT photo_url FROM player_photos WHERE player_id = $1', [req.params.id]);
    const player = await Player.delete(req.params.id);
    if (!player) {
      return res.status(404).json({ error: 'Игрок не найден' });
    }
    const urlsToClean = new Set([
      player.photo_url,
      ...prevPhotosRes.rows.map(r => r.photo_url)
    ].filter(Boolean));
    for (const u of urlsToClean) {
      await cleanupUnreferencedLocalUpload(u);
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

router.computeGlobalMlrDataset = computeGlobalMlrDataset;
module.exports = router;
