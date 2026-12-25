#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { randomUUID: uuidv4 } = require('crypto');
const pool = require('../backend/config/database');

const REMOTE = (process.env.RENDER_URL || 'https://mafia-overlay.onrender.com').replace(/\/+$/, '');
const UPLOAD_DIR = path.join(__dirname, '../frontend/uploads');
if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function safeJsonText(val) {
  if (!val) return '{}';
  if (typeof val === 'string') {
    try { return JSON.stringify(JSON.parse(val)); } catch (_) { return '{}'; }
  }
  if (typeof val === 'object') {
    try { return JSON.stringify(val); } catch (_) { return '{}'; }
  }
  return '{}';
}

function ask(question, hidden = false) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    if (hidden) {
      process.stdout.write(question);
      const onData = (char) => {
        char = char + '';
        if (char === '\n' || char === '\r' || char === '\u0004') {
          process.stdin.removeListener('data', onData);
        } else {
          process.stdout.clearLine(0);
          process.stdout.cursorTo(0);
          process.stdout.write(question + '*'.repeat(rl.line.length));
        }
      };
      process.stdin.on('data', onData);
    }
    rl.question(question, (ans) => {
      rl.close();
      if (hidden) process.stdout.write('\n');
      resolve(ans.trim());
    });
  });
}

async function apiGet(urlPath, token) {
  const r = await fetch(REMOTE + urlPath, {
    headers: token ? { Authorization: 'Bearer ' + token } : {}
  });
  if (!r.ok) throw new Error(`GET ${urlPath} -> HTTP ${r.status}`);
  return r.json();
}

async function mirrorUploadIfNeeded(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return urlStr;
  if (!urlStr.startsWith('/uploads/')) return urlStr;
  const fileName = path.basename(urlStr);
  const localPath = path.join(UPLOAD_DIR, fileName);
  if (fs.existsSync(localPath)) return urlStr;
  try {
    const resp = await fetch(REMOTE + urlStr);
    if (resp.ok) {
      const buf = Buffer.from(await resp.arrayBuffer());
      fs.writeFileSync(localPath, buf);
      console.log('  [upload] скачан файл:', fileName);
    }
  } catch (e) {
    console.warn('  [upload] не удалось скачать', urlStr, e.message);
  }
  return urlStr;
}

