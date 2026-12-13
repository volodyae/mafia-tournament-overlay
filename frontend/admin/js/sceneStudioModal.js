// Единая студия ТВ-сцен, 60fps Стингеров, Звука сцен и Мультичата (Twitch + YouTube + VK Video Live)
(function() {
  if (window.MafLegendSceneStudio) return;

  const AUTOPILOT_KEY = 'ml_obs_autopilot_cfg_v4';
  const PROFILES = [
    { id: 'stream_commentators', label: 'С комментаторами', sub: '4 сцены', scenes: ['day', 'night', 'comm', 'break'] },
    { id: 'stream_no_comm',      label: 'Без комментаторов', sub: '3 сцены', scenes: ['day', 'night', 'break'] },
    { id: 'stream_judge_mic',    label: 'Судья-комментатор', sub: '4 сцены', scenes: ['day', 'night', 'comm', 'break'] },
    { id: 'plates_only',         label: 'Только плашки', sub: '1 сцена', scenes: ['day'] },
    { id: 'no_stream',           label: 'Без трансляции', sub: 'Протокол', scenes: [] }
  ];

  const SCENE_TABS = [
    { key: 'day',   label: 'День',    obsTitle: 'ML — День' },
    { key: 'night', label: 'Ночь',    obsTitle: 'ML — Ночь' },
    { key: 'comm',  label: 'Студия',  obsTitle: 'ML — Студия' },
    { key: 'break', label: 'Перерыв', obsTitle: 'ML — Перерыв' }
  ];

  function defaultScenes(tableNum) {
    return {
      day: {
        slots: [{ id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0, y: 0, w: 1, h: 1, enabled: true, lock169: true, frameless: true }]
      },
      night: {
        slots: [
          { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0.018, y: 0.022, w: 0.706, h: 0.706, enabled: true, lock169: true },
          { id: 'comm_cam', role: 'comm_cam', label: 'Комментаторы', x: 0.738, y: 0.022, w: 0.244, h: 0.244, enabled: true, lock169: true },
          { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.738, y: 0.280, w: 0.244, h: 0.448, enabled: true, lock169: false }
        ]
      },
      comm: {
        slots: [
          { id: 'comm_cam', role: 'comm_cam', label: 'Студия аналитики', x: 0.024, y: 0.092, w: 0.656, h: 0.656, enabled: true, lock169: true },
          { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0.696, y: 0.092, w: 0.280, h: 0.280, enabled: true, lock169: true },
          { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.696, y: 0.390, w: 0.280, h: 0.574, enabled: true, lock169: false }
        ]
      },
      break: {
        slots: [
          { id: 'table_cam', role: 'table_cam', label: 'Зал · Стол ' + tableNum, x: 0.024, y: 0.092, w: 0.656, h: 0.656, enabled: true, lock169: true },
          { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.696, y: 0.092, w: 0.280, h: 0.872, enabled: true, lock169: false }
        ],
        headline: 'СКОРО ПРОДОЛЖИМ',
        break_until_ms: 0
      }
    };
  }

  const css = document.createElement('style');
  css.textContent = [
    '.mls-back { position:fixed; inset:0; z-index:9950; background:rgba(4,5,8,0.84); backdrop-filter:blur(6px); display:none; align-items:center; justify-content:center; padding:12px; }',
    '.mls-back.open { display:flex; }',
    '.mls-win { width:min(1320px, 98vw); height:min(890px, 95vh); background:#0E1016; border:1px solid #232736; border-radius:10px; display:flex; flex-direction:column; overflow:hidden; color:#F1F5F9; box-shadow:0 28px 80px rgba(0,0,0,0.75); }',
    '.mls-top { padding:10px 16px; border-bottom:1px solid #1E2230; display:flex; align-items:center; justify-content:space-between; gap:10px; flex-shrink:0; background:#12151E; }',
    '.mls-status-pill { font-size:11.5px; font-weight:600; padding:3px 10px; border-radius:999px; background:rgba(255,255,255,0.06); color:#94A3B8; }',
    '.mls-status-pill.ok { background:rgba(34,197,94,0.14); color:#4ADE80; border:1px solid rgba(34,197,94,0.34); }',
    '.mls-prof-bar { display:grid; grid-template-columns:repeat(5, 1fr); gap:6px; padding:8px 16px; border-bottom:1px solid #1E2230; background:#0B0D12; flex-shrink:0; }',
    '@media (max-width:900px) { .mls-prof-bar { grid-template-columns:repeat(2, 1fr); } }',
    '.mls-prof-btn { padding:7px 10px; border-radius:6px; border:1px solid #1F2433; background:#131620; color:#CBD5E1; cursor:pointer; text-align:left; display:flex; align-items:center; justify-content:space-between; font-size:12px; font-weight:600; }',
    '.mls-prof-btn.active { border-color:#C41E3A; background:rgba(196,30,58,0.18); color:#fff; }',
    '.mls-prof-btn small { font-size:10px; color:#94A3B8; background:rgba(255,255,255,0.06); padding:1px 5px; border-radius:4px; }',
    '.mls-body { flex:1 1 auto; min-height:0; display:grid; grid-template-columns:1fr 375px; overflow:hidden; }',
    '@media (max-width:980px) { .mls-body { grid-template-columns:1fr; overflow-y:auto; } }',
    '.mls-left { padding:12px 16px; display:flex; flex-direction:column; gap:10px; min-height:0; overflow-y:auto; }',
    '.mls-toolbar { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }',
    '.mls-tabs { display:inline-flex; gap:4px; background:#090B10; padding:3px; border-radius:7px; border:1px solid #1E2230; }',
    '.mls-tab { height:28px; padding:0 12px; border-radius:5px; border:0; background:transparent; color:#94A3B8; font-size:12px; font-weight:600; cursor:pointer; }',
    '.mls-tab.active { background:#C41E3A; color:#fff; }',
    '.mls-stage-wrap { flex:1 1 auto; display:flex; align-items:center; justify-content:center; min-height:300px; background:#07080C; border:1px solid #1D2130; border-radius:8px; padding:12px; position:relative; }',
    '.mls-canvas { width:100%; max-width:820px; aspect-ratio:16 / 9; background:radial-gradient(circle at 18% 12%, rgba(196,30,58,0.15), transparent 55%), #0B0D14; border:1px solid #2A3042; position:relative; overflow:hidden; user-select:none; }',
    '.mls-guide-v, .mls-guide-h { position:absolute; pointer-events:none; z-index:40; display:none; }',
    '.mls-guide-v { top:0; bottom:0; width:1px; background:#E5A93C; box-shadow:0 0 6px #E5A33C; }',
    '.mls-guide-h { left:0; right:0; height:1px; background:#E5A93C; box-shadow:0 0 6px #E5A33C; }',
    '.mls-cards-zone { position:absolute; left:1.6%; right:1.6%; bottom:1.6%; height:22.5%; border:1px dashed rgba(229,169,60,0.38); background:rgba(229,169,60,0.05); display:flex; align-items:center; justify-content:center; font-size:11px; color:rgba(229,169,60,0.82); pointer-events:none; z-index:4; }',
    '.mls-slot { position:absolute; border:1.5px solid #E5A93C; background:rgba(17,21,32,0.82); color:#F8FAFC; display:flex; flex-direction:column; align-items:center; justify-content:center; cursor:move; z-index:10; clip-path:polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px); }',
    '.mls-slot.active { border-color:#C41E3A; box-shadow:inset 0 0 0 1px #C41E3A; z-index:15; }',
    '.mls-slot-title { font-size:12px; font-weight:700; pointer-events:none; }',
    '.mls-slot-dim { font-size:10.5px; color:#94A3B8; font-variant-numeric:tabular-nums; pointer-events:none; margin-top:2px; }',
    '.mls-handle { position:absolute; right:0; bottom:0; width:15px; height:15px; background:#C41E3A; cursor:nwse-resize; }',
    '.mls-right { border-left:1px solid #1E2230; background:#11131B; padding:14px; overflow-y:auto; display:flex; flex-direction:column; gap:12px; min-height:0; }',
    '.mls-sec-title { font-size:11px; font-weight:700; text-transform:uppercase; letter-spacing:0.08em; color:#E5A93C; margin-bottom:2px; }',
    '.mls-fg { display:flex; flex-direction:column; gap:4px; }',
    '.mls-fg label { font-size:11.5px; color:#CBD5E1; font-weight:500; display:flex; justify-content:space-between; align-items:center; }',
    '.mls-inp, .mls-sel { width:100%; height:31px; border-radius:6px; border:1px solid #252A3A; background:#090B10; color:#F8FAFC; padding:0 9px; font-size:12px; }',
    '.mls-inp:focus, .mls-sel:focus { outline:none; border-color:#C41E3A; }',
    '.mls-btn { height:31px; padding:0 11px; border-radius:6px; border:1px solid #282E40; background:#171A24; color:#E2E8F0; font-size:12px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:6px; white-space:nowrap; flex-shrink:0; }',
    '.mls-btn:hover { border-color:#3B435B; color:#fff; }',
    '.mls-btn.primary { background:#C41E3A; border-color:#D93854; color:#fff; }',
    '.mls-foot { padding:10px 16px; border-top:1px solid #1E2230; background:#12151E; display:grid; grid-template-columns:minmax(0, 1fr) auto; align-items:center; gap:12px; flex-shrink:0; }',
    '.mls-foot-left { display:flex; align-items:center; gap:8px; min-width:0; overflow:hidden; }',
    '.mls-foot-msg { font-size:11.5px; color:#94A3B8; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }',
    '.mls-foot-right { display:flex; align-items:center; gap:8px; flex-shrink:0; }'
  ].join('\n');
  document.head.appendChild(css);

  let state = {
    open: false,
    tournamentId: '',
    tournamentName: '',
    logoUrl: '',
    totalTables: 1,
    tableNum: 1,
    activeScene: 'night',
    selectedSlotId: 'table_cam',
    snapEnabled: true,
    lock169Global: true,
    profile: 'stream_commentators',
    buildMode: 'safe_ml',
    obs: {
      obsConnected: false,
      bridgeOnline: false,
      scenes: [],
      inputs: [],
      audioInputs: [],
      videoSettings: { baseWidth: 2560, baseHeight: 1440 }
    },
    sources: {
      table_cam: '',
      comm_cam: '',
      chat_source: '',
      table_audio: '',
      comm_mic: '',
      bg_music: '',
      bg_music_db: -18,
      night_delay_sec: 1.5
    },
    stinger: {
      major_ms: 1200,
      dn_ms: 600
    },
    chat: {
      mode: 'builtin',
      twitch_channel: '',
      youtube_url: '',
      vk_channel: '',
      widget_url: ''
    },
    auto_logo_palette: true,
    hide_standings: false,
    cut_radius: 14,
    scenes: defaultScenes(1)
  };

  let sock = null;
  let backEl = null;

  function loadLocalSources() {
    try {
      const aCfg = JSON.parse(localStorage.getItem(AUTOPILOT_KEY) || '{}');
      if (aCfg.profile) state.profile = aCfg.profile;
      if (typeof aCfg.nightDelaySec === 'number') state.sources.night_delay_sec = aCfg.nightDelaySec;
      if (aCfg.tableAudioInput) state.sources.table_audio = aCfg.tableAudioInput;
      if (aCfg.judgeMicInput) state.sources.comm_mic = aCfg.judgeMicInput;
      const sCfg = JSON.parse(localStorage.getItem('ml_scene_studio_sources_v3') || '{}');
      state.sources = { ...state.sources, ...sCfg };
    } catch (_) {}
  }

  function saveLocalSources() {
    localStorage.setItem('ml_scene_studio_sources_v3', JSON.stringify(state.sources));
    try {
      const prev = JSON.parse(localStorage.getItem(AUTOPILOT_KEY) || '{}');
      const next = {
        ...prev,
        profile: state.profile,
        nightDelaySec: Number(state.sources.night_delay_sec) || 0,
        tableAudioInput: state.sources.table_audio || '',
        judgeMicInput: state.sources.comm_mic || '',
        majorStingerMs: Number(state.stinger.major_ms) || 1500,
        dnStingerMs: Number(state.stinger.dn_ms) || 560
      };
      localStorage.setItem(AUTOPILOT_KEY, JSON.stringify(next));
      window.dispatchEvent(new CustomEvent('ml:obs-profile-changed', { detail: next }));
    } catch (_) {}
  }

  function ensureSocket() {
    const shared = window.gameSocket || window.socket;
    if (shared) sock = shared;
    else if (!sock && window.io) {
      const socketUrl = (window.OVERLAY_CONFIG && window.OVERLAY_CONFIG.SOCKET_URL) || location.origin;
      sock = window.io(socketUrl, { auth: { token: API.getToken() }, transports: ['websocket', 'polling'] });
    }
    if (!sock || sock._mlsBoundV28) return;
    sock._mlsBoundV28 = true;

    const tok = API.getToken();
    if (tok) sock.emit('authenticate', tok);

    sock.on('obs_status', (st) => {
      if (!st) return;
      state.obs = { ...state.obs, ...st, videoSettings: st.videoSettings || state.obs.videoSettings };
      autoGuessSources();
      if (state.open) updateObsStatusBadge();
    });
  }

  function autoGuessSources() {
    const ins = state.obs.inputs || [];
    const aud = state.obs.audioInputs || [];
    if (!state.sources.table_cam) {
      const g = ins.find(n => /стол|table|srt|зал/i.test(n));
      if (g) state.sources.table_cam = g;
    }
    if (!state.sources.comm_cam || /^фон|bg|муз|микрофон|mic/i.test(state.sources.comm_cam)) {
      const g = ins.find(n => !(/фон|bg|муз|music|микрофон|mic|звук/i.test(n)) && (/веб|cam|комм|comm|студ/i.test(n)));
      if (g) state.sources.comm_cam = g;
    }
    if (!state.sources.table_audio) {
      const g = aud.find(n => /стол|table|srt/i.test(n));
      if (g) state.sources.table_audio = g;
    }
    if (!state.sources.comm_mic) {
      const g = aud.find(n => /микрофон|mic|комм|петли/i.test(n));
      if (g) state.sources.comm_mic = g;
    }
    if (!state.sources.bg_music) {
      const g = aud.find(n => /муз|music|фонов|audio|media|ночь/i.test(n));
      if (g) state.sources.bg_music = g;
    }
  }

  function callObsRpc(method, extra = {}) {
    ensureSocket();
    return new Promise((resolve) => {
      if (!sock) return resolve({ ok: false, error: 'Сокет не подключён' });
      const reqId = 'rpc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      let done = false;
      const finish = (res) => { if (!done) { done = true; resolve(res || { ok: false, error: 'Нет ответа' }); } };
      const timer = setTimeout(() => finish({ ok: false, error: 'Таймаут ответа от OBS Bridge' }), 8500);
      sock.emit('obs_rpc', { reqId, method, ...extra }, (ackRes) => { clearTimeout(timer); finish(ackRes); });
    });
  }

  function buildPayload() {
    return {
      version: 4,
      profile: state.profile,
      cut_radius: Number(state.cut_radius) || 14,
      auto_logo_palette: state.auto_logo_palette !== false,
      hide_standings: Boolean(state.hide_standings),
      stinger: {
        major_ms: Number(state.stinger.major_ms) || 1500,
        dn_ms: Number(state.stinger.dn_ms) || 560
      },
      chat: {
        mode: state.chat.mode || 'builtin',
        twitch_channel: (state.chat.twitch_channel || '').trim(),
        youtube_url: (state.chat.youtube_url || '').trim(),
        vk_channel: (state.chat.vk_channel || '').trim(),
        widget_url: (state.chat.widget_url || '').trim()
      },
      sources: {
        table_cam: state.sources.table_cam || '',
        comm_cam: state.sources.comm_cam || '',
        table_audio: state.sources.table_audio || '',
        comm_mic: state.sources.comm_mic || '',
        bg_music: state.sources.bg_music || '',
        bg_music_db: typeof state.sources.bg_music_db === 'number' ? state.sources.bg_music_db : -24,
        night_delay_sec: Number(state.sources.night_delay_sec) || 0
      },
      scenes: state.scenes
    };
  }

  async function saveLayoutsToServer(silent = false) {
    saveLocalSources();
    if (!state.tournamentId) return;
    const msgEl = backEl && backEl.querySelector('#mlsFootMsg');
    try {
      const payload = buildPayload();
      await API.updateTournamentSceneLayouts(state.tournamentId, payload);
      if (sock) {
        sock.emit('sync_youtube_chat_watch', {
          tournamentId: state.tournamentId,
          youtubeUrl: payload.chat.mode === 'builtin' ? payload.chat.youtube_url : ''
        });
      }
      if (!silent) UI.showToast('Настройки сцен, стингеров и мультичата сохранены');
      if (msgEl) { msgEl.style.color = '#4ADE80'; msgEl.textContent = '✓ Сохранено и применено на все открытые сцены эфира'; }
    } catch (err) {
      if (!silent) UI.showToast('Ошибка сохранения: ' + err.message, 'error');
      if (msgEl) { msgEl.style.color = '#F87171'; msgEl.textContent = 'Ошибка сохранения: ' + err.message; }
    }
  }

  // ================== АВТО-СБОРЩИК OBS STUDIO (60 FPS + МИКРОФОН + ФОНОВАЯ МУЗЫКА + ОЧИСТКА ЧАТА STREAMELEMENTS) ==================
  async function assembleAllInObs() {
    const btn = backEl.querySelector('#mlsBuildObsBtn');
    const msgEl = backEl.querySelector('#mlsFootMsg');
    const setStatus = (txt, isErr) => {
      if (msgEl) { msgEl.textContent = txt; msgEl.style.color = isErr ? '#F87171' : '#94A3B8'; }
    };

    btn.disabled = true;
    btn.textContent = 'Сборка 30 FPS...';
    await saveLayoutsToServer(true);

    const teleRes = await callObsRpc('get_full_telemetry');
    if (!teleRes.ok || !teleRes.data || !teleRes.data.obsConnected) {
      btn.disabled = false;
      btn.textContent = 'Собрать сцены и стингеры в OBS';
      const errText = (teleRes.data && teleRes.data.lastError) || teleRes.error || 'Док-панель OBS не подключена';
      setStatus(errText, true);
      UI.showToast(errText, 'error');
      return;
    }

    state.obs = { ...state.obs, ...teleRes.data };
    const baseW = Number(state.obs.videoSettings?.baseWidth) || 2560;
    const baseH = Number(state.obs.videoSettings?.baseHeight) || 1440;
    const origin = (window.OVERLAY_CONFIG && window.OVERLAY_CONFIG.BASE_URL) || location.origin;

    const activeProf = PROFILES.find(p => p.id === state.profile) || PROFILES[0];
    const targetSceneKeys = activeProf.scenes;
    if (!targetSceneKeys.length) {
      btn.disabled = false;
      btn.textContent = 'Собрать сцены и стингеры в OBS';
      UI.showToast('В режиме «Без трансляции» сцены в OBS не требуются');
      return;
    }

    const suffix = state.tableNum > 1 ? (' · Стол ' + state.tableNum) : '';
    const existingScenes = new Set(state.obs.scenes || []);
    const allKnownInputs = new Set([...(state.obs.inputs || []), ...(state.obs.audioInputs || [])]);

    try {
      for (const scKey of targetSceneKeys) {
        const tabMeta = SCENE_TABS.find(t => t.key === scKey);
        const sceneName = tabMeta.obsTitle + suffix;
        setStatus('Настройка 30 FPS «' + sceneName + '»...', false);

        if (!existingScenes.has(sceneName)) {
          await callObsRpc('obs_call', { requestType: 'CreateScene', requestData: { sceneName } });
          existingScenes.add(sceneName);
        }

        const listRes = await callObsRpc('obs_call', { requestType: 'GetSceneItemList', requestData: { sceneName } });
        const sceneItems = (listRes.ok && listRes.data && Array.isArray(listRes.data.sceneItems)) ? listRes.data.sceneItems : [];
        const itemMap = new Map();
        for (const it of sceneItems) itemMap.set(it.sourceName, it.sceneItemId);

        // Принудительно вычищаем из сцены старый браузерный источник "чат" (StreamElements), если включён встроенный чат или виджет URL!
        if (state.chat.mode !== 'obs_source') {
          for (const [srcName, itemId] of itemMap.entries()) {
            if (/^чат$/i.test(srcName) || /streamelements/i.test(srcName)) {
              await callObsRpc('obs_call', { requestType: 'RemoveSceneItem', requestData: { sceneName, sceneItemId: itemId } });
              itemMap.delete(srcName);
            }
          }
        }

        const ensureBrowserLayer = async (inputName, url) => {
          // Строго нативные 30 FPS под холст трансляции 2560x1440!
          const settings = {
            url,
            width: baseW,
            height: baseH,
            fps_custom: true,
            fps: 30,
            reroute_audio: false,
            shutdown: false,
            restart_when_active: false
          };
          let sceneItemId = itemMap.get(inputName);
          if (!sceneItemId) {
            const createRes = await callObsRpc('obs_call', {
              requestType: 'CreateInput',
              requestData: { sceneName, inputName, inputKind: 'browser_source', inputSettings: settings, sceneItemEnabled: true }
            });
            if (createRes.ok && createRes.data) {
              sceneItemId = createRes.data.sceneItemId;
            } else {
              await callObsRpc('obs_call', { requestType: 'SetInputSettings', requestData: { inputName, inputSettings: settings, overlay: true } });
              const addRes = await callObsRpc('obs_call', { requestType: 'CreateSceneItem', requestData: { sceneName, sourceName: inputName, sceneItemEnabled: true } });
              if (addRes.ok && addRes.data) sceneItemId = addRes.data.sceneItemId;
            }
            if (sceneItemId) itemMap.set(inputName, sceneItemId);
          } else {
            await callObsRpc('obs_call', { requestType: 'SetInputSettings', requestData: { inputName, inputSettings: settings, overlay: true } });
          }
          if (sceneItemId) {
            await callObsRpc('obs_call', {
              requestType: 'SetSceneItemTransform',
              requestData: {
                sceneName,
                sceneItemId,
                sceneItemTransform: {
                  positionX: 0, positionY: 0, rotation: 0, alignment: 5,
                  boundsType: 'OBS_BOUNDS_STRETCH', boundsAlignment: 0,
                  boundsWidth: baseW, boundsHeight: baseH
                }
              }
            });
            await callObsRpc('obs_call', { requestType: 'SetSceneItemEnabled', requestData: { sceneName, sceneItemId, sceneItemEnabled: true } });
          }
          return sceneItemId;
        };

        const ensureExistingSourceInScene = async (sourceName, rectNorm, stretchInner = false) => {
          if (!sourceName || !allKnownInputs.has(sourceName)) return null;
          let sceneItemId = itemMap.get(sourceName);
          if (!sceneItemId) {
            const addRes = await callObsRpc('obs_call', { requestType: 'CreateSceneItem', requestData: { sceneName, sourceName, sceneItemEnabled: true } });
            if (addRes.ok && addRes.data) {
              sceneItemId = addRes.data.sceneItemId;
              itemMap.set(sourceName, sceneItemId);
            }
          }
          if (sceneItemId && rectNorm) {
            const pxX = Math.round(rectNorm.x * baseW);
            const pxY = Math.round(rectNorm.y * baseH);
            const pxW = Math.max(32, Math.round(rectNorm.w * baseW));
            const pxH = Math.max(32, Math.round(rectNorm.h * baseH));
            await callObsRpc('obs_call', {
              requestType: 'SetSceneItemTransform',
              requestData: {
                sceneName,
                sceneItemId,
                sceneItemTransform: {
                  positionX: pxX, positionY: pxY, rotation: 0, alignment: 5,
                  boundsType: stretchInner ? 'OBS_BOUNDS_SCALE_INNER' : 'OBS_BOUNDS_SCALE_OUTER',
                  boundsAlignment: 0,
                  boundsWidth: pxW, boundsHeight: pxH,
                  cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
                }
              }
            });
            await callObsRpc('obs_call', { requestType: 'SetSceneItemEnabled', requestData: { sceneName, sceneItemId, sceneItemEnabled: true } });
          }
          return sceneItemId;
        };

        // Подключение аудио-источника (Микрофон комментаторов или Фоновая музыка) прямо в сцену OBS!
        const ensureAudioSourceInScene = async (audioName, volumeDb = null) => {
          if (!audioName || !allKnownInputs.has(audioName)) return null;
          let sceneItemId = itemMap.get(audioName);
          if (!sceneItemId) {
            const addRes = await callObsRpc('obs_call', { requestType: 'CreateSceneItem', requestData: { sceneName, sourceName: audioName, sceneItemEnabled: true } });
            if (addRes.ok && addRes.data) {
              sceneItemId = addRes.data.sceneItemId;
              itemMap.set(audioName, sceneItemId);
            }
          } else {
            await callObsRpc('obs_call', { requestType: 'SetSceneItemEnabled', requestData: { sceneName, sceneItemId, sceneItemEnabled: true } });
          }
          if (typeof volumeDb === 'number') {
            await callObsRpc('obs_call', { requestType: 'SetInputVolume', requestData: { inputName: audioName, inputVolumeDb: volumeDb } });
          }
          await callObsRpc('obs_call', { requestType: 'SetInputMute', requestData: { inputName: audioName, inputMuted: false } });
          return sceneItemId;
        };

        const orderedBottomToTop = [];
        const scObj = state.scenes[scKey] || defaultScenes(state.tableNum)[scKey];
        const slots = (scObj.slots || []).filter(s => s.enabled !== false);

        const expectedPlayersName = 'ML_Players_' + scKey + '_T' + state.tableNum;
        const keepSet = new Set([
          state.sources.table_cam, state.sources.comm_cam,
          state.chat.mode === 'obs_source' ? state.sources.chat_source : '',
          state.sources.comm_mic, state.sources.bg_music,
          'ML_Frame_' + scKey + '_T' + state.tableNum,
          expectedPlayersName,
          'ML_Stinger_T' + state.tableNum
        ].filter(Boolean));
        for (const [sName, sId] of Array.from(itemMap.entries())) {
          const isDupPlayers = /^ML_Players_/i.test(sName) && sName !== expectedPlayersName;
          const isStaleBgOrCam = /^фон/i.test(sName) || /^ML_BG_/i.test(sName) || (!keepSet.has(sName) && /веб|комм|стол|srt/i.test(sName));
          if (sName === ('ML_Players_T' + state.tableNum) || isDupPlayers || isStaleBgOrCam) {
            await callObsRpc('obs_call', { requestType: 'RemoveSceneItem', requestData: { sceneName, sceneItemId: sId } });
            itemMap.delete(sName);
          }
        }
        const legacyBgName = 'ML_BG_' + scKey + '_T' + state.tableNum;
        if (itemMap.has(legacyBgName)) {
          await callObsRpc('obs_call', { requestType: 'RemoveSceneItem', requestData: { sceneName, sceneItemId: itemMap.get(legacyBgName) } });
          itemMap.delete(legacyBgName);
        }

        for (const sl of slots) {
          if (sl.role === 'table_cam' && state.sources.table_cam) {
            const id = await ensureExistingSourceInScene(state.sources.table_cam, sl, false);
            if (id) orderedBottomToTop.push(id);
          } else if (sl.role === 'comm_cam' && state.sources.comm_cam) {
            const id = await ensureExistingSourceInScene(state.sources.comm_cam, sl, false);
            if (id) orderedBottomToTop.push(id);
          } else if (sl.role === 'chat_box' && state.chat.mode === 'obs_source' && state.sources.chat_source) {
            const id = await ensureExistingSourceInScene(state.sources.chat_source, sl, true);
            if (id) orderedBottomToTop.push(id);
          }
        }

        // Автоматически подключаем Микрофон комментаторов в сцены НОЧЬ и СТУДИЯ!
        if ((scKey === 'night' || scKey === 'comm') && state.sources.comm_mic) {
          await ensureAudioSourceInScene(state.sources.comm_mic, null);
        }

        // Автоматически подключаем Фоновую тихую музыку в сцены НОЧЬ и ПЕРЕРЫВ с заданной громкостью в dB!
        if ((scKey === 'night' || scKey === 'break') && state.sources.bg_music) {
          const dbVal = Math.max(-60, Math.min(0, Number(state.sources.bg_music_db) || -18));
          await ensureAudioSourceInScene(state.sources.bg_music, dbVal);
        }

        if (scKey !== 'day') {
          const frId = await ensureBrowserLayer(
            'ML_Frame_' + scKey + '_T' + state.tableNum,
            origin + '/overlay/scene.html?tournament=' + encodeURIComponent(state.tournamentId) + '&scene=' + scKey + '&table=' + state.tableNum + '&layer=stage'
          );
          if (frId) orderedBottomToTop.push(frId);
        }

        if (scKey === 'day' || scKey === 'night') {
          const extraLayout = scKey === 'night' ? '&layout=night_split' : '';
          const plId = await ensureBrowserLayer(
            'ML_Players_' + scKey + '_T' + state.tableNum,
            origin + '/overlay/index.html?tournament=' + encodeURIComponent(state.tournamentId) + '&table=' + state.tableNum + '&game=1' + extraLayout
          );
          if (plId) orderedBottomToTop.push(plId);
        }

        const stId = await ensureBrowserLayer(
          'ML_Stinger_T' + state.tableNum,
          origin + '/overlay/stinger.html?tournament=' + encodeURIComponent(state.tournamentId) + '&table=' + state.tableNum
        );
        if (stId) orderedBottomToTop.push(stId);

        for (let idx = 0; idx < orderedBottomToTop.length; idx++) {
          await callObsRpc('obs_call', {
            requestType: 'SetSceneItemIndex',
            requestData: { sceneName, sceneItemId: orderedBottomToTop[idx], sceneItemIndex: idx }
          });
        }
      }

      btn.disabled = false;
      btn.textContent = 'Собрать сцены и стингеры в OBS';
      setStatus('✓ Сцены 30 FPS, микрофоны, музыка и стингеры успешно собраны в OBS!', false);
      if (msgEl) msgEl.style.color = '#4ADE80';
      UI.showToast('Сцены 30 FPS успешно собраны в OBS Studio!');
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Собрать сцены и стингеры в OBS';
      setStatus('Ошибка сборки: ' + (err.message || err), true);
      UI.showToast('Ошибка сборки OBS: ' + (err.message || err), 'error');
    }
  }

  function updateObsStatusBadge() {
    if (!backEl) return;
    const pill = backEl.querySelector('#mlsObsPill');
    if (!pill) return;
    if (state.obs.obsConnected) {
      const w = state.obs.videoSettings?.baseWidth || 1920;
      const h = state.obs.videoSettings?.baseHeight || 1080;
      pill.className = 'mls-status-pill ok';
      pill.textContent = '● OBS подключён · ' + w + '×' + h + ' · 30 FPS';
    } else {
      pill.className = 'mls-status-pill';
      pill.textContent = '○ Ожидание OBS Dock';
    }
  }

  function enforce169Height(slot) {
    slot.h = Number(slot.w.toFixed(4));
    if (slot.y + slot.h > 1) slot.y = Math.max(0, Number((1 - slot.h).toFixed(4)));
  }

  function renderCanvas() {
    if (!backEl) return;
    const canvas = backEl.querySelector('#mlsCanvas');
    if (!canvas) return;
    const baseW = state.obs.videoSettings?.baseWidth || 2560;
    const baseH = state.obs.videoSettings?.baseHeight || 1440;

    const sc = state.scenes[state.activeScene] || defaultScenes(state.tableNum)[state.activeScene];
    const slots = (sc.slots || []).filter(s => s.enabled !== false);

    canvas.innerHTML =
      '<div class="mls-guide-v" id="mlsGuideV"></div>' +
      '<div class="mls-guide-h" id="mlsGuideH"></div>' +
      (state.activeScene === 'night' ? '<div class="mls-cards-zone">Полоса 10 карточек игроков (поверх видео внизу кадра)</div>' : '');

    for (const sl of slots) {
      const el = document.createElement('div');
      el.className = 'mls-slot' + (state.selectedSlotId === sl.id ? ' active' : '');
      el.style.left = (sl.x * 100) + '%';
      el.style.top = (sl.y * 100) + '%';
      el.style.width = (sl.w * 100) + '%';
      el.style.height = (sl.h * 100) + '%';

      const pxW = Math.round(sl.w * baseW);
      const pxH = Math.round(sl.h * baseH);
      const isFullDay = state.activeScene === 'day' && sl.w >= 0.99 && sl.h >= 0.99;

      el.innerHTML =
        '<div class="mls-slot-title">' + UI.escapeHtml(sl.label || sl.id) + '</div>' +
        '<div class="mls-slot-dim">' + pxW + '×' + pxH + (sl.lock169 ? ' · 16:9' : '') + '</div>' +
        (isFullDay ? '' : '<div class="mls-handle" data-resize="1"></div>');

      el.addEventListener('pointerdown', (ev) => startDragOrResize(ev, sl, canvas));
      canvas.appendChild(el);
    }
  }

  function startDragOrResize(ev, slot, canvas) {
    if (state.activeScene === 'day' && slot.w >= 0.99 && slot.h >= 0.99) return;
    ev.preventDefault();
    ev.stopPropagation();
    state.selectedSlotId = slot.id;

    const slotEl = ev.currentTarget;
    Array.from(canvas.querySelectorAll('.mls-slot')).forEach(n => n.classList.toggle('active', n === slotEl));

    const isResize = Boolean(ev.target && ev.target.dataset && ev.target.dataset.resize);
    const rect = canvas.getBoundingClientRect();
    const startX = ev.clientX, startY = ev.clientY;
    const orig = { x: slot.x, y: slot.y, w: slot.w, h: slot.h };
    const baseW = state.obs.videoSettings?.baseWidth || 2560;
    const baseH = state.obs.videoSettings?.baseHeight || 1440;

    const guideV = canvas.querySelector('#mlsGuideV');
    const guideH = canvas.querySelector('#mlsGuideH');
    const dimEl = slotEl.querySelector('.mls-slot-dim');
    const sc = state.scenes[state.activeScene];
    const otherSlots = (sc.slots || []).filter(s => s.enabled !== false && s.id !== slot.id);

    if (slotEl.setPointerCapture) {
      try { slotEl.setPointerCapture(ev.pointerId); } catch (_) {}
    }

    const onMove = (me) => {
      const dx = (me.clientX - startX) / rect.width;
      const dy = (me.clientY - startY) / rect.height;
      const snapOn = state.snapEnabled && !me.altKey;
      const SNAP_T = 0.015;

      let vLine = null, hLine = null;

      if (!isResize) {
        let nx = Math.max(0, Math.min(1 - slot.w, orig.x + dx));
        let ny = Math.max(0, Math.min(1 - slot.h, orig.y + dy));

        if (snapOn) {
          const xTargets = [0, 0.018, 0.028, 0.5, 0.972, 0.982, 1];
          const yTargets = [0, 0.026, 0.102, 0.108, 0.5, 0.732, 0.95, 1];
          for (const o of otherSlots) {
            xTargets.push(o.x, o.x + o.w, o.x + o.w + 0.016, o.x - 0.016);
            yTargets.push(o.y, o.y + o.h, o.y + o.h + 0.020, o.y - 0.020);
          }
          for (const tx of xTargets) {
            if (Math.abs(nx - tx) < SNAP_T) { nx = tx; vLine = tx; break; }
            if (Math.abs((nx + slot.w) - tx) < SNAP_T) { nx = tx - slot.w; vLine = tx; break; }
            if (Math.abs((nx + slot.w / 2) - tx) < SNAP_T) { nx = tx - slot.w / 2; vLine = tx; break; }
          }
          for (const ty of yTargets) {
            if (Math.abs(ny - ty) < SNAP_T) { ny = ty; hLine = ty; break; }
            if (Math.abs((ny + slot.h) - ty) < SNAP_T) { ny = ty - slot.h; hLine = ty; break; }
            if (Math.abs((ny + slot.h / 2) - ty) < SNAP_T) { ny = ty - slot.h / 2; hLine = ty; break; }
          }
        }
        slot.x = Number(Math.max(0, Math.min(1 - slot.w, nx)).toFixed(4));
        slot.y = Number(Math.max(0, Math.min(1 - slot.h, ny)).toFixed(4));
      } else {
        let nw = Math.max(0.14, Math.min(1 - slot.x, orig.w + dx));
        let nh = Math.max(0.14, Math.min(1 - slot.y, orig.h + dy));

        if (snapOn) {
          for (const o of otherSlots) {
            if (Math.abs((slot.x + nw) - (o.x + o.w)) < SNAP_T) { nw = (o.x + o.w) - slot.x; vLine = o.x + o.w; }
            if (Math.abs((slot.y + nh) - (o.y + o.h)) < SNAP_T) { nh = (o.y + o.h) - slot.y; hLine = o.y + o.h; }
          }
        }

        if (slot.lock169 || (state.lock169Global && slot.role !== 'chat_box')) {
          nh = nw;
          if (slot.y + nh > 1) { nh = 1 - slot.y; nw = nh; }
        }
        slot.w = Number(nw.toFixed(4));
        slot.h = Number(nh.toFixed(4));
      }

      slotEl.style.left = (slot.x * 100) + '%';
      slotEl.style.top = (slot.y * 100) + '%';
      slotEl.style.width = (slot.w * 100) + '%';
      slotEl.style.height = (slot.h * 100) + '%';
      if (dimEl) dimEl.textContent = Math.round(slot.w * baseW) + '×' + Math.round(slot.h * baseH) + (slot.lock169 ? ' · 16:9' : '');

      if (guideV) {
        if (vLine !== null && vLine >= 0 && vLine <= 1) { guideV.style.left = (vLine * 100) + '%'; guideV.style.display = 'block'; }
        else guideV.style.display = 'none';
      }
      if (guideH) {
        if (hLine !== null && hLine >= 0 && hLine <= 1) { guideH.style.top = (hLine * 100) + '%'; guideH.style.display = 'block'; }
        else guideH.style.display = 'none';
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (guideV) guideV.style.display = 'none';
      if (guideH) guideH.style.display = 'none';
      renderCanvas();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  }

  function renderModal() {
    if (!backEl) {
      backEl = document.createElement('div');
      backEl.className = 'mls-back';
      document.body.appendChild(backEl);
      backEl.addEventListener('click', (e) => { if (e.target === backEl) closeStudio(); });
    }

    const activeProf = PROFILES.find(p => p.id === state.profile) || PROFILES[0];
    const allowedTabs = SCENE_TABS.filter(t => activeProf.scenes.includes(t.key));
    if (allowedTabs.length && !allowedTabs.some(t => t.key === state.activeScene)) {
      state.activeScene = allowedTabs[0].key;
    }

    const makeSourceOpts = (list, curVal) => {
      const set = new Set(list || []);
      if (curVal) set.add(curVal);
      return '<option value="">— Не выбрано —</option>' +
        Array.from(set).map(v => '<option value="' + UI.escapeHtml(v) + '"' + (v === curVal ? ' selected' : '') + '>' + UI.escapeHtml(v) + '</option>').join('');
    };

    const curSceneObj = state.scenes[state.activeScene] || defaultScenes(state.tableNum)[state.activeScene];

    backEl.innerHTML =
      '<div class="mls-win">' +
        '<div class="mls-top">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<strong style="font-size:14px;">ТВ-сцены, Стингеры 30 FPS и Мультичат · Стол ' + state.tableNum + '</strong>' +
            '<span class="mls-status-pill" id="mlsObsPill">○ Ожидание OBS Dock</span>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<button type="button" class="mls-btn" id="mlsCopyDockBtn">Ссылка Док-панели OBS</button>' +
            '<button type="button" class="mls-btn" id="mlsCopyOverlayBtn">URL плашек стола</button>' +
            '<button type="button" class="mls-btn" id="mlsCloseBtn">✕</button>' +
          '</div>' +
        '</div>' +

        '<div class="mls-prof-bar">' +
          PROFILES.map(p =>
            '<button type="button" class="mls-prof-btn' + (state.profile === p.id ? ' active' : '') + '" data-prof="' + p.id + '">' +
              '<span>' + p.label + '</span><small>' + p.sub + '</small>' +
            '</button>'
          ).join('') +
        '</div>' +

        '<div class="mls-body">' +
          '<div class="mls-left">' +
            '<div class="mls-toolbar">' +
              '<div class="mls-tabs">' +
                (allowedTabs.length ? allowedTabs.map(t =>
                  '<button type="button" class="mls-tab' + (state.activeScene === t.key ? ' active' : '') + '" data-tab="' + t.key + '">' + t.label + '</button>'
                ).join('') : '<span style="padding:4px 10px;font-size:12px;color:#94A3B8;">Режим без OBS</span>') +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:10px;font-size:12px;color:#CBD5E1;">' +
                '<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="mlsSnapChk" ' + (state.snapEnabled ? 'checked' : '') + '> Магнит направляющих</label>' +
                '<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="mlsLock169Chk" ' + (state.lock169Global ? 'checked' : '') + '> 16:9</label>' +
                '<button type="button" class="mls-btn" id="mlsResetSceneBtn">Сброс</button>' +
                '<button type="button" class="mls-btn" id="mlsPreviewBrowserBtn">Предпросмотр ↗</button>' +
              '</div>' +
            '</div>' +

            '<div class="mls-stage-wrap">' +
              '<div class="mls-canvas" id="mlsCanvas"></div>' +
            '</div>' +

            '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:11.5px;color:#94A3B8;">' +
              '<span>Адаптивный фон от логотипа: <label style="display:inline-flex;align-items:center;gap:5px;color:#E2E8F0;cursor:pointer;"><input type="checkbox" id="mlsAutoLogoPalChk" ' + (state.auto_logo_palette !== false ? 'checked' : '') + '> Авто-палитра и водяной знак логотипа</label></span>' +
              '<div style="display:flex;gap:6px;">' +
                '<button type="button" class="mls-btn" id="mlsTestMajorStinger">Тест стингера</button>' +
                '<button type="button" class="mls-btn" id="mlsTestDnStinger">Тест День↔Ночь</button>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="mls-right">' +
            '<div>' +
              '<div class="mls-sec-title">Источники камер и звука OBS</div>' +
              '<div style="display:flex;flex-direction:column;gap:7px;margin-top:5px;">' +
                '<div class="mls-fg"><label>Камера стола / SRT</label><select class="mls-sel" id="mlsSrcTableCam">' + makeSourceOpts(state.obs.inputs, state.sources.table_cam) + '</select></div>' +
                (state.profile === 'stream_commentators' || state.profile === 'stream_judge_mic' ? (
                  '<div class="mls-fg"><label>Камера комментаторов / судьи</label><select class="mls-sel" id="mlsSrcCommCam">' + makeSourceOpts(state.obs.inputs, state.sources.comm_cam) + '</select></div>' +
                  '<div class="mls-fg"><label>Микрофон комментаторов (Ночь + Студия)</label><select class="mls-sel" id="mlsSrcCommMic">' + makeSourceOpts(state.obs.audioInputs, state.sources.comm_mic) + '</select></div>'
                ) : '') +
                '<div class="mls-fg"><label>Звук стола (Mute ночью)</label><select class="mls-sel" id="mlsSrcTableAud">' + makeSourceOpts(state.obs.audioInputs, state.sources.table_audio) + '</select></div>' +
                '<div class="mls-fg"><label>Фоновая музыка OBS (Ночь + Перерыв)</label>' +
                  '<div style="display:grid;grid-template-columns:1fr 78px;gap:6px;">' +
                    '<select class="mls-sel" id="mlsSrcBgMusic">' + makeSourceOpts(state.obs.audioInputs, state.sources.bg_music) + '</select>' +
                    '<input type="number" class="mls-inp" id="mlsBgMusicDb" min="-55" max="0" step="1" value="' + (Number(state.sources.bg_music_db) || -18) + '" title="Громкость фоновой музыки в дБ (например -18)">' +
                  '</div>' +
                '</div>' +
                '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">' +
                  '<div class="mls-fg"><label>Слово «Ночь» (с)</label><input type="number" class="mls-inp" id="mlsNightDelay" min="0" max="5" step="0.5" value="' + state.sources.night_delay_sec + '"></div>' +
                  '<div class="mls-fg"><label>Стингер (мс)</label><input type="number" class="mls-inp" id="mlsMajorMs" min="800" max="3200" step="100" value="' + state.stinger.major_ms + '"></div>' +
                  '<div class="mls-fg"><label>День↔Ночь (мс)</label><input type="number" class="mls-inp" id="mlsDnMs" min="350" max="2000" step="50" value="' + state.stinger.dn_ms + '"></div>' +
                '</div>' +
              '</div>' +
            '</div>' +

            '<div style="border-top:1px solid #1E2230;padding-top:10px;">' +
              '<div class="mls-sec-title">Режим секретности таблицы</div>' +
              '<label style="display:flex;align-items:flex-start;gap:8px;margin-top:6px;padding:8px 10px;border-radius:6px;border:1px solid ' + (state.hide_standings ? 'rgba(229,169,60,0.55)' : '#252A3A') + ';background:' + (state.hide_standings ? 'rgba(229,169,60,0.10)' : '#090B10') + ';cursor:pointer;font-size:12px;color:#E2E8F0;line-height:1.35;">' +
                '<input type="checkbox" id="mlsHideStandingsChk" style="margin-top:2px;" ' + (state.hide_standings ? 'checked' : '') + '>' +
                '<span><strong>Скрыть баллы и Топ-5 в Студии и Перерыве</strong><br><span style="font-size:11px;color:#94A3B8;">Защита от «игры в таблицу»: заменяет очки лидеров на нейтральный состав стола и статус серии</span></span>' +
              '</label>' +
            '</div>' +

            '<div style="border-top:1px solid #1E2230;padding-top:10px;">' +
              '<div class="mls-sec-title">Мультичат (Ночь + Студия + Перерыв)</div>' +
              '<div style="display:flex;flex-direction:column;gap:7px;margin-top:5px;">' +
                '<div class="mls-fg">' +
                  '<label>Режим чата</label>' +
                  '<select class="mls-sel" id="mlsChatMode">' +
                    '<option value="builtin"' + (state.chat.mode === 'builtin' ? ' selected' : '') + '>Встроенный MafLegend (Twitch + YouTube + VK Live)</option>' +
                    '<option value="widget_url"' + (state.chat.mode === 'widget_url' ? ' selected' : '') + '>URL виджета (DonationAlerts / StreamVi)</option>' +
                    '<option value="obs_source"' + (state.chat.mode === 'obs_source' ? ' selected' : '') + '>Свой источник внутри OBS</option>' +
                  '</select>' +
                '</div>' +
                (state.chat.mode === 'builtin' ? (
                  '<div class="mls-fg"><label>Канал Twitch (ник или ссылка)</label><input type="text" class="mls-inp" id="mlsTwitchInp" placeholder="maflegend" value="' + UI.escapeHtml(state.chat.twitch_channel || '') + '"></div>' +
                  '<div class="mls-fg"><label>Стрим или @канал YouTube</label><input type="text" class="mls-inp" id="mlsYoutubeInp" placeholder="https://youtube.com/live/... или @maflegend" value="' + UI.escapeHtml(state.chat.youtube_url || '') + '"></div>' +
                  '<div class="mls-fg"><label>Канал VK Video Live (live.vkvideo.ru)</label><input type="text" class="mls-inp" id="mlsVkInp" placeholder="https://live.vkvideo.ru/maflegend" value="' + UI.escapeHtml(state.chat.vk_channel || '') + '"></div>' +
                  '<button type="button" class="mls-btn" id="mlsSendTestChatBtn">Отправить тестовое сообщение в чат</button>'
                ) : '') +
                (state.chat.mode === 'widget_url' ? (
                  '<div class="mls-fg"><label>Ссылка виджета чата</label><input type="text" class="mls-inp" id="mlsWidgetUrlInp" placeholder="https://www.donationalerts.com/widget/chatbox?..." value="' + UI.escapeHtml(state.chat.widget_url || '') + '"></div>'
                ) : '') +
                (state.chat.mode === 'obs_source' ? (
                  '<div class="mls-fg"><label>Источник чата в OBS</label><select class="mls-sel" id="mlsSrcChatObs">' + makeSourceOpts(state.obs.inputs, state.sources.chat_source) + '</select></div>'
                ) : '') +
              '</div>' +
            '</div>' +

            (state.activeScene === 'break' ? (
              '<div style="border-top:1px solid #1E2230;padding-top:10px;">' +
                '<div class="mls-sec-title">Таймер перерыва в шапке</div>' +
                '<div style="display:flex;flex-direction:column;gap:7px;margin-top:5px;">' +
                  '<div class="mls-fg"><label>Текст статуса</label><input type="text" class="mls-inp" id="mlsBreakHead" value="' + UI.escapeHtml(curSceneObj.headline || 'СКОРО ПРОДОЛЖИМ') + '"></div>' +
                  '<div style="display:flex;gap:5px;">' +
                    '<button type="button" class="mls-btn" data-brk="5" style="flex:1;">5 мин</button>' +
                    '<button type="button" class="mls-btn" data-brk="10" style="flex:1;">10 мин</button>' +
                    '<button type="button" class="mls-btn" data-brk="15" style="flex:1;">15 мин</button>' +
                    '<button type="button" class="mls-btn" data-brk="0" style="flex:1;">Сброс</button>' +
                  '</div>' +
                '</div>' +
              '</div>'
            ) : '') +
          '</div>' +
        '</div>' +

        '<div class="mls-foot">' +
          '<div class="mls-foot-left">' +
            '<span class="mls-foot-msg" id="mlsFootMsg">Сцены создаются как «ML — День / Ночь / Студия / Перерыв» (30 FPS · 2K Broadcast, без удаления ваших старых сцен)</span>' +
          '</div>' +
          '<div class="mls-foot-right">' +
            '<button type="button" class="mls-btn" id="mlsSaveLayoutsBtn">Применить в эфир</button>' +
            '<button type="button" class="mls-btn primary" id="mlsBuildObsBtn">Собрать сцены и стингеры в OBS</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    updateObsStatusBadge();
    renderCanvas();

    const syncDraftInputsBeforeRerender = () => {
      const tw = backEl.querySelector('#mlsTwitchInp'); if (tw) state.chat.twitch_channel = tw.value.trim();
      const yt = backEl.querySelector('#mlsYoutubeInp'); if (yt) state.chat.youtube_url = yt.value.trim();
      const vk = backEl.querySelector('#mlsVkInp'); if (vk) state.chat.vk_channel = vk.value.trim();
      const wg = backEl.querySelector('#mlsWidgetUrlInp'); if (wg) state.chat.widget_url = wg.value.trim();
    };

    backEl.querySelector('#mlsCloseBtn').onclick = closeStudio;
    backEl.querySelector('#mlsCopyDockBtn').onclick = async () => {
      try {
        const r = await API.request('/auth/obs-dock-token');
        const url = location.origin + '/obs-bridge.html?token=' + encodeURIComponent(r.token);
        await UI.copyToClipboard(url, backEl);
        UI.showToast('Постоянная ссылка Док-панели скопирована (действует для ВСЕХ ваших турниров)');
      } catch (_) {
        const url = location.origin + '/obs-bridge.html?token=' + encodeURIComponent(API.getToken() || '');
        await UI.copyToClipboard(url, backEl);
        UI.showToast('Ссылка Док-панели скопирована');
      }
    };
    backEl.querySelector('#mlsCopyOverlayBtn').onclick = async () => {
      const origin = (window.OVERLAY_CONFIG && window.OVERLAY_CONFIG.BASE_URL) || location.origin;
      const u = origin + '/overlay/index.html?tournament=' + encodeURIComponent(state.tournamentId) + '&table=' + state.tableNum + '&game=1';
      await UI.copyToClipboard(u, backEl);
      UI.showToast('Ссылка плашек стола скопирована');
    };

    backEl.querySelectorAll('[data-prof]').forEach(b => {
      b.onclick = () => { syncDraftInputsBeforeRerender(); state.profile = b.dataset.prof; saveLocalSources(); renderModal(); };
    });
    backEl.querySelectorAll('[data-tab]').forEach(b => {
      b.onclick = () => { syncDraftInputsBeforeRerender(); state.activeScene = b.dataset.tab; renderModal(); };
    });

    backEl.querySelector('#mlsSnapChk').onchange = (e) => { state.snapEnabled = e.target.checked; };
    backEl.querySelector('#mlsLock169Chk').onchange = (e) => {
      state.lock169Global = e.target.checked;
      if (state.lock169Global) {
        const sc = state.scenes[state.activeScene];
        (sc.slots || []).forEach(sl => { if (sl.role !== 'chat_box') { sl.lock169 = true; enforce169Height(sl); } });
        renderCanvas();
      }
    };
    backEl.querySelector('#mlsAutoLogoPalChk').onchange = (e) => { state.auto_logo_palette = e.target.checked; };
    const hsChk = backEl.querySelector('#mlsHideStandingsChk');
    if (hsChk) hsChk.onchange = (e) => { state.hide_standings = e.target.checked; };

    backEl.querySelector('#mlsResetSceneBtn').onclick = () => {
      state.scenes[state.activeScene] = defaultScenes(state.tableNum)[state.activeScene];
      renderModal();
    };
    backEl.querySelector('#mlsPreviewBrowserBtn').onclick = async () => {
      syncDraftInputsBeforeRerender();
      await saveLayoutsToServer(true);
      window.open('/overlay/scene.html?tournament=' + encodeURIComponent(state.tournamentId) + '&scene=' + state.activeScene + '&table=' + state.tableNum + '&layer=preview', '_blank');
    };

    backEl.querySelector('#mlsTestMajorStinger').onclick = () => {
      ensureSocket();
      if (sock) sock.emit('trigger_stinger', {
        tournamentId: state.tournamentId, table: state.tableNum, style: 'major',
        durationMs: Number(state.stinger.major_ms) || 1500,
        title: state.tournamentName || 'ПРЯМОЙ ЭФИР',
        subtitle: 'СТУДИЯ АНАЛИТИКИ' + (state.totalTables > 1 ? (' · СТОЛ ' + state.tableNum) : ''),
        logoUrl: state.logoUrl || ''
      });
      UI.showToast('Стингер отправлен в сцену OBS');
    };
    backEl.querySelector('#mlsTestDnStinger').onclick = () => {
      ensureSocket();
      if (sock) sock.emit('trigger_stinger', {
        tournamentId: state.tournamentId, table: state.tableNum, style: 'day_night',
        durationMs: Number(state.stinger.dn_ms) || 560
      });
      UI.showToast('Затвор День↔Ночь отправлен в OBS');
    };

    const bindSel = (selId, fn) => { const el = backEl.querySelector(selId); if (el) el.onchange = () => { fn(el.value); saveLocalSources(); }; };
    bindSel('#mlsSrcTableCam', v => state.sources.table_cam = v);
    bindSel('#mlsSrcCommCam',  v => state.sources.comm_cam = v);
    bindSel('#mlsSrcCommMic',  v => state.sources.comm_mic = v);
    bindSel('#mlsSrcTableAud', v => state.sources.table_audio = v);
    bindSel('#mlsSrcBgMusic',  v => state.sources.bg_music = v);
    bindSel('#mlsSrcChatObs',  v => state.sources.chat_source = v);

    const bgDbInp = backEl.querySelector('#mlsBgMusicDb');
    if (bgDbInp) bgDbInp.onchange = () => { state.sources.bg_music_db = Math.max(-55, Math.min(0, Number(bgDbInp.value) || -18)); saveLocalSources(); };
    const ndInp = backEl.querySelector('#mlsNightDelay');
    if (ndInp) ndInp.onchange = () => { state.sources.night_delay_sec = Math.max(0, Math.min(5, parseFloat(ndInp.value) || 0)); saveLocalSources(); };
    const majInp = backEl.querySelector('#mlsMajorMs');
    if (majInp) majInp.onchange = () => { state.stinger.major_ms = Math.max(800, Math.min(3200, parseInt(majInp.value, 10) || 1500)); saveLocalSources(); };
    const dnInp = backEl.querySelector('#mlsDnMs');
    if (dnInp) dnInp.onchange = () => { state.stinger.dn_ms = Math.max(350, Math.min(2000, parseInt(dnInp.value, 10) || 560)); saveLocalSources(); };

    const cmSel = backEl.querySelector('#mlsChatMode');
    if (cmSel) cmSel.onchange = () => { syncDraftInputsBeforeRerender(); state.chat.mode = cmSel.value; renderModal(); };

    const twInp = backEl.querySelector('#mlsTwitchInp');
    if (twInp) twInp.oninput = () => { state.chat.twitch_channel = twInp.value.trim(); };
    const ytInp = backEl.querySelector('#mlsYoutubeInp');
    if (ytInp) ytInp.oninput = () => { state.chat.youtube_url = ytInp.value.trim(); };
    const vkInp = backEl.querySelector('#mlsVkInp');
    if (vkInp) vkInp.oninput = () => { state.chat.vk_channel = vkInp.value.trim(); };
    const wgInp = backEl.querySelector('#mlsWidgetUrlInp');
    if (wgInp) wgInp.oninput = () => { state.chat.widget_url = wgInp.value.trim(); };

    const testChatBtn = backEl.querySelector('#mlsSendTestChatBtn');
    if (testChatBtn) {
      testChatBtn.onclick = async () => {
        syncDraftInputsBeforeRerender();
        await saveLayoutsToServer(true);
        ensureSocket();
        if (sock) sock.emit('send_test_chat', { tournamentId: state.tournamentId });
        UI.showToast('Тестовое сообщение отправлено в Мультичат');
      };
    }

    const bHead = backEl.querySelector('#mlsBreakHead');
    if (bHead) bHead.oninput = () => { state.scenes.break.headline = bHead.value; };
    backEl.querySelectorAll('[data-brk]').forEach(b => {
      b.onclick = async () => {
        const mins = parseInt(b.dataset.brk, 10) || 0;
        state.scenes.break.break_until_ms = mins > 0 ? (Date.now() + mins * 60 * 1000) : 0;
        await saveLayoutsToServer(true);
        UI.showToast(mins > 0 ? ('Таймер перерыва запущен на ' + mins + ' мин') : 'Таймер перерыва сброшен');
      };
    });

    backEl.querySelector('#mlsSaveLayoutsBtn').onclick = () => { syncDraftInputsBeforeRerender(); saveLayoutsToServer(false); };
    backEl.querySelector('#mlsBuildObsBtn').onclick = () => { syncDraftInputsBeforeRerender(); assembleAllInObs(); };
  }

  async function openStudio(opts = {}) {
    const uParams = new URLSearchParams(location.search);
    state.tournamentId = opts.tournamentId || uParams.get('id') || uParams.get('tournament') || '';
    state.tableNum = Number(opts.table) || Number(window.selectedAdminTable) || parseInt(uParams.get('table'), 10) || 1;
    state.scenes = defaultScenes(state.tableNum);
    loadLocalSources();
    ensureSocket();

    if (state.tournamentId) {
      try {
        const t = await API.getTournament(state.tournamentId);
        state.tournamentName = t.name || '';
        state.totalTables = Math.max(1, Number(t.total_tables) || 1);
        state.logoUrl = (t.overlay_settings && t.overlay_settings.logo_url) ? t.overlay_settings.logo_url : '';
        if (t.scene_layouts && typeof t.scene_layouts === 'object') {
          if (t.scene_layouts.profile) state.profile = t.scene_layouts.profile;
          if (typeof t.scene_layouts.auto_logo_palette === 'boolean') state.auto_logo_palette = t.scene_layouts.auto_logo_palette;
          if (typeof t.scene_layouts.hide_standings === 'boolean') state.hide_standings = t.scene_layouts.hide_standings;
          if (t.scene_layouts.stinger) state.stinger = { ...state.stinger, ...t.scene_layouts.stinger };
          if (t.scene_layouts.chat) state.chat = { ...state.chat, ...t.scene_layouts.chat };
          if (t.scene_layouts.sources && typeof t.scene_layouts.sources === 'object') {
            Object.entries(t.scene_layouts.sources).forEach(([sk, sv]) => {
              if (sv !== undefined && sv !== null && sv !== '') state.sources[sk] = sv;
            });
            saveLocalSources();
          }
          if (t.scene_layouts.scenes) {
            state.scenes = { ...defaultScenes(state.tableNum), ...t.scene_layouts.scenes };
            // Авто-миграция старой сцены Перерыва без чата -> добавляем окно мультичата, если его там не было
            if (state.scenes.break && Array.isArray(state.scenes.break.slots) && !state.scenes.break.slots.some(s => s.role === 'chat_box')) {
              state.scenes.break.slots = defaultScenes(state.tableNum).break.slots;
            }
          }
        }
      } catch (_) {}
    }

    state.open = true;
    renderModal();
    backEl.classList.add('open');
    callObsRpc('get_full_telemetry').then((r) => {
      if (r && r.ok && r.data) {
        state.obs = { ...state.obs, ...r.data };
        autoGuessSources();
        if (state.open) renderModal();
      }
    });
  }

  function closeStudio() {
    state.open = false;
    if (backEl) backEl.classList.remove('open');
  }

  function injectTournamentHeaderButton() {
    const actions = document.querySelector('.page-header-actions');
    if (!actions) return;
    Array.from(actions.querySelectorAll('button')).forEach(b => {
      if (/ТВ-сцены/i.test(b.textContent || '') && b.id !== 'mlOpenSceneStudioBtn') b.remove();
    });
    if (!document.getElementById('mlOpenSceneStudioBtn')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'mlOpenSceneStudioBtn';
      btn.className = 'btn btn-secondary';
      btn.textContent = 'ТВ-сцены и Мультичат';
      btn.addEventListener('click', () => openStudio({ table: window.selectedAdminTable || 1 }));
      const themeBtn = document.getElementById('openOverlayThemeBtn');
      if (themeBtn && themeBtn.parentNode === actions) actions.insertBefore(btn, themeBtn.nextSibling);
      else actions.appendChild(btn);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectTournamentHeaderButton);
  else injectTournamentHeaderButton();

  window.MafLegendSceneStudio = { open: openStudio, close: closeStudio };
})();
