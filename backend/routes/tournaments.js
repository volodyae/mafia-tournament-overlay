const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const { v4: uuidv4 } = require('uuid');
const gamesRouter = require('./games');
const { generateMultiTableStageSeating, buildFairnessReport } = require('../utils/seatingGenerator');
const { computeTournamentAwards } = require('../utils/awardsEngine');
const {
  requireAuth,
  requireActiveSubscription,
  requireTournamentRole,
  requireTournamentOwner,
  requireSuperadmin,
  resolveTournamentRole,
  resolveOptionalUserFromRequest,
  hasTournamentAccess,
  stripOverlaySecrets,
  sanitizePublicTournamentRow,
  sanitizeAdminTournamentRow
} = require('../middleware/auth');

// Получить турниры (суперадмин — все, пользователь — свои + выданные)
router.get('/', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    let result;
    if (req.user.role === 'superadmin') {
      result = await pool.query(
        `SELECT t.*, u.username AS owner_username, ts.name AS series_name
         FROM tournaments t
         LEFT JOIN users u ON u.id = t.owner_id
         LEFT JOIN tournament_series ts ON ts.id = t.series_id
         ORDER BY t.created_at DESC`
      );
    } else {
      result = await pool.query(
        `SELECT DISTINCT t.*, ts.name AS series_name
         FROM tournaments t
         LEFT JOIN tournament_access ta ON ta.tournament_id = t.id
         LEFT JOIN organization_members om ON om.organization_id = t.organization_id AND om.user_id = $1
         LEFT JOIN tournament_series ts ON ts.id = t.series_id
         WHERE t.owner_id = $1 OR ta.user_id = $1 OR om.user_id = $1
         ORDER BY t.created_at DESC`,
        [req.user.id]
      );
    }
    res.json(result.rows.map(sanitizeAdminTournamentRow));
  } catch (error) {
    console.error('Error getting tournaments:', error);
    res.status(500).json({ error: error.message });
  }
});

// Сохранить конфигурацию конструктора 4 ТВ-сцен и мгновенно обновить эфирные подложки в OBS
router.put('/:id/scene-layouts', requireAuth, requireActiveSubscription, requireTournamentRole(['owner', 'manager', 'caster']), async (req, res) => {
  try {
    const layouts = req.body?.scene_layouts;
    if (!layouts || typeof layouts !== 'object' || Array.isArray(layouts)) {
      return res.status(400).json({ error: 'Некорректный объект scene_layouts' });
    }
    const upd = await pool.query(
      'UPDATE tournaments SET scene_layouts = $1::jsonb WHERE id = $2 RETURNING id, name, total_games, total_tables, overlay_settings, scene_layouts',
      [JSON.stringify(layouts), req.params.id]
    );
    if (upd.rows.length === 0) return res.status(404).json({ error: 'Турнир не найден' });
    const io = req.app.get('io');
    if (io) {
      io.emit('scene_layouts_updated', {
        tournamentId: req.params.id,
        tournament_name: upd.rows[0].name,
        scene_layouts: upd.rows[0].scene_layouts
      });
    }
    res.json(sanitizeAdminTournamentRow(upd.rows[0]));
  } catch (error) {
    console.error('Error saving scene_layouts:', error);
    res.status(500).json({ error: error.message });
  }
});

