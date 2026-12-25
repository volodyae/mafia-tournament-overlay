const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { requireAuth, requireActiveSubscription, hasTournamentAccess } = require('../middleware/auth');
const { parseExternalTournamentInput } = require('../utils/externalImporters');
const { matchImportedPlayers, normalizeExact, stripEmojiAndNoise } = require('../utils/nickMatcher');

router.post('/preview', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const { input } = req.body;
    if (!input || !String(input).trim()) {
      return res.status(400).json({ error: 'Укажите ссылку на Shiffer / MafiaUniverse или вставьте список' });
    }

    const parsed = await parseExternalTournamentInput(input);
    const [playersRes, aliasesRes] = await Promise.all([
      pool.query('SELECT id, nickname, photo_url FROM players ORDER BY nickname ASC'),
      pool.query('SELECT player_id, alias, alias_norm FROM player_aliases')
    ]);

    const matchedPlayers = matchImportedPlayers(parsed.players, playersRes.rows, aliasesRes.rows);

    res.json({
      source: parsed.source,
      external_id: parsed.external_id,
      notice: parsed.notice || null,
      tournament: parsed.tournament,
      players: matchedPlayers,
      seating_games: parsed.seating_games,
      stats: {
        total_players: matchedPlayers.length,
        matched_existing: matchedPlayers.filter(p => p.matched_player).length,
        phonetic_or_fuzzy: matchedPlayers.filter(p => p.match_type === 'phonetic' || p.match_type === 'fuzzy').length,
        new_players: matchedPlayers.filter(p => !p.matched_player).length,
        seated_games: parsed.seating_games.length
      }
    });
  } catch (error) {
    console.error('Import preview error:', error);
    res.status(400).json({ error: error.message || 'Ошибка разбора источника импорта' });
  }
});

