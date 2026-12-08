const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const { v4: uuidv4 } = require('uuid');
const {
  requireAuth,
  requireActiveSubscription,
  requireTournamentOwner,
  requireSuperadmin
} = require('../middleware/auth');

// Получить список турниров (только свои, суперадмин видит все)
router.get('/', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    let result;
    if (req.user.role === 'superadmin') {
      result = await pool.query(
        `SELECT t.*, u.username AS owner_username
         FROM tournaments t
         LEFT JOIN users u ON t.owner_id = u.id
         ORDER BY t.created_at DESC`
      );
    } else {
      result = await pool.query(
        `SELECT DISTINCT t.*
         FROM tournaments t
         LEFT JOIN tournament_access ta ON ta.tournament_id = t.id AND ta.user_id = $1
         WHERE t.owner_id = $1 OR ta.user_id = $1
         ORDER BY t.created_at DESC`,
        [req.user.id]
      );
    }
    res.json(result.rows);
  } catch (error) {
    console.error('Error getting tournaments:', error);
    res.status(500).json({ error: error.message });
  }
});

// Получить один турнир (с флагом наличия выставленных результатов)
router.get('/:id', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.*,
              EXISTS (
                SELECT 1
                FROM games g
                INNER JOIN game_results gr ON gr.game_id = g.id
                WHERE g.tournament_id = t.id
              ) AS has_results
       FROM tournaments t
       WHERE t.id = $1`,
      [req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Tournament not found' });
    }
    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error getting tournament:', error);
    res.status(500).json({ error: error.message });
  }
});

// Создать турнир
router.post('/', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const { name, total_games, total_tables, scoring_system } = req.body;
    const system = scoring_system === 'msl' ? 'msl' : 'bmf';
    if (!name || !total_games) {
      return res.status(400).json({ error: 'name and total_games are required' });
    }

    await client.query('BEGIN');
    const tournamentId = uuidv4();
    const tablesCount = total_tables || 1;

    const tournamentResult = await client.query(
      `INSERT INTO tournaments (id, name, total_games, total_tables, owner_id, scoring_system)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [tournamentId, name, total_games, tablesCount, req.user.id, system]
    );

    const gamesValues = [];
    const gamesParams = [];
    let paramIndex = 1;

    for (let gameNumber = 1; gameNumber <= total_games; gameNumber++) {
      gamesValues.push(`($${paramIndex}, $${paramIndex + 1}, $${paramIndex + 2}, 1, NULL)`);
      gamesParams.push(uuidv4(), tournamentId, gameNumber);
      paramIndex += 3;
    }

    if (gamesValues.length > 0) {
      await client.query(
        `INSERT INTO games (id, tournament_id, game_number, table_number, series_name)
         VALUES ${gamesValues.join(',')}`,
        gamesParams
      );
    }

    await client.query('COMMIT');
    res.status(201).json(tournamentResult.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error creating tournament with games:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Обновить турнир и/или настройки кастомизации оверлея
router.put('/:id', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const curRes = await client.query(
      `SELECT t.*,
              EXISTS (
                SELECT 1
                FROM games g
                INNER JOIN game_results gr ON gr.game_id = g.id
                WHERE g.tournament_id = t.id
              ) AS has_results
       FROM tournaments t
       WHERE t.id = $1
       FOR UPDATE`,
      [req.params.id]
    );
    if (curRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Турнир не найден' });
    }
    const current = curRes.rows[0];

    const {
      name,
      total_games,
      total_tables,
      status,
      scoring_system,
      overlay_theme,
      overlay_settings
    } = req.body;

    let nextScoring = null;
    if (scoring_system === 'bmf' || scoring_system === 'msl') {
      if (scoring_system !== current.scoring_system && current.has_results) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'Нельзя изменить систему оценки после выставления результатов хотя бы в одной игре'
        });
      }
      nextScoring = scoring_system;
    }

    let nextTotalGames = null;
    if (total_games !== undefined && total_games !== null) {
      const parsedGames = parseInt(total_games, 10);
      if (!Number.isFinite(parsedGames) || parsedGames < 1 || parsedGames > 200) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Количество игр должно быть от 1 до 200' });
      }
      nextTotalGames = parsedGames;

      const existingGamesRes = await client.query(
        `SELECT g.id, g.game_number,
                COUNT(DISTINCT gs.id)::int AS seating_cnt,
                COUNT(DISTINCT gr.game_id)::int AS result_cnt,
                COUNT(DISTINCT rnd.id)::int AS rounds_cnt
         FROM games g
         LEFT JOIN game_seating gs ON gs.game_id = g.id
         LEFT JOIN game_results gr ON gr.game_id = g.id
         LEFT JOIN game_rounds rnd ON rnd.game_id = g.id
         WHERE g.tournament_id = $1
         GROUP BY g.id, g.game_number
         ORDER BY g.game_number ASC`,
        [req.params.id]
      );
      const maxExisting = existingGamesRes.rows.reduce((m, r) => Math.max(m, r.game_number), 0);

      if (parsedGames > maxExisting) {
        for (let gn = maxExisting + 1; gn <= parsedGames; gn++) {
          await client.query(
            `INSERT INTO games (id, tournament_id, game_number, table_number, series_name)
             VALUES ($1, $2, $3, 1, NULL)`,
            [uuidv4(), req.params.id, gn]
          );
        }
      } else if (parsedGames < maxExisting) {
        const tail = existingGamesRes.rows.filter(r => r.game_number > parsedGames);
        const nonEmpty = tail.find(r => r.seating_cnt > 0 || r.result_cnt > 0 || r.rounds_cnt > 0);
        if (nonEmpty) {
          await client.query('ROLLBACK');
          return res.status(400).json({
            error: `Нельзя уменьшить до ${parsedGames}: в игре №${nonEmpty.game_number} уже есть рассадка или результаты`
          });
        }
        await client.query(
          `DELETE FROM games WHERE tournament_id = $1 AND game_number > $2`,
          [req.params.id, parsedGames]
        );
      }
    }

    let nextTotalTables = null;
    if (total_tables !== undefined && total_tables !== null) {
      const pt = parseInt(total_tables, 10);
      if (Number.isFinite(pt) && pt >= 1 && pt <= 50) nextTotalTables = pt;
    }

    const nextName = (typeof name === 'string' && name.trim()) ? name.trim() : null;
    const allowedThemes = ['obsidian', 'glass', 'cyber', 'clean'];
    const validTheme = allowedThemes.includes(overlay_theme) ? overlay_theme : null;

    let cleanSettings = null;
    if (overlay_settings && typeof overlay_settings === 'object' && !Array.isArray(overlay_settings)) {
      const hexRe = /^#[0-9A-Fa-f]{6}$/;
      const pick = (val, list, def) => list.includes(val) ? val : def;
      cleanSettings = {};

      if (typeof overlay_settings.red_color === 'string' && hexRe.test(overlay_settings.red_color.trim())) {
        cleanSettings.red_color = overlay_settings.red_color.trim();
      }
      if (typeof overlay_settings.sheriff_color === 'string' && hexRe.test(overlay_settings.sheriff_color.trim())) {
        cleanSettings.sheriff_color = overlay_settings.sheriff_color.trim();
      }
      cleanSettings.don_variant = pick(overlay_settings.don_variant, ['same', 'platinum', 'onyx'], 'same');
      cleanSettings.role_display = pick(overlay_settings.role_display, ['letters', 'icons'], 'letters');
      cleanSettings.font_family = pick(overlay_settings.font_family, ['oswald', 'bebas', 'fira', 'alumni', 'tektur'], 'oswald');
      cleanSettings.icon_pack = pick(overlay_settings.icon_pack, ['classic', 'sharp', 'solid'], 'classic');
      cleanSettings.card_style = pick(overlay_settings.card_style, ['classic', 'angled', 'pill'], 'classic');
      cleanSettings.portrait_frame = Boolean(overlay_settings.portrait_frame);
      cleanSettings.portrait_bg_opacity = Math.max(0, Math.min(85, Math.round(Number(overlay_settings.portrait_bg_opacity) || 0)));
      cleanSettings.rounds_grid_style = pick(overlay_settings.rounds_grid_style, ['clean', 'lines', 'cells'], 'clean');
      cleanSettings.header_style = pick(overlay_settings.header_style, ['clean', 'accent_bar', 'capsule'], 'clean');
      cleanSettings.results_backdrop = pick(overlay_settings.results_backdrop, ['glass_arena', 'blackout'], 'glass_arena');
      cleanSettings.results_watermark = overlay_settings.results_watermark !== false;
      cleanSettings.hide_vignette = Boolean(overlay_settings.hide_vignette);

      if (typeof overlay_settings.logo_url === 'string') {
        cleanSettings.logo_url = overlay_settings.logo_url.trim().slice(0, 500);
      }
    }

    const updRes = await client.query(
      `UPDATE tournaments
       SET name = COALESCE($1, name),
           total_games = COALESCE($2, total_games),
           total_tables = COALESCE($3, total_tables),
           status = COALESCE($4, status),
           scoring_system = COALESCE($5, scoring_system),
           overlay_theme = COALESCE($6, overlay_theme),
           overlay_settings = COALESCE($7::jsonb, overlay_settings)
       WHERE id = $8
       RETURNING *`,
      [
        nextName,
        nextTotalGames,
        nextTotalTables,
        status ?? null,
        nextScoring,
        validTheme,
        cleanSettings ? JSON.stringify(cleanSettings) : null,
        req.params.id
      ]
    );

    await client.query('COMMIT');
    const updatedRow = { ...updRes.rows[0], has_results: current.has_results };

    if (validTheme || cleanSettings || nextName || nextTotalGames) {
      const io = req.app.get('io');
      if (io) {
        io.emit('overlay_theme_updated', {
          tournamentId: req.params.id,
          tournament_name: updatedRow.name,
          tournament_total_games: updatedRow.total_games,
          overlay_theme: updatedRow.overlay_theme,
          overlay_settings: updatedRow.overlay_settings
        });
      }
    }

    res.json(updatedRow);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error updating tournament:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Удалить турнир
