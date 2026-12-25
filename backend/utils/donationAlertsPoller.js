// Серверный коннектор DonationAlerts (Родной протокол виджета Socket.IO EIO=3 + OAuth fallback)
// Мгновенно принимает как новые донаты, так и кнопку «Повторить сообщение» из панели DonationAlerts!

const watchers = new Map(); // tournamentId -> state

const DEFAULT_SOCKET_HOSTS = [
  'wss://socket.donationalerts.com/socket.io/?EIO=3&transport=websocket',
  'wss://socket11.donationalerts.com/socket.io/?EIO=3&transport=websocket',
  'wss://socket10.donationalerts.com/socket.io/?EIO=3&transport=websocket'
];

function extractToken(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const mUrl = s.match(/[?&]token=([A-Za-z0-9_\-\.]+)/i);
  if (mUrl) return mUrl[1];
  return s.replace(/^Bearer\s+/i, '').trim();
}

function emitDonationToTournament(io, tournamentId, payload) {
  if (!io || !tournamentId) return;
  const clean = {
    id: String(payload.id || ('da_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7))),
    tournamentId,
    username: String(payload.username || 'Аноним').slice(0, 80),
    amount: payload.amount !== undefined && payload.amount !== null ? String(payload.amount) : '',
    currency: String(payload.currency || 'RUB').toUpperCase().slice(0, 8),
    message: String(payload.message || '').slice(0, 320),
    isTest: Boolean(payload.isTest),
    ts: Date.now()
  };
  io.to('scene_t_' + tournamentId).emit('donation_alert', clean);
}

async function discoverWidgetSocketUrl(token) {
  const urls = [
    'https://www.donationalerts.com/widget/alerts?group_id=1&token=' + encodeURIComponent(token),
    'https://www.donationalerts.com/widget/alerts?token=' + encodeURIComponent(token)
  ];
  for (const pageUrl of urls) {
    try {
      const resp = await fetch(pageUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml'
        }
      });
      if (!resp.ok) continue;
      const html = await resp.text();
      // Ищем io('wss://socketXX.donationalerts.com:443') или аналогичный хост в коде виджета
      const m = html.match(/io\(\s*['"](wss?:\/\/[^'"]+)['"]/i) || html.match(/(wss?:\/\/socket[0-9a-z.-]*donationalerts\.[a-z]+(?::\d+)?)/i);
      if (m && m[1]) {
        let base = m[1].trim().replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:').replace(/\/$/, '');
        // Если домен .ru не резолвится из некоторых сетей, дублируем .com
        base = base.replace(/\.donationalerts\.ru\b/i, '.donationalerts.com');
        if (!base.includes('/socket.io/')) base += '/socket.io/?EIO=3&transport=websocket';
        return base;
      }
    } catch (_) {}
  }
  return DEFAULT_SOCKET_HOSTS[0];
}

function stopWatcher(tournamentId) {
  const prev = watchers.get(tournamentId);
  if (!prev) return;
  prev.stopped = true;
  if (prev.reconnectTimer) clearTimeout(prev.reconnectTimer);
  if (prev.pingTimer) clearInterval(prev.pingTimer);
  if (prev.ws) {
    try { prev.ws.close(); } catch (_) {}
  }
  watchers.delete(tournamentId);
}

function startWidgetSocketLoop(state, io, tournamentId) {
  if (state.stopped || typeof WebSocket === 'undefined') return;

  (async () => {
    try {
      const wsUrl = await discoverWidgetSocketUrl(state.token);
      if (state.stopped) return;

      const ws = new WebSocket(wsUrl);
      state.ws = ws;
      let registered = false;

      const sendAddUser = () => {
        if (registered || ws.readyState !== 1) return;
        registered = true;
        // Регистрируемся и как alert_widget (ловит кнопку «Повторить» и тесты из панели DA!), и как minor
        ws.send('42' + JSON.stringify(['add-user', { token: state.token, type: 'alert_widget' }]));
        setTimeout(() => {
          try {
            if (ws.readyState === 1) {
              ws.send('42' + JSON.stringify(['add-user', { token: state.token, type: 'minor' }]));
            }
          } catch (_) {}
        }, 250);
      };

      ws.addEventListener('open', () => {
        if (state.stopped) { try { ws.close(); } catch (_) {} return; }
        state.failCount = 0;
      });

      ws.addEventListener('message', (ev) => {
        if (state.stopped) return;
        const raw = typeof ev.data === 'string' ? ev.data : String(ev.data || '');
        if (!raw) return;

        // Engine.IO v3 open packet: 0{"sid":"...","pingInterval":25000}
        if (raw[0] === '0') {
          let pingMs = 22000;
          try {
            const info = JSON.parse(raw.slice(1));
            if (info && info.pingInterval) pingMs = Math.max(8000, Number(info.pingInterval) - 3000);
          } catch (_) {}
          if (state.pingTimer) clearInterval(state.pingTimer);
          state.pingTimer = setInterval(() => {
            try { if (ws.readyState === 1) ws.send('2'); } catch (_) {}
          }, pingMs);
          sendAddUser();
          return;
        }

        // Socket.IO connect ack
        if (raw === '40' || raw.startsWith('40,')) {
          sendAddUser();
          return;
        }

        // Engine.IO pong
        if (raw === '3') return;

        // Socket.IO event packet: 42["donation", "{...}"]
        if (raw.startsWith('42')) {
          let arr = null;
          try { arr = JSON.parse(raw.slice(2)); } catch (_) { return; }
          if (!Array.isArray(arr) || arr.length < 2) return;
          const eventName = arr[0];
          let data = arr[1];
          if (typeof data === 'string') {
            try { data = JSON.parse(data); } catch (_) { return; }
          }
          if (!data || typeof data !== 'object') return;

          if (eventName === 'donation') {
            // Разрешаем только денежные донаты и тестовые/повторные оповещения (alert_type 1 или не задан)
            if (data.alert_type && String(data.alert_type) !== '1' && !data._is_test_alert) return;

            // Короткий анти-дубль 1500 мс (т.к. мы подписаны на alert_widget + minor, одно событие может прийти дважды подряд за 10 мс,
            // НО если стример нажал «Повторить» через 2+ секунды — оно ОБЯЗАТЕЛЬНО покажется снова!)
            const sig = String(data.id || '') + '|' + String(data.username || '') + '|' + String(data.amount || '') + '|' + String(data.message || '');
            const now = Date.now();
            const prevTs = state.recentMap.get(sig) || 0;
            if (now - prevTs < 1500) return;
            state.recentMap.set(sig, now);
            if (state.recentMap.size > 120) {
              for (const [k, t] of state.recentMap.entries()) {
                if (now - t > 15000) state.recentMap.delete(k);
              }
            }

            const dispAmount = data.amount_formatted || data.amount || '';
            emitDonationToTournament(io, tournamentId, {
              id: 'da_' + (data.id || now) + '_' + now,
              username: data.username || data.header || 'Зритель',
              amount: dispAmount,
              currency: data.currency || 'RUB',
              message: data.message || '',
              isTest: Boolean(data._is_test_alert)
            });
          }
        }
      });

      const scheduleReconnect = () => {
        if (state.pingTimer) { clearInterval(state.pingTimer); state.pingTimer = null; }
        if (state.stopped) return;
        state.failCount = Math.min(8, (state.failCount || 0) + 1);
        const delay = Math.min(25000, 2500 * state.failCount);
        state.reconnectTimer = setTimeout(() => startWidgetSocketLoop(state, io, tournamentId), delay);
      };

      ws.addEventListener('close', scheduleReconnect);
      ws.addEventListener('error', () => { try { ws.close(); } catch (_) {} });
    } catch (_) {
      if (state.stopped) return;
      state.failCount = Math.min(8, (state.failCount || 0) + 1);
      const delay = Math.min(30000, 3500 * state.failCount);
      state.reconnectTimer = setTimeout(() => startWidgetSocketLoop(state, io, tournamentId), delay);
    }
  })();
}

function updateTournamentDonationWatch(io, tournamentId, rawToken, enabled = true) {
  if (!tournamentId || !io) return;
  const token = enabled === false ? '' : extractToken(rawToken);
  const prev = watchers.get(tournamentId);
  if (!token) {
    stopWatcher(tournamentId);
    return;
  }
  if (prev && prev.token === token && !prev.stopped) return;
  stopWatcher(tournamentId);
  const state = {
    token,
    ws: null,
    pingTimer: null,
    reconnectTimer: null,
    stopped: false,
    failCount: 0,
    recentMap: new Map()
  };
  watchers.set(tournamentId, state);
  startWidgetSocketLoop(state, io, tournamentId);
}

module.exports = {
  updateTournamentDonationWatch,
  emitDonationToTournament
};
