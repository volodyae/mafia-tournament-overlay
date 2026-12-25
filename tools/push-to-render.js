#!/usr/bin/env node
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const pool = require('../backend/config/database');

const REMOTE = (process.env.RENDER_URL || 'https://mafia-overlay.onrender.com').replace(/\/+$/, '');
const UPLOAD_DIR = path.join(__dirname, '../frontend/uploads');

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

async function uploadLocalAssetIfNeeded(urlStr, token, kind = 'photo') {
  if (!urlStr || typeof urlStr !== 'string' || !urlStr.startsWith('/uploads/')) return urlStr;
  const fileName = path.basename(urlStr);
  const localPath = path.join(UPLOAD_DIR, fileName);
  if (!fs.existsSync(localPath)) return urlStr;
  try {
    const buf = fs.readFileSync(localPath);
    const ext = path.extname(fileName).toLowerCase();
    const mime = ext === '.webp' ? 'image/webp' : (ext === '.png' ? 'image/png' : (ext === '.svg' ? 'image/svg+xml' : 'image/jpeg'));
    const fd = new FormData();
    const field = kind === 'logo' ? 'logo' : 'photo';
    const endpoint = kind === 'logo' ? '/api/upload/tournament-logo' : '/api/upload/player-photo';
    fd.append(field, new Blob([buf], { type: mime }), fileName);
    const r = await fetch(REMOTE + endpoint, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      body: fd
    });
    if (r.ok) {
      const j = await r.json();
      const newUrl = j.photo_url || j.logo_url || urlStr;
      console.log(`  [upload] ${fileName} -> ${newUrl}`);
      return newUrl;
    }
  } catch (e) {
    console.warn(`  [upload] пропуск ${fileName}:`, e.message);
  }
  return urlStr;
}