router.delete('/:id', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const result = await pool.query(
      `DELETE FROM tournaments WHERE id = $1 RETURNING *`,
      [req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Tournament not found' });
    }
    res.json({ message: 'Tournament deleted', tournament: result.rows[0] });
  } catch (error) {
    console.error('Error deleting tournament:', error);
    res.status(500).json({ error: error.message });
  }
});

// Игроки турнира
router.get('/:id/players', requireAuth, requireTournamentOwner, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT tp.id AS tournament_player_id, p.*
       FROM tournament_players tp
       INNER JOIN players p ON tp.player_id = p.id
       WHERE tp.tournament_id = $1
       ORDER BY p.nickname ASC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error getting tournament players:', error);
    res.status(500).json({ error: error.message });
  }
});

// Добавить игроков в турнир
router.post('/:id/players', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const { player_ids } = req.body;

    if (!Array.isArray(player_ids) || player_ids.length === 0) {
      return res.status(400).json({ error: 'player_ids must be a non-empty array' });
    }

    const values = [];
    const params = [];
    let idx = 1;

    for (const playerId of player_ids) {
      values.push(`($${idx}, $${idx + 1}, $${idx + 2})`);
      params.push(uuidv4(), tournamentId, playerId);
      idx += 3;
    }

    await pool.query(
      `INSERT INTO tournament_players (id, tournament_id, player_id)
       VALUES ${values.join(',')}
       ON CONFLICT (tournament_id, player_id) DO NOTHING`,
      params
    );

    const updated = await pool.query(
      `SELECT tp.id AS tournament_player_id, p.*
       FROM tournament_players tp
       INNER JOIN players p ON tp.player_id = p.id
       WHERE tp.tournament_id = $1
       ORDER BY p.nickname ASC`,
      [tournamentId]
    );

    res.json({ players: updated.rows });
  } catch (error) {
    console.error('Error adding players to tournament:', error);
    res.status(500).json({ error: error.message });
  }
});

