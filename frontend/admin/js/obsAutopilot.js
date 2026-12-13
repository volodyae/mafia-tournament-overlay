// Единый пульт эфира OBS (game.html и OBS Dock ML) — 30 FPS стингеры, синхронизация аудио из БД турнира + отключение мониторинга стола в колонках комментаторов ночью
(function() {
  if (!document.body || !document.body.classList.contains('game-page')) return;

  const STORAGE_KEY = 'ml_obs_autopilot_cfg_v4';
  const PROFILES = {
    stream_commentators: { label: 'С комментаторами', badge: '4 сцены', scenes: ['day', 'night', 'comm', 'break'], muteTableOnNight: true, playSiteMusicOnNight: false },
    stream_no_comm:      { label: 'Без комментаторов', badge: '3 сцены', scenes: ['day', 'night', 'break'], muteTableOnNight: false, playSiteMusicOnNight: true },
    stream_judge_mic:    { label: 'Судья-комментатор', badge: '4 сцены', scenes: ['day', 'night', 'comm', 'break'], muteTableOnNight: true, playSiteMusicOnNight: false },
    plates_only:         { label: 'Только плашки', badge: '1 сцена', scenes: [], muteTableOnNight: false, playSiteMusicOnNight: false },
    no_stream:           { label: 'Без трансляции', badge: 'Протокол', scenes: [], muteTableOnNight: false, playSiteMusicOnNight: false }
  };

  const SCENE_META = {
    day:   { label: 'День',    obsName: 'ML — День' },
    night: { label: 'Ночь',    obsName: 'ML — Ночь' },
    comm:  { label: 'Студия',  obsName: 'ML — Студия' },
    break: { label: 'Перерыв', obsName: 'ML — Перерыв' }
  };

  function loadCfg() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      return {
        profile: PROFILES[raw.profile] ? raw.profile : 'stream_commentators',
        nightDelaySec: typeof raw.nightDelaySec === 'number' ? raw.nightDelaySec : 0,
        tableAudioInput: raw.tableAudioInput || '',
        judgeMicInput: raw.judgeMicInput || '',
        monitorTableOnDay: raw.monitorTableOnDay !== false,
        useStingers: raw.useStingers !== false,
        majorStingerMs: Number(raw.majorStingerMs) || 1200,
        dnStingerMs: Number(raw.dnStingerMs) || 600,
        paperMode: Boolean(raw.paperMode),
        sceneMap: raw.sceneMap || {}
      };
    } catch (_) {
      return { profile: 'stream_commentators', nightDelaySec: 0, tableAudioInput: '', judgeMicInput: '', monitorTableOnDay: true, useStingers: true, majorStingerMs: 1200, dnStingerMs: 600, paperMode: false, sceneMap: {} };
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

  function applyServerSceneLayouts(sl) {
    if (!sl || typeof sl !== 'object') return;
    let changed = false;
    if (sl.profile && PROFILES[sl.profile] && cfg.profile !== sl.profile) {
      cfg.profile = sl.profile;
      changed = true;
    }
    if (sl.stinger) {
      if (sl.stinger.major_ms) cfg.majorStingerMs = Number(sl.stinger.major_ms) || 1200;
      if (sl.stinger.dn_ms) cfg.dnStingerMs = Number(sl.stinger.dn_ms) || 600;
    }
    if (sl.sources && typeof sl.sources === 'object') {
      serverSources = { ...serverSources, ...sl.sources };
      if (sl.sources.table_audio && cfg.tableAudioInput !== sl.sources.table_audio) {
        cfg.tableAudioInput = sl.sources.table_audio;
        changed = true;
      }
      if (sl.sources.comm_mic && cfg.judgeMicInput !== sl.sources.comm_mic) {
        cfg.judgeMicInput = sl.sources.comm_mic;
        changed = true;
      }
      if (typeof sl.sources.night_delay_sec === 'number' && cfg.nightDelaySec !== sl.sources.night_delay_sec) {
        cfg.nightDelaySec = sl.sources.night_delay_sec;
        changed = true;
      }
    }
    if (changed) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
      renderStrip();
    }
  }

  function hydrateTournamentSettings(tid) {
    if (!tid || !window.API || typeof window.API.getTournament !== 'function') return;
    tournamentId = tid;
    window.API.getTournament(tid).then(t => {
      if (!t) return;
      if (t.name) realTournamentTitle = t.name;
      realTournamentTables = Math.max(1, Number(t.total_tables) || 1);
      if (t.overlay_settings && t.overlay_settings.logo_url) {
        realTournamentLogo = t.overlay_settings.logo_url;
      }
      if (t.scene_layouts) applyServerSceneLayouts(t.scene_layouts);
    }).catch(() => {});
  }

  if (tournamentId) {
    hydrateTournamentSettings(tournamentId);
  } else {
    const checkGameDataTimer = setInterval(() => {
      if (window.gameData && window.gameData.tournament_id) {
        clearInterval(checkGameDataTimer);
        hydrateTournamentSettings(window.gameData.tournament_id);
      }
    }, 400);
    setTimeout(() => clearInterval(checkGameDataTimer), 12000);
  }

  let obsState = { obsConnected: false, bridgeOnline: false, currentScene: null, scenes: [], inputs: [], audioInputs: [] };
  let activeSock = null;
  let nightTimer = null;

  // Надёжный резолвер имени звукового входа стола (из настроек, из БД турнира или авто-поиском по входам OBS)
  function resolveTableAudioName() {
    const allKnown = [].concat(obsState.audioInputs || [], obsState.inputs || []);
    if (cfg.tableAudioInput && (!allKnown.length || allKnown.includes(cfg.tableAudioInput))) {
      return cfg.tableAudioInput;
    }
    if (serverSources.table_audio && (!allKnown.length || allKnown.includes(serverSources.table_audio))) {
      return serverSources.table_audio;
    }
    if (cfg.tableAudioInput) return cfg.tableAudioInput;
    const auto = (obsState.audioInputs || []).find(n => /стол|table|srt|зал/i.test(n) && !/фон|муз|music|комм|comm/i.test(n));
    if (auto) {
      cfg.tableAudioInput = auto;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
      return auto;
    }
    return '';
  }

  function applyPaperModeClass() {
    document.body.classList.toggle('ml-scoresheet-only', Boolean(cfg.paperMode));
  }

  const style = document.createElement('style');
  style.textContent = [
    '.gt-obs-strip { display:flex; align-items:center; gap:5px; width:100%; padding-top:6px; }',
    '.gt-obs-strip.is-hidden { display:none !important; }',
    '.ml-sc-btn { flex:1 1 0; min-width:0; height:30px; border-radius:6px; border:1px solid rgba(255,255,255,0.10); background:#14161D; color:#CBD5E1; font-size:12px; font-weight:600; cursor:pointer; padding:0 6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; transition:all .14s ease; }',
    '.ml-sc-btn:hover { border-color:rgba(255,255,255,0.22); color:#fff; }',
    '.ml-sc-btn.is-active { background:rgba(196,30,58,0.24); border-color:#C41E3A; color:#fff; }',
    '.ml-sc-btn.is-pending { background:rgba(229,169,60,0.24); border-color:#E5A93C; color:#FDE68A; }',
    '.ml-sc-more { flex:0 0 28px; width:28px; height:30px; border-radius:6px; border:1px solid rgba(255,255,255,0.10); background:#14161D; color:#94A3B8; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; font-size:11px; }',
    '.ml-obs-topbtn { height:28px; padding:0 9px; border-radius:6px; border:1px solid rgba(255,255,255,0.12); background:#14161D; color:#CBD5E1; font-size:11.5px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:5px; }',
    '.ml-obs-topbtn.is-ok { border-color:rgba(34,197,94,0.45); color:#4ADE80; background:rgba(34,197,94,0.10); }',
    '.ml-portal-menu { position:fixed; z-index:100020; background:#13151C; border:1px solid #282D3C; border-radius:8px; padding:5px; min-width:210px; max-height:280px; overflow-y:auto; box-shadow:0 16px 40px rgba(0,0,0,0.65); }',
    '.ml-portal-item { width:100%; text-align:left; background:transparent; border:0; color:#E2E8F0; padding:7px 10px; border-radius:5px; font-size:12px; cursor:pointer; display:flex; justify-content:space-between; align-items:center; }',
    '.ml-portal-item:hover { background:rgba(255,255,255,0.07); }',
    '.ml-portal-item.active { color:#4ADE80; font-weight:600; }',
    '.ml-obs-modal-back { position:fixed; inset:0; z-index:100010; background:rgba(0,0,0,0.72); display:none; align-items:center; justify-content:center; padding:14px; }',
    '.ml-obs-modal-back.open { display:flex; }',
    '.ml-obs-modal { width:min(540px, 100%); background:#12141B; border:1px solid #252A38; border-radius:10px; padding:16px; color:#F1F5F9; display:flex; flex-direction:column; gap:12px; max-height:90vh; overflow-y:auto; }',
    '.ml-prof-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; }',
    '.ml-prof-card { padding:8px 10px; border-radius:6px; border:1px solid #252A38; background:#0C0E14; color:#CBD5E1; font-size:12px; font-weight:600; cursor:pointer; display:flex; justify-content:space-between; align-items:center; }',
    '.ml-prof-card.active { border-color:#C41E3A; background:rgba(196,30,58,0.16); color:#fff; }',
    '.ml-prof-badge { font-size:10px; color:#94A3B8; background:rgba(255,255,255,0.06); padding:2px 6px; border-radius:4px; }',
    '.ml-field-row { display:flex; align-items:center; justify-content:space-between; gap:10px; font-size:12.5px; color:#CBD5E1; }',
    '.ml-field-row select, .ml-field-row input[type="number"] { background:#090B10; border:1px solid #252A38; color:#fff; border-radius:6px; height:30px; padding:0 8px; font-size:12px; }',
    'body.ml-scoresheet-only .rounds-card, body.ml-scoresheet-only .cp-timers { display:none !important; }'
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
    const timersRow = topbar.querySelector('.gt-timers-row') || topbar.lastElementChild;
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

  // Формируем шаги управления звуком стола (Mute в трансляцию + отключение/включение мониторинга в колонках комментаторов)
  function buildAudioStepsForSlot(targetKey) {
    const prof = PROFILES[cfg.profile] || PROFILES.stream_commentators;
    const tblAudio = resolveTableAudioName();
    const steps = [];

    if (targetKey === 'night') {
      if (prof.muteTableOnNight && tblAudio) {
        steps.push({ type: 'mute', inputName: tblAudio, muted: true });
        steps.push({ type: 'monitor', inputName: tblAudio, monitorType: 'OBS_MONITORING_TYPE_NONE' });
      }
      if (cfg.profile === 'stream_judge_mic' && cfg.judgeMicInput) {
        steps.push({ type: 'mute', inputName: cfg.judgeMicInput, muted: false });
      }
    } else if (targetKey === 'day') {
      if (tblAudio) {
        steps.push({ type: 'mute', inputName: tblAudio, muted: false });
        if (cfg.monitorTableOnDay !== false) {
          steps.push({ type: 'monitor', inputName: tblAudio, monitorType: 'OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT' });
        }
      }
      if (cfg.profile === 'stream_judge_mic' && cfg.judgeMicInput) {
        steps.push({ type: 'mute', inputName: cfg.judgeMicInput, muted: true });
      }
    } else if (targetKey === 'comm' || targetKey === 'break') {
      if (tblAudio) {
        steps.push({ type: 'mute', inputName: tblAudio, muted: true });
        steps.push({ type: 'monitor', inputName: tblAudio, monitorType: 'OBS_MONITORING_TYPE_NONE' });
      }
      if (targetKey === 'comm' && cfg.judgeMicInput) {
        steps.push({ type: 'mute', inputName: cfg.judgeMicInput, muted: false });
      }
    }
    return steps;
  }

  function renderStrip() {
    if (!strip) return;
    const prof = PROFILES[cfg.profile] || PROFILES.stream_commentators;
    if (!prof.scenes.length) {
      strip.classList.add('is-hidden');
    } else {
      strip.classList.remove('is-hidden');
      const activeKey = detectActiveSlotKey();
      strip.innerHTML = prof.scenes.map(k => {
        const cls = 'ml-sc-btn' + (activeKey === k ? ' is-active' : '');
        return '<button type="button" class="' + cls + '" data-slot="' + k + '">' + SCENE_META[k].label + '</button>';
      }).join('') + '<button type="button" class="ml-sc-more" id="mlScMoreBtn" title="Все сцены OBS">▾</button>';

      strip.querySelectorAll('.ml-sc-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          triggerSlotTransition(btn.dataset.slot, btn);
        });
      });

      const moreBtn = strip.querySelector('#mlScMoreBtn');
      if (moreBtn) {
        moreBtn.addEventListener('click', (e) => {
          e.preventDefault(); e.stopPropagation();
          openPortalMenu(moreBtn);
        });
      }
    }

    if (topBtn) {
      if (cfg.profile === 'no_stream') { topBtn.className = 'ml-obs-topbtn'; topBtn.textContent = 'Режим'; }
      else if (obsState.obsConnected) { topBtn.className = 'ml-obs-topbtn is-ok'; topBtn.textContent = obsState.streaming ? 'OBS · LIVE' : 'OBS ✓'; }
      else { topBtn.className = 'ml-obs-topbtn'; topBtn.textContent = 'OBS'; }
    }
    applyPaperModeClass();
  }

  function controlSiteMusic(playNight) {
    if (localStorage.getItem('ml_judge_external_music') === '1') return;
    const audioEl = document.querySelector('audio');
    const playBtn = document.getElementById('musicPlayBtn');
    if (playNight) {
      if (audioEl && audioEl.paused && playBtn) playBtn.click();
    } else {
      if (audioEl && !audioEl.paused && playBtn) playBtn.click();
    }
  }

  function snap30(ms) {
    return Math.max(200, Math.round(ms / (1000 / 30)) * (1000 / 30));
  }

  function triggerSlotTransition(targetKey, btnEl) {
    if (!activeSock) return UI.showToast('Нет связи с сервером', 'error');
    if (!obsState.obsConnected) {
      openSettingsModal();
      return UI.showToast('Док-панель OBS не подключена. Проверьте панель OBS Bridge.', 'error');
    }

    if (nightTimer) { clearTimeout(nightTimer); nightTimer = null; }
    const prof = PROFILES[cfg.profile] || PROFILES.stream_commentators;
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
        const subText = realTournamentTables > 1
          ? (SCENE_META[targetKey].label.toUpperCase() + ' · СТОЛ ' + tableNum)
          : SCENE_META[targetKey].label.toUpperCase();
        activeSock.emit('trigger_stinger', {
          tournamentId: activeTid,
          table: tableNum,
          style: stingerStyle,
          durationMs: durMs,
          cutMs: cutDelayMs,
          title: realTournamentTitle || (window.gameData && window.gameData.tournament_name) || '',
          subtitle: subText,
          logoUrl: realTournamentLogo || ''
        });
      }

      setTimeout(() => {
        const steps = buildAudioStepsForSlot(targetKey);
        steps.push({ type: 'scene', sceneName: targetSceneName, instantCut: cfg.useStingers });
        activeSock.emit('obs_command', { action: 'batch', steps });

        if (targetKey === 'night' && prof.playSiteMusicOnNight) controlSiteMusic(true);
        else if (targetKey === 'day') controlSiteMusic(false);
      }, cutDelayMs);
    };

    if (targetKey === 'night' && cfg.nightDelaySec > 0) {
      if (btnEl) btnEl.classList.add('is-pending');
      nightTimer = setTimeout(() => {
        if (btnEl) btnEl.classList.remove('is-pending');
        execSwitch();
      }, Math.round(cfg.nightDelaySec * 1000));
    } else {
      execSwitch();
    }
  }

  let openMenuEl = null;
  function closePortalMenu() {
    if (openMenuEl) { openMenuEl.remove(); openMenuEl = null; }
  }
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
    '<div style="border-top:1px solid #252A38;margin:4px 0;"></div>' +
    '<button type="button" class="ml-portal-item" data-open-studio="1"><span>Конструктор ТВ-сцен и Чата</span><span>↗</span></button>';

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
        for (const k of ['day', 'night', 'comm', 'break']) {
          if (scName === resolveObsSceneName(k)) { matchedSlot = k; break; }
        }
        if (matchedSlot) {
          const steps = buildAudioStepsForSlot(matchedSlot);
          steps.push({ type: 'scene', sceneName: scName, instantCut: false });
          activeSock.emit('obs_command', { action: 'batch', steps });
        } else {
          activeSock.emit('obs_command', { action: 'switch_scene', sceneName: scName });
        }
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
    const audioOpts = '<option value="">— Не выбрано —</option>' +
      knownAudio.map(a => '<option value="' + UI.escapeHtml(a) + '">' + UI.escapeHtml(a) + '</option>').join('');

    modalBack.innerHTML =
      '<div class="ml-obs-modal">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;">' +
          '<strong style="font-size:14px;">Эфир и подключение OBS</strong>' +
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
          '<span>Статус OBS Dock: <strong style="color:' + (obsState.obsConnected ? '#4ADE80' : '#F87171') + ';">' +
            (obsState.obsConnected ? ('Подключён (' + (obsState.currentScene || 'ОК') + ')') : 'Ожидание') + '</strong></span>' +
          '<button type="button" class="ml-obs-topbtn" id="mlCopyDockBtn">Скопировать URL Док-панели</button>' +
        '</div>' +
        '<div class="ml-field-row">' +
          '<span>Анимированные стингер-переходы (30 FPS)</span>' +
          '<input type="checkbox" id="mlUseStingersChk" ' + (cfg.useStingers ? 'checked' : '') + '>' +
        '</div>' +
        '<div class="ml-field-row">' +
          '<span>Задержка после слова «Ночь» (сек)</span>' +
          '<input type="number" id="mlNightDelayInp" min="0" max="5" step="0.5" value="' + cfg.nightDelaySec + '" style="width:74px;">' +
        '</div>' +
        (cfg.profile === 'stream_commentators' || cfg.profile === 'stream_judge_mic' ? (
          '<div class="ml-field-row"><span>Звук стола (Mute ночью + колонки)</span><select id="mlTableAudSel" style="max-width:210px;">' + audioOpts + '</select></div>' +
          '<div class="ml-field-row"><span>Слышать стол в колонках Днём</span><input type="checkbox" id="mlMonTableDayChk" ' + (cfg.monitorTableOnDay !== false ? 'checked' : '') + '></div>'
        ) : '') +
        (cfg.profile === 'stream_judge_mic' ? (
          '<div class="ml-field-row"><span>Микрофон судьи (ON ночью)</span><select id="mlJudgeAudSel" style="max-width:210px;">' + audioOpts + '</select></div>'
        ) : '') +
        '<div class="ml-field-row">' +
          '<span>Веду протокол на бумаге (только итог)</span>' +
          '<input type="checkbox" id="mlPaperModeChk" ' + (cfg.paperMode ? 'checked' : '') + '>' +
        '</div>' +
        '<div style="display:flex;gap:8px;justify-content:space-between;padding-top:6px;border-top:1px solid #222634;">' +
          '<button type="button" class="btn btn-primary" id="mlOpenSceneStudioFromGame" style="width:100%;">Открыть Конструктор ТВ-сцен и Мультичата</button>' +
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
    modalBack.querySelector('#mlNightDelayInp').onchange = (e) => { cfg.nightDelaySec = Math.max(0, Math.min(5, parseFloat(e.target.value) || 0)); saveCfg(); };
    modalBack.querySelector('#mlPaperModeChk').onchange = (e) => { cfg.paperMode = e.target.checked; saveCfg(); applyPaperModeClass(); };
    if (tSel) tSel.onchange = () => { cfg.tableAudioInput = tSel.value; saveCfg(); };
    if (jSel) jSel.onchange = () => { cfg.judgeMicInput = jSel.value; saveCfg(); };

    modalBack.querySelector('#mlCopyDockBtn').onclick = async (ev) => {
      const btn = ev.currentTarget;
      try {
        const resp = await API.request('/auth/obs-dock-token');
        const dockUrl = location.origin + '/obs-bridge.html?token=' + encodeURIComponent(resp.token);
        await UI.copyToClipboard(dockUrl, modalBack);
        btn.textContent = '✓ URL скопирован';
        UI.showToast('Постоянная ссылка Док-панели OBS скопирована');
      } catch (_) {
        const fallback = location.origin + '/obs-bridge.html?token=' + encodeURIComponent(API.getToken() || '');
        await UI.copyToClipboard(fallback, modalBack);
        UI.showToast('Ссылка Док-панели скопирована');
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
    if (shared) {
      activeSock = shared;
      if (token) activeSock.emit('authenticate', token);
    } else if (window.io) {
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
      if ((!activeTid || p.tournamentId === activeTid) && p.scene_layouts) {
        applyServerSceneLayouts(p.scene_layouts);
      }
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
