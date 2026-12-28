const { verifyActiveUserToken, hasGameAccess, hasTournamentAccess } = require('../middleware/auth');
const pool = require('../config/database');
const { updateTournamentYoutubeWatch, resolveVkVideoLiveBootstrap } = require('../utils/liveChatPoller');
const { updateTournamentDonationWatch, emitDonationToTournament } = require('../utils/donationAlertsPoller');

const obsBridgesByUser = new Map();
const obsLastStatusByUser = new Map();

function setupGameEvents(io) {
  io.use(async (socket, next) => {
    const token = socket.handshake.auth && socket.handshake.auth.token;
    if (token) {
      socket.user = await verifyActiveUserToken(token);
    } else {
      socket.user = null;
    }
    next();
  });

  async function canWriteGame(socket, gameId) {
    if (!socket.user || !gameId) return false;
    const gRes = await pool.query('SELECT tournament_id FROM games WHERE id = $1', [gameId]);
    if (!gRes.rows.length) return false;
    return Boolean(await hasTournamentAccess(socket.user, gRes.rows[0].tournament_id, ['owner', 'manager', 'judge']));
  }

  async function canControlOverlayScreen(socket, gameId) {
    if (!socket.user || !gameId) return false;
    const gRes = await pool.query('SELECT tournament_id FROM games WHERE id = $1', [gameId]);
    if (!gRes.rows.length) return false;
    return Boolean(await hasTournamentAccess(socket.user, gRes.rows[0].tournament_id, ['owner', 'manager', 'judge', 'caster']));
  }

  io.on('connection', (socket) => {
    if (socket.user) {
      socket.join('user_admin_' + socket.user.id);
      const cached = obsLastStatusByUser.get(socket.user.id);
      if (cached) socket.emit('obs_status', cached);
    }

    socket.on('authenticate', async (token, ack) => {
      const prevUser = socket.user;
      const user = await verifyActiveUserToken(token);
      if (prevUser && (!user || prevUser.id !== user.id)) {
        socket.leave('user_admin_' + prevUser.id);
        if (socket.isObsBridge) {
          const prevSet = obsBridgesByUser.get(prevUser.id);
          if (prevSet) {
            prevSet.delete(socket.id);
            if (prevSet.size === 0) obsBridgesByUser.delete(prevUser.id);
          }
          socket.isObsBridge = false;
        }
      }
      socket.user = user;
      if (user) {
        socket.join('user_admin_' + user.id);
        const cached = obsLastStatusByUser.get(user.id);
        if (cached) socket.emit('obs_status', cached);
      }
      if (typeof ack === 'function') ack({ ok: Boolean(user) });
    });

    socket.on('join_game', (gameId) => {
      if (typeof gameId !== 'string' || !gameId || gameId.length > 64) return;
      socket.join('game_' + gameId);
    });

    socket.on('join_scene_overlay', async (payload = {}) => {
      const tid = String(payload.tournamentId || '').trim();
      if (!tid || tid.length > 64) return;
      socket.join('scene_t_' + tid);
      try {
        const r = await pool.query('SELECT scene_layouts, overlay_settings FROM tournaments WHERE id = $1', [tid]);
        if (!r.rows.length) return;
        const ytUrl = r.rows[0]?.scene_layouts?.chat?.youtube_url || '';
        updateTournamentYoutubeWatch(io, tid, ytUrl);
        const ov = r.rows[0]?.overlay_settings || {};
        if (ov.da_token) updateTournamentDonationWatch(io, tid, ov.da_token, ov.da_enabled !== false);
      } catch (_) {}
    });

    let vkResolveBurst = { count: 0, resetAt: 0 };
    socket.on('resolve_vklive_chat', async (payload = {}, ack) => {
      const now = Date.now();
      if (now >= vkResolveBurst.resetAt) vkResolveBurst = { count: 0, resetAt: now + 60000 };
      vkResolveBurst.count += 1;
      if (vkResolveBurst.count > 12) {
        if (typeof ack === 'function') ack({ ok: false, error: 'Слишком частые запросы VK Live' });
        return;
      }
      try {
        const info = await resolveVkVideoLiveBootstrap(payload.channel || '');
        if (typeof ack === 'function') ack({ ok: Boolean(info), data: info });
      } catch (err) {
        if (typeof ack === 'function') ack({ ok: false, error: err.message });
      }
    });

    socket.on('sync_youtube_chat_watch', async (payload = {}) => {
      if (!socket.user) return;
      const tid = String(payload.tournamentId || '').trim();
      if (!tid) return;
      if (!(await hasTournamentAccess(socket.user, tid))) return;
      updateTournamentYoutubeWatch(io, tid, payload.youtubeUrl || '');
    });

    socket.on('send_test_chat', async (payload = {}) => {
      if (!socket.user) return;
      const tid = String(payload.tournamentId || '').trim();
      if (!tid) return;
      if (!(await hasTournamentAccess(socket.user, tid))) return;
      const samplePlatforms = ['twitch', 'youtube', 'vk'];
      const p = samplePlatforms[Math.floor(Math.random() * samplePlatforms.length)];
      const txt = String(payload.text || 'Чистейший эфир 30 FPS! Шериф вскрывается с проверкой 7 красная!').slice(0, 280);
      io.to('scene_t_' + tid).emit('live_chat_message', {
        id: 'test_' + Date.now() + '_' + Math.random(),
        platform: p,
        author: String(payload.author || (p === 'vk' ? 'VK_Зритель' : (p === 'youtube' ? 'MafLegend_YT' : 'TwitchCaster'))).slice(0, 60),
        color: p === 'vk' ? '#3B82F6' : (p === 'youtube' ? '#FF5A52' : '#B784FF'),
        text: txt,
        parts: [{ t: 'text', v: txt }],
        ts: Date.now()
      });
    });

    socket.on('send_test_donation', async (payload = {}) => {
      if (!socket.user) return;
      const tid = String(payload.tournamentId || '').trim();
      if (!tid) return;
      if (!(await hasTournamentAccess(socket.user, tid))) return;
      emitDonationToTournament(io, tid, {
        username: payload.username || 'MafLegend_VIP',
        amount: payload.amount || '1 500',
        currency: payload.currency || 'BYN',
        message: payload.message || 'Лучшему столу за красивую игру и точную проверку шерифа!',
        isTest: true
      });
    });

    socket.on('trigger_stinger', async (payload = {}) => {
      if (!socket.user) return;
      const tid = String(payload.tournamentId || '').trim();
      if (tid && !(await hasTournamentAccess(socket.user, tid))) return;
      const allowedVariants = ['diagonal_blade', 'camera_shutter', 'twin_chevrons', 'obsidian_eclipse'];
      const variant = allowedVariants.includes(payload.variant) ? payload.variant : '';
      const packet = {
        tournamentId: tid,
        table: Number(payload.table) || 1,
        style: payload.style === 'day_night' ? 'day_night' : 'major',
        variant,
        durationMs: Number(payload.durationMs) || (payload.style === 'day_night' ? 560 : 1200),
        cutMs: Number(payload.cutMs) || (payload.style === 'day_night' ? 250 : 600),
        title: String(payload.title || '').slice(0, 90),
        subtitle: String(payload.subtitle || '').slice(0, 60),
        logoUrl: String(payload.logoUrl || '').slice(0, 500),
        ts: Date.now()
      };
      if (tid) io.to('scene_t_' + tid).emit('stinger_play', packet);
      io.to('user_admin_' + socket.user.id).emit('stinger_play', packet);
    });

    // ================== ЖИВЫЕ СОБЫТИЯ ОВЕРЛЕЯ ИГРЫ В РЕАЛЬНОМ ВРЕМЕНИ ==================
    socket.on('game_updated', async (data = {}) => {
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to('game_' + data.gameId).emit('game_updated', data);
      io.to('game_' + data.gameId).emit('overlay_update', { type: 'full_reload', gameId: data.gameId });
    });

    socket.on('roles_changed', async (data = {}) => {
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to('game_' + data.gameId).emit('roles_changed', data);
      io.to('game_' + data.gameId).emit('game_updated', data);
    });

    socket.on('switch_overlay_game', async (data = {}) => {
      const gid = data.currentGameId || data.gameId;
      if (!(await canWriteGame(socket, gid))) return;
      io.to('game_' + gid).emit('switch_overlay_game', data);
      if (data.tournamentId) {
        io.to('scene_t_' + data.tournamentId).emit('tournament_meta_updated', {
          tournamentId: data.tournamentId,
          nextGameNumber: data.nextGameNumber || null,
          table: data.table || null
        });
      }
    });

    socket.on('hide_results_overlay', async (data = {}) => {
      if (!(await canControlOverlayScreen(socket, data.gameId))) return;
      io.to('game_' + data.gameId).emit('hide_results_overlay', data);
    });

    socket.on('studio_player_dossier', async (data = {}) => {
      const tid = String(data.tournamentId || '').trim();
      if (!socket.user || !tid) return;
      if (!(await hasTournamentAccess(socket.user, tid))) return;
      io.to('scene_t_' + tid).emit('studio_player_dossier', data);
    });

    socket.on('show_team_standings', async (data = {}) => {
      if (!(await canControlOverlayScreen(socket, data.gameId))) return;
      io.to('game_' + data.gameId).emit('show_team_standings', data);
    });

    socket.on('show_tournament_standings', async (data = {}) => {
      if (!(await canControlOverlayScreen(socket, data.gameId))) return;
      io.to('game_' + data.gameId).emit('show_tournament_standings', data);
    });

    socket.on('show_tournament_awards', async (data = {}) => {
      if (!(await canControlOverlayScreen(socket, data.gameId))) return;
      io.to('game_' + data.gameId).emit('show_tournament_awards', data);
    });

    socket.on('round_added', async (data = {}) => {
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to('game_' + data.gameId).emit('game_updated', data);
    });

    socket.on('player_status_changed', async (data = {}) => {
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to('game_' + data.gameId).emit('game_updated', data);
    });

    socket.on('best_move_declared', async (data = {}) => {
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to('game_' + data.gameId).emit('game_updated', data);
    });

    socket.on('scores_updated', async (data = {}) => {
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to('game_' + data.gameId).emit('game_updated', data);
    });

    // ================== МОСТ OBS STUDIO DOCK (v28/v29) ==================
    socket.on('obs_bridge_register', (info = {}) => {
      if (!socket.user) return;
      const uid = socket.user.id;
      socket.isObsBridge = true;
      if (!obsBridgesByUser.has(uid)) obsBridgesByUser.set(uid, new Set());
      obsBridgesByUser.get(uid).add(socket.id);

      const snapshot = {
        bridgeOnline: true,
        obsConnected: Boolean(info.obsConnected),
        currentScene: info.currentScene || null,
        scenes: Array.isArray(info.scenes) ? info.scenes : [],
        inputs: Array.isArray(info.inputs) ? info.inputs : [],
        audioInputs: Array.isArray(info.audioInputs) ? info.audioInputs : [],
        videoSettings: info.videoSettings || null,
        cutTransitionName: info.cutTransitionName || null,
        streaming: Boolean(info.streaming),
        recording: Boolean(info.recording),
        lastError: info.lastError || null,
        bridgeVersion: info.bridgeVersion || 28,
        updatedAt: Date.now()
      };
      obsLastStatusByUser.set(uid, snapshot);
      io.to('user_admin_' + uid).emit('obs_status', snapshot);
    });

    socket.on('obs_status', (state = {}) => {
      if (!socket.user) return;
      const uid = socket.user.id;
      const prev = obsLastStatusByUser.get(uid) || {};
      const next = { ...prev, ...state, bridgeOnline: true, obsConnected: Boolean(state.obsConnected), updatedAt: Date.now() };
      obsLastStatusByUser.set(uid, next);
      io.to('user_admin_' + uid).emit('obs_status', next);
    });

    socket.on('obs_telemetry_patch', (patch = {}) => {
      if (!socket.user) return;
      const uid = socket.user.id;
      const prev = obsLastStatusByUser.get(uid) || { bridgeOnline: true };
      const next = { ...prev, ...patch, bridgeOnline: true, updatedAt: Date.now() };
      obsLastStatusByUser.set(uid, next);
      io.to('user_admin_' + uid).emit('obs_status', next);
      io.to('user_admin_' + uid).emit('obs_telemetry', next);
    });

    socket.on('obs_command', (cmd = {}) => {
      if (!socket.user) return;
      io.to('user_admin_' + socket.user.id).emit('obs_execute', cmd);
    });

    socket.on('obs_rpc', (payload = {}, ack) => {
      const reqId = payload && payload.reqId ? payload.reqId : null;
      const replyBoth = (resObj) => {
        if (typeof ack === 'function') ack(resObj);
        if (reqId) socket.emit('obs_rpc_result', { reqId, ...resObj });
      };

      if (!socket.user) return replyBoth({ ok: false, error: 'Не авторизован' });
      const uid = socket.user.id;
      if (payload && payload.method === 'ping_status') {
        const cached = obsLastStatusByUser.get(uid) || { bridgeOnline: false, obsConnected: false };
        socket.emit('obs_status', cached);
        return replyBoth({ ok: true, data: cached });
      }

      const bridges = obsBridgesByUser.get(uid);
      if (!bridges || bridges.size === 0) {
        return replyBoth({ ok: false, error: 'Док-панель OBS не открыта в OBS Studio' });
      }
      const bridgeSocketId = Array.from(bridges)[bridges.size - 1];
      const bridgeSock = io.sockets.sockets.get(bridgeSocketId);
      if (!bridgeSock) {
        bridges.delete(bridgeSocketId);
        return replyBoth({ ok: false, error: 'Связь с Док-панелью OBS потеряна' });
      }

      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        replyBoth({ ok: false, error: 'OBS не ответил вовремя (проверьте панель OBS Bridge)' });
      }, 8000);

      bridgeSock.emit('obs_rpc_exec', payload, (bridgeRes) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        replyBoth(bridgeRes || { ok: false, error: 'Пустой ответ от OBS Bridge' });
      });
    });

    socket.on('disconnect', () => {
      if (socket.isObsBridge && socket.user) {
        const uid = socket.user.id;
        const set = obsBridgesByUser.get(uid);
        if (set) {
          set.delete(socket.id);
          if (set.size === 0) {
            obsBridgesByUser.delete(uid);
            const offlineSnap = { bridgeOnline: false, obsConnected: false, updatedAt: Date.now() };
            obsLastStatusByUser.set(uid, offlineSnap);
            io.to('user_admin_' + uid).emit('obs_status', offlineSnap);
          }
        }
      }
    });
  });
}

module.exports = setupGameEvents;