// Получить турнир по ID (вместе с флагом наличия результатов и статистикой отбора)
router.get('/:id', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT t.*, ts.name AS series_name,
              EXISTS (
                SELECT 1
                FROM games g
                INNER JOIN game_results gr ON gr.game_id = g.id
                WHERE g.tournament_id = t.id
              ) AS has_results,
              (
                SELECT COUNT(*)::int
                FROM games g2
                INNER JOIN game_results gr2 ON gr2.game_id = g2.id AND gr2.confirmed = TRUE
                WHERE g2.tournament_id = t.id
                  AND (t.cutoff_after_game <= 0 OR g2.game_number <= t.cutoff_after_game)
              ) AS confirmed_qual_games
       FROM tournaments t
       LEFT JOIN tournament_series ts ON ts.id = t.series_id
       WHERE t.id = $1`,
      [req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Tournament not found' });
    }
    const optUser = await resolveOptionalUserFromRequest(req);
    const canManage = optUser ? Boolean(await hasTournamentAccess(optUser, req.params.id)) : false;
    res.json(canManage ? sanitizeAdminTournamentRow(result.rows[0]) : sanitizePublicTournamentRow(result.rows[0]));
  } catch (error) {
    console.error('Error getting tournament:', error);
    res.status(500).json({ error: error.message });
  }
});

// Создать турнир
router.post('/', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const { name, total_games, total_tables, scoring_system, preset_id, series_id, stage_weight, is_team_tournament } = req.body;
    const isTeamFlag = Boolean(is_team_tournament);
    let system = scoring_system === 'msl' ? 'msl' : 'bmf';
    const totalGamesNum = parseInt(total_games, 10);
    if (!name || !totalGamesNum || totalGamesNum < 1) {
      return res.status(400).json({ error: 'name and total_games are required' });
    }

    await client.query('BEGIN');
    const tournamentId = uuidv4();
    const tablesCount = parseInt(total_tables, 10) || 1;

    let validSeriesId = null;
    let seriesPresetId = '';
    if (series_id && typeof series_id === 'string' && series_id.trim()) {
      const sCheck = await client.query('SELECT id, scoring_system, preset_id FROM tournament_series WHERE id = $1 AND (owner_id = $2 OR $3 = $4)', [series_id.trim(), req.user.id, req.user.role, 'superadmin']);
      if (sCheck.rows.length) {
        validSeriesId = sCheck.rows[0].id;
        seriesPresetId = sCheck.rows[0].preset_id || '';
        if (!scoring_system && sCheck.rows[0].scoring_system) system = sCheck.rows[0].scoring_system === 'msl' ? 'msl' : 'bmf';
      }
    }
    const weightNum = Math.max(0.1, Math.min(10, Math.round((Number(stage_weight) || 1) * 100) / 100));

    let initOverlayTheme = 'obsidian';
    let initOverlaySettings = {};
    let initSceneLayouts = {};
    if (preset_id !== '__none__') {
      const effectivePresetId = preset_id || seriesPresetId || '';
      const pQuery = effectivePresetId
        ? await client.query('SELECT * FROM account_presets WHERE id = $1 AND owner_id = $2 LIMIT 1', [effectivePresetId, req.user.id])
        : await client.query('SELECT * FROM account_presets WHERE owner_id = $1 AND is_default = TRUE LIMIT 1', [req.user.id]);
      if (pQuery.rows.length) {
        const pr = pQuery.rows[0];
        initOverlayTheme = pr.overlay_theme || 'obsidian';
        initOverlaySettings = pr.overlay_settings || {};
        initSceneLayouts = pr.scene_layouts || {};
        if (!scoring_system && pr.scoring_system) system = pr.scoring_system === 'msl' ? 'msl' : 'bmf';
      }
    }

    let orgId = req.body.organization_id || null;
    if (!orgId) {
      const oRes = await client.query('SELECT id FROM organizations WHERE owner_user_id = $1 ORDER BY is_personal DESC, created_at ASC LIMIT 1', [req.user.id]);
      orgId = oRes.rows[0]?.id || null;
    }
    let validSeasonId = req.body.season_id || null;
    if (!validSeasonId && validSeriesId) {
      const ssRes = await client.query('SELECT id FROM series_seasons WHERE series_id = $1 ORDER BY (status = $2) DESC, sort_order DESC LIMIT 1', [validSeriesId, 'active']);
      validSeasonId = ssRes.rows[0]?.id || null;
    }
    const vis = ['private', 'unlisted', 'public'].includes(req.body.visibility) ? req.body.visibility : 'public';
    const sDate = req.body.start_date || new Date().toISOString().slice(0, 10);
    const eDate = req.body.end_date || null;
    const cCode = req.body.country_code ? String(req.body.country_code).trim().toUpperCase().slice(0, 8) : null;
    const cityStr = req.body.city ? String(req.body.city).trim().slice(0, 120) : null;
    const clubId = req.body.club_id || null;
    const fedId = req.body.federation_id || null;

    const tournamentResult = await client.query(
      `INSERT INTO tournaments (
         id, name, total_games, total_tables, owner_id, organization_id,
         scoring_system, overlay_theme, overlay_settings, scene_layouts,
         series_id, season_id, club_id, federation_id,
         start_date, end_date, country_code, city, visibility,
         stage_weight, is_team_tournament
       )
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       RETURNING *`,
      [
        tournamentId, name.trim(), totalGamesNum, tablesCount, req.user.id, orgId,
        system, initOverlayTheme, JSON.stringify(initOverlaySettings), JSON.stringify(initSceneLayouts),
        validSeriesId, validSeasonId, clubId, fedId,
        sDate, eDate, cCode, cityStr, vis,
        weightNum, isTeamFlag
      ]
    );

    const newGameIds = [];
    const newGameNums = [];
    const newTableNums = [];
    for (let tNum = 1; tNum <= tablesCount; tNum++) {
      for (let gameNumber = 1; gameNumber <= totalGamesNum; gameNumber++) {
        newGameIds.push(uuidv4());
        newGameNums.push(gameNumber);
        newTableNums.push(tNum);
      }
    }
    if (newGameIds.length > 0) {
      await client.query(
        `INSERT INTO games (id, tournament_id, game_number, table_number, series_name)
         SELECT u.id, $1::uuid, u.game_number, u.table_number, NULL
         FROM UNNEST($2::uuid[], $3::int[], $4::int[]) AS u(id, game_number, table_number)`,
        [tournamentId, newGameIds, newGameNums, newTableNums]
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

// Обновить турнир, этап отсева/финала и/или настройки кастомизации оверлея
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
      cutoff_after_game,
      final_multiplier,
      reset_scores_on_cutoff,
      overlay_theme,
      overlay_settings,
      series_id,
      stage_weight,
      is_team_tournament
    } = req.body;
    const nextIsTeam = (is_team_tournament !== undefined && is_team_tournament !== null) ? Boolean(is_team_tournament) : null;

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
        return res.status(400).json({ error: 'Количество игр (туров) должно быть от 1 до 200' });
      }
      nextTotalGames = parsedGames;
    }

    let nextTotalTables = null;
    if (total_tables !== undefined && total_tables !== null) {
      const parsedTables = parseInt(total_tables, 10);
      if (!Number.isFinite(parsedTables) || parsedTables < 1 || parsedTables > 30) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Количество столов должно быть от 1 до 30' });
      }
      nextTotalTables = parsedTables;
    }

    const targetGames = nextTotalGames ?? current.total_games;
    const targetTables = nextTotalTables ?? (current.total_tables || 1);

    if (nextTotalGames !== null || nextTotalTables !== null) {
      const existingGamesRes = await client.query(
        `SELECT g.id, g.game_number, COALESCE(g.table_number, 1)::int AS table_number,
                COUNT(DISTINCT gs.id)::int AS seating_cnt,
                COUNT(DISTINCT gr.game_id)::int AS result_cnt,
                COUNT(DISTINCT rnd.id)::int AS rounds_cnt
         FROM games g
         LEFT JOIN game_seating gs ON gs.game_id = g.id
         LEFT JOIN game_results gr ON gr.game_id = g.id
         LEFT JOIN game_rounds rnd ON rnd.game_id = g.id
         WHERE g.tournament_id = $1
         GROUP BY g.id, g.game_number, g.table_number`,
        [req.params.id]
      );

      // Проверяем удаляемые игры/столы за пределами targetGames или targetTables
      const toRemove = existingGamesRes.rows.filter(
        r => r.game_number > targetGames || r.table_number > targetTables
      );
      const nonEmpty = toRemove.find(r => r.seating_cnt > 0 || r.result_cnt > 0 || r.rounds_cnt > 0);
      if (nonEmpty) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: `Нельзя уменьшить сетку: в игре №${nonEmpty.game_number} (Стол ${nonEmpty.table_number}) уже есть рассадка или результаты`
        });
      }
      if (toRemove.length > 0) {
        await client.query(
          'DELETE FROM games WHERE tournament_id = $1 AND (game_number > $2 OR COALESCE(table_number, 1) > $3)',
          [req.params.id, targetGames, targetTables]
        );
      }

      // Досоздаём недостающие пары (table_number, game_number)
      const existingKeys = new Set(existingGamesRes.rows.map(r => r.table_number + '|' + r.game_number));
      const addIds = [], addGames = [], addTables = [];
      for (let tNum = 1; tNum <= targetTables; tNum++) {
        for (let gNum = 1; gNum <= targetGames; gNum++) {
          if (!existingKeys.has(tNum + '|' + gNum)) {
            addIds.push(uuidv4());
            addGames.push(gNum);
            addTables.push(tNum);
          }
        }
      }
      if (addIds.length > 0) {
        await client.query(
          `INSERT INTO games (id, tournament_id, game_number, table_number, series_name)
           SELECT u.id, $1::uuid, u.game_number, u.table_number, NULL
           FROM UNNEST($2::uuid[], $3::int[], $4::int[]) AS u(id, game_number, table_number)`,
          [req.params.id, addIds, addGames, addTables]
        );
      }
    }

    const effectiveTotalGames = nextTotalGames ?? current.total_games;

    let nextCutoff = null;
    if (cutoff_after_game !== undefined && cutoff_after_game !== null) {
      const pc = parseInt(cutoff_after_game, 10);
      if (!Number.isFinite(pc) || pc < 0 || pc >= effectiveTotalGames) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'Отсев должен быть от 0 (выкл) до ' + Math.max(0, effectiveTotalGames - 1)
        });
      }
      nextCutoff = pc;
      if (pc === 0) {
        await client.query(
          'UPDATE tournament_players SET is_eliminated_after_cutoff = FALSE WHERE tournament_id = $1',
          [req.params.id]
        );
      }
    }

    let nextMultiplier = null;
    if (final_multiplier !== undefined && final_multiplier !== null) {
      const pm = Number(final_multiplier);
      if (!Number.isFinite(pm) || pm < 1 || pm > 10) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Коэффициент финала должен быть от 1.0 до 10.0' });
      }
      nextMultiplier = Math.round(pm * 100) / 100;
    }

    let nextResetScores = null;
    if (reset_scores_on_cutoff !== undefined && reset_scores_on_cutoff !== null) {
      nextResetScores = Boolean(reset_scores_on_cutoff);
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
      cleanSettings.holiday_mode = Boolean(overlay_settings.holiday_mode);
      cleanSettings.broadcast_lang = pick(overlay_settings.broadcast_lang, ['ru', 'en'], 'ru');
      cleanSettings.overlay_template = pick(overlay_settings.overlay_template, ['classic', 'apex', 'monolith', 'console'], 'classic');
      cleanSettings.decor_pack = pick(overlay_settings.decor_pack, ['none', 'holiday', 'gold_finale', 'noir_amber'], cleanSettings.holiday_mode ? 'holiday' : 'none');
      if (cleanSettings.decor_pack === 'holiday') cleanSettings.holiday_mode = true;
      cleanSettings.da_enabled = overlay_settings.da_enabled !== false;
      cleanSettings.da_duration_sec = Math.max(4, Math.min(20, Math.round(Number(overlay_settings.da_duration_sec) || 8)));
      const prevDaToken = (current.overlay_settings && typeof current.overlay_settings.da_token === 'string')
        ? current.overlay_settings.da_token.trim()
        : '';
      if (overlay_settings.clear_da_token === true) {
        cleanSettings.da_token = '';
      } else if (typeof overlay_settings.da_token === 'string' && overlay_settings.da_token.trim().length > 0) {
        cleanSettings.da_token = overlay_settings.da_token.trim().slice(0, 300);
      } else if (prevDaToken) {
        cleanSettings.da_token = prevDaToken;
      }

      if (typeof overlay_settings.logo_url === 'string') {
        cleanSettings.logo_url = overlay_settings.logo_url.trim().slice(0, 500);
      }
    }

    let updateSeriesFlag = false;
    let nextSeriesId = null;
    if (series_id !== undefined) {
      updateSeriesFlag = true;
      if (series_id && String(series_id).trim()) {
        const sChk = await client.query('SELECT id FROM tournament_series WHERE id = $1 AND (owner_id = $2 OR $3 = $4)', [String(series_id).trim(), req.user.id, req.user.role, 'superadmin']);
        nextSeriesId = sChk.rows.length ? sChk.rows[0].id : null;
      } else {
        nextSeriesId = null;
      }
    }
    let nextStageWeight = null;
    if (stage_weight !== undefined && stage_weight !== null) {
      const sw = Number(stage_weight);
      if (Number.isFinite(sw) && sw >= 0.1 && sw <= 10) nextStageWeight = Math.round(sw * 100) / 100;
    }

    const updRes = await client.query(
      `UPDATE tournaments
       SET name = COALESCE($1, name),
           total_games = COALESCE($2, total_games),
           total_tables = COALESCE($3, total_tables),
           status = COALESCE($4, status),
           scoring_system = COALESCE($5, scoring_system),
           overlay_theme = COALESCE($6, overlay_theme),
           overlay_settings = COALESCE($7::jsonb, overlay_settings),
           cutoff_after_game = COALESCE($8, cutoff_after_game),
           final_multiplier = COALESCE($9, final_multiplier),
           reset_scores_on_cutoff = COALESCE($10, reset_scores_on_cutoff),
           series_id = CASE WHEN $12::boolean THEN $13::uuid ELSE series_id END,
           stage_weight = COALESCE($14, stage_weight),
           is_team_tournament = COALESCE($15, is_team_tournament)
       WHERE id = $11
       RETURNING *`,
      [
        nextName,
        nextTotalGames,
        nextTotalTables,
        status ?? null,
        nextScoring,
        validTheme,
        cleanSettings ? JSON.stringify(cleanSettings) : null,
        nextCutoff,
        nextMultiplier,
        nextResetScores,
        req.params.id,
        updateSeriesFlag,
        nextSeriesId,
        nextStageWeight,
        nextIsTeam
      ]
    );

    if ((nextTotalGames !== null || nextCutoff !== null || nextMultiplier !== null) && gamesRouter.recalcTournamentCiAndLh) {
      await gamesRouter.recalcTournamentCiAndLh(client, req.params.id);
    }

    await client.query('COMMIT');
    let seriesNameAfter = null;
    if (updRes.rows[0].series_id) {
      const snRes = await pool.query('SELECT name FROM tournament_series WHERE id = $1', [updRes.rows[0].series_id]);
      if (snRes.rows.length) seriesNameAfter = snRes.rows[0].name;
    }
    const updatedRow = { ...updRes.rows[0], series_name: seriesNameAfter, has_results: current.has_results };

    if (validTheme || cleanSettings || nextName || nextTotalGames) {
      const io = req.app.get('io');
      if (io) {
        try {
          const { updateTournamentDonationWatch } = require('../utils/donationAlertsPoller');
          const ov = updatedRow.overlay_settings || {};
          updateTournamentDonationWatch(io, req.params.id, ov.da_token || '', ov.da_enabled !== false);
        } catch (_) {}
        io.emit('overlay_theme_updated', {
          tournamentId: req.params.id,
          tournament_name: updatedRow.name,
          tournament_total_games: updatedRow.total_games,
          overlay_theme: updatedRow.overlay_theme,
          overlay_settings: stripOverlaySecrets(updatedRow.overlay_settings, { includeHasFlag: false })
        });
      }
    }

    res.json(sanitizeAdminTournamentRow(updatedRow));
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
      'DELETE FROM tournaments WHERE id = $1 RETURNING *',
      [req.params.id]
    );
    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Tournament not found' });
    }
    try {
      const io = req.app.get('io');
      const { updateTournamentYoutubeWatch } = require('../utils/liveChatPoller');
      const { updateTournamentDonationWatch } = require('../utils/donationAlertsPoller');
      if (io) updateTournamentYoutubeWatch(io, req.params.id, '');
      updateTournamentDonationWatch(io, req.params.id, '', false);
    } catch (_) {}
    res.json({ message: 'Tournament deleted', tournament: sanitizeAdminTournamentRow(result.rows[0]) });
  } catch (error) {
    console.error('Error deleting tournament:', error);
    res.status(500).json({ error: error.message });
  }
});

// Получить участников турнира (включая статус отсева и турнирный портрет custom_photo_url)
router.get('/:id/players', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT tp.id AS tournament_player_id,
              p.id, p.nickname, p.created_at,
              p.photo_url AS default_photo_url,
              tp.custom_photo_url,
              COALESCE(NULLIF(tp.custom_photo_url, ''), p.photo_url) AS photo_url,
              (SELECT COUNT(*)::int FROM player_photos pp WHERE pp.player_id = p.id) AS photos_count,
              COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_eliminated_after_cutoff,
              tp.team_name
       FROM players p
       INNER JOIN tournament_players tp ON p.id = tp.player_id
       WHERE tp.tournament_id = $1
       ORDER BY tp.is_eliminated_after_cutoff ASC, COALESCE(tp.team_name, 'яяя') ASC, p.nickname ASC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error getting tournament players:', error);
    res.status(500).json({ error: error.message });
  }
});

// Добавить игроков в турнир (простой цикл с параметрами $1, $2, $3 — без динамического склеивания)
router.post('/:id/players', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const rawIds = Array.isArray(req.body?.player_ids)
      ? req.body.player_ids
      : (req.body?.player_id ? [req.body.player_id] : []);
    const playerIds = rawIds.filter(Boolean);

    if (playerIds.length === 0) {
      return res.status(400).json({ error: 'player_ids must be a non-empty array' });
    }

    for (const pid of playerIds) {
      await pool.query(
        `INSERT INTO tournament_players (id, tournament_id, player_id)
         VALUES ($1, $2, $3)
         ON CONFLICT (tournament_id, player_id) DO NOTHING`,
        [uuidv4(), tournamentId, pid]
      );
    }

    const updated = await pool.query(
      `SELECT tp.id AS tournament_player_id,
              p.id, p.nickname, p.created_at,
              p.photo_url AS default_photo_url,
              tp.custom_photo_url,
              COALESCE(NULLIF(tp.custom_photo_url, ''), p.photo_url) AS photo_url,
              (SELECT COUNT(*)::int FROM player_photos pp WHERE pp.player_id = p.id) AS photos_count,
              COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_eliminated_after_cutoff
       FROM tournament_players tp
       INNER JOIN players p ON tp.player_id = p.id
       WHERE tp.tournament_id = $1
       ORDER BY tp.is_eliminated_after_cutoff ASC, p.nickname ASC`,
      [tournamentId]
    );

    res.json({ players: updated.rows });
  } catch (error) {
    console.error('Error adding players to tournament:', error);
    res.status(500).json({ error: error.message });
  }
});

// Выбрать персональный портрет игрока конкретно для этого турнира (или сбросить на основной портрет базы)
router.put('/:id/players/:playerId/photo', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const customUrl = req.body?.custom_photo_url ? String(req.body.custom_photo_url).trim() : null;
    const upd = await pool.query(
      `UPDATE tournament_players
       SET custom_photo_url = $1
       WHERE tournament_id = $2 AND player_id = $3
       RETURNING *`,
      [customUrl || null, req.params.id, req.params.playerId]
    );
    if (!upd.rows.length) return res.status(404).json({ error: 'Участник турнира не найден' });

    // Мгновенно обновляем портреты во всех открытых эфирных слоях OBS этого турнира
    const io = req.app.get('io');
    if (io) {
      const gRes = await pool.query('SELECT id FROM games WHERE tournament_id = $1', [req.params.id]);
      for (const g of gRes.rows) {
        io.to('game_' + g.id).emit('game_updated', { gameId: g.id, tournamentId: req.params.id });
      }
      io.to('scene_t_' + req.params.id).emit('tournament_meta_updated', { tournamentId: req.params.id });
    }

    res.json({ success: true, custom_photo_url: upd.rows[0].custom_photo_url });
  } catch (error) {
    console.error('Error setting tournament player photo:', error);
    res.status(500).json({ error: error.message });
  }
});

router.put('/:id/teams/bulk', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const oldName = req.body?.old_team_name ? String(req.body.old_team_name).trim() : '';
    const newName = req.body?.new_team_name && String(req.body.new_team_name).trim() ? String(req.body.new_team_name).trim().slice(0, 160) : null;
    if (!oldName) return res.status(400).json({ error: 'Не указана исходная команда' });
    await pool.query(
      `UPDATE tournament_players SET team_name = $1 WHERE tournament_id = $2 AND LOWER(BTRIM(team_name)) = LOWER($3)`,
      [newName, req.params.id, oldName]
    );
    const io = req.app.get('io');
    if (io) io.to('scene_t_' + req.params.id).emit('tournament_meta_updated', { tournamentId: req.params.id });
    res.json({ success: true, team_name: newName });
  } catch (error) {
    console.error('Error updating team in bulk:', error);
    res.status(500).json({ error: error.message });
  }
});

router.put('/:id/players/:playerId/team', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const rawTeam = req.body?.team_name !== undefined ? req.body.team_name : req.body?.team;
    const cleanTeam = rawTeam && String(rawTeam).trim() ? String(rawTeam).trim().slice(0, 160) : null;
    const upd = await pool.query('UPDATE tournament_players SET team_name = $1 WHERE tournament_id = $2 AND player_id = $3 RETURNING *', [cleanTeam, req.params.id, req.params.playerId]);
    if (!upd.rows.length) return res.status(404).json({ error: 'Участник турнира не найден' });
    if (cleanTeam) await pool.query('UPDATE tournaments SET is_team_tournament = TRUE WHERE id = $1 AND is_team_tournament = FALSE', [req.params.id]);
    const io = req.app.get('io');
    if (io) io.to('scene_t_' + req.params.id).emit('tournament_meta_updated', { tournamentId: req.params.id });
    res.json({ success: true, team_name: upd.rows[0].team_name });
  } catch (error) {
    console.error('Error setting tournament player team:', error);
    res.status(500).json({ error: error.message });
  }
});

router.get('/:id/team-standings', async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const tRes = await pool.query(
      `SELECT name, total_games, COALESCE(total_tables, 1)::int AS total_tables, COALESCE(is_team_tournament, FALSE) AS is_team_tournament,
              (SELECT COUNT(*)::int FROM games ga WHERE ga.tournament_id = $1) AS total_scheduled_games,
              (SELECT COUNT(*)::int FROM games gc INNER JOIN game_results grc ON grc.game_id = gc.id AND grc.confirmed = TRUE WHERE gc.tournament_id = $1) AS confirmed_games_count
       FROM tournaments t WHERE t.id = $1`,
      [tournamentId]
    );
    if (!tRes.rows.length) return res.status(404).json({ error: 'Турнир не найден' });
    const tMeta = tRes.rows[0];
    const pRes = await pool.query(
      `SELECT tp.team_name, p.id AS player_id, p.nickname,
              COALESCE(NULLIF(tp.custom_photo_url, ''), p.photo_url) AS photo_url,
              COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_eliminated_after_cutoff,
              COUNT(DISTINCT g.id) FILTER (WHERE gr.confirmed = TRUE)::int AS games_played,
              COALESCE(SUM(gps.total_score) FILTER (WHERE gr.confirmed = TRUE), 0) AS total_score,
              COALESCE(SUM(gps.total_score - gps.win_score) FILTER (WHERE gr.confirmed = TRUE), 0) AS total_extra,
              COUNT(DISTINCT g.id) FILTER (WHERE gr.confirmed = TRUE AND gps.win_score > 0)::int AS wins,
              COUNT(DISTINCT g.id) FILTER (WHERE gr.confirmed = TRUE AND gps.win_score > 0 AND gs.role IN ('don', 'sheriff'))::int AS wins_as_don_sheriff
       FROM tournament_players tp
       INNER JOIN players p ON p.id = tp.player_id
       LEFT JOIN game_player_scores gps ON gps.player_id = p.id
       LEFT JOIN games g ON g.id = gps.game_id AND g.tournament_id = $1
       LEFT JOIN game_results gr ON gr.game_id = g.id
       LEFT JOIN game_seating gs ON gs.game_id = g.id AND gs.player_id = p.id
       WHERE tp.tournament_id = $1 AND tp.team_name IS NOT NULL AND BTRIM(tp.team_name) <> ''
       GROUP BY tp.team_name, p.id, p.nickname, p.photo_url, tp.custom_photo_url, tp.is_eliminated_after_cutoff
       ORDER BY total_score DESC, p.nickname ASC`,
      [tournamentId]
    );
    const byTeamKey = new Map();
    for (const row of pRes.rows) {
      const label = String(row.team_name).trim();
      const key = label.toLowerCase();
      if (!byTeamKey.has(key)) byTeamKey.set(key, { team_name: label, members_count: 0, games_played: 0, wins: 0, wins_as_don_sheriff: 0, total_score: 0, total_extra: 0, members: [] });
      const tm = byTeamKey.get(key);
      const gp = Number(row.games_played) || 0;
      const sc = Math.round((Number(row.total_score) || 0) * 100) / 100;
      const ex = Math.round((Number(row.total_extra) || 0) * 100) / 100;
      const w = Number(row.wins) || 0;
      const wds = Number(row.wins_as_don_sheriff) || 0;
      tm.members_count += 1; tm.games_played += gp; tm.wins += w; tm.wins_as_don_sheriff += wds;
      tm.total_score = Math.round((tm.total_score + sc) * 100) / 100;
      tm.total_extra = Math.round((tm.total_extra + ex) * 100) / 100;
      tm.members.push({ player_id: row.player_id, nickname: row.nickname, photo_url: row.photo_url, is_eliminated_after_cutoff: Boolean(row.is_eliminated_after_cutoff), games_played: gp, wins: w, total_score: sc, total_extra: ex });
    }
    const teams = Array.from(byTeamKey.values()).sort((a, b) => {
      const aS = a.games_played > 0 ? 1 : 0, bS = b.games_played > 0 ? 1 : 0;
      if (aS !== bS) return bS - aS;
      if (b.total_score !== a.total_score) return b.total_score - a.total_score;
      if (b.total_extra !== a.total_extra) return b.total_extra - a.total_extra;
      if (b.wins !== a.wins) return b.wins - a.wins;
      if (b.wins_as_don_sheriff !== a.wins_as_don_sheriff) return b.wins_as_don_sheriff - a.wins_as_don_sheriff;
      return a.team_name.localeCompare(b.team_name, 'ru');
    });
    const totalSched = parseInt(tMeta.total_scheduled_games, 10) || 0;
    const confirmedCnt = parseInt(tMeta.confirmed_games_count, 10) || 0;
    res.json({ tournament_name: tMeta.name || '', is_team_tournament: Boolean(tMeta.is_team_tournament) || teams.length > 0, total_games: parseInt(tMeta.total_games, 10) || 0, total_tables: parseInt(tMeta.total_tables, 10) || 1, total_scheduled_games: totalSched, confirmed_games_count: confirmedCnt, all_games_confirmed: totalSched > 0 && confirmedCnt >= totalSched, teams });
  } catch (error) {
    console.error('Error getting team standings:', error);
    res.status(500).json({ error: error.message });
  }
});

// Переключить статус отсева конкретного игрока вручную (Финалист <-> Выбыл после отбора)
router.put('/:id/players/:playerId/cutoff', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const isCut = Boolean(req.body?.is_eliminated_after_cutoff);
    const upd = await client.query(
      `UPDATE tournament_players
       SET is_eliminated_after_cutoff = $1
       WHERE tournament_id = $2 AND player_id = $3
       RETURNING *`,
      [isCut, req.params.id, req.params.playerId]
    );
    if (upd.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Участник турнира не найден' });
    }
    if (gamesRouter.recalcTournamentCiAndLh) {
      await gamesRouter.recalcTournamentCiAndLh(client, req.params.id);
    }
    await client.query('COMMIT');
    res.json({ success: true, is_eliminated_after_cutoff: isCut });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error toggling player cutoff:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Автоматически определить Топ-10 финалистов по итогам игр отбора (1..cutoff_after_game) и отсеять остальных
router.post('/:id/apply-cutoff', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const tRes = await client.query('SELECT * FROM tournaments WHERE id = $1 FOR UPDATE', [req.params.id]);
    if (tRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Турнир не найден' });
    }
    const cutoff = parseInt(tRes.rows[0].cutoff_after_game, 10) || 0;
    if (cutoff <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Сначала укажите игру отсева в настройках турнира' });
    }
    const keepCount = Math.max(10, parseInt(req.body?.keep_top, 10) || 10);

    const rankRes = await client.query(
      `SELECT
         p.id AS player_id,
         p.nickname,
         COALESCE(SUM(gps.total_score), 0) AS qual_score,
         COALESCE(SUM(gps.total_score - gps.win_score), 0) AS qual_extra,
         COUNT(DISTINCT g.id) FILTER (WHERE gps.win_score > 0)::int AS wins,
         COUNT(DISTINCT g.id) FILTER (WHERE gps.win_score > 0 AND gs.role IN ('don', 'sheriff'))::int AS wins_ds,
         COUNT(DISTINCT g.id) FILTER (WHERE gr1.mafia_kill_player_id = p.id AND gr1.mafia_miss = FALSE AND gs.team = 'red')::int AS fn_deaths,
         COUNT(DISTINCT g.id) FILTER (WHERE gps.win_score = 0 AND gres.winner_team != 'draw' AND gs.role IN ('don', 'sheriff'))::int AS losses_ds
       FROM tournament_players tp
       INNER JOIN players p ON p.id = tp.player_id
       LEFT JOIN games g ON g.tournament_id = tp.tournament_id AND g.game_number <= $2
       LEFT JOIN game_results gres ON gres.game_id = g.id AND gres.confirmed = TRUE
       LEFT JOIN game_player_scores gps ON gps.game_id = gres.game_id AND gps.player_id = p.id
       LEFT JOIN game_seating gs ON gs.game_id = gres.game_id AND gs.player_id = p.id
       LEFT JOIN game_rounds gr1 ON gr1.game_id = gres.game_id AND gr1.round_number = 1
       WHERE tp.tournament_id = $1
       GROUP BY p.id, p.nickname
       ORDER BY qual_score DESC, qual_extra DESC, wins DESC, wins_ds DESC, fn_deaths DESC, losses_ds ASC, p.nickname ASC`,
      [req.params.id, cutoff]
    );

    const eliminatedIds = rankRes.rows.slice(keepCount).map(r => r.player_id);

    await client.query(
      'UPDATE tournament_players SET is_eliminated_after_cutoff = FALSE WHERE tournament_id = $1',
      [req.params.id]
    );
    if (eliminatedIds.length > 0) {
      await client.query(
        'UPDATE tournament_players SET is_eliminated_after_cutoff = TRUE WHERE tournament_id = $1 AND player_id = ANY($2::uuid[])',
        [req.params.id, eliminatedIds]
      );
    }

    if (gamesRouter.recalcTournamentCiAndLh) {
      await gamesRouter.recalcTournamentCiAndLh(client, req.params.id);
    }

    await client.query('COMMIT');
    res.json({
      success: true,
      finalists_count: Math.min(keepCount, rankRes.rows.length),
      eliminated_count: eliminatedIds.length,
      eliminated_ids: eliminatedIds
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error applying auto cutoff:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Удалить игрока из турнира
router.delete('/:id/players/:playerId', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const tournamentId = req.params.id;
    await pool.query(
      'DELETE FROM tournament_players WHERE tournament_id = $1 AND player_id = $2',
      [tournamentId, req.params.playerId]
    );

    const updated = await pool.query(
      `SELECT tp.id AS tournament_player_id,
              p.id, p.nickname, p.created_at,
              p.photo_url AS default_photo_url,
              tp.custom_photo_url,
              COALESCE(NULLIF(tp.custom_photo_url, ''), p.photo_url) AS photo_url,
              (SELECT COUNT(*)::int FROM player_photos pp WHERE pp.player_id = p.id) AS photos_count,
              COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_eliminated_after_cutoff
       FROM tournament_players tp
       INNER JOIN players p ON tp.player_id = p.id
       WHERE tp.tournament_id = $1
       ORDER BY tp.is_eliminated_after_cutoff ASC, p.nickname ASC`,
      [tournamentId]
    );

    res.json({ players: updated.rows });
  } catch (error) {
    console.error('Error removing player from tournament:', error);
    res.status(500).json({ error: error.message });
  }
});

// Получить все игры турнира (с подсчётом seating_count для индикатора 10/10 за столом)
router.get('/:id/games', async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT g.*,
              gr.winner_team,
              COALESCE(gr.confirmed, FALSE) AS confirmed,
              (SELECT COUNT(*)::int FROM game_seating gs WHERE gs.game_id = g.id) AS seating_count
       FROM games g
       LEFT JOIN game_results gr ON gr.game_id = g.id
       WHERE g.tournament_id = $1
       ORDER BY COALESCE(g.table_number, 1) ASC, g.game_number ASC`,
      [req.params.id]
    );
    res.json(result.rows);
  } catch (error) {
    console.error('Error getting tournament games:', error);
    res.status(500).json({ error: error.message });
  }
});

