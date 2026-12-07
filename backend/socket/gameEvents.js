const { verifyActiveUserToken, hasGameAccess } = require('../middleware/auth');

module.exports = (io) => {
  // OBS-мосты, изолированные по user.id (чтобы разные клиенты управляли только своим OBS)
  const obsBridgesByUser = new Map();

  // При подключении проверяем JWT (если передан из админки или OBS-моста).
  // Оверлей в OBS подключается без токена в режиме "только чтение" (join_game).
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token || null;
    if (token) {
      socket.user = await verifyActiveUserToken(token);
    } else {
      socket.user = null;
    }
    next();
  });

  async function canWriteGame(socket, gameId) {
    if (!socket.user || !gameId) return false;
    try {
      const allowed = await hasGameAccess(socket.user, gameId);
      return allowed === true;
    } catch {
      return false;
    }
  }

  io.on('connection', (socket) => {
    const roleTag = socket.user ? `user:${socket.user.username}` : 'readonly/overlay';
    console.log(`✅ Client connected: ${socket.id} (${roleTag})`);

    let currentGameRoom = null;

    if (socket.user) {
      socket.join(`user_admin_${socket.user.id}`);
    }

    // Позволяем OBS-мосту авторизоваться после ввода логина/пароля без перезагрузки страницы
    socket.on('authenticate', async (data, cb) => {
      const user = await verifyActiveUserToken(data?.token);
      if (!user) {
        if (typeof cb === 'function') cb({ ok: false, error: 'Недействительный токен или подписка истекла' });
        return;
      }
      socket.user = user;
      socket.join(`user_admin_${user.id}`);
      if (typeof cb === 'function') cb({ ok: true, user });
    });

    // Подключение к комнате игры (разрешено всем, включая оверлей в OBS)
    socket.on('join_game', (gameId) => {
      if (!gameId) return;
      if (currentGameRoom) {
        socket.leave(currentGameRoom);
      }

      const roomName = `game_${gameId}`;
      socket.join(roomName);
      currentGameRoom = roomName;
      console.log(`📺 Client ${socket.id} joined game ${gameId}`);

      socket.emit('joined_game', { gameId, roomName });
    });

    // 🔁 Управляющие события игры (ТОЛЬКО для авторизованных ведущих с доступом к турниру)
    socket.on('game_updated', async (data) => {
      if (!data || !data.gameId) return;
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to(`game_${data.gameId}`).emit('game_updated', { type: 'full_update', data });
    });

    socket.on('roles_updated', async (data) => {
      if (!data || !data.gameId) return;
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to(`game_${data.gameId}`).emit('game_updated', { type: 'roles_updated', data });
    });

    socket.on('roles_changed', async (data) => {
      if (!data || !data.gameId) return;
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to(`game_${data.gameId}`).emit('roles_changed', {
        gameId: data.gameId,
        positions: data.positions || []
      });
    });

    socket.on('best_move_set', async (data) => {
      if (!data || !data.gameId) return;
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to(`game_${data.gameId}`).emit('game_updated', { type: 'best_move_set', data });
    });

    socket.on('nominees_updated', async (data) => {
      if (!data || !data.gameId) return;
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to(`game_${data.gameId}`).emit('game_updated', { type: 'nominees_updated', data });
    });

    socket.on('round_added', async (data) => {
      if (!data || !data.gameId) return;
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to(`game_${data.gameId}`).emit('game_updated', { type: 'round_added', data });
    });

    socket.on('player_eliminated', async (data) => {
      if (!data || !data.gameId) return;
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to(`game_${data.gameId}`).emit('game_updated', { type: 'player_eliminated', data });
    });

    socket.on('game_scores_confirmed', async (data) => {
      if (!data || !data.gameId) return;
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to(`game_${data.gameId}`).emit('game_scores_confirmed', {
        gameId: data.gameId,
        tournamentId: data.tournamentId
      });
    });

    socket.on('show_tournament_standings', async (data) => {
      if (!data || !data.gameId || !data.tournamentId) return;
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to(`game_${data.gameId}`).emit('show_tournament_standings', {
        gameId: data.gameId,
        tournamentId: data.tournamentId
      });
    });

    socket.on('hide_results_overlay', async (data) => {
      if (!data || !data.gameId) return;
      if (!(await canWriteGame(socket, data.gameId))) return;
      io.to(`game_${data.gameId}`).emit('hide_results_overlay', { gameId: data.gameId });
    });

    socket.on('switch_overlay_game', async (data) => {
      if (!data || !data.currentGameId || !data.nextGameNumber) return;
      if (!(await canWriteGame(socket, data.currentGameId))) return;
      io.to(`game_${data.currentGameId}`).emit('switch_overlay_game', {
        tournamentId: data.tournamentId,
        currentGameId: data.currentGameId,
        nextGameNumber: data.nextGameNumber
      });
    });

    // ========== OBS BRIDGE (изолированный по пользователю) ==========

    socket.on('obs_bridge_register', (payload, cb) => {
      if (!socket.user) {
        if (typeof cb === 'function') cb({ ok: false, error: 'Требуется вход в аккаунт' });
        socket.emit('obs_auth_required');
        return;
      }
      obsBridgesByUser.set(socket.user.id, socket.id);
      console.log(`🔗 OBS Bridge registered for ${socket.user.username}: ${socket.id}`);
      if (typeof cb === 'function') cb({ ok: true, username: socket.user.username });
    });

    socket.on('obs_command', (data) => {
      if (!socket.user) return;
      const bridgeId = obsBridgesByUser.get(socket.user.id);
      if (bridgeId) {
        io.to(bridgeId).emit('obs_command', data);
      } else {
        socket.emit('obs_status', { connected: false });
      }
    });

    socket.on('obs_status', (data) => {
      if (!socket.user) return;
      if (obsBridgesByUser.get(socket.user.id) !== socket.id) return;
      socket.to(`user_admin_${socket.user.id}`).emit('obs_status', data);
    });

    socket.on('obs_scene_changed', (data) => {
      if (!socket.user) return;
      if (obsBridgesByUser.get(socket.user.id) !== socket.id) return;
      socket.to(`user_admin_${socket.user.id}`).emit('obs_scene_changed', data);
    });

    // ========== /OBS BRIDGE ==========

    socket.on('disconnect', () => {
      if (socket.user && obsBridgesByUser.get(socket.user.id) === socket.id) {
        obsBridgesByUser.delete(socket.user.id);
        console.log(`🔗 OBS Bridge disconnected for ${socket.user.username}`);
        io.to(`user_admin_${socket.user.id}`).emit('obs_status', { connected: false });
      }
      console.log(`❌ Client disconnected: ${socket.id}`);
    });
  });
};