(async () => {
  try {
    console.log(`\n=== Выгрузка завершённого турнира с локального сервера в облако (${REMOTE}) ===\n`);

    const tListRes = await pool.query(
      `SELECT t.*,
              (SELECT COUNT(*)::int FROM games g INNER JOIN game_results gr ON gr.game_id = g.id AND gr.confirmed = TRUE WHERE g.tournament_id = t.id) AS confirmed_cnt
       FROM tournaments t
       ORDER BY (t.id = '79f100c9-c1a4-4382-bc97-a1692a8e0087') DESC, t.created_at DESC
       LIMIT 10`
    );
    if (!tListRes.rows.length) throw new Error('В локальной базе нет турниров.');

    console.log('Локальные турниры:');
    tListRes.rows.forEach((t, idx) => {
      console.log(`  [${idx + 1}] ${t.name}  (подтверждено игр: ${t.confirmed_cnt}/${t.total_games}, id: ${t.id})`);
    });

    const pickStr = await ask('\nВведите номер турнира для выгрузки в Render [по умолчанию 1]: ');
    const pickIdx = Math.max(0, (parseInt(pickStr, 10) || 1) - 1);
    const localT = tListRes.rows[pickIdx];
    if (!localT) throw new Error('Неверный номер турнира.');

    const username = await ask('Логин суперадмина на Render (например, admin): ');
    const password = await ask('Пароль на Render: ', true);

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
    console.log('✓ Авторизован на Render как:', loginJson.user?.username);

    console.log(`\nСобираем полный слепок «${localT.name}» из локальной PostgreSQL...`);

    const pRes = await pool.query(
      `SELECT p.id, p.nickname, p.photo_url AS default_photo_url,
              tp.custom_photo_url, COALESCE(tp.is_eliminated_after_cutoff, FALSE) AS is_eliminated_after_cutoff,
              tp.team_name
       FROM tournament_players tp
       INNER JOIN players p ON p.id = tp.player_id
       WHERE tp.tournament_id = $1`,
      [localT.id]
    );

    const ovSettings = typeof localT.overlay_settings === 'string'
      ? JSON.parse(localT.overlay_settings || '{}')
      : { ...(localT.overlay_settings || {}) };
    if (ovSettings.logo_url) {
      ovSettings.logo_url = await uploadLocalAssetIfNeeded(ovSettings.logo_url, token, 'logo');
    }

    const uploadedCache = new Map();
    const resolveAsset = async (u) => {
      if (!u) return null;
      if (uploadedCache.has(u)) return uploadedCache.get(u);
      const nu = await uploadLocalAssetIfNeeded(u, token, 'photo');
      uploadedCache.set(u, nu);
      return nu;
    };

    const playersPayload = [];
    for (const rp of pRes.rows) {
      playersPayload.push({
        id: rp.id,
        nickname: rp.nickname,
        default_photo_url: await resolveAsset(rp.default_photo_url),
        custom_photo_url: await resolveAsset(rp.custom_photo_url),
        is_eliminated_after_cutoff: Boolean(rp.is_eliminated_after_cutoff),
        team_name: rp.team_name || null
      });
    }

    const gRes = await pool.query(
      `SELECT * FROM games WHERE tournament_id = $1 ORDER BY COALESCE(table_number, 1) ASC, game_number ASC`,
      [localT.id]
    );

    const gamesPayload = [];
    for (const g of gRes.rows) {
      const [seatR, rndR, bmR, resR, scR] = await Promise.all([
        pool.query('SELECT * FROM game_seating WHERE game_id = $1 ORDER BY position ASC', [g.id]),
        pool.query('SELECT * FROM game_rounds WHERE game_id = $1 ORDER BY round_number ASC', [g.id]),
        pool.query('SELECT * FROM best_move WHERE game_id = $1 LIMIT 1', [g.id]),
        pool.query('SELECT * FROM game_results WHERE game_id = $1 LIMIT 1', [g.id]),
        pool.query('SELECT * FROM game_player_scores WHERE game_id = $1 ORDER BY position ASC', [g.id])
      ]);
      gamesPayload.push({
        id: g.id,
        game_number: g.game_number,
        table_number: g.table_number || 1,
        series_name: g.series_name || null,
        status: g.status || 'not_started',
        seating: seatR.rows,
        rounds: rndR.rows,
        best_move: bmR.rows[0] || null,
        result: resR.rows[0] || null,
        scores: scR.rows
      });
    }

    const snapshot = {
      tournament: {
        ...localT,
        overlay_settings: ovSettings
      },
      players: playersPayload,
      games: gamesPayload
    };

    console.log(`Отправляем слепок в Render (игр: ${gamesPayload.length}, участников: ${playersPayload.length})...`);
    let syncResp;
    for (let attempt = 1; attempt <= 6; attempt++) {
      syncResp = await fetch(REMOTE + '/api/tournaments/sync-full-snapshot', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer ' + token
        },
        body: JSON.stringify(snapshot)
      });
      if (syncResp.status !== 404 && syncResp.status !== 502 && syncResp.status !== 503) break;
      console.log(`  Render ещё завершает деплой (HTTP ${syncResp.status}), ждём 15 сек (попытка ${attempt}/6)...`);
      await new Promise(r => setTimeout(r, 15000));
    }

    const syncJson = await syncResp.json().catch(() => ({}));
    if (!syncResp.ok) {
      throw new Error(`HTTP ${syncResp.status}: ${syncJson.error || 'Не удалось синхронизировать турнир'}`);
    }

    console.log('\n======================================================');
    console.log(`✅ УСПЕШНО! Турнир «${localT.name}» полностью перенесён в облако!`);
    console.log(`   Синхронизировано игр: ${syncJson.synced_games} (подтверждённых с баллами: ${syncJson.confirmed_games})`);
    console.log(`   Ссылка в облаке: ${REMOTE}/admin/tournament.html?id=${localT.id}`);
    console.log('======================================================\n');
    process.exit(0);
  } catch (err) {
    console.error('\n❌ Ошибка выгрузки:', err.message);
    process.exit(1);
  }
})();