// Промежуточный и финальный итог турнира
router.get('/:id/standings', async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const tRes = await pool.query(
      `SELECT total_games, COALESCE(total_tables, 1)::int AS total_tables, cutoff_after_game, final_multiplier, reset_scores_on_cutoff,
              (SELECT COUNT(*)::int FROM games ga WHERE ga.tournament_id = $1) AS total_scheduled_games,
              (SELECT COUNT(*)::int FROM games gc INNER JOIN game_results grc ON grc.game_id = gc.id AND grc.confirmed = TRUE WHERE gc.tournament_id = $1) AS confirmed_games_count,
              EXISTS (
                SELECT 1
                FROM games g
                INNER JOIN game_results gr ON gr.game_id = g.id AND gr.confirmed = TRUE
                WHERE g.tournament_id = $1
                  AND t.cutoff_after_game > 0
                  AND g.game_number > t.cutoff_after_game
              ) AS has_confirmed_finals,
              EXISTS (
                SELECT 1
                FROM tournament_players tp
                WHERE tp.tournament_id = $1 AND tp.is_eliminated_after_cutoff = TRUE
              ) AS has_cut_players
       FROM tournaments t
       WHERE t.id = $1`,
      [tournamentId]
    );

    const tMeta = tRes.rows[0] || {};
    const cutoff = parseInt(tMeta.cutoff_after_game, 10) || 0;
    const resetOnCutoff = Boolean(tMeta.reset_scores_on_cutoff);
    const finalsActive = cutoff > 0 && (Boolean(tMeta.has_confirmed_finals) || Boolean(tMeta.has_cut_players));
    const applyResetForFinalists = resetOnCutoff && finalsActive;

    const result = await pool.query(
      `WITH confirmed_games AS MATERIALIZED (
         SELECT g.id AS game_id, g.game_number, gres.winner_team,
                gr1.mafia_kill_player_id, COALESCE(gr1.mafia_miss, FALSE) AS mafia_miss
         FROM games g
         INNER JOIN game_results gres ON gres.game_id = g.id AND gres.confirmed = TRUE
         LEFT JOIN game_rounds gr1 ON gr1.game_id = g.id AND gr1.round_number = 1
         WHERE g.tournament_id = $1
       ),
       confirmed_scores AS MATERIALIZED (
         SELECT gps.player_id, cg.game_id, cg.game_number,
                gps.total_score, gps.win_score, cg.winner_team,
                gs.role, gs.team, cg.mafia_kill_player_id, cg.mafia_miss
         FROM confirmed_games cg
         INNER JOIN game_player_scores gps ON gps.game_id = cg.game_id
         LEFT JOIN game_seating gs ON gs.game_id = cg.game_id AND gs.player_id = gps.player_id
       ),
       participant_ids AS (
         SELECT tp.player_id, COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_cut, tp.custom_photo_url
         FROM tournament_players tp
         WHERE tp.tournament_id = $1
         UNION
         SELECT DISTINCT cs2.player_id, FALSE AS is_cut, NULL::text AS custom_photo_url
         FROM confirmed_scores cs2
         WHERE NOT EXISTS (
           SELECT 1 FROM tournament_players tp2
           WHERE tp2.tournament_id = $1 AND tp2.player_id = cs2.player_id
         )
       ),
       agg AS (
         SELECT
           p.id AS player_id,
           p.nickname,
           COALESCE(NULLIF(pids.custom_photo_url, ''), p.photo_url) AS photo_url,
           pids.is_cut AS is_eliminated_after_cutoff,
           COUNT(cs.game_id)::int AS games_played,
           COALESCE(SUM(cs.total_score), 0) AS total_score,
           COALESCE(SUM(cs.total_score - cs.win_score), 0) AS total_extra,
           COUNT(cs.game_id) FILTER (WHERE cs.win_score > 0)::int AS wins,
           COUNT(cs.game_id) FILTER (WHERE cs.win_score > 0 AND cs.role IN ('don', 'sheriff'))::int AS wins_as_don_sheriff,
           COUNT(cs.game_id) FILTER (WHERE cs.mafia_kill_player_id = p.id AND cs.mafia_miss = FALSE AND cs.team = 'red')::int AS first_night_deaths,
           COUNT(cs.game_id) FILTER (WHERE cs.win_score = 0 AND cs.winner_team != 'draw' AND cs.role IN ('don', 'sheriff'))::int AS losses_as_don_sheriff
         FROM participant_ids pids
         INNER JOIN players p ON p.id = pids.player_id
         LEFT JOIN confirmed_scores cs
           ON cs.player_id = p.id
          AND ((NOT pids.is_cut OR $2 <= 0 OR cs.game_number <= $2) AND ($3 = FALSE OR pids.is_cut OR $2 <= 0 OR cs.game_number > $2))
         GROUP BY p.id, p.nickname, p.photo_url, pids.custom_photo_url, pids.is_cut
       )
       SELECT * FROM agg
       ORDER BY is_eliminated_after_cutoff ASC,
                (games_played = 0) ASC,
                total_score DESC,
                total_extra DESC,
                wins DESC,
                wins_as_don_sheriff DESC,
                first_night_deaths DESC,
                losses_as_don_sheriff ASC,
                nickname ASC`,
      [tournamentId, cutoff, applyResetForFinalists]
    );

    const totalSched = parseInt(tMeta.total_scheduled_games, 10) || 0;
    const confirmedCnt = parseInt(tMeta.confirmed_games_count, 10) || 0;
    res.json({
      total_tables: parseInt(tMeta.total_tables, 10) || 1,
      total_scheduled_games: totalSched,
      confirmed_games_count: confirmedCnt,
      all_games_confirmed: totalSched > 0 && confirmedCnt >= totalSched,
      cutoff_after_game: cutoff,
      final_multiplier: Number(tMeta.final_multiplier) || 1,
      reset_scores_on_cutoff: resetOnCutoff,
      finals_active: finalsActive,
      standings: result.rows
    });
  } catch (error) {
    console.error('Error getting tournament standings:', error);
    res.status(500).json({ error: error.message });
  }
});


