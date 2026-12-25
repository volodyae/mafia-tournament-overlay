// MafLegend Live OBS Autopilot v39 — Live Night Cam Swap, Strict Judge Night Mute (-10 dB Music) & Platinum UI
(function() {
  if (!document.body || !document.body.classList.contains('game-page')) return;

  const STORAGE_KEY = 'ml_obs_autopilot_cfg_v4';
  const PROFILES = {
    stream_commentators: { label: 'С комментаторами', badge: '4 сцены', scenes: ['day', 'night', 'comm', 'break'], muteTableOnNight: true, playSiteMusicOnNight: false },
    stream_no_comm:      { label: 'Без комментаторов', badge: '3 сцены', scenes: ['day', 'night', 'break'], muteTableOnNight: false, playSiteMusicOnNight: true },
    stream_judge_mic:    { label: 'Судья-комментатор', badge: '4 сцены', scenes: ['day', 'night', 'comm', 'break'], muteTableOnNight: true, playSiteMusicOnNight: true },
    plates_only:         { label: 'Только плашки', badge: 'Плашки + Ночь', scenes: ['day', 'night'], muteTableOnNight: false, playSiteMusicOnNight: true },
    no_stream:           { label: 'Без трансляции', badge: 'Протокол', scenes: [], muteTableOnNight: false, playSiteMusicOnNight: false }
  };
  let virtualPlatesSlot = 'day';

  const SCENE_META = {
    day:   { label: 'День',    obsName: 'ML — День',    svg: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>' },
    night: { label: 'Ночь',    obsName: 'ML — Ночь',    svg: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>' },
    comm:  { label: 'Студия',  obsName: 'ML — Студия',  svg: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>' },
    break: { label: 'Перерыв', obsName: 'ML — Перерыв', svg: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/></svg>' }
  };

  function loadCfg() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        profile: PROFILES[raw.profile] ? raw.profile : 'stream_commentators',
        nightDelaySec: typeof raw.nightDelaySec === 'number' ? raw.nightDelaySec : 0,
        tableAudioInput: raw.tableAudioInput || '',
        judgeMicInput: raw.judgeMicInput || '',
        bgMusicInput: raw.bgMusicInput || '',
        bgMusicDb: typeof raw.bgMusicDb === 'number' ? raw.bgMusicDb : -18,
        monitorTableOnDay: raw.monitorTableOnDay !== false,
        useStingers: raw.useStingers !== false,
        majorStingerMs: Number(raw.majorStingerMs) || 1200,
        dnStingerMs: Number(raw.dnStingerMs) || 600,
        paperMode: Boolean(raw.paperMode),
        sceneMap: raw.sceneMap || {}
      };
    } catch (_) {
      return { profile: 'stream_commentators', nightDelaySec: 0, tableAudioInput: '', judgeMicInput: '', bgMusicInput: '', bgMusicDb: -18, monitorTableOnDay: true, useStingers: true, majorStingerMs: 1200, dnStingerMs: 600, paperMode: false, sceneMap: {} };
    }
  }

  let cfg = loadCfg();
  function saveCfg() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    window.dispatchEvent(new CustomEvent('ml:obs-profile-changed', { detail: cfg }));
  }

  const urlParams = new URLSearchParams(location.search);
  let tournamentId = urlParams.get('tournament') || '';
  const tableNum = Math.max(1, parseInt(urlParams.get('table'), 10) || 1);

  let realTournamentTitle = '';
  let realTournamentLogo = '';
  let realTournamentTables = 1;
  let serverSources = {};
  let serverLayouts = null;

  function applyServerSceneLayouts(sl) {
    if (!sl || typeof sl !== 'object') return;
    serverLayouts = sl;
    let changed = false;
    if (sl.profile && PROFILES[sl.profile] && cfg.profile !== sl.profile) { cfg.profile = sl.profile; changed = true; }
    if (sl.stinger) {
      if (sl.stinger.major_ms) cfg.majorStingerMs = Number(sl.stinger.major_ms) || 1200;
      if (sl.stinger.dn_ms) cfg.dnStingerMs = Number(sl.stinger.dn_ms) || 600;
      if (sl.stinger.variant) cfg.stingerVariant = sl.stinger.variant;
    }
    cfg.nightDelaySec = 0;
    if (sl.sources && typeof sl.sources === 'object') {
      serverSources = { ...serverSources, ...sl.sources };
      if (sl.sources.table_audio && cfg.tableAudioInput !== sl.sources.table_audio) { cfg.tableAudioInput = sl.sources.table_audio; changed = true; }
      if (sl.sources.comm_mic && cfg.judgeMicInput !== sl.sources.comm_mic) { cfg.judgeMicInput = sl.sources.comm_mic; changed = true; }
      if (sl.sources.bg_music && cfg.bgMusicInput !== sl.sources.bg_music) { cfg.bgMusicInput = sl.sources.bg_music; changed = true; }
      if (typeof sl.sources.bg_music_db === 'number') cfg.bgMusicDb = sl.sources.bg_music_db;
      if (typeof sl.sources.night_delay_sec === 'number' && cfg.nightDelaySec !== sl.sources.night_delay_sec) { cfg.nightDelaySec = sl.sources.night_delay_sec; changed = true; }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
    renderStrip();
  }

  function hydrateTournamentSettings(tid) {
    if (!tid || !window.API || typeof window.API.getTournament !== 'function') return;
    tournamentId = tid;
    window.API.getTournament(tid).then(t => {
      if (!t) return;
      if (t.name) realTournamentTitle = t.name;
      realTournamentTables = Math.max(1, Number(t.total_tables) || 1);
      if (t.overlay_settings && t.overlay_settings.logo_url) realTournamentLogo = t.overlay_settings.logo_url;
      if (t.scene_layouts) applyServerSceneLayouts(t.scene_layouts);
    }).catch(() => {});
  }

  if (tournamentId) hydrateTournamentSettings(tournamentId);
  else {
    const checkGameDataTimer = setInterval(() => {
      if (window.gameData && window.gameData.tournament_id) {
        clearInterval(checkGameDataTimer);
        hydrateTournamentSettings(window.gameData.tournament_id);
      }
    }, 400);
    setTimeout(() => clearInterval(checkGameDataTimer), 12000);
  }

  let obsState = { obsConnected: false, bridgeOnline: false, currentScene: null, scenes: [], inputs: [], audioInputs: [], videoSettings: { baseWidth: 2560, baseHeight: 1440 } };
  let activeSock = null;
  let nightTimer = null;

  function resolveTableAudioName() {
    const allKnown = [].concat(obsState.audioInputs || [], obsState.inputs || []);
    if (cfg.tableAudioInput && (!allKnown.length || allKnown.includes(cfg.tableAudioInput))) return cfg.tableAudioInput;
    if (serverSources.table_audio && (!allKnown.length || allKnown.includes(serverSources.table_audio))) return serverSources.table_audio;
    if (cfg.tableAudioInput) return cfg.tableAudioInput;
    const auto = (obsState.audioInputs || []).find(n => /стол|table|srt|зал/i.test(n) && !/фон|муз|music|комм|comm/i.test(n));
    if (auto) { cfg.tableAudioInput = auto; localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg)); return auto; }
    return '';
  }

  function resolveBgMusicName() {
    if (cfg.bgMusicInput) return cfg.bgMusicInput;
    if (serverSources.bg_music) return serverSources.bg_music;
    return (obsState.audioInputs || []).find(n => /муз|music|фонов|ночь/i.test(n)) || '';
  }

  function applyPaperModeClass() {
    document.body.classList.toggle('ml-scoresheet-only', Boolean(cfg.paperMode));
  }

  const style = document.createElement('style');
  style.textContent = [
    '.gt-obs-strip { display:flex; align-items:center; gap:5px; width:100%; padding-top:4px; }',
    '.gt-obs-strip.is-hidden { display:none !important; }',
    '.ml-sc-btn { flex:1; height:34px; border-radius:7px; border:1px solid rgba(255,255,255,0.10); background:#161922; color:#CBD5E1; font-size:12.5px; font-weight:600; cursor:pointer; transition:all .14s ease; display:inline-flex; align-items:center; justify-content:center; gap:5px; }',
    '.ml-sc-btn:hover { border-color:rgba(255,255,255,0.22); color:#fff; }',
    '.ml-sc-btn.is-active { background:#F4F4F6; border-color:#F4F4F6; color:#090A0D; font-weight:700; }',
    '.ml-sc-btn.is-pending { border-color:#F59E0B; color:#FBBF24; }',
    '.ml-sc-more, .ml-sc-swap { flex:0 0 34px; width:34px; height:34px; border-radius:7px; border:1px solid rgba(255,255,255,0.10); background:#161922; color:#A0A6B4; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; font-size:12px; }',
    '.ml-sc-swap.is-swapped { background:#F4F4F6; color:#090A0D; border-color:#F4F4F6; }',
    '.ml-obs-topbtn { height:32px; padding:0 10px; border-radius:7px; border:1px solid rgba(255,255,255,0.12); background:#161922; color:#E2E8F0; font-size:12px; font-weight:600; cursor:pointer; white-space:nowrap; }',
    '.ml-obs-topbtn.is-ok { border-color:rgba(16,185,129,0.45); color:#34D399; background:rgba(16,185,129,0.10); }',
    '.ml-portal-menu { position:fixed; z-index:9999; min-width:210px; background:#12141C; border:1px solid rgba(255,255,255,0.14); border-radius:9px; padding:5px; box-shadow:0 18px 42px rgba(0,0,0,0.7); }',
    '.ml-portal-item { width:100%; padding:8px 10px; border:0; border-radius:6px; background:transparent; color:#E2E8F0; font-size:12.5px; display:flex; justify-content:space-between; align-items:center; cursor:pointer; text-align:left; }',
    '.ml-portal-item:hover, .ml-portal-item.active { background:#1C202D; }',
    '.ml-obs-modal-back { position:fixed; inset:0; z-index:9940; background:rgba(0,0,0,0.75); backdrop-filter:blur(5px); display:none; align-items:center; justify-content:center; padding:12px; }',
    '.ml-obs-modal-back.open { display:flex; }',
    '.ml-obs-modal { width:min(480px, 100%); max-height:92vh; overflow-y:auto; background:#101217; border:1px solid rgba(255,255,255,0.14); border-radius:12px; padding:16px; display:flex; flex-direction:column; gap:12px; color:#F4F4F6; }',
    '.ml-prof-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; }',
    '@media (max-width:480px) { .ml-prof-grid { grid-template-columns:1fr; } }',
    '.ml-prof-card { padding:9px 11px; border-radius:8px; border:1px solid rgba(255,255,255,0.08); background:#161922; color:#CBD5E1; font-size:12.5px; font-weight:600; display:flex; justify-content:space-between; align-items:center; cursor:pointer; }',
    '.ml-prof-card.active { border-color:#F4F4F6; background:#1E222E; color:#F4F4F6; }',
    '.ml-prof-badge { font-size:10.5px; padding:2px 6px; border-radius:4px; background:rgba(255,255,255,0.06); color:#A0A6B4; }',
    '.ml-field-row { display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:12.5px; color:#CBD5E1; flex-wrap:wrap; }',
    '.ml-field-row select, .ml-field-row input[type="number"] { height:32px; border-radius:6px; border:1px solid rgba(255,255,255,0.14); background:#090A0D; color:#F4F4F6; padding:0 8px; font-size:12px; }',
    'body.ml-scoresheet-only #rolesSection { display:none !important; }'
  ].join('\n');
  document.head.appendChild(style);

  const obsSection = document.getElementById('obsSection');
  if (obsSection) obsSection.style.display = 'none';

  const serviceRight = document.querySelector('.gt-service-right');
  const topbar = document.getElementById('gameTopbar');
  let topBtn = document.getElementById('mlUnifiedObsBtn');
  if (!topBtn && serviceRight) {
    topBtn = document.createElement('button');
    topBtn.type = 'button';
    topBtn.id = 'mlUnifiedObsBtn';
    topBtn.className = 'ml-obs-topbtn';
    topBtn.textContent = 'OBS';
    serviceRight.appendChild(topBtn);
  }

  let strip = document.getElementById('mlObsSceneStrip');
  if (!strip && topbar) {
    strip = document.createElement('div');
    strip.id = 'mlObsSceneStrip';
    strip.className = 'gt-obs-strip';
    const timersRow = topbar.querySelector('.gt-row-timers') || topbar.lastElementChild;
    topbar.insertBefore(strip, timersRow);
  }

  function resolveObsSceneName(slotKey) {
    const custom = cfg.sceneMap && cfg.sceneMap[slotKey];
    if (custom && obsState.scenes.includes(custom)) return custom;
    const defTitle = SCENE_META[slotKey].obsName;
    const suffix = tableNum > 1 ? (' · Стол ' + tableNum) : '';
    if (obsState.scenes.includes(defTitle + suffix)) return defTitle + suffix;
    if (obsState.scenes.includes(defTitle)) return defTitle;
    return defTitle + suffix;
  }

  function detectActiveSlotKey() {
    if (!obsState.currentScene) return null;
    for (const k of ['day', 'night', 'comm', 'break']) {
      if (obsState.currentScene === resolveObsSceneName(k)) return k;
    }
    return null;
  }

  function buildAudioStepsForSlot(targetKey) {
    const prof = PROFILES[cfg.profile] || PROFILES.stream_commentators;
    const tblAudio = resolveTableAudioName();
    const micInput = cfg.judgeMicInput || serverSources.comm_mic || '';
    const bgMusic = resolveBgMusicName();
    const steps = [];

    // Пункт 12: фоновая музыка убрана на всех сценах — если источник остался в OBS, гарантированно держим его muted
    if (bgMusic) steps.push({ type: 'mute', inputName: bgMusic, muted: true });

    if (targetKey === 'night') {
      if (prof.muteTableOnNight && tblAudio) {
        steps.push({ type: 'mute', inputName: tblAudio, muted: true });
        steps.push({ type: 'monitor', inputName: tblAudio, monitorType: 'OBS_MONITORING_TYPE_NONE' });
      }
      if (cfg.profile === 'stream_judge_mic') {
        if (micInput) steps.push({ type: 'mute', inputName: micInput, muted: true });
      } else if (micInput && cfg.profile === 'stream_commentators') {
        steps.push({ type: 'mute', inputName: micInput, muted: false });
      }
    } else if (targetKey === 'day') {
      if (tblAudio) {
        steps.push({ type: 'mute', inputName: tblAudio, muted: false });
        if (cfg.monitorTableOnDay !== false) {
          steps.push({ type: 'monitor', inputName: tblAudio, monitorType: 'OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT' });
        }
      }
      if (micInput && (cfg.profile === 'stream_judge_mic' || cfg.profile === 'stream_commentators')) {
        steps.push({ type: 'mute', inputName: micInput, muted: true });
      }
    } else if (targetKey === 'comm' || targetKey === 'break') {
      if (tblAudio) {
        steps.push({ type: 'mute', inputName: tblAudio, muted: true });
        steps.push({ type: 'monitor', inputName: tblAudio, monitorType: 'OBS_MONITORING_TYPE_NONE' });
      }
      if (targetKey === 'comm') {
        if (micInput) steps.push({ type: 'mute', inputName: micInput, muted: false });
      } else if (micInput && cfg.profile === 'stream_judge_mic') {
        steps.push({ type: 'mute', inputName: micInput, muted: true });
      }
    }
    return steps;
  }

  async function liveSwapNightCameras() {
    const activeTid = tournamentId || (window.gameData && window.gameData.tournament_id) || '';
    if (!activeTid) return;
    try {
      const t = await API.getTournament(activeTid);
      const sl = (t && t.scene_layouts && typeof t.scene_layouts === 'object') ? t.scene_layouts : {};
      if (!sl.scenes || !sl.scenes.night || !Array.isArray(sl.scenes.night.slots)) {
        sl.scenes = sl.scenes || {};
        sl.scenes.night = {
          slots: [
            { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0.018, y: 0.022, w: 0.706, h: 0.706, enabled: true, lock169: true },
            { id: 'comm_cam', role: 'comm_cam', label: cfg.profile === 'stream_judge_mic' ? 'Судья' : 'Комментаторы', x: 0.738, y: 0.022, w: 0.244, h: 0.244, enabled: true, lock169: true },
            { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.738, y: 0.280, w: 0.244, h: 0.448, enabled: true, lock169: false }
          ]
        };
      }
      const tSlot = sl.scenes.night.slots.find(s => s.role === 'table_cam');
      const cSlot = sl.scenes.night.slots.find(s => s.role === 'comm_cam');
      if (!tSlot || !cSlot) return;
      const tmp = { x: tSlot.x, y: tSlot.y, w: tSlot.w, h: tSlot.h };
      tSlot.x = cSlot.x; tSlot.y = cSlot.y; tSlot.w = cSlot.w; tSlot.h = cSlot.h;
      cSlot.x = tmp.x; cSlot.y = tmp.y; cSlot.w = tmp.w; cSlot.h = tmp.h;
      sl.night_cams_swapped = cSlot.w > tSlot.w;
      await API.updateTournamentSceneLayouts(activeTid, sl);
      serverLayouts = sl;
      renderStrip();

      // Двигаем источники в самой сцене OBS на лету!
      if (obsState.obsConnected && activeSock) {
        const baseW = Number(obsState.videoSettings?.baseWidth) || 2560;
        const baseH = Number(obsState.videoSettings?.baseHeight) || 1440;
        const sceneName = resolveObsSceneName('night');
        activeSock.emit('obs_rpc', { reqId: 'sw_' + Date.now(), method: 'obs_call', requestType: 'GetSceneItemList', requestData: { sceneName } }, (res) => {
          const items = (res && res.ok && res.data && Array.isArray(res.data.sceneItems)) ? res.data.sceneItems : [];
          const steps = [];
          const tSrc = (sl.sources && sl.sources.table_cam) || serverSources.table_cam;
          const cSrc = (sl.sources && sl.sources.comm_cam) || serverSources.comm_cam;
          [[tSrc, tSlot], [cSrc, cSlot]].forEach(([srcName, rect]) => {
            const it = srcName ? items.find(i => i.sourceName === srcName) : null;
            if (it && rect) {
              steps.push({
                requestType: 'SetSceneItemTransform',
                requestData: {
                  sceneName, sceneItemId: it.sceneItemId,
                  sceneItemTransform: {
                    positionX: Math.round(rect.x * baseW), positionY: Math.round(rect.y * baseH), rotation: 0, alignment: 5,
                    boundsType: 'OBS_BOUNDS_SCALE_OUTER', boundsAlignment: 0,
                    boundsWidth: Math.max(32, Math.round(rect.w * baseW)), boundsHeight: Math.max(32, Math.round(rect.h * baseH)),
                    cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
                  }
                }
              });
            }
          });
          if (steps.length) activeSock.emit('obs_command', { action: 'batch', steps });
        });
      }
      UI.showToast(sl.night_cams_swapped ? 'Ночь: ведущие в большом окне' : 'Ночь: стол в большом окне');
    } catch (e) {
      UI.showToast(e.message || 'Ошибка смены камер', 'error');
    }
  }

  function renderStrip() {
    if (!strip) return;
    const prof = PROFILES[cfg.profile] || PROFILES.stream_commentators;
    if (!prof.scenes.length) {
      strip.classList.add('is-hidden');
    } else {
      strip.classList.remove('is-hidden');
      const activeKey = cfg.profile === 'plates_only' ? virtualPlatesSlot : detectActiveSlotKey();
      const canSwap = (cfg.profile === 'stream_commentators' || cfg.profile === 'stream_judge_mic');
      const isSwapped = Boolean(serverLayouts && serverLayouts.night_cams_swapped);
      strip.innerHTML = prof.scenes.map(k => {
        const cls = 'ml-sc-btn' + (activeKey === k ? ' is-active' : '');
        return '<button type="button" class="' + cls + '" data-slot="' + k + '">' + SCENE_META[k].svg + '<span>' + SCENE_META[k].label + '</span></button>';
      }).join('') +
      (canSwap ? ('<button type="button" class="ml-sc-swap' + (isSwapped ? ' is-swapped' : '') + '" id="mlScSwapCamsBtn" title="Поменять камеры Стола и Ведущих местами в сцене Ночь">⇄</button>') : '') +
      '<button type="button" class="ml-sc-more" id="mlScMoreBtn" title="Все сцены OBS">▾</button>';

      strip.querySelectorAll('.ml-sc-btn').forEach(btn => {
        btn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); triggerSlotTransition(btn.dataset.slot, btn); });
      });
      const swapBtn = strip.querySelector('#mlScSwapCamsBtn');
      if (swapBtn) swapBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); liveSwapNightCameras(); });
      const moreBtn = strip.querySelector('#mlScMoreBtn');
      if (moreBtn) moreBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openPortalMenu(moreBtn); });
    }

    if (topBtn) {
      if (cfg.profile === 'no_stream') { topBtn.className = 'ml-obs-topbtn'; topBtn.textContent = 'Режим'; }
      else if (obsState.obsConnected) { topBtn.className = 'ml-obs-topbtn is-ok'; topBtn.textContent = obsState.streaming ? 'LIVE' : 'OBS ✓'; }
      else { topBtn.className = 'ml-obs-topbtn'; topBtn.textContent = 'OBS'; }
    }
    applyPaperModeClass();
  }

  function controlSiteMusic(playNight) {
    const isExt = localStorage.getItem('ml_judge_external_music') === '1';
    if (playNight && isExt) return;
    if (window.MusicPlayer) {
      if (playNight) window.MusicPlayer.playForNight();
      else window.MusicPlayer.stopForDay();
      return;
    }
    const audioEl = document.querySelector('audio');
    const playBtn = document.getElementById('musicPlayBtn');
    if (playNight && audioEl && audioEl.paused && playBtn) playBtn.click();
    else if (!playNight && audioEl && !audioEl.paused && playBtn) playBtn.click();
  }

  function snap30(ms) { return Math.max(200, Math.round(ms / (1000 / 30)) * (1000 / 30)); }

  function triggerSlotTransition(targetKey, btnEl) {
    const prof = PROFILES[cfg.profile] || PROFILES.stream_commentators;
    if (prof.playSiteMusicOnNight) {
      controlSiteMusic(targetKey === 'night');
    } else if (targetKey !== 'night') {
      controlSiteMusic(false);
    }
    if (cfg.profile === 'plates_only') {
      virtualPlatesSlot = targetKey;
      renderStrip();
      if (!obsState.obsConnected) return;
    }
    if (!activeSock) return UI.showToast('Нет связи с сервером', 'error');
    if (!obsState.obsConnected) {
      openSettingsModal();
      return UI.showToast('Док-панель OBS не подключена', 'error');
    }
    if (nightTimer) { clearTimeout(nightTimer); nightTimer = null; }
    const prevKey = detectActiveSlotKey();
    const targetSceneName = resolveObsSceneName(targetKey);
    const activeTid = tournamentId || (window.gameData && window.gameData.tournament_id) || '';

    const execSwitch = () => {
      const isDayNightPair = (prevKey === 'day' && targetKey === 'night') || (prevKey === 'night' && targetKey === 'day');
      const stingerStyle = isDayNightPair ? 'day_night' : 'major';
      const rawDur = isDayNightPair ? (Number(cfg.dnStingerMs) || 600) : (Number(cfg.majorStingerMs) || 1200);
      const durMs = Math.round(snap30(rawDur));
      const cutDelayMs = cfg.useStingers ? Math.round(snap30(durMs * 0.50)) : 0;

      if (cfg.useStingers && activeTid) {
        const subText = realTournamentTables > 1 ? (SCENE_META[targetKey].label.toUpperCase() + ' · СТОЛ ' + tableNum) : SCENE_META[targetKey].label.toUpperCase();
        activeSock.emit('trigger_stinger', {
          tournamentId: activeTid, table: tableNum, style: stingerStyle,
          variant: cfg.stingerVariant || (serverLayouts && serverLayouts.stinger && serverLayouts.stinger.variant) || 'diagonal_blade',
          durationMs: durMs, cutMs: cutDelayMs,
          title: realTournamentTitle || (window.gameData && window.gameData.tournament_name) || '',
          subtitle: subText, logoUrl: realTournamentLogo || ''
        });
      }

      setTimeout(() => {
        const steps = buildAudioStepsForSlot(targetKey);
        steps.push({ type: 'scene', sceneName: targetSceneName, instantCut: cfg.useStingers });
        activeSock.emit('obs_command', { action: 'batch', steps });
      }, cutDelayMs);
    };

    // Пункт 13: переход в «Ночь» всегда мгновенный без задержки
    execSwitch();
  }

  let openMenuEl = null;
  function closePortalMenu() { if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; } }
  function openPortalMenu(anchor) {
    if (openMenuEl) { closePortalMenu(); return; }
    const rect = anchor.getBoundingClientRect();
    const menu = document.createElement('div');
    menu.className = 'ml-portal-menu';
    const scenes = obsState.scenes.length ? obsState.scenes : ['Нет сцен (проверьте OBS Bridge)'];
    menu.innerHTML = scenes.map(sc => {
      const act = sc === obsState.currentScene ? ' active' : '';
      return '<button type="button" class="ml-portal-item' + act + '" data-sc="' + UI.escapeHtml(sc) + '"><span>' + UI.escapeHtml(sc) + '</span>' + (act ? '<span>●</span>' : '') + '</button>';
    }).join('') +
    '<div style="border-top:1px solid rgba(255,255,255,0.08);margin:4px 0;"></div>' +
    '<button type="button" class="ml-portal-item" data-open-studio="1"><span>Сцены и мультичат OBS</span><span>↗</span></button>';

    document.body.appendChild(menu);
    const mRect = menu.getBoundingClientRect();
    menu.style.top = (rect.bottom + 6) + 'px';
    menu.style.left = Math.max(8, Math.min(window.innerWidth - mRect.width - 8, rect.right - mRect.width)) + 'px';
    openMenuEl = menu;

    menu.querySelectorAll('[data-sc]').forEach(b => {
      b.addEventListener('click', (e) => {
        e.stopPropagation(); closePortalMenu();
        if (!obsState.obsConnected || !activeSock) return;
        const scName = b.dataset.sc;
        let matchedSlot = null;
        for (const k of ['day', 'night', 'comm', 'break']) { if (scName === resolveObsSceneName(k)) { matchedSlot = k; break; } }
        if (matchedSlot) {
          const prof = PROFILES[cfg.profile] || PROFILES.stream_commentators;
          if (prof.playSiteMusicOnNight) controlSiteMusic(matchedSlot === 'night');
          else if (matchedSlot !== 'night') controlSiteMusic(false);
          const steps = buildAudioStepsForSlot(matchedSlot);
          steps.push({ type: 'scene', sceneName: scName, instantCut: false });
          activeSock.emit('obs_command', { action: 'batch', steps });
        } else activeSock.emit('obs_command', { action: 'switch_scene', sceneName: scName });
      });
    });
    const stBtn = menu.querySelector('[data-open-studio]');
    if (stBtn) stBtn.addEventListener('click', (e) => {
      e.stopPropagation(); closePortalMenu();
      const activeTid = tournamentId || (window.gameData && window.gameData.tournament_id) || '';
      if (window.MafLegendSceneStudio) window.MafLegendSceneStudio.open({ tournamentId: activeTid, table: tableNum });
    });
    setTimeout(() => document.addEventListener('click', closePortalMenu, { once: true }), 10);
  }

  let modalBack = null;
  function openSettingsModal() {
    if (!modalBack) {
      modalBack = document.createElement('div');
      modalBack.className = 'ml-obs-modal-back';
      document.body.appendChild(modalBack);
      modalBack.addEventListener('click', (e) => { if (e.target === modalBack) modalBack.classList.remove('open'); });
    }
    const resolvedTbl = resolveTableAudioName();
    const knownAudio = Array.from(new Set([].concat(obsState.audioInputs || [], resolvedTbl ? [resolvedTbl] : [])));
    const audioOpts = '<option value="">— Не выбрано —</option>' + knownAudio.map(a => '<option value="' + UI.escapeHtml(a) + '">' + UI.escapeHtml(a) + '</option>').join('');

    modalBack.innerHTML =
      '<div class="ml-obs-modal">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;">' +
          '<strong style="font-size:15px;">Режим эфира и OBS</strong>' +
          '<button type="button" class="ml-sc-more" id="mlObsCloseX">✕</button>' +
        '</div>' +
        '<div class="ml-prof-grid">' +
          Object.entries(PROFILES).map(([k, v]) =>
            '<button type="button" class="ml-prof-card' + (cfg.profile === k ? ' active' : '') + '" data-prof="' + k + '">' +
              '<span>' + v.label + '</span><span class="ml-prof-badge">' + v.badge + '</span>' +
            '</button>'
          ).join('') +
        '</div>' +
        '<div class="ml-field-row">' +
          '<span>OBS Bridge: <strong style="color:' + (obsState.obsConnected ? '#34D399' : '#FB7185') + ';">' + (obsState.obsConnected ? 'Подключён' : 'Ожидание') + '</strong></span>' +
          '<button type="button" class="ml-obs-topbtn" id="mlCopyDockBtn">Ссылка Док-панели</button>' +
        '</div>' +
        '<div class="ml-field-row"><span>Плавные переходы (30 FPS)</span><input type="checkbox" id="mlUseStingersChk" ' + (cfg.useStingers ? 'checked' : '') + '></div>' +
        '<div class="ml-field-row"><span>Музыка на сцене «Ночь»</span>' +
          '<select id="mlNightMusicSrcSel" style="max-width:210px;">' +
            '<option value="builtin"' + (localStorage.getItem('ml_judge_external_music') !== '1' ? ' selected' : '') + '>С сайта (автозапуск)</option>' +
            '<option value="external_bt"' + (localStorage.getItem('ml_judge_external_music') === '1' ? ' selected' : '') + '>Своя со стороннего приложения</option>' +
          '</select>' +
        '</div>' +
        (cfg.profile === 'stream_commentators' || cfg.profile === 'stream_judge_mic' ? (
          '<div class="ml-field-row"><span>Звук стола</span><select id="mlTableAudSel" style="max-width:200px;">' + audioOpts + '</select></div>' +
          '<div class="ml-field-row"><span>Слышать стол в колонках Днём</span><input type="checkbox" id="mlMonTableDayChk" ' + (cfg.monitorTableOnDay !== false ? 'checked' : '') + '></div>'
        ) : '') +
        (cfg.profile === 'stream_judge_mic' ? (
          '<div class="ml-field-row"><span>Микрофон судьи (выкл. ночью)</span><select id="mlJudgeAudSel" style="max-width:200px;">' + audioOpts + '</select></div>'
        ) : '') +
        '<div class="ml-field-row"><span>Только бумажный протокол</span><input type="checkbox" id="mlPaperModeChk" ' + (cfg.paperMode ? 'checked' : '') + '></div>' +
        '<div style="padding-top:8px;border-top:1px solid rgba(255,255,255,0.08);">' +
          '<button type="button" class="btn btn-primary" id="mlOpenSceneStudioFromGame" style="width:100%;">Сцены и мультичат OBS</button>' +
        '</div>' +
      '</div>';

    const tSel = modalBack.querySelector('#mlTableAudSel');
    if (tSel && resolvedTbl) tSel.value = resolvedTbl;
    const jSel = modalBack.querySelector('#mlJudgeAudSel');
    if (jSel && cfg.judgeMicInput) jSel.value = cfg.judgeMicInput;
    const monChk = modalBack.querySelector('#mlMonTableDayChk');
    if (monChk) monChk.onchange = (e) => { cfg.monitorTableOnDay = e.target.checked; saveCfg(); };

    modalBack.querySelector('#mlObsCloseX').onclick = () => modalBack.classList.remove('open');
    modalBack.querySelectorAll('[data-prof]').forEach(b => {
      b.onclick = () => { cfg.profile = b.dataset.prof; saveCfg(); renderStrip(); openSettingsModal(); };
    });
    modalBack.querySelector('#mlUseStingersChk').onchange = (e) => { cfg.useStingers = e.target.checked; saveCfg(); };
    const musSrcSel = modalBack.querySelector('#mlNightMusicSrcSel');
    if (musSrcSel) musSrcSel.onchange = (e) => {
      const isExt = e.target.value === 'external_bt';
      localStorage.setItem('ml_judge_external_music', isExt ? '1' : '0');
      localStorage.setItem('ml_judge_audio_source', isExt ? 'external_bt' : 'builtin');
      if (isExt) controlSiteMusic(false);
      window.dispatchEvent(new CustomEvent('ml:music-source-changed'));
    };
    const ndEl = modalBack.querySelector('#mlNightDelayInp'); if (ndEl) ndEl.onchange = () => {};
    modalBack.querySelector('#mlPaperModeChk').onchange = (e) => { cfg.paperMode = e.target.checked; saveCfg(); applyPaperModeClass(); };
    if (tSel) tSel.onchange = () => { cfg.tableAudioInput = tSel.value; saveCfg(); };
    if (jSel) jSel.onchange = () => { cfg.judgeMicInput = jSel.value; saveCfg(); };

    modalBack.querySelector('#mlCopyDockBtn').onclick = async (ev) => {
      const btn = ev.currentTarget;
      try {
        const resp = await API.request('/auth/obs-dock-token');
        await UI.copyToClipboard(location.origin + '/obs-bridge.html?token=' + encodeURIComponent(resp.token), modalBack);
        btn.textContent = '✓ Скопировано';
        UI.showToast('Ссылка Док-панели скопирована');
      } catch (_) {
        await UI.copyToClipboard(location.origin + '/obs-bridge.html?token=' + encodeURIComponent(API.getToken() || ''), modalBack);
      }
    };

    modalBack.querySelector('#mlOpenSceneStudioFromGame').onclick = () => {
      modalBack.classList.remove('open');
      const activeTid = tournamentId || (window.gameData && window.gameData.tournament_id) || '';
      if (window.MafLegendSceneStudio) window.MafLegendSceneStudio.open({ tournamentId: activeTid, table: tableNum });
    };
    modalBack.classList.add('open');
  }

  if (topBtn) topBtn.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); openSettingsModal(); });

  function connectAutopilotSocket() {
    const token = API.getToken();
    const shared = window.gameSocket || window.socket;
    if (shared) { activeSock = shared; if (token) activeSock.emit('authenticate', token); }
    else if (window.io) {
      const socketUrl = (window.OVERLAY_CONFIG && window.OVERLAY_CONFIG.SOCKET_URL) || location.origin;
      activeSock = window.io(socketUrl, { auth: { token }, transports: ['websocket', 'polling'] });
    }
    if (!activeSock) return;
    activeSock.on('connect', () => {
      const freshTok = API.getToken();
      if (freshTok) activeSock.emit('authenticate', freshTok);
      activeSock.emit('obs_rpc', { reqId: 'init_' + Date.now(), method: 'ping_status' });
    });
    activeSock.on('scene_layouts_updated', (p = {}) => {
      const activeTid = tournamentId || (window.gameData && window.gameData.tournament_id) || '';
      if ((!activeTid || p.tournamentId === activeTid) && p.scene_layouts) applyServerSceneLayouts(p.scene_layouts);
    });
    activeSock.on('obs_status', (st) => {
      if (!st) return;
      obsState = { ...obsState, ...st };
      resolveTableAudioName();
      renderStrip();
    });
    activeSock.emit('obs_rpc', { reqId: 'boot_' + Date.now(), method: 'ping_status' });
  }

  window.addEventListener('ml:obs-profile-changed', () => { cfg = loadCfg(); renderStrip(); });
  window.addEventListener('storage', (ev) => { if (ev.key === STORAGE_KEY) { cfg = loadCfg(); renderStrip(); } });
  renderStrip();
  setTimeout(connectAutopilotSocket, 120);
})();