(async () => {
  let step = 'init';
  try {
    console.log(`\n=== Клонирование турнира с ${REMOTE} на домашний сервер ===\n`);
    const username = process.env.R_USER || await ask('Логин на Render (например, admin): ');
    const password = process.env.R_PASS || await ask('Пароль на Render: ', true);

    step = 'login';
    const loginResp = await fetch(REMOTE + '/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    const loginJson = await loginResp.json();
    if (!loginResp.ok || !loginJson.token) {
      throw new Error('Ошибка входа на Render: ' + (loginJson.error || loginResp.status));
    }
    const token = loginJson.token;
    console.log('✓ Успешный вход на Render под пользователем:', loginJson.user?.username);

    step = 'list_tournaments';
    const tournaments = await apiGet('/api/tournaments', token);
    if (!Array.isArray(tournaments) || tournaments.length === 0) {
      throw new Error('На Render не найдено ни одного турнира.');
    }

    console.log('\nПоследние турниры на Render:');
    tournaments.slice(0, 8).forEach((t, idx) => {
      console.log(`  [${idx + 1}] ${t.name}  (игр: ${t.total_games}, столов: ${t.total_tables || 1}, система: ${t.scoring_system || 'bmf'}, id: ${t.id})`);
    });

    const pickStr = await ask('\nВведите номер турнира для клонирования [по умолчанию 1 — самый верхний]: ');
    const pickIdx = Math.max(0, (parseInt(pickStr, 10) || 1) - 1);
    const srcT = tournaments[pickIdx];
    if (!srcT) throw new Error('Неверный номер турнира.');

    console.log(`\nЗагружаем данные турнира «${srcT.name}» (${srcT.id})...`);
    step = 'fetch_remote_data';
    const fullT = await apiGet(`/api/tournaments/${srcT.id}`, token);
    const tPlayers = await apiGet(`/api/tournaments/${srcT.id}/players`, token);
    const tGames = await apiGet(`/api/tournaments/${srcT.id}/games`, token);

    const gamesFull = [];
    for (const g of tGames) {
      const gf = await apiGet(`/api/games/${g.id}`, token);
      gamesFull.push(gf);
    }

    const ovSettingsObj = typeof fullT.overlay_settings === 'string'
      ? (() => { try { return JSON.parse(fullT.overlay_settings); } catch (_) { return {}; } })()
      : (fullT.overlay_settings || {});

    if (ovSettingsObj?.logo_url) {
      await mirrorUploadIfNeeded(ovSettingsObj.logo_url);
    }
    for (const p of tPlayers) {
      await mirrorUploadIfNeeded(p.default_photo_url || p.photo_url);
      await mirrorUploadIfNeeded(p.custom_photo_url);
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      step = 'resolve_owner';
      const ownerRes = await client.query(
        `SELECT id FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1`,
        [loginJson.user?.username || 'admin']
      );
      const fallbackOwner = await client.query(`SELECT id FROM users ORDER BY (role = 'superadmin') DESC, created_at ASC LIMIT 1`);
      const localOwnerId = ownerRes.rows[0]?.id || fallbackOwner.rows[0]?.id;
      if (!localOwnerId) throw new Error('В локальной БД не найден ни один пользователь.');

      step = 'upsert_players';
      const playerIdMap = new Map();
      for (const rp of tPlayers) {
        const cleanPhoto = rp.default_photo_url || rp.photo_url || null;
        const byId = await client.query('SELECT id, photo_url FROM players WHERE id = $1', [rp.id]);
        if (byId.rows.length > 0) {
          playerIdMap.set(rp.id, rp.id);
          if (!byId.rows[0].photo_url && cleanPhoto) {
            await client.query('UPDATE players SET photo_url = $1 WHERE id = $2', [cleanPhoto, rp.id]);
          }
          continue;
        }
        const byNick = await client.query('SELECT id, photo_url FROM players WHERE LOWER(BTRIM(nickname)) = LOWER(BTRIM($1)) LIMIT 1', [rp.nickname]);
        if (byNick.rows.length > 0) {
          const lid = byNick.rows[0].id;
          playerIdMap.set(rp.id, lid);
          if (!byNick.rows[0].photo_url && cleanPhoto) {
            await client.query('UPDATE players SET photo_url = $1 WHERE id = $2', [cleanPhoto, lid]);
          }
          continue;
        }
        await client.query(
          'INSERT INTO players (id, nickname, photo_url) VALUES ($1, $2, $3)',
          [rp.id, rp.nickname.trim(), cleanPhoto]
        );
        playerIdMap.set(rp.id, rp.id);
      }

      step = 'upsert_tournament';
      const ovJson = safeJsonText(fullT.overlay_settings);
      const scJson = safeJsonText(fullT.scene_layouts);

      // Динамически проверяем, есть ли колонка scene_layouts и is_team_tournament в локальной таблице tournaments
      const colsRes = await client.query(
        `SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tournaments'`
      );
      const colTypes = new Map(colsRes.rows.map(r => [r.column_name, r.data_type]));

      await client.query(
        `INSERT INTO tournaments (
           id, name, total_games, total_tables, status, owner_id,
           scoring_system, overlay_theme, overlay_settings,
           cutoff_after_game, final_multiplier, reset_scores_on_cutoff
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name,
           total_games = EXCLUDED.total_games,
           total_tables = EXCLUDED.total_tables,
           status = EXCLUDED.status,
           scoring_system = EXCLUDED.scoring_system,
           overlay_theme = EXCLUDED.overlay_theme,
           overlay_settings = EXCLUDED.overlay_settings,
           cutoff_after_game = EXCLUDED.cutoff_after_game,
           final_multiplier = EXCLUDED.final_multiplier,
           reset_scores_on_cutoff = EXCLUDED.reset_scores_on_cutoff`,
        [
          fullT.id,
          fullT.name,
          parseInt(fullT.total_games, 10) || 5,
          parseInt(fullT.total_tables, 10) || 1,
          fullT.status || 'active',
          localOwnerId,
          fullT.scoring_system || 'bmf',
          fullT.overlay_theme || 'obsidian',
          ovJson,
          parseInt(fullT.cutoff_after_game, 10) || 0,
          Number(fullT.final_multiplier) || 1,
          Boolean(fullT.reset_scores_on_cutoff)
        ]
      );

      if (colTypes.has('scene_layouts')) {
        await client.query('UPDATE tournaments SET scene_layouts = $1::jsonb WHERE id = $2', [scJson, fullT.id]);
      }
      if (colTypes.has('is_team_tournament')) {
        const isTm = Boolean(fullT.is_team_tournament) || tPlayers.some(p => p.team_name && String(p.team_name).trim());
        await client.query('UPDATE tournaments SET is_team_tournament = $1 WHERE id = $2', [isTm, fullT.id]);
      }

      step = 'upsert_tournament_players';
      const tpColsRes = await client.query(
        `SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'tournament_players'`
      );
      const tpCols = new Set(tpColsRes.rows.map(r => r.column_name));

      await client.query('DELETE FROM tournament_players WHERE tournament_id = $1', [fullT.id]);
      for (const rp of tPlayers) {
        const lid = playerIdMap.get(rp.id);
        if (!lid) continue;
        await client.query(
          `INSERT INTO tournament_players (id, tournament_id, player_id, is_eliminated_after_cutoff)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (tournament_id, player_id) DO NOTHING`,
          [uuidv4(), fullT.id, lid, Boolean(rp.is_eliminated_after_cutoff)]
        );
        if (tpCols.has('custom_photo_url') && rp.custom_photo_url) {
          await client.query('UPDATE tournament_players SET custom_photo_url = $1 WHERE tournament_id = $2 AND player_id = $3', [rp.custom_photo_url, fullT.id, lid]);
        }
        if (tpCols.has('team_name') && rp.team_name) {
          await client.query('UPDATE tournament_players SET team_name = $1 WHERE tournament_id = $2 AND player_id = $3', [rp.team_name, fullT.id, lid]);
        }
      }

      step = 'upsert_games_and_seating';
      let seatedGamesCnt = 0;
      for (const gf of gamesFull) {
        const tNum = parseInt(gf.table_number, 10) || 1;
        const gNum = parseInt(gf.game_number, 10) || 1;
        const exG = await client.query(
          'SELECT id FROM games WHERE tournament_id = $1 AND COALESCE(table_number, 1) = $2 AND game_number = $3 LIMIT 1',
          [fullT.id, tNum, gNum]
        );
        let localGameId;
        if (exG.rows.length > 0) {
          localGameId = exG.rows[0].id;
          await client.query('UPDATE games SET status = $1 WHERE id = $2', [gf.status || 'not_started', localGameId]);
        } else {
          localGameId = gf.id;
          await client.query(
            'INSERT INTO games (id, tournament_id, game_number, table_number, series_name, status) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (id) DO NOTHING',
            [localGameId, fullT.id, gNum, tNum, gf.series_name || null, gf.status || 'not_started']
          );
        }

        if (Array.isArray(gf.seating) && gf.seating.length > 0) {
          await client.query('DELETE FROM game_seating WHERE game_id = $1', [localGameId]);
          for (const seat of gf.seating) {
            let lPid = playerIdMap.get(seat.player_id);
            if (!lPid && seat.nickname) {
              const fn = await client.query('SELECT id FROM players WHERE LOWER(BTRIM(nickname)) = LOWER(BTRIM($1)) LIMIT 1', [seat.nickname]);
              if (fn.rows.length > 0) lPid = fn.rows[0].id;
            }
            if (!lPid) continue;
            await client.query(
              `INSERT INTO game_seating (id, game_id, player_id, position, role, team)
               VALUES ($1, $2, $3, $4, $5, $6)`,
              [uuidv4(), localGameId, lPid, seat.position, seat.role || 'civilian', seat.team || 'red']
            );
          }
          seatedGamesCnt++;
        }
      }

      await client.query('COMMIT');
      console.log('\n======================================================');
      console.log(`✅ ГОТОВО! Турнир «${fullT.name}» полностью склонирован!`);
      console.log(`   Участников перенесено: ${tPlayers.length}`);
      console.log(`   Игр перенесено: ${gamesFull.length} (с готовой рассадкой: ${seatedGamesCnt})`);
      console.log(`   Админка турнира (HTTPS): https://cs2-club.taile9b2d8.ts.net/admin/tournament.html?id=${fullT.id}`);
      console.log('======================================================\n');
    } catch (dbErr) {
      await client.query('ROLLBACK');
      throw new Error(`[шаг: ${step}] ${dbErr.message} ${dbErr.detail || ''} ${dbErr.where || ''}`);
    } finally {
      client.release();
    }
    process.exit(0);
  } catch (err) {
    console.error('\n❌ Ошибка клонирования:', err.message);
    process.exit(1);
  }
})();