// Статистика и расписание текущей рассадки турнира (по всем столам и слотам)
router.get('/:id/seating-stats', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const tRes = await pool.query('SELECT * FROM tournaments WHERE id = $1', [tournamentId]);
    if (tRes.rows.length === 0) return res.status(404).json({ error: 'Турнир не найден' });
    const tournament = tRes.rows[0];
    const totalTables = Math.max(1, parseInt(tournament.total_tables, 10) || 1);

    const playersRes = await pool.query(
      `SELECT p.id, p.nickname, COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_eliminated_after_cutoff
       FROM tournament_players tp
       INNER JOIN players p ON p.id = tp.player_id
       WHERE tp.tournament_id = $1
       ORDER BY tp.is_eliminated_after_cutoff ASC, p.nickname ASC`,
      [tournamentId]
    );

    const seatingRowsRes = await pool.query(
      `SELECT g.game_number, COALESCE(g.table_number, 1)::int AS table_number, gs.position, gs.player_id, p.nickname
       FROM games g
       INNER JOIN game_seating gs ON gs.game_id = g.id
       INNER JOIN players p ON p.id = gs.player_id
       WHERE g.tournament_id = $1
       ORDER BY g.game_number ASC, COALESCE(g.table_number, 1) ASC, gs.position ASC`,
      [tournamentId]
    );

    const report = buildFairnessReport(playersRes.rows, seatingRowsRes.rows, totalTables);
    res.json({
      tournament,
      players_count: playersRes.rows.length,
      cut_players_count: playersRes.rows.filter(p => p.is_eliminated_after_cutoff).length,
      ...report
    });
  } catch (error) {
    console.error('Error getting seating stats:', error);
    res.status(500).json({ error: error.message });
  }
});