router.post('/execute', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const {
      mode,
      target_tournament_id,
      source,
      tournament_meta,
      player_mappings,
      seating_games,
      import_seating = true,
      overwrite_unplayed_seating = false
    } = req.body;

    if (!Array.isArray(player_mappings) || player_mappings.length === 0) {
      return res.status(400).json({ error: 'Список игроков для импорта пуст' });
    }

    await client.query('BEGIN');

    let tournamentId = target_tournament_id;
    let totalGames = 5;
    let totalTables = 1;

    if (mode === 'into_existing') {
      if (!tournamentId) throw new Error('Не указан целевой турнир');
      const allowed = await hasTournamentAccess(req.user, tournamentId);
      if (!allowed) {
        await client.query('ROLLBACK');
        return res.status(403).json({ error: 'Нет прав на изменение этого турнира' });
      }
      const tRes = await client.query('SELECT id, total_games, total_tables FROM tournaments WHERE id = $1', [tournamentId]);
      if (tRes.rows.length === 0) throw new Error('Целевой турнир не найден');
      totalGames = Number(tRes.rows[0].total_games) || 1;
      totalTables = Number(tRes.rows[0].total_tables) || 1;

      if (import_seating && Array.isArray(seating_games) && seating_games.length > 0) {
        const maxImpGame = Math.max(totalGames, ...seating_games.map(g => Number(g.game_number) || 1));
        const maxImpTable = Math.max(totalTables, ...seating_games.map(g => Number(g.table_number) || 1));
        if (maxImpGame > totalGames || maxImpTable > totalTables) {
          totalGames = Math.min(200, maxImpGame);
          totalTables = Math.min(30, maxImpTable);
          await client.query(
            'UPDATE tournaments SET total_games = $1, total_tables = $2 WHERE id = $3',
            [totalGames, totalTables, tournamentId]
          );
        }
      }
    } else {
      const name = String(tournament_meta?.name || 'Импортированный турнир').trim().slice(0, 140);
      const scoring = tournament_meta?.scoring_system === 'msl' ? 'msl' : 'bmf';
      totalGames = Math.min(200, Math.max(1, parseInt(tournament_meta?.total_games, 10) || 5));
      totalTables = Math.min(30, Math.max(1, parseInt(tournament_meta?.total_tables, 10) || 1));
      tournamentId = uuidv4();

      let impOverlayTheme = 'obsidian';
      let impOverlaySettings = {};
      let impSceneLayouts = {};
      const reqPresetId = tournament_meta?.preset_id;
      if (reqPresetId !== '__none__') {
        const prRes = reqPresetId
          ? await client.query('SELECT * FROM account_presets WHERE id = $1 AND owner_id = $2 LIMIT 1', [reqPresetId, req.user.id])
          : await client.query('SELECT * FROM account_presets WHERE owner_id = $1 AND is_default = TRUE LIMIT 1', [req.user.id]);
        if (prRes.rows.length) {
          impOverlayTheme = prRes.rows[0].overlay_theme || 'obsidian';
          impOverlaySettings = prRes.rows[0].overlay_settings || {};
          impSceneLayouts = prRes.rows[0].scene_layouts || {};
        }
      }

      let impSeriesId = null;
      if (tournament_meta?.series_id && String(tournament_meta.series_id).trim()) {
        const sRes = await client.query('SELECT id, preset_id FROM tournament_series WHERE id = $1 AND (owner_id = $2 OR $3 = $4)', [String(tournament_meta.series_id).trim(), req.user.id, req.user.role, 'superadmin']);
        if (sRes.rows.length) {
          impSeriesId = sRes.rows[0].id;
          if (!reqPresetId && sRes.rows[0].preset_id) {
            const spRes = await client.query('SELECT * FROM account_presets WHERE id = $1 LIMIT 1', [sRes.rows[0].preset_id]);
            if (spRes.rows.length) {
              impOverlayTheme = spRes.rows[0].overlay_theme || 'obsidian';
              impOverlaySettings = spRes.rows[0].overlay_settings || {};
              impSceneLayouts = spRes.rows[0].scene_layouts || {};
            }
          }
        }
      }

      await client.query(
        `INSERT INTO tournaments (id, name, total_games, total_tables, scoring_system, owner_id, overlay_theme, overlay_settings, scene_layouts, series_id, is_team_tournament)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, $11)`,
        [tournamentId, name, totalGames, totalTables, scoring, req.user.id, impOverlayTheme, JSON.stringify(impOverlaySettings), JSON.stringify(impSceneLayouts), impSeriesId, Boolean(tournament_meta?.is_team_tournament) || (Array.isArray(player_mappings) && player_mappings.some(m => !m.skip && m.matched_player_id !== '__skip__' && m.team_name && String(m.team_name).trim()))]
      );
    }

    const existingGamesRes = await client.query(
      'SELECT id, game_number, COALESCE(table_number, 1) AS table_number, status FROM games WHERE tournament_id = $1',
      [tournamentId]
    );
    const gameIdByKey = new Map();
    for (const r of existingGamesRes.rows) {
      gameIdByKey.set(`${r.game_number}|${r.table_number}`, r.id);
    }
    const impGameIds = [], impGameNums = [], impTableNums = [];
    for (let t = 1; t <= totalTables; t++) {
      for (let g = 1; g <= totalGames; g++) {
        const k = `${g}|${t}`;
        if (!gameIdByKey.has(k)) {
          const gid = uuidv4();
          impGameIds.push(gid);
          impGameNums.push(g);
          impTableNums.push(t);
          gameIdByKey.set(k, gid);
        }
      }
    }
    if (impGameIds.length > 0) {
      await client.query(
        `INSERT INTO games (id, tournament_id, game_number, table_number, status)
         SELECT u.id, $1::uuid, u.game_number, u.table_number, 'not_started'
         FROM UNNEST($2::uuid[], $3::int[], $4::int[]) AS u(id, game_number, table_number)`,
        [tournamentId, impGameIds, impGameNums, impTableNums]
      );
    }

    const resolvedIdByExtKey = new Map();
    let createdPlayersCount = 0;
    let savedAliasesCount = 0;

    for (const item of player_mappings) {
      if (item.skip || item.matched_player_id === '__skip__') continue;
      let finalPlayerId = item.matched_player_id || null;
      const impClean = stripEmojiAndNoise(item.imported_nickname || '');

      if (finalPlayerId) {
        const pCheck = await client.query('SELECT id, nickname FROM players WHERE id = $1', [finalPlayerId]);
        if (pCheck.rows.length === 0) finalPlayerId = null;
        else {
          const dbNickNorm = normalizeExact(pCheck.rows[0].nickname);
          const impNorm = normalizeExact(impClean);
          if (impNorm && dbNickNorm && impNorm !== dbNickNorm) {
            await client.query(
              `INSERT INTO player_aliases (id, player_id, alias, alias_norm, source)
               VALUES ($1, $2, $3, $4, $5)
               ON CONFLICT (alias_norm) DO UPDATE SET player_id = EXCLUDED.player_id`,
              [uuidv4(), finalPlayerId, impClean.slice(0, 100), impNorm.slice(0, 100), String(source || 'import').slice(0, 32)]
            );
            savedAliasesCount++;
          }
        }
      }

      if (!finalPlayerId) {
        const newNick = stripEmojiAndNoise(item.create_nickname || impClean || 'Игрок').slice(0, 80);
        const dupCheck = await client.query('SELECT id FROM players WHERE LOWER(nickname) = LOWER($1) LIMIT 1', [newNick]);
        if (dupCheck.rows.length > 0) {
          finalPlayerId = dupCheck.rows[0].id;
        } else {
          finalPlayerId = uuidv4();
          const photoToSave = item.use_remote_photo && item.remote_photo_url ? String(item.remote_photo_url).slice(0, 500) : null;
          await client.query(
            'INSERT INTO players (id, nickname, photo_url) VALUES ($1, $2, $3)',
            [finalPlayerId, newNick, photoToSave]
          );
          createdPlayersCount++;
        }
      }

      resolvedIdByExtKey.set(item.external_key, finalPlayerId);
      await client.query(
        `INSERT INTO tournament_players (id, tournament_id, player_id, team_name)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (tournament_id, player_id) DO UPDATE
         SET team_name = COALESCE(EXCLUDED.team_name, tournament_players.team_name)`,
        [uuidv4(), tournamentId, finalPlayerId, item.team_name && String(item.team_name).trim() ? String(item.team_name).trim().slice(0, 160) : null]
      );
    }

    let importedSeatingGamesCount = 0;
    if (import_seating && Array.isArray(seating_games) && seating_games.length > 0) {
      for (const sg of seating_games) {
        const gNum = Number(sg.game_number);
        const tNum = Number(sg.table_number) || 1;
        const gameId = gameIdByKey.get(`${gNum}|${tNum}`);
        if (!gameId || !Array.isArray(sg.seats) || sg.seats.length === 0) continue;

        const lockCheck = await client.query(
          `SELECT
             (SELECT COUNT(*) FROM game_results WHERE game_id = $1) AS res_cnt,
             (SELECT COUNT(*) FROM game_rounds WHERE game_id = $1) AS rnd_cnt,
             (SELECT COUNT(*) FROM game_seating WHERE game_id = $1) AS seat_cnt`,
          [gameId]
        );
        const { res_cnt, rnd_cnt, seat_cnt } = lockCheck.rows[0];
        if (Number(res_cnt) > 0 || Number(rnd_cnt) > 0) continue;
        if (Number(seat_cnt) > 0 && !overwrite_unplayed_seating && mode === 'into_existing') continue;

        const usedInThisGame = new Set();
        const validSeats = [];
        for (const s of sg.seats) {
          const pos = Number(s.position);
          const pid = resolvedIdByExtKey.get(s.external_key);
          if (pos >= 1 && pos <= 10 && pid && !usedInThisGame.has(pid)) {
            usedInThisGame.add(pid);
            validSeats.push({ position: pos, player_id: pid });
          }
        }
        if (validSeats.length === 0) continue;

        await client.query('DELETE FROM game_seating WHERE game_id = $1', [gameId]);
        await client.query(
          `INSERT INTO game_seating (id, game_id, position, player_id, role, team, is_eliminated, card)
           SELECT u.id, $1::uuid, u.pos, u.player_id, 'civilian', 'red', FALSE, 'none'
           FROM UNNEST($2::uuid[], $3::int[], $4::uuid[]) AS u(id, pos, player_id)`,
          [
            gameId,
            validSeats.map(() => uuidv4()),
            validSeats.map(v => v.position),
            validSeats.map(v => v.player_id)
          ]
        );
        importedSeatingGamesCount++;
      }
    }

    await client.query('COMMIT');
    const io = req.app.get('io');
    if (io && tournamentId) io.to(`scene_t_${tournamentId}`).emit('tournament_meta_updated', { tournamentId });
    res.json({
      success: true,
      tournament_id: tournamentId,
      created_players: createdPlayersCount,
      saved_aliases: savedAliasesCount,
      imported_seating_games: importedSeatingGamesCount
    });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Import execute error:', error);
    res.status(400).json({ error: error.message || 'Ошибка выполнения импорта' });
  } finally {
    client.release();
  }
});

module.exports = router;