// Удалить игрока из турнира
router.delete('/:id/players/:playerId', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const playerId = req.params.playerId;

    await pool.query(
      `DELETE FROM tournament_players WHERE tournament_id = $1 AND player_id = $2`,
      [tournamentId, playerId]
    );

    const updated = await pool.query(
      `SELECT tp.id AS tournament_player_id, p.*
       FROM tournament_players tp
       INNER JOIN players p ON tp.player_id = p.id
       WHERE tp.tournament_id = $1
       ORDER BY p.nickname ASC`,
      [tournamentId]
    );

    res.json({ players: updated.rows });
  } catch (error) {
    console.error('Error removing player from tournament:', error);
    res.status(500).json({ error: error.message });
  }
});

// Игры турнира
router.get('/:id/games', requireAuth, requireTournamentOwner, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT g.*, COUNT(gs.id) AS seating_count
       FROM games g
       LEFT JOIN game_seating gs ON gs.game_id = g.id
       WHERE g.tournament_id = $1
       GROUP BY g.id
       ORDER BY g.game_number ASC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error getting tournament games:', error);
    res.status(500).json({ error: error.message });
  }
});

// Промежуточный и финальный итог турнира (включает всех участников группы, даже отдыхавших в первых играх)
router.get('/:id/standings', async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const result = await pool.query(
      `WITH participant_ids AS (
         SELECT tp.player_id FROM tournament_players tp WHERE tp.tournament_id = $1
         UNION
         SELECT DISTINCT gps2.player_id
         FROM game_player_scores gps2
         INNER JOIN games g2 ON g2.id = gps2.game_id
         INNER JOIN game_results gres2 ON gres2.game_id = g2.id AND gres2.confirmed = TRUE
         WHERE g2.tournament_id = $1
       ),
       confirmed_scores AS (
         SELECT
           gps.player_id,
           gps.game_id,
           gps.total_score,
           gps.win_score,
           gres.winner_team,
           gs.role,
           gs.team,
           gr1.mafia_kill_player_id,
           gr1.mafia_miss
         FROM game_player_scores gps
         INNER JOIN games g ON g.id = gps.game_id
         INNER JOIN game_results gres ON gres.game_id = g.id AND gres.confirmed = TRUE
         LEFT JOIN game_seating gs ON gs.game_id = gps.game_id AND gs.player_id = gps.player_id
         LEFT JOIN game_rounds gr1 ON gr1.game_id = gps.game_id AND gr1.round_number = 1
         WHERE g.tournament_id = $1
       )
       SELECT
         p.id AS player_id,
         p.nickname,
         p.photo_url,
         COUNT(DISTINCT cs.game_id)::int AS games_played,
         COALESCE(SUM(cs.total_score), 0) AS total_score,
         COALESCE(SUM(cs.total_score - cs.win_score), 0) AS total_extra,
         COUNT(DISTINCT cs.game_id) FILTER (WHERE cs.win_score > 0)::int AS wins,
         COUNT(DISTINCT cs.game_id) FILTER (WHERE cs.win_score > 0 AND cs.role IN ('don', 'sheriff'))::int AS wins_as_don_sheriff,
         COUNT(DISTINCT cs.game_id) FILTER (
           WHERE cs.mafia_kill_player_id = p.id
             AND cs.mafia_miss = FALSE
             AND cs.team = 'red'
         )::int AS first_night_deaths,
         COUNT(DISTINCT cs.game_id) FILTER (WHERE cs.win_score = 0 AND cs.winner_team != 'draw' AND cs.role IN ('don', 'sheriff'))::int AS losses_as_don_sheriff
       FROM participant_ids pids
       INNER JOIN players p ON p.id = pids.player_id
       LEFT JOIN confirmed_scores cs ON cs.player_id = p.id
       GROUP BY p.id, p.nickname, p.photo_url
       ORDER BY total_score DESC,
                total_extra DESC,
                wins DESC,
                wins_as_don_sheriff DESC,
                first_night_deaths DESC,
                losses_as_don_sheriff ASC,
                p.nickname ASC`,
      [tournamentId]
    );
    res.json({ standings: result.rows });
  } catch (error) {
    console.error('Error getting tournament standings:', error);
    res.status(500).json({ error: error.message });
  }
});