// Умная 3D-генерация справедливой рассадки (Туры × Столы 1..T × Слоты 1..10)
router.post('/:id/generate-seating', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  const client = await pool.connect();
  try {
    const tournamentId = req.params.id;
    const requestedStage = req.body?.stage || 'auto';
    const overwriteUnplayed = req.body?.overwrite_unplayed !== false;

    await client.query('BEGIN');

    const tRes = await client.query('SELECT * FROM tournaments WHERE id = $1 FOR UPDATE', [tournamentId]);
    if (tRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Турнир не найден' });
    }
    const tournament = tRes.rows[0];
    const totalGames = parseInt(tournament.total_games, 10) || 0;
    const totalTables = Math.max(1, parseInt(tournament.total_tables, 10) || 1);
    const cutoff = parseInt(tournament.cutoff_after_game, 10) || 0;

    // Убеждаемся, что для всех столов 1..totalTables созданы записи в games
    const existingGridRes = await client.query(
      'SELECT game_number, COALESCE(table_number, 1)::int AS table_number FROM games WHERE tournament_id = $1',
      [tournamentId]
    );
    const existingGridSet = new Set(existingGridRes.rows.map(r => r.table_number + '|' + r.game_number));
    for (let tNum = 1; tNum <= totalTables; tNum++) {
      for (let gNum = 1; gNum <= totalGames; gNum++) {
        if (!existingGridSet.has(tNum + '|' + gNum)) {
          await client.query(
            'INSERT INTO games (id, tournament_id, game_number, table_number, series_name) VALUES ($1, $2, $3, $4, NULL)',
            [uuidv4(), tournamentId, gNum, tNum]
          );
        }
      }
    }

    const playersRes = await client.query(
      `SELECT p.id, p.nickname, tp.team_name, COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_eliminated_after_cutoff
       FROM tournament_players tp
       INNER JOIN players p ON p.id = tp.player_id
       WHERE tp.tournament_id = $1
       ORDER BY p.nickname ASC`,
      [tournamentId]
    );
    const allPlayers = playersRes.rows;
    const cutCount = allPlayers.filter(p => p.is_eliminated_after_cutoff).length;
    const finalists = allPlayers.filter(p => !p.is_eliminated_after_cutoff);

    let stage = requestedStage;
    if (stage === 'auto') {
      if (cutoff > 0 && cutoff < totalGames) stage = cutCount > 0 ? 'finals' : 'qual';
      else stage = 'all';
    }

    let minGame = 1;
    let maxGame = totalGames;
    let activePlayerIds = allPlayers.map(p => p.id);
    // В финале Топ-10 после отсева играет столько столов, сколько вмещает оставшихся финалистов (напр. 1 финальный стол для Топ-10!)
    let stageTablesLimit = totalTables;

    if (stage === 'qual' && cutoff > 0) {
      minGame = 1;
      maxGame = cutoff;
      activePlayerIds = allPlayers.map(p => p.id);
    } else if (stage === 'finals' && cutoff > 0) {
      if (finalists.length < 10) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'Для генерации финала должно остаться минимум 10 финалистов (сейчас: ' + finalists.length + ')'
        });
      }
      if (allPlayers.length > 10 && cutCount === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'Сначала проведите отсев после игры №' + cutoff + ', затем генерируйте рассадку финала'
        });
      }
      minGame = cutoff + 1;
      maxGame = totalGames;
      activePlayerIds = finalists.map(p => p.id);
      stageTablesLimit = Math.min(totalTables, Math.max(1, Math.floor(finalists.length / 10)));
    }

    if (activePlayerIds.length < stageTablesLimit * 10) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Для ${stageTablesLimit} столов нужно минимум ${stageTablesLimit * 10} участников в турнире (сейчас добавлено: ${activePlayerIds.length})`
      });
    }

    const gamesRes = await client.query(
      `SELECT g.id, g.game_number, COALESCE(g.table_number, 1)::int AS table_number, g.status,
              COUNT(DISTINCT gs.id)::int AS seating_cnt,
              COUNT(DISTINCT rnd.id)::int AS rounds_cnt,
              COUNT(DISTINCT gr.game_id)::int AS result_cnt
       FROM games g
       LEFT JOIN game_seating gs ON gs.game_id = g.id
       LEFT JOIN game_rounds rnd ON rnd.game_id = g.id
       LEFT JOIN game_results gr ON gr.game_id = g.id
       WHERE g.tournament_id = $1
       GROUP BY g.id, g.game_number, g.table_number, g.status
       ORDER BY g.game_number ASC, COALESCE(g.table_number, 1) ASC`,
      [tournamentId]
    );

    const existingSeatsRes = await client.query(
      `SELECT g.id AS game_id, g.game_number, COALESCE(g.table_number, 1)::int AS table_number, gs.position, gs.player_id
       FROM games g
       INNER JOIN game_seating gs ON gs.game_id = g.id
       WHERE g.tournament_id = $1
       ORDER BY g.game_number ASC, COALESCE(g.table_number, 1) ASC, gs.position ASC`,
      [tournamentId]
    );

    const seatsByGameId = new Map();
    for (const r of existingSeatsRes.rows) {
      if (!seatsByGameId.has(r.game_id)) seatsByGameId.set(r.game_id, []);
      seatsByGameId.get(r.game_id).push({ position: Number(r.position), player_id: r.player_id });
    }

    const gameIdByRoundTable = new Map();
    const targetRoundTables = new Map();
    const lockedGames = [];

    for (const g of gamesRes.rows) {
      gameIdByRoundTable.set(g.game_number + '|' + g.table_number, g.id);
      const seats = seatsByGameId.get(g.id) || [];
      const hasFullSeating = seats.length === 10;
      const isPlayedOrStarted = g.rounds_cnt > 0 || g.result_cnt > 0 || g.status === 'finished';

      const inStage = g.game_number >= minGame && g.game_number <= maxGame && g.table_number <= stageTablesLimit;
      if (!inStage) {
        if (hasFullSeating) {
          lockedGames.push({ game_number: g.game_number, table_number: g.table_number, seats });
        }
        continue;
      }

      if (isPlayedOrStarted || (!overwriteUnplayed && hasFullSeating)) {
        if (hasFullSeating) {
          lockedGames.push({ game_number: g.game_number, table_number: g.table_number, seats });
        }
      } else {
        if (!targetRoundTables.has(g.game_number)) targetRoundTables.set(g.game_number, []);
        targetRoundTables.get(g.game_number).push(g.table_number);
      }
    }

    if (targetRoundTables.size === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: 'В выбранном этапе нет свободных несыгранных игр для генерации рассадки.'
      });
    }

    const teamByPlayerId = new Map();
    for (const p of allPlayers) {
      if (p.team_name && String(p.team_name).trim()) teamByPlayerId.set(p.id, String(p.team_name).trim().toLowerCase());
    }
    const separateTeammates = (Boolean(tournament.is_team_tournament) || teamByPlayerId.size > 0) && stage !== 'finals' && stageTablesLimit > 1;
    const generated = generateMultiTableStageSeating({
      activePlayerIds,
      totalTables: stageTablesLimit,
      targetRoundTables,
      lockedGames,
      teamByPlayerId,
      separateTeammates
    });

    const targetGameIds = [];
    const seatIds = [], seatGameIds = [], seatPositions = [], seatPlayerIds = [];
    for (const gPlan of generated) {
      const gId = gameIdByRoundTable.get(gPlan.game_number + '|' + gPlan.table_number);
      if (!gId) continue;
      targetGameIds.push(gId);
      for (const seat of gPlan.seating) {
        seatIds.push(uuidv4());
        seatGameIds.push(gId);
        seatPositions.push(seat.position);
        seatPlayerIds.push(seat.player_id);
      }
    }
    if (targetGameIds.length > 0) {
      await client.query('DELETE FROM game_seating WHERE game_id = ANY($1::uuid[])', [targetGameIds]);
    }
    if (seatIds.length > 0) {
      await client.query(
        `INSERT INTO game_seating (id, game_id, position, player_id, role, team, is_eliminated, card, is_critical, fouls)
         SELECT u.id, u.game_id, u.pos, u.player_id, 'civilian', 'red', FALSE, 'none', FALSE, 0
         FROM UNNEST($1::uuid[], $2::uuid[], $3::int[], $4::uuid[]) AS u(id, game_id, pos, player_id)`,
        [seatIds, seatGameIds, seatPositions, seatPlayerIds]
      );
    }

    if (gamesRouter.recalcTournamentCiAndLh) {
      await gamesRouter.recalcTournamentCiAndLh(client, tournamentId);
    }

    await client.query('COMMIT');

    const finalSeatsRes = await pool.query(
      `SELECT g.game_number, COALESCE(g.table_number, 1)::int AS table_number, gs.position, gs.player_id, p.nickname
       FROM games g
       INNER JOIN game_seating gs ON gs.game_id = g.id
       INNER JOIN players p ON p.id = gs.player_id
       WHERE g.tournament_id = $1
       ORDER BY g.game_number ASC, COALESCE(g.table_number, 1) ASC, gs.position ASC`,
      [tournamentId]
    );
    const report = buildFairnessReport(allPlayers, finalSeatsRes.rows, totalTables);
    const io = req.app.get('io');
    if (io) io.to(`scene_t_${tournamentId}`).emit('tournament_meta_updated', { tournamentId });

    res.json({
      success: true,
      stage,
      generated_games_count: generated.length,
      ...report
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error generating tournament seating:', error);
    res.status(400).json({ error: error.message });
  } finally {
    client.release();
  }
});

// ===== ПОЛНЫЙ ПЕРЕНОС СЛЕПКА ТУРНИРА МЕЖДУ СЕРВЕРАМИ (только superadmin) =====
router.post('/sync-full-snapshot', requireAuth, requireSuperadmin, async (req, res) => {
  const { randomUUID } = require('crypto');
  const snap = req.body || {};
  const t = snap.tournament;
  if (!t || !t.id || !t.name) {
    return res.status(400).json({ error: 'Некорректный слепок турнира' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const players = Array.isArray(snap.players) ? snap.players : [];
    const playerIdMap = new Map();
    for (const rp of players) {
      const byId = await client.query('SELECT id, photo_url FROM players WHERE id = $1', [rp.id]);
      if (byId.rows.length > 0) {
        playerIdMap.set(rp.id, rp.id);
        if (!byId.rows[0].photo_url && rp.default_photo_url) {
          await client.query('UPDATE players SET photo_url = $1 WHERE id = $2', [rp.default_photo_url, rp.id]);
        }
        continue;
      }
      const byNick = await client.query('SELECT id, photo_url FROM players WHERE LOWER(BTRIM(nickname)) = LOWER(BTRIM($1)) LIMIT 1', [rp.nickname]);
      if (byNick.rows.length > 0) {
        const cid = byNick.rows[0].id;
        playerIdMap.set(rp.id, cid);
        if (!byNick.rows[0].photo_url && rp.default_photo_url) {
          await client.query('UPDATE players SET photo_url = $1 WHERE id = $2', [rp.default_photo_url, cid]);
        }
        continue;
      }
      await client.query('INSERT INTO players (id, nickname, photo_url) VALUES ($1, $2, $3)', [rp.id, String(rp.nickname).trim(), rp.default_photo_url || null]);
      playerIdMap.set(rp.id, rp.id);
    }
    const mapPid = (pid) => (pid ? (playerIdMap.get(pid) || pid) : null);

    const safeJson = (v) => {
      if (!v) return '{}';
      if (typeof v === 'string') { try { return JSON.stringify(JSON.parse(v)); } catch (_) { return '{}'; } }
      if (typeof v === 'object') { try { return JSON.stringify(v); } catch (_) { return '{}'; } }
      return '{}';
    };

    await client.query(
      `INSERT INTO tournaments (
         id, name, total_games, total_tables, status, owner_id,
         scoring_system, overlay_theme, overlay_settings, scene_layouts,
         cutoff_after_game, final_multiplier, reset_scores_on_cutoff, is_team_tournament
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,$11,$12,$13,$14)
       ON CONFLICT (id) DO UPDATE SET
         name = EXCLUDED.name,
         total_games = EXCLUDED.total_games,
         total_tables = EXCLUDED.total_tables,
         status = EXCLUDED.status,
         scoring_system = EXCLUDED.scoring_system,
         overlay_theme = EXCLUDED.overlay_theme,
         overlay_settings = EXCLUDED.overlay_settings,
         scene_layouts = EXCLUDED.scene_layouts,
         cutoff_after_game = EXCLUDED.cutoff_after_game,
         final_multiplier = EXCLUDED.final_multiplier,
         reset_scores_on_cutoff = EXCLUDED.reset_scores_on_cutoff,
         is_team_tournament = EXCLUDED.is_team_tournament`,
      [
        t.id,
        t.name,
        parseInt(t.total_games, 10) || 5,
        parseInt(t.total_tables, 10) || 1,
        t.status || 'active',
        req.user.id,
        t.scoring_system || 'bmf',
        t.overlay_theme || 'obsidian',
        safeJson(t.overlay_settings),
        safeJson(t.scene_layouts),
        parseInt(t.cutoff_after_game, 10) || 0,
        Number(t.final_multiplier) || 1,
        Boolean(t.reset_scores_on_cutoff),
        Boolean(t.is_team_tournament)
      ]
    );

    await client.query('DELETE FROM tournament_players WHERE tournament_id = $1', [t.id]);
    for (const rp of players) {
      const cid = mapPid(rp.id);
      if (!cid) continue;
      await client.query(
        `INSERT INTO tournament_players (id, tournament_id, player_id, custom_photo_url, is_eliminated_after_cutoff, team_name)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (tournament_id, player_id) DO UPDATE SET
           custom_photo_url = EXCLUDED.custom_photo_url,
           is_eliminated_after_cutoff = EXCLUDED.is_eliminated_after_cutoff,
           team_name = EXCLUDED.team_name`,
        [randomUUID(), t.id, cid, rp.custom_photo_url || null, Boolean(rp.is_eliminated_after_cutoff), rp.team_name || null]
      );
    }

    const games = Array.isArray(snap.games) ? snap.games : [];
    let syncedGames = 0;
    let confirmedGames = 0;

    for (const g of games) {
      const tNum = parseInt(g.table_number, 10) || 1;
      const gNum = parseInt(g.game_number, 10) || 1;
      const exG = await client.query(
        'SELECT id FROM games WHERE tournament_id = $1 AND COALESCE(table_number, 1) = $2 AND game_number = $3 LIMIT 1',
        [t.id, tNum, gNum]
      );
      let gid;
      if (exG.rows.length > 0) {
        gid = exG.rows[0].id;
        await client.query('UPDATE games SET status = $1, series_name = $2 WHERE id = $3', [g.status || 'not_started', g.series_name || null, gid]);
      } else {
        gid = g.id || randomUUID();
        await client.query(
          'INSERT INTO games (id, tournament_id, game_number, table_number, series_name, status) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status',
          [gid, t.id, gNum, tNum, g.series_name || null, g.status || 'not_started']
        );
      }

      await client.query('DELETE FROM game_player_scores WHERE game_id = $1', [gid]);
      await client.query('DELETE FROM game_results WHERE game_id = $1', [gid]);
      await client.query('DELETE FROM best_move WHERE game_id = $1', [gid]);
      await client.query('DELETE FROM game_rounds WHERE game_id = $1', [gid]);
      await client.query('DELETE FROM game_seating WHERE game_id = $1', [gid]);

      if (Array.isArray(g.seating)) {
        for (const s of g.seating) {
          const spid = mapPid(s.player_id);
          if (!spid) continue;
          await client.query(
            `INSERT INTO game_seating (id, game_id, player_id, position, role, team, is_eliminated, elimination_reason, card, is_critical, fouls)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
              randomUUID(), gid, spid, parseInt(s.position, 10) || 1,
              s.role || 'civilian', s.team || 'red',
              Boolean(s.is_eliminated), s.elimination_reason || null,
              s.card || 'none', Boolean(s.is_critical), parseInt(s.fouls, 10) || 0
            ]
          );
        }
      }

      if (Array.isArray(g.rounds)) {
        for (const rnd of g.rounds) {
          let vOut = rnd.voted_out_players;
          if (typeof vOut === 'string') { try { vOut = JSON.parse(vOut); } catch (_) { vOut = []; } }
          const mappedVoted = Array.isArray(vOut) ? vOut.map(x => mapPid(x)).filter(Boolean) : [];
          await client.query(
            `INSERT INTO game_rounds (
               id, game_id, round_number,
               mafia_kill_player_id, mafia_miss,
               don_check_player_id, don_check_none,
               sheriff_check_player_id, sheriff_check_none,
               voted_out_players, nobody_voted_out
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
              randomUUID(), gid, parseInt(rnd.round_number, 10) || 1,
              mapPid(rnd.mafia_kill_player_id), Boolean(rnd.mafia_miss),
              mapPid(rnd.don_check_player_id), Boolean(rnd.don_check_none),
              mapPid(rnd.sheriff_check_player_id), Boolean(rnd.sheriff_check_none),
              JSON.stringify(mappedVoted), Boolean(rnd.nobody_voted_out)
            ]
          );
        }
      }

      if (g.best_move && (g.best_move.first_killed_player_id || g.best_move.suspect_1 || g.best_move.suspect_2 || g.best_move.suspect_3)) {
        await client.query(
          `INSERT INTO best_move (id, game_id, first_killed_player_id, suspect_1, suspect_2, suspect_3)
           VALUES ($1,$2,$3,$4,$5,$6)`,
          [
            randomUUID(), gid,
            mapPid(g.best_move.first_killed_player_id),
            mapPid(g.best_move.suspect_1),
            mapPid(g.best_move.suspect_2),
            mapPid(g.best_move.suspect_3)
          ]
        );
      }

      if (g.result && g.result.winner_team) {
        await client.query(
          'INSERT INTO game_results (id, game_id, winner_team, confirmed) VALUES ($1,$2,$3,$4)',
          [randomUUID(), gid, g.result.winner_team, Boolean(g.result.confirmed)]
        );
        if (g.result.confirmed) confirmedGames++;
      }

      if (Array.isArray(g.scores)) {
        for (const sc of g.scores) {
          const spid = mapPid(sc.player_id);
          if (!spid) continue;
          await client.query(
            `INSERT INTO game_player_scores (
               id, game_id, player_id, position,
               win_score, judge_bonus, penalty_score, card_penalty, lh_score, ci_score, total_score
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
            [
              randomUUID(), gid, spid, parseInt(sc.position, 10) || 1,
              Number(sc.win_score) || 0,
              Number(sc.judge_bonus) || 0,
              Number(sc.penalty_score) || 0,
              Number(sc.card_penalty) || 0,
              Number(sc.lh_score) || 0,
              Number(sc.ci_score) || 0,
              Number(sc.total_score) || 0
            ]
          );
        }
      }
      syncedGames++;
    }

    await client.query('COMMIT');
    res.json({ success: true, tournament_id: t.id, synced_games: syncedGames, confirmed_games: confirmedGames });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error syncing full tournament snapshot:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// ===== УПРАВЛЕНИЕ ДОСТУПОМ К ТУРНИРУ (только superadmin) =====

// Публичный каталог открытых соревнований (visibility = 'public')
router.get('/public/catalog', async (req, res) => {
  try {
    const params = [];
    const conds = ["t.visibility = 'public'"];
    if (req.query.country_code) { params.push(String(req.query.country_code).trim().toUpperCase()); conds.push(`t.country_code = ${params.length}`); }
    if (req.query.city) { params.push(String(req.query.city).trim().toLowerCase()); conds.push(`LOWER(t.city) = ${params.length}`); }
    if (req.query.scoring_system) { params.push(String(req.query.scoring_system).trim()); conds.push(`t.scoring_system = ${params.length}`); }
    if (req.query.status) { params.push(String(req.query.status).trim()); conds.push(`t.status = ${params.length}`); }
    const r = await pool.query(
      `SELECT t.id, t.name, t.status, t.scoring_system, t.total_games, t.total_tables,
              t.start_date, t.end_date, t.country_code, t.city, t.venue_name,
              t.is_team_tournament, t.created_at,
              ts.name AS series_name, ss.name AS season_name,
              c.name AS club_name, f.short_name AS federation_name,
              (SELECT COUNT(*)::int FROM tournament_players tp WHERE tp.tournament_id = t.id) AS players_count
       FROM tournaments t
       LEFT JOIN tournament_series ts ON ts.id = t.series_id
       LEFT JOIN series_seasons ss ON ss.id = t.season_id
       LEFT JOIN clubs c ON c.id = t.club_id
       LEFT JOIN federations f ON f.id = t.federation_id
       WHERE ${conds.join(' AND ')}
       ORDER BY (t.status = 'active') DESC, COALESCE(t.start_date, (t.created_at AT TIME ZONE 'UTC')::date) DESC
       LIMIT 100`,
      params
    );
    res.json({ tournaments: r.rows });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Турнирные номинации (MVP, Лучший Мирный, Шериф, Мафия, Дон) + ручное утверждение судьёй
router.get('/:id/awards', async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const tRes = await pool.query(
      `SELECT id, name, scoring_system, total_games, COALESCE(total_tables, 1)::int AS total_tables,
              cutoff_after_game, final_multiplier, reset_scores_on_cutoff, awards_overrides,
              (SELECT COUNT(*)::int FROM games gc INNER JOIN game_results grc ON grc.game_id = gc.id AND grc.confirmed = TRUE WHERE gc.tournament_id = $1) AS confirmed_games_count
       FROM tournaments WHERE id = $1`,
      [tournamentId]
    );
    if (!tRes.rows.length) return res.status(404).json({ error: 'Турнир не найден' });
    const tMeta = tRes.rows[0];
    const scRes = await pool.query(
      `SELECT gps.player_id, p.nickname,
              COALESCE(NULLIF(tp.custom_photo_url, ''), p.photo_url) AS photo_url,
              g.id AS game_id, g.game_number,
              gs.role, gs.team,
              gps.win_score, gps.judge_bonus,
              COALESCE(gps.penalty_score, 0) AS penalty_score,
              COALESCE(gps.card_penalty, 0) AS card_penalty,
              COALESCE(gps.lh_score, 0) AS lh_score,
              COALESCE(gps.ci_score, 0) AS ci_score,
              gps.total_score,
              COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_cut
       FROM games g
       INNER JOIN game_results gres ON gres.game_id = g.id AND gres.confirmed = TRUE
       INNER JOIN game_player_scores gps ON gps.game_id = g.id
       INNER JOIN players p ON p.id = gps.player_id
       LEFT JOIN game_seating gs ON gs.game_id = g.id AND gs.player_id = gps.player_id
       LEFT JOIN tournament_players tp ON tp.tournament_id = g.tournament_id AND tp.player_id = gps.player_id
       WHERE g.tournament_id = $1`,
      [tournamentId]
    );

    // Агрегируем standings для рангов
    const stMap = new Map();
    for (const r of scRes.rows) {
      if (!stMap.has(r.player_id)) {
        stMap.set(r.player_id, { player_id: r.player_id, nickname: r.nickname, photo_url: r.photo_url, games_played: 0, wins: 0, total_score: 0, extra: 0 });
      }
      const s = stMap.get(r.player_id);
      s.games_played += 1;
      if ((Number(r.win_score) || 0) > 0) s.wins += 1;
      s.total_score += Number(r.total_score) || 0;
      s.extra += (Number(r.total_score) || 0) - (Number(r.win_score) || 0);
    }
    const standingsArr = Array.from(stMap.values()).sort((a, b) => (b.total_score - a.total_score) || (b.extra - a.extra) || (b.wins - a.wins));
    const awards = computeTournamentAwards({
      rows: scRes.rows,
      standings: standingsArr,
      overrides: tMeta.awards_overrides || {}
    });
    res.json({
      tournament_id: tMeta.id,
      tournament_name: tMeta.name,
      confirmed_games_count: tMeta.confirmed_games_count || 0,
      awards_overrides: tMeta.awards_overrides || {},
      awards
    });
  } catch (error) {
    console.error('Error computing tournament awards:', error);
    res.status(500).json({ error: error.message });
  }
});

router.put('/:id/awards', requireAuth, requireActiveSubscription, requireTournamentOwner, async (req, res) => {
  try {
    const raw = (req.body && typeof req.body.awards_overrides === 'object' && !Array.isArray(req.body.awards_overrides)) ? req.body.awards_overrides : {};
    const allowedKeys = ['mvp', 'best_civilian', 'best_sheriff', 'best_mafia', 'best_don'];
    const clean = {};
    for (const k of allowedKeys) {
      if (raw[k] && typeof raw[k] === 'string' && raw[k].trim()) clean[k] = raw[k].trim();
    }
    await pool.query('UPDATE tournaments SET awards_overrides = $1::jsonb WHERE id = $2', [JSON.stringify(clean), req.params.id]);
    res.json({ success: true, awards_overrides: clean });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/:id/access', requireAuth, requireTournamentOwner, async (req, res) => {
  try {
    const tRes = await pool.query(
      `SELECT t.owner_id, COALESCE(t.total_tables, 1)::int AS total_tables, o.plan_tier
       FROM tournaments t LEFT JOIN organizations o ON o.id = t.organization_id WHERE t.id = $1`,
      [req.params.id]
    );
    if (!tRes.rows.length) return res.status(404).json({ error: 'Турнир не найден' });
    const tInfo = tRes.rows[0];
    const allUsers = await pool.query(
      `SELECT u.id, u.username, u.subscription_until, u.is_active,
              ta.access_role, ta.assigned_tables, ta.granted_at,
              (ta.user_id IS NOT NULL) AS has_access
       FROM users u
       LEFT JOIN tournament_access ta ON ta.tournament_id = $1 AND ta.user_id = u.id
       WHERE u.id != $2 AND u.is_active = TRUE
       ORDER BY (ta.user_id IS NOT NULL) DESC, u.username ASC`,
      [req.params.id, tInfo.owner_id || req.user.id]
    );
    res.json({
      team_staff_enabled: req.user.role === 'superadmin' || tInfo.total_tables >= 2 || ['club', 'federation'].includes(tInfo.plan_tier),
      total_tables: tInfo.total_tables,
      plan_tier: tInfo.plan_tier || 'solo',
      users: allUsers.rows
    });
  } catch (error) {
    console.error('Error getting tournament access:', error);
    res.status(500).json({ error: error.message });
  }
});

router.post('/:id/access', requireAuth, requireTournamentOwner, async (req, res) => {
  try {
    const tRes = await pool.query(
      `SELECT COALESCE(t.total_tables, 1)::int AS total_tables, o.plan_tier
       FROM tournaments t LEFT JOIN organizations o ON o.id = t.organization_id WHERE t.id = $1`,
      [req.params.id]
    );
    if (!tRes.rows.length) return res.status(404).json({ error: 'Турнир не найден' });
    const tInfo = tRes.rows[0];
    const canDelegateFree = req.user.role === 'superadmin' || tInfo.total_tables >= 2 || ['club', 'federation'].includes(tInfo.plan_tier);
    if (!canDelegateFree) {
      return res.status(403).json({
        error: 'Командный доступ судей и кастеров доступен для многостоловых турниров (2+ стола) или на Клубной подписке'
      });
    }
    const role = ['manager', 'judge', 'caster'].includes(req.body?.access_role) ? req.body.access_role : 'judge';
    let targetUid = req.body?.user_id || '';
    if (!targetUid && req.body?.username) {
      const uLookup = await pool.query('SELECT id FROM users WHERE LOWER(username) = LOWER($1)', [String(req.body.username).trim()]);
      targetUid = uLookup.rows[0]?.id || '';
    }
    if (!targetUid) return res.status(400).json({ error: 'Укажите пользователя' });
    const tables = Array.isArray(req.body?.assigned_tables) ? req.body.assigned_tables.map(n => parseInt(n, 10)).filter(n => n > 0) : null;
    await pool.query(
      `INSERT INTO tournament_access (id, tournament_id, user_id, access_role, assigned_tables)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (tournament_id, user_id) DO UPDATE SET access_role = EXCLUDED.access_role, assigned_tables = EXCLUDED.assigned_tables`,
      [uuidv4(), req.params.id, targetUid, role, tables]
    );
    res.status(201).json({ success: true, access_role: role });
  } catch (error) {
    console.error('Error granting tournament access:', error);
    res.status(500).json({ error: error.message });
  }
});

router.delete('/:id/access/:userId', requireAuth, requireTournamentOwner, async (req, res) => {
  try {
    await pool.query(
      'DELETE FROM tournament_access WHERE tournament_id = $1 AND user_id = $2',
      [req.params.id, req.params.userId]
    );
    res.json({ success: true, message: 'Доступ отозван' });
  } catch (error) {
    console.error('Error revoking tournament access:', error);
    res.status(500).json({ error: error.message });
  }
});

// Публичный Read-Only портал турнира для смартфонов игроков в зале и зрителей по QR (/live.html?t=:id)
router.get('/:id/public-live', async (req, res) => {
  try {
    const tournamentId = req.params.id;
    const tRes = await pool.query(
      `SELECT t.id, t.name, t.total_games, COALESCE(t.total_tables, 1)::int AS total_tables,
              t.scoring_system, t.status, t.cutoff_after_game, t.final_multiplier, t.reset_scores_on_cutoff,
              t.overlay_settings, t.scene_layouts, t.series_id, ts.name AS series_name, t.created_at
       FROM tournaments t
       LEFT JOIN tournament_series ts ON ts.id = t.series_id
       WHERE t.id = $1`,
      [tournamentId]
    );
    if (!tRes.rows.length) return res.status(404).json({ error: 'Турнир не найден' });
    const trn = tRes.rows[0];
    const hideStandings = Boolean(trn.scene_layouts && trn.scene_layouts.hide_standings);

    // Участники турнира
    const pRes = await pool.query(
      `SELECT p.id, p.nickname, COALESCE(NULLIF(tp.custom_photo_url, ''), p.photo_url) AS photo_url,
              COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_cut
       FROM tournament_players tp
       INNER JOIN players p ON p.id = tp.player_id
       WHERE tp.tournament_id = $1
       ORDER BY p.nickname ASC`,
      [tournamentId]
    );

    // Все игры и их рассадки (ВНИМАНИЕ: роли отдаются ТОЛЬКО для подтверждённых завершённых партий — 0% риска спойлера в зале!)
    const gRes = await pool.query(
      `SELECT g.id, g.game_number, COALESCE(g.table_number, 1)::int AS table_number, g.status,
              COALESCE(gr.confirmed, FALSE) AS confirmed, gr.winner_team
       FROM games g
       LEFT JOIN game_results gr ON gr.game_id = g.id
       WHERE g.tournament_id = $1
       ORDER BY g.game_number ASC, COALESCE(g.table_number, 1) ASC`,
      [tournamentId]
    );

    const seatsRes = await pool.query(
      `SELECT gs.game_id, gs.position, gs.player_id, p.nickname,
              COALESCE(NULLIF(tp.custom_photo_url, ''), p.photo_url) AS photo_url,
              gs.role, gs.team,
              gps.total_score, gps.win_score, gps.judge_bonus
       FROM game_seating gs
       INNER JOIN games g ON g.id = gs.game_id
       INNER JOIN players p ON p.id = gs.player_id
       LEFT JOIN tournament_players tp ON tp.tournament_id = g.tournament_id AND tp.player_id = p.id
       LEFT JOIN game_results gr ON gr.game_id = g.id AND gr.confirmed = TRUE
       LEFT JOIN game_player_scores gps ON gps.game_id = g.id AND gps.player_id = p.id AND gr.confirmed = TRUE
       WHERE g.tournament_id = $1
       ORDER BY gs.position ASC`,
      [tournamentId]
    );

    const confirmedMap = new Map(gRes.rows.map(g => [g.id, Boolean(g.confirmed)]));
    const seatsByGame = new Map();
    for (const s of seatsRes.rows) {
      const isConf = confirmedMap.get(s.game_id);
      if (!seatsByGame.has(s.game_id)) seatsByGame.set(s.game_id, []);
      seatsByGame.get(s.game_id).push({
        position: s.position,
        player_id: s.player_id,
        nickname: s.nickname,
        photo_url: s.photo_url,
        role: isConf ? s.role : null,
        team: isConf ? s.team : null,
        total_score: (isConf && !hideStandings && s.total_score !== null) ? Number(s.total_score) : null
      });
    }

    const games = gRes.rows.map(g => ({
      id: g.id,
      game_number: g.game_number,
      table_number: g.table_number,
      status: g.confirmed ? 'finished' : g.status,
      confirmed: Boolean(g.confirmed),
      winner_team: g.confirmed ? g.winner_team : null,
      seats: seatsByGame.get(g.id) || []
    }));

    // Если включена защита от «игры в таблицу» — НЕ отдаём очки и места!
    let standingsPayload = { hidden: hideStandings, standings: [] };
    if (!hideStandings) {
      const cutoff = parseInt(trn.cutoff_after_game, 10) || 0;
      const resetOnCutoff = Boolean(trn.reset_scores_on_cutoff);
      const hasConfFinals = games.some(g => g.confirmed && cutoff > 0 && g.game_number > cutoff);
      const hasCutPlayers = pRes.rows.some(p => p.is_cut);
      const finalsActive = cutoff > 0 && (hasConfFinals || hasCutPlayers);
      const applyReset = resetOnCutoff && finalsActive;

      const stRes = await pool.query(
        `WITH participant_ids AS (
           SELECT tp.player_id, COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_cut, tp.custom_photo_url
           FROM tournament_players tp WHERE tp.tournament_id = $1
           UNION
           SELECT DISTINCT gps2.player_id, FALSE AS is_cut, NULL::text AS custom_photo_url
           FROM game_player_scores gps2
           INNER JOIN games g2 ON g2.id = gps2.game_id
           INNER JOIN game_results gres2 ON gres2.game_id = g2.id AND gres2.confirmed = TRUE
           WHERE g2.tournament_id = $1
             AND NOT EXISTS (SELECT 1 FROM tournament_players tp2 WHERE tp2.tournament_id = $1 AND tp2.player_id = gps2.player_id)
         ),
         confirmed_scores AS (
           SELECT gps.player_id, gps.game_id, g.game_number, gps.total_score, gps.win_score, gres.winner_team, gs.role, gs.team, gr1.mafia_kill_player_id, gr1.mafia_miss
           FROM game_player_scores gps
           INNER JOIN games g ON g.id = gps.game_id
           INNER JOIN game_results gres ON gres.game_id = g.id AND gres.confirmed = TRUE
           LEFT JOIN game_seating gs ON gs.game_id = gps.game_id AND gs.player_id = gps.player_id
           LEFT JOIN game_rounds gr1 ON gr1.game_id = gps.game_id AND gr1.round_number = 1
           WHERE g.tournament_id = $1
         )
         SELECT
           p.id AS player_id, p.nickname,
           COALESCE(NULLIF(pids.custom_photo_url, ''), p.photo_url) AS photo_url,
           pids.is_cut AS is_eliminated_after_cutoff,
           COUNT(DISTINCT cs.game_id)::int AS games_played,
           COALESCE(SUM(cs.total_score), 0) AS total_score,
           COALESCE(SUM(cs.total_score - cs.win_score), 0) AS total_extra,
           COUNT(DISTINCT cs.game_id) FILTER (WHERE cs.win_score > 0)::int AS wins,
           COUNT(DISTINCT cs.game_id) FILTER (WHERE cs.win_score > 0 AND cs.role IN ('don', 'sheriff'))::int AS wins_as_don_sheriff,
           COUNT(DISTINCT cs.game_id) FILTER (WHERE cs.mafia_kill_player_id = p.id AND cs.mafia_miss = FALSE AND cs.team = 'red')::int AS first_night_deaths,
           COUNT(DISTINCT cs.game_id) FILTER (WHERE cs.win_score = 0 AND cs.winner_team != 'draw' AND cs.role IN ('don', 'sheriff'))::int AS losses_as_don_sheriff
         FROM participant_ids pids
         INNER JOIN players p ON p.id = pids.player_id
         LEFT JOIN confirmed_scores cs ON cs.player_id = p.id
           AND (CASE WHEN pids.is_cut AND $2 > 0 THEN cs.game_number <= $2 WHEN $3 = TRUE AND NOT pids.is_cut AND $2 > 0 THEN cs.game_number > $2 ELSE TRUE END)
         GROUP BY p.id, p.nickname, p.photo_url, pids.custom_photo_url, pids.is_cut
         ORDER BY pids.is_cut ASC, (COUNT(DISTINCT cs.game_id) = 0) ASC, total_score DESC, total_extra DESC, wins DESC, wins_as_don_sheriff DESC, first_night_deaths DESC, losses_as_don_sheriff ASC, p.nickname ASC`,
        [tournamentId, cutoff, applyReset]
      );
      standingsPayload = { hidden: false, finals_active: finalsActive, standings: stRes.rows };
    }

    res.json({
      tournament: {
        id: trn.id,
        name: trn.name,
        series_name: trn.series_name || '',
        scoring_system: trn.scoring_system || 'bmf',
        total_games: trn.total_games,
        total_tables: trn.total_tables,
        cutoff_after_game: parseInt(trn.cutoff_after_game, 10) || 0,
        final_multiplier: Number(trn.final_multiplier) || 1,
        logo_url: (trn.overlay_settings && trn.overlay_settings.logo_url) || '',
        confirmed_games_count: games.filter(g => g.confirmed).length,
        total_scheduled_games: games.length
      },
      players: pRes.rows,
      games,
      ...standingsPayload
    });
  } catch (error) {
    console.error('Error in public-live:', error);
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