// Список пользователей с отметкой доступа к турниру (только суперадмин)
router.get('/:id/access', requireAuth, requireSuperadmin, async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const result = await pool.query(
      `SELECT u.id, u.username, u.role,
              (ta.user_id IS NOT NULL) AS has_access
       FROM users u
       LEFT JOIN tournament_access ta
              ON ta.user_id = u.id AND ta.tournament_id = $1
       WHERE u.role <> 'superadmin'
       ORDER BY u.username ASC`,
      [tournamentId]
    );
    res.json({ users: result.rows });
  } catch (error) {
    console.error('Error getting tournament access list:', error);
    res.status(500).json({ error: error.message });
  }
});

// Выдать доступ пользователю (только суперадмин)
router.post('/:id/access', requireAuth, requireSuperadmin, async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const { user_id } = req.body;
    if (!user_id) {
      return res.status(400).json({ error: 'user_id обязателен' });
    }
    await pool.query(
      `INSERT INTO tournament_access (id, tournament_id, user_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (tournament_id, user_id) DO NOTHING`,
      [uuidv4(), tournamentId, user_id]
    );
    res.json({ message: 'Доступ выдан' });
  } catch (error) {
    console.error('Error granting tournament access:', error);
    res.status(500).json({ error: error.message });
  }
});

// Отозвать доступ у пользователя (только суперадмин)
router.delete('/:id/access/:userId', requireAuth, requireSuperadmin, async (req, res) => {
  try {
    const { id: tournamentId, userId } = req.params;
    await pool.query(
      `DELETE FROM tournament_access WHERE tournament_id = $1 AND user_id = $2`,
      [tournamentId, userId]
    );
    res.json({ message: 'Доступ отозван' });
  } catch (error) {
    console.error('Error revoking tournament access:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
