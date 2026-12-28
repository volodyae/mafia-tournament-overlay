// MafLegend Scene Studio v39 — Clean 3-Tab Inspector with SVG Icons, Night Cam Swap, No-Comm Tall Chat, Judge Mic Mute & Holiday Mode
(function() {
  if (window.MafLegendSceneStudio) return;

  const AUTOPILOT_KEY = 'ml_obs_autopilot_cfg_v4';
  const SVG = {
    comm: '<svg class="ic" viewBox="0 0 24 24"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>',
    nocomm: '<svg class="ic" viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="2"/><line x1="15" y1="4" x2="15" y2="20"/></svg>',
    judge: '<svg class="ic" viewBox="0 0 24 24"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M19 8v6m3-3h-6"/></svg>',
    plates: '<svg class="ic" viewBox="0 0 24 24"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="6" y1="13" x2="18" y2="13"/></svg>',
    nostream: '<svg class="ic" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    day: '<svg class="ic" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41"/></svg>',
    night: '<svg class="ic" viewBox="0 0 24 24"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>',
    studio: '<svg class="ic" viewBox="0 0 24 24"><rect x="2" y="7" width="20" height="15" rx="2"/><polyline points="17 2 12 7 7 2"/></svg>',
    brk: '<svg class="ic" viewBox="0 0 24 24"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/></svg>',
    swap: '<svg class="ic" viewBox="0 0 24 24"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
    cam: '<svg class="ic" viewBox="0 0 24 24"><polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg>',
    chat: '<svg class="ic" viewBox="0 0 24 24"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    spark: '<svg class="ic" viewBox="0 0 24 24"><path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07"/></svg>'
  };

  const PROFILES = [
    { id: 'stream_commentators', label: 'С комментаторами', sub: '4 сцены', icon: SVG.comm, scenes: ['day', 'night', 'comm', 'break'] },
    { id: 'stream_no_comm',      label: 'Без комментаторов', sub: '3 сцены', icon: SVG.nocomm, scenes: ['day', 'night', 'break'] },
    { id: 'stream_judge_mic',    label: 'Судья-комментатор', sub: '4 сцены', icon: SVG.judge, scenes: ['day', 'night', 'comm', 'break'] },
    { id: 'plates_only',         label: 'Только плашки', sub: '1 сцена', icon: SVG.plates, scenes: ['day'] },
    { id: 'no_stream',           label: 'Без трансляции', sub: 'Протокол', icon: SVG.nostream, scenes: [] }
  ];

  const SCENE_TABS = [
    { key: 'day',   label: 'День',    icon: SVG.day,    obsTitle: 'ML — День' },
    { key: 'night', label: 'Ночь',    icon: SVG.night,  obsTitle: 'ML — Ночь' },
    { key: 'comm',  label: 'Студия',  icon: SVG.studio, obsTitle: 'ML — Студия' },
    { key: 'break', label: 'Перерыв', icon: SVG.brk,    obsTitle: 'ML — Перерыв' }
  ];

  const SCENE_TEMPLATES = [
    { id: 'classic_broadcast', label: 'Broadcast Classic', sub: 'Правый сайдбар · Фаска', cut: 14, svg: '<svg viewBox="0 0 80 46" fill="none"><rect x="1" y="1" width="78" height="44" rx="3" fill="#070A12" stroke="#252B3B"/><polygon points="7,6 52,6 52,30 49,33 5,33 5,8" fill="#121723" stroke="#E5A93C" stroke-width="1.2"/><rect x="55" y="6" width="19" height="11" rx="1.5" fill="#121723" stroke="#94A3B8"/><rect x="55" y="19" width="19" height="14" rx="1.5" fill="#0D111A" stroke="#C41E3A"/><rect x="5" y="36" width="69" height="5" rx="1" fill="#181D2B"/></svg>' },
    { id: 'floating_glass', label: 'Floating Glass', sub: 'Зеркальный · Чат-облака', cut: 0, svg: '<svg viewBox="0 0 80 46" fill="none"><rect x="1" y="1" width="78" height="44" rx="4" fill="#0B1120" stroke="#2D3B55"/><rect x="25" y="3.5" width="30" height="4" rx="2" fill="#1E293B" stroke="#94A3B8" stroke-width="0.8"/><rect x="6" y="10" width="19" height="11" rx="3.5" fill="#151E32" stroke="#94A3B8"/><rect x="6" y="23" width="16" height="3.5" rx="1.7" fill="#1E293B"/><rect x="6" y="28" width="19" height="3.5" rx="1.7" fill="#1E293B"/><rect x="28" y="10" width="46" height="24" rx="5" fill="#131C2E" stroke="#E2E8F0" stroke-width="1.2"/></svg>' },
    { id: 'network_bar', label: 'Network Newsroom', sub: 'ТВ-сетка + Таймкод', cut: 0, svg: '<svg viewBox="0 0 80 46" fill="none"><rect x="1" y="1" width="78" height="44" fill="#06070A" stroke="#334155"/><rect x="1" y="1" width="78" height="6" fill="#11151E"/><rect x="1" y="1" width="18" height="6" fill="#C41E3A"/><rect x="5" y="10" width="47" height="24" fill="#0F131C" stroke="#F8FAFC" stroke-width="1.2"/><rect x="5" y="10" width="14" height="3.5" fill="#F8FAFC"/><rect x="55" y="10" width="20" height="11" fill="#0F131C" stroke="#94A3B8"/><rect x="55" y="22" width="20" height="12" fill="#0B0E15" stroke="#475569"/></svg>' },
    { id: 'arena_gold', label: 'Esports Arena HUD', sub: 'Прицелы PGL + Шеврон', cut: 22, svg: '<svg viewBox="0 0 80 46" fill="none"><rect x="1" y="1" width="78" height="44" fill="#0B0805" stroke="#523B15"/><path d="M6 13V8H12M46 8H52V13M52 28V33H46M12 33H6V28" stroke="#FBBF24" stroke-width="1.6"/><polygon points="8,9 50,9 50,31 47,33 6,33 6,11" fill="#17120B"/><polygon points="56,8 74,8 74,19 56,19" fill="#17120B" stroke="#F59E0B"/><polygon points="56,22 74,22 74,33 56,33" fill="#120E09" stroke="#D97706"/></svg>' }
  ];

  const STINGER_VARIANTS = [
    { id: 'diagonal_blade', label: 'Клинок', sub: 'Диагональ', svg: '<svg viewBox="0 0 72 40" fill="none"><rect width="72" height="40" rx="3" fill="#080A10"/><polygon points="14,0 50,0 38,40 2,40" fill="#141926" stroke="#E5A93C" stroke-width="1.4"/><line x1="50" y1="0" x2="38" y2="40" stroke="#C41E3A" stroke-width="2"/></svg>' },
    { id: 'camera_shutter', label: 'Затвор', sub: 'Шторки В/Н', svg: '<svg viewBox="0 0 72 40" fill="none"><rect width="72" height="40" rx="3" fill="#080A10"/><rect x="0" y="0" width="72" height="17" fill="#131824"/><line x1="0" y1="17" x2="72" y2="17" stroke="#E5A93C" stroke-width="1.6"/><rect x="0" y="23" width="72" height="17" fill="#131824"/><line x1="0" y1="23" x2="72" y2="23" stroke="#C41E3A" stroke-width="1.6"/></svg>' },
    { id: 'twin_chevrons', label: 'Сведение', sub: '2 крыла', svg: '<svg viewBox="0 0 72 40" fill="none"><rect width="72" height="40" rx="3" fill="#080A10"/><polygon points="0,0 33,0 26,40 0,40" fill="#131824" stroke="#E5A93C" stroke-width="1.4"/><polygon points="46,0 72,0 72,40 39,40" fill="#131824" stroke="#C41E3A" stroke-width="1.4"/></svg>' },
    { id: 'obsidian_eclipse', label: 'Затмение', sub: 'Кольцо', svg: '<svg viewBox="0 0 72 40" fill="none"><rect width="72" height="40" rx="3" fill="#07090F"/><circle cx="36" cy="20" r="13" fill="#111521" stroke="#E5A93C" stroke-width="1.4" stroke-dasharray="4 2"/><circle cx="36" cy="20" r="6" fill="#C41E3A" opacity="0.55"/></svg>' }
  ];

  const DECOR_PACKS = [
    { id: 'none', label: 'Чистый эфир', sub: 'Без частиц', svg: '<svg viewBox="0 0 64 36" fill="none"><rect width="64" height="36" rx="3" fill="#090C13" stroke="#232938"/><line x1="14" y1="18" x2="50" y2="18" stroke="#475569" stroke-width="1.4"/></svg>' },
    { id: 'holiday', label: 'Рождество', sub: 'Снег + Санта', svg: '<svg viewBox="0 0 64 36" fill="none"><rect width="64" height="36" rx="3" fill="#09101D" stroke="#2D3B55"/><circle cx="16" cy="11" r="2" fill="#E2E8F0"/><circle cx="46" cy="14" r="1.6" fill="#BAE6FD"/><circle cx="28" cy="25" r="2.2" fill="#F8FAFC"/><path d="M34 22C36 13 44 10 51 14L49 22Z" fill="#E11D48"/><line x1="33" y1="22" x2="50" y2="22" stroke="#FFF" stroke-width="2.5" stroke-linecap="round"/></svg>' },
    { id: 'gold_finale', label: 'Золотой Финал', sub: 'Искры кубка', svg: '<svg viewBox="0 0 64 36" fill="none"><rect width="64" height="36" rx="3" fill="#120E08" stroke="#4D3816"/><circle cx="18" cy="24" r="2" fill="#FBBF24"/><circle cx="32" cy="13" r="2.4" fill="#F59E0B"/><circle cx="47" cy="21" r="1.7" fill="#FDE68A"/><circle cx="25" cy="18" r="1.2" fill="#FEF3C7"/></svg>' },
    { id: 'noir_amber', label: 'Тёмный Нуар', sub: 'Лучи софита', svg: '<svg viewBox="0 0 64 36" fill="none"><rect width="64" height="36" rx="3" fill="#0D090C" stroke="#3F1D28"/><polygon points="8,0 26,0 42,36 18,36" fill="#E11D48" opacity="0.22"/><circle cx="38" cy="16" r="1.8" fill="#FDA4AF"/></svg>' }
  ];

  var currentSceneTpl = 'classic_broadcast';
  function defaultScenes(tableNum, profileId, tplOverride) {
    const prof = profileId || 'stream_commentators';
    const tpl = tplOverride || currentSceneTpl || 'classic_broadcast';
    const commTitle = prof === 'stream_judge_mic' ? 'Судья' : 'Комментаторы';
    const commStudioTitle = prof === 'stream_judge_mic' ? 'Судья · Аналитика' : 'Студия аналитики';

    // КОНЦЕПЦИЯ 2: FLOATING GLASS — Зеркальная левосторонняя колонка (низ строго <= 0.714)
    if (tpl === 'floating_glass') {
      const nightSlots = prof === 'stream_no_comm'
        ? [
            { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.024, y: 0.030, w: 0.250, h: 0.684, enabled: true, lock169: false },
            { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0.292, y: 0.030, w: 0.684, h: 0.684, enabled: true, lock169: true }
          ]
        : [
            { id: 'comm_cam', role: 'comm_cam', label: commTitle, x: 0.024, y: 0.030, w: 0.250, h: 0.250, enabled: true, lock169: true },
            { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.024, y: 0.296, w: 0.250, h: 0.418, enabled: true, lock169: false },
            { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0.292, y: 0.030, w: 0.684, h: 0.684, enabled: true, lock169: true }
          ];
      return {
        day: { slots: [{ id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0, y: 0, w: 1, h: 1, enabled: true, lock169: true, frameless: true }] },
        night: { slots: nightSlots },
        comm: {
          slots: [
            { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0.026, y: 0.092, w: 0.274, h: 0.274, enabled: true, lock169: true },
            { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.026, y: 0.386, w: 0.274, h: 0.574, enabled: true, lock169: false },
            { id: 'comm_cam', role: 'comm_cam', label: commStudioTitle, x: 0.318, y: 0.092, w: 0.656, h: 0.656, enabled: true, lock169: true }
          ]
        },
        break: {
          slots: [
            { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.026, y: 0.092, w: 0.274, h: 0.868, enabled: true, lock169: false },
            { id: 'table_cam', role: 'table_cam', label: 'Зал · Стол ' + tableNum, x: 0.318, y: 0.092, w: 0.656, h: 0.656, enabled: true, lock169: true }
          ],
          headline: 'СКОРО ПРОДОЛЖИМ',
          break_until_ms: 0
        }
      };
    }

    // КОНЦЕПЦИЯ 3: NETWORK NEWSROOM — Телестена ESPN/Sky с верхней шиной 5.4vh и низом строго 0.720
    if (tpl === 'network_bar') {
      const nightSlots = prof === 'stream_no_comm'
        ? [
            { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0.018, y: 0.066, w: 0.654, h: 0.654, enabled: true, lock169: true },
            { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.684, y: 0.066, w: 0.298, h: 0.654, enabled: true, lock169: false }
          ]
        : [
            { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0.018, y: 0.066, w: 0.654, h: 0.654, enabled: true, lock169: true },
            { id: 'comm_cam', role: 'comm_cam', label: commTitle, x: 0.684, y: 0.066, w: 0.298, h: 0.278, enabled: true, lock169: true },
            { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.684, y: 0.354, w: 0.298, h: 0.366, enabled: true, lock169: false }
          ];
      return {
        day: { slots: [{ id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0, y: 0, w: 1, h: 1, enabled: true, lock169: true, frameless: true }] },
        night: { slots: nightSlots },
        comm: {
          slots: [
            { id: 'comm_cam', role: 'comm_cam', label: commStudioTitle, x: 0.014, y: 0.072, w: 0.678, h: 0.678, enabled: true, lock169: true },
            { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0.700, y: 0.072, w: 0.286, h: 0.286, enabled: true, lock169: true },
            { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.700, y: 0.368, w: 0.286, h: 0.606, enabled: true, lock169: false }
          ]
        },
        break: {
          slots: [
            { id: 'table_cam', role: 'table_cam', label: 'Зал · Стол ' + tableNum, x: 0.014, y: 0.072, w: 0.678, h: 0.678, enabled: true, lock169: true },
            { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.700, y: 0.072, w: 0.286, h: 0.902, enabled: true, lock169: false }
          ],
          headline: 'СКОРО ПРОДОЛЖИМ',
          break_until_ms: 0
        }
      };
    }

    // КОНЦЕПЦИИ 1 и 4 (Broadcast Classic & Esports Arena HUD — низ <= 0.718)
    const isArena = tpl === 'arena_gold';
    const nightSlots = prof === 'stream_no_comm'
      ? [
          { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: isArena ? 0.024 : 0.018, y: isArena ? 0.038 : 0.022, w: isArena ? 0.678 : 0.696, h: isArena ? 0.678 : 0.696, enabled: true, lock169: true },
          { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: isArena ? 0.720 : 0.730, y: isArena ? 0.038 : 0.022, w: isArena ? 0.256 : 0.252, h: isArena ? 0.678 : 0.696, enabled: true, lock169: false }
        ]
      : [
          { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: isArena ? 0.024 : 0.018, y: isArena ? 0.038 : 0.022, w: isArena ? 0.678 : 0.696, h: isArena ? 0.678 : 0.696, enabled: true, lock169: true },
          { id: 'comm_cam', role: 'comm_cam', label: commTitle, x: isArena ? 0.720 : 0.730, y: isArena ? 0.038 : 0.022, w: isArena ? 0.256 : 0.252, h: isArena ? 0.256 : 0.252, enabled: true, lock169: true },
          { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: isArena ? 0.720 : 0.730, y: isArena ? 0.312 : 0.288, w: isArena ? 0.256 : 0.252, h: isArena ? 0.404 : 0.430, enabled: true, lock169: false }
        ];
    return {
      day: {
        slots: [{ id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0, y: 0, w: 1, h: 1, enabled: true, lock169: true, frameless: true }]
      },
      night: { slots: nightSlots },
      comm: {
        slots: [
          { id: 'comm_cam', role: 'comm_cam', label: commStudioTitle, x: 0.020, y: 0.080, w: 0.664, h: 0.664, enabled: true, lock169: true },
          { id: 'table_cam', role: 'table_cam', label: 'Стол ' + tableNum, x: 0.702, y: 0.080, w: 0.278, h: 0.278, enabled: true, lock169: true },
          { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.702, y: 0.376, w: 0.278, h: 0.592, enabled: true, lock169: false }
        ]
      },
      break: {
        slots: [
          { id: 'table_cam', role: 'table_cam', label: 'Зал · Стол ' + tableNum, x: 0.020, y: 0.080, w: 0.664, h: 0.664, enabled: true, lock169: true },
          { id: 'chat_box', role: 'chat_box', label: 'Чат трансляции', x: 0.702, y: 0.080, w: 0.278, h: 0.888, enabled: true, lock169: false }
        ],
        headline: 'СКОРО ПРОДОЛЖИМ',
        break_until_ms: 0
      }
    };
  }

  function adaptScenesToProfile(scenesObj, tableNum, profileId) {
    if (!scenesObj || !scenesObj.night) return;
    const nSlots = Array.isArray(scenesObj.night.slots) ? scenesObj.night.slots : [];
    const commSlot = nSlots.find(s => s.role === 'comm_cam');
    const chatSlot = nSlots.find(s => s.role === 'chat_box');
    if (profileId === 'stream_no_comm') {
      if (commSlot) commSlot.enabled = false;
      if (chatSlot && Math.abs((chatSlot.y || 0) - 0.28) < 0.06) {
        chatSlot.y = 0.022;
        chatSlot.h = 0.706;
      }
    } else {
      if (!commSlot) {
        nSlots.splice(1, 0, { id: 'comm_cam', role: 'comm_cam', label: profileId === 'stream_judge_mic' ? 'Судья' : 'Комментаторы', x: 0.738, y: 0.022, w: 0.244, h: 0.244, enabled: true, lock169: true });
      } else {
        commSlot.enabled = true;
        commSlot.label = profileId === 'stream_judge_mic' ? 'Судья' : 'Комментаторы';
      }
      if (chatSlot && Math.abs((chatSlot.y || 0) - 0.022) < 0.04 && Math.abs((chatSlot.h || 0) - 0.706) < 0.05) {
        chatSlot.y = 0.280;
        chatSlot.h = 0.448;
      }
    }
    const NIGHT_MAX_Y = 0.722;
    const minTop = currentSceneTpl === 'network_bar' ? 0.064 : 0.018;
    for (const ns of nSlots) {
      if (!ns || ns.enabled === false) continue;
      if (ns.y < minTop) ns.y = minTop;
      if (ns.y + ns.h > NIGHT_MAX_Y) {
        const maxH = Math.max(0.16, Number((NIGHT_MAX_Y - ns.y).toFixed(4)));
        ns.h = maxH;
        if (ns.lock169) ns.w = maxH;
      }
    }
    if (scenesObj.comm && Array.isArray(scenesObj.comm.slots)) {
      const cComm = scenesObj.comm.slots.find(s => s.role === 'comm_cam');
      if (cComm) cComm.label = profileId === 'stream_judge_mic' ? 'Судья · Аналитика' : 'Студия аналитики';
    }
  }

  const css = document.createElement('style');
  css.textContent = [
    '.mls-back { position:fixed; inset:0; z-index:9950; background:rgba(4,5,8,0.82); backdrop-filter:blur(6px); display:none; align-items:center; justify-content:center; padding:12px; }',
    '.mls-back.open { display:flex; }',
    '.mls-win { width:min(1260px, 98vw); height:min(860px, 95vh); background:#0E1015; border:1px solid rgba(255,255,255,0.12); border-radius:12px; display:flex; flex-direction:column; overflow:hidden; color:#F4F4F6; box-shadow:0 28px 80px rgba(0,0,0,0.78); }',
    '.mls-top { padding:11px 16px; border-bottom:1px solid rgba(255,255,255,0.07); display:flex; align-items:center; justify-content:space-between; gap:10px; flex-shrink:0; background:#11131A; flex-wrap:wrap; }',
    '.mls-status-pill { font-size:11.5px; font-weight:600; padding:3px 10px; border-radius:999px; background:rgba(255,255,255,0.06); color:#A0A6B4; }',
    '.mls-status-pill.ok { background:rgba(16,185,129,0.14); color:#34D399; border:1px solid rgba(16,185,129,0.34); }',
    '.mls-prof-bar { display:grid; grid-template-columns:repeat(5, 1fr); gap:6px; padding:8px 16px; border-bottom:1px solid rgba(255,255,255,0.07); background:#090A0D; flex-shrink:0; }',
    '@media (max-width:920px) { .mls-prof-bar { grid-template-columns:repeat(2, 1fr); } }',
    '.mls-prof-btn { padding:8px 10px; border-radius:8px; border:1px solid rgba(255,255,255,0.07); background:#11131A; color:#A0A6B4; cursor:pointer; text-align:left; display:flex; align-items:center; justify-content:space-between; gap:7px; font-size:12px; font-weight:600; transition:all .14s ease; }',
    '.mls-prof-btn:hover { border-color:rgba(255,255,255,0.18); color:#F4F4F6; }',
    '.mls-prof-btn.active { border-color:#F4F4F6; background:#181B25; color:#F4F4F6; }',
    '.mls-prof-lbl { display:inline-flex; align-items:center; gap:7px; min-width:0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }',
    '.mls-prof-btn small { font-size:10px; color:#A0A6B4; background:rgba(255,255,255,0.06); padding:2px 6px; border-radius:4px; flex-shrink:0; }',
    '.mls-body { flex:1 1 auto; min-height:0; display:grid; grid-template-columns:1fr 370px; overflow:hidden; }',
    '@media (max-width:980px) { .mls-body { grid-template-columns:1fr; overflow-y:auto; } }',
    '.mls-left { padding:12px 16px; display:flex; flex-direction:column; gap:10px; min-height:0; overflow-y:auto; }',
    '.mls-toolbar { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }',
    '.mls-tabs { display:inline-flex; gap:3px; background:#090A0D; padding:3px; border-radius:8px; border:1px solid rgba(255,255,255,0.08); }',
    '.mls-tab { height:30px; padding:0 11px; border-radius:6px; border:0; background:transparent; color:#A0A6B4; font-size:12px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }',
    '.mls-tab .ic { width:13.5px; height:13.5px; }',
    '.mls-tab.active { background:#F4F4F6; color:#090A0D; font-weight:700; }',
    '.mls-stage-wrap { flex:1 1 auto; display:flex; align-items:center; justify-content:center; min-height:290px; background:#07080B; border:1px solid rgba(255,255,255,0.07); border-radius:10px; padding:12px; position:relative; }',
    '.mls-canvas { width:100%; max-width:800px; aspect-ratio:16 / 9; background:radial-gradient(circle at 18% 12%, rgba(255,255,255,0.05), transparent 55%), #0B0D13; border:1px solid rgba(255,255,255,0.14); border-radius:6px; position:relative; overflow:hidden; user-select:none; }',
    '.mls-guide-v, .mls-guide-h { position:absolute; pointer-events:none; z-index:40; display:none; background:#F4F4F6; }',
    '.mls-guide-v { top:0; bottom:0; width:1px; }',
    '.mls-guide-h { left:0; right:0; height:1px; }',
    '.mls-cards-zone { position:absolute; left:1.6%; right:1.6%; bottom:1.6%; height:22.5%; border:1px dashed rgba(255,255,255,0.22); background:rgba(255,255,255,0.025); border-radius:5px; display:flex; align-items:center; justify-content:center; font-size:11px; color:#A0A6B4; pointer-events:none; z-index:4; }',
    '.mls-slot { position:absolute; border:1.5px solid rgba(244,244,246,0.45); background:rgba(20,23,33,0.86); color:#F4F4F6; display:flex; flex-direction:column; align-items:center; justify-content:center; cursor:move; z-index:10; border-radius:6px; }',
    '.mls-slot.active { border-color:#F4F4F6; box-shadow:0 0 0 1px #F4F4F6; z-index:15; }',
    '.mls-slot-title { font-size:12px; font-weight:600; pointer-events:none; }',
    '.mls-slot-dim { font-size:10.5px; color:#A0A6B4; font-variant-numeric:tabular-nums; pointer-events:none; margin-top:2px; }',
    '.mls-handle { position:absolute; right:0; bottom:0; width:14px; height:14px; background:#F4F4F6; border-top-left-radius:4px; cursor:nwse-resize; }',
    '.mls-right { border-left:1px solid rgba(255,255,255,0.07); background:#101217; display:flex; flex-direction:column; min-height:0; }',
    '.mls-rtabs { display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); border-bottom:1px solid rgba(255,255,255,0.07); background:#0B0D11; padding:5px; gap:4px; flex-shrink:0; }',
    '.mls-rtab { height:32px; border:none; border-radius:6px; background:transparent; color:#A0A6B4; font-size:12px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:6px; }',
    '.mls-rtab .ic { width:14px; height:14px; }',
    '.mls-rtab.active { background:#181C26; color:#F4F4F6; }',
    '.mls-rbody { padding:14px; overflow-y:auto; display:flex; flex-direction:column; gap:11px; flex:1 1 auto; }',
    '.mls-fg { display:flex; flex-direction:column; gap:5px; }',
    '.mls-fg label { font-size:12px; color:#A0A6B4; font-weight:500; display:flex; align-items:center; gap:4px; }',
    '.mls-inp, .mls-sel { width:100%; height:34px; border-radius:7px; border:1px solid rgba(255,255,255,0.12); background:#090A0D; color:#F4F4F6; padding:0 10px; font-size:12.5px; outline:none; }',
    '.mls-inp:focus, .mls-sel:focus { border-color:rgba(244,244,246,0.45); }',
    '.mls-chk-card { display:flex; align-items:center; justify-content:space-between; gap:10px; padding:9px 11px; border-radius:8px; border:1px solid rgba(255,255,255,0.08); background:#090A0D; cursor:pointer; font-size:12.5px; color:#F4F4F6; }',
    '.mls-btn { height:32px; padding:0 11px; border-radius:7px; border:1px solid rgba(255,255,255,0.10); background:#161922; color:#F4F4F6; font-size:12px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:6px; white-space:nowrap; flex-shrink:0; }',
    '.mls-btn:hover { background:#1E222E; border-color:rgba(255,255,255,0.18); }',
    '.mls-btn.primary { background:#F4F4F6; border-color:#F4F4F6; color:#090A0D; font-weight:600; }',
    '.mls-btn.primary:hover { background:#FFFFFF; border-color:#FFFFFF; }',
    '.mls-foot { padding:10px 16px; border-top:1px solid rgba(255,255,255,0.07); background:#11131A; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-shrink:0; flex-wrap:wrap; }',
    '.mls-foot-msg { font-size:12px; color:#A0A6B4; }'
  ].join('\n');
  document.head.appendChild(css);

  let state = {
    open: false,
    rightTab: 'fx',
    liveSyncObs: true,
    tournamentId: '',
    tournamentName: '',
    logoUrl: '',
    overlaySettings: {},
    scene_template: 'classic_broadcast',
    decor_pack: 'none',
    holiday_mode: false,
    night_cams_swapped: false,
    totalTables: 1,
    tableNum: 1,
    activeScene: 'night',
    selectedSlotId: 'table_cam',
    snapEnabled: true,
    lock169Global: true,
    profile: 'stream_commentators',
    obs: { obsConnected: false, bridgeOnline: false, scenes: [], inputs: [], audioInputs: [], videoSettings: { baseWidth: 2560, baseHeight: 1440 } },
    sources: { table_cam: '', comm_cam: '', chat_source: '', table_audio: '', comm_mic: '', bg_music: '', bg_music_db: -18, night_delay_sec: 0 },
    stinger: { major_ms: 1200, dn_ms: 600, variant: 'diagonal_blade' },
    chat: { mode: 'builtin', twitch_channel: '', youtube_url: '', vk_channel: '', widget_url: '' },
    auto_logo_palette: true,
    hide_standings: false,
    cut_radius: 14,
    scenes: defaultScenes(1, 'stream_commentators')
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
        bgMusicInput: state.sources.bg_music || '',
        bgMusicDb: Number(state.sources.bg_music_db) || -18,
        majorStingerMs: Number(state.stinger.major_ms) || 1200,
        dnStingerMs: Number(state.stinger.dn_ms) || 600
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
    if (!sock || sock._mlsBoundV39) return;
    sock._mlsBoundV39 = true;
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
      const g = ins.find(n => !(/фон|bg|муз|music|микрофон|mic|звук/i.test(n)) && (/веб|cam|комм|comm|студ|судь/i.test(n)));
      if (g) state.sources.comm_cam = g;
    }
    if (!state.sources.table_audio) {
      const g = aud.find(n => /стол|table|srt/i.test(n));
      if (g) state.sources.table_audio = g;
    }
    if (!state.sources.comm_mic) {
      const g = aud.find(n => /микрофон|mic|комм|судь|петли/i.test(n));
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
      const timer = setTimeout(() => finish({ ok: false, error: 'Таймаут OBS Bridge' }), 8500);
      sock.emit('obs_rpc', { reqId, method, ...extra }, (ackRes) => { clearTimeout(timer); finish(ackRes); });
    });
  }

  function swapNightCamerasInState() {
    const sc = state.scenes && state.scenes.night;
    if (!sc || !Array.isArray(sc.slots)) return false;
    const tSlot = sc.slots.find(s => s.role === 'table_cam' && s.enabled !== false);
    const cSlot = sc.slots.find(s => s.role === 'comm_cam' && s.enabled !== false);
    if (!tSlot || !cSlot) return false;
    const tmp = { x: tSlot.x, y: tSlot.y, w: tSlot.w, h: tSlot.h };
    tSlot.x = cSlot.x; tSlot.y = cSlot.y; tSlot.w = cSlot.w; tSlot.h = cSlot.h;
    cSlot.x = tmp.x; cSlot.y = tmp.y; cSlot.w = tmp.w; cSlot.h = tmp.h;
    state.night_cams_swapped = cSlot.w > tSlot.w;
    return true;
  }

  async function pushAllSceneTransformsToObs() {
    if (!state.obs.obsConnected) return;
    const baseW = Number(state.obs.videoSettings?.baseWidth) || 2560;
    const baseH = Number(state.obs.videoSettings?.baseHeight) || 1440;
    const suffix = state.tableNum > 1 ? (' · Стол ' + state.tableNum) : '';
    const targets = [
      { key: 'night', obsTitle: 'ML — Ночь' + suffix },
      { key: 'comm',  obsTitle: 'ML — Студия' + suffix },
      { key: 'break', obsTitle: 'ML — Перерыв' + suffix }
    ];
    for (const tg of targets) {
      const sc = state.scenes[tg.key];
      if (!sc || !Array.isArray(sc.slots)) continue;
      const listRes = await callObsRpc('obs_call', { requestType: 'GetSceneItemList', requestData: { sceneName: tg.obsTitle } });
      const items = (listRes.ok && listRes.data && Array.isArray(listRes.data.sceneItems)) ? listRes.data.sceneItems : [];
      if (!items.length) continue;
      for (const sl of sc.slots) {
        if (sl.enabled === false) continue;
        const srcName = sl.role === 'table_cam' ? state.sources.table_cam : (sl.role === 'comm_cam' ? state.sources.comm_cam : '');
        const found = srcName ? items.find(i => i.sourceName === srcName) : null;
        if (found) {
          await callObsRpc('obs_call', {
            requestType: 'SetSceneItemTransform',
            requestData: {
              sceneName: tg.obsTitle,
              sceneItemId: found.sceneItemId,
              sceneItemTransform: {
                positionX: Math.round(sl.x * baseW),
                positionY: Math.round(sl.y * baseH),
                rotation: 0, alignment: 5,
                boundsType: 'OBS_BOUNDS_SCALE_OUTER',
                boundsAlignment: 0,
                boundsWidth: Math.max(32, Math.round(sl.w * baseW)),
                boundsHeight: Math.max(32, Math.round(sl.h * baseH)),
                cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
              }
            }
          });
        }
      }
    }
  }

  async function pushNightCameraTransformsToObs() {
    if (!state.obs.obsConnected) return;
    const baseW = Number(state.obs.videoSettings?.baseWidth) || 2560;
    const baseH = Number(state.obs.videoSettings?.baseHeight) || 1440;
    const suffix = state.tableNum > 1 ? (' · Стол ' + state.tableNum) : '';
    const sceneName = 'ML — Ночь' + suffix;
    const listRes = await callObsRpc('obs_call', { requestType: 'GetSceneItemList', requestData: { sceneName } });
    const items = (listRes.ok && listRes.data && Array.isArray(listRes.data.sceneItems)) ? listRes.data.sceneItems : [];
    const sc = state.scenes.night;
    if (!sc || !Array.isArray(sc.slots)) return;
    for (const sl of sc.slots) {
      if (sl.enabled === false) continue;
      const srcName = sl.role === 'table_cam' ? state.sources.table_cam : (sl.role === 'comm_cam' ? state.sources.comm_cam : '');
      const found = srcName ? items.find(i => i.sourceName === srcName) : null;
      if (found) {
        await callObsRpc('obs_call', {
          requestType: 'SetSceneItemTransform',
          requestData: {
            sceneName,
            sceneItemId: found.sceneItemId,
            sceneItemTransform: {
              positionX: Math.round(sl.x * baseW),
              positionY: Math.round(sl.y * baseH),
              rotation: 0, alignment: 5,
              boundsType: 'OBS_BOUNDS_SCALE_OUTER',
              boundsAlignment: 0,
              boundsWidth: Math.max(32, Math.round(sl.w * baseW)),
              boundsHeight: Math.max(32, Math.round(sl.h * baseH)),
              cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
            }
          }
        });
      }
    }
  }

  function buildPayload() {
    adaptScenesToProfile(state.scenes, state.tableNum, state.profile);
    const isHol = state.decor_pack === 'holiday';
    return {
      version: 6,
      profile: state.profile,
      scene_template: state.scene_template || 'classic_broadcast',
      decor_pack: state.decor_pack || 'none',
      cut_radius: Number(state.cut_radius ?? 14),
      auto_logo_palette: state.auto_logo_palette !== false,
      hide_standings: Boolean(state.hide_standings),
      holiday_mode: isHol,
      night_cams_swapped: Boolean(state.night_cams_swapped),
      stinger: {
        major_ms: Number(state.stinger.major_ms) || 1200,
        dn_ms: Number(state.stinger.dn_ms) || 600,
        variant: state.stinger.variant || 'diagonal_blade'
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
        chat_source: state.sources.chat_source || '',
        table_audio: state.sources.table_audio || '',
        comm_mic: state.sources.comm_mic || '',
        bg_music: '',
        bg_music_db: -18,
        night_delay_sec: 0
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
      const wantHol = state.decor_pack === 'holiday';
      if (Boolean(state.overlaySettings?.holiday_mode) !== wantHol || (state.overlaySettings?.decor_pack || 'none') !== state.decor_pack) {
        const nextOv = { ...(state.overlaySettings || {}), holiday_mode: wantHol, decor_pack: state.decor_pack || 'none' };
        state.overlaySettings = nextOv;
        await API.updateTournament(state.tournamentId, { overlay_theme: 'obsidian', overlay_settings: nextOv }).catch(() => {});
      }
      if (sock) {
        sock.emit('sync_youtube_chat_watch', {
          tournamentId: state.tournamentId,
          youtubeUrl: payload.chat.mode === 'builtin' ? payload.chat.youtube_url : ''
        });
      }
      if (!silent) UI.showToast('Сохранено и применено в эфир');
      if (msgEl) { msgEl.style.color = '#34D399'; msgEl.textContent = '✓ Применено на все сцены эфира'; }
    } catch (err) {
      if (!silent) UI.showToast('Ошибка: ' + err.message, 'error');
      if (msgEl) { msgEl.style.color = '#FB7185'; msgEl.textContent = 'Ошибка: ' + err.message; }
    }
  }

  async function assembleAllInObs() {
    const btn = backEl.querySelector('#mlsBuildObsBtn');
    const msgEl = backEl.querySelector('#mlsFootMsg');
    const setStatus = (txt, isErr) => { if (msgEl) { msgEl.textContent = txt; msgEl.style.color = isErr ? '#FB7185' : '#A0A6B4'; } };

    btn.disabled = true;
    btn.textContent = 'Сборка в OBS...';
    await saveLayoutsToServer(true);

    const teleRes = await callObsRpc('get_full_telemetry');
    if (!teleRes.ok || !teleRes.data || !teleRes.data.obsConnected) {
      btn.disabled = false;
      btn.textContent = 'Собрать сцены в OBS';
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
      btn.textContent = 'Собрать сцены в OBS';
      UI.showToast('В режиме «Без трансляции» сцены OBS не нужны');
      return;
    }

    const suffix = state.tableNum > 1 ? (' · Стол ' + state.tableNum) : '';
    const existingScenes = new Set(state.obs.scenes || []);
    const allKnownInputs = new Set([...(state.obs.inputs || []), ...(state.obs.audioInputs || [])]);

    try {
      for (const scKey of targetSceneKeys) {
        const tabMeta = SCENE_TABS.find(t => t.key === scKey);
        const sceneName = tabMeta.obsTitle + suffix;
        setStatus('Настройка «' + sceneName + '»...', false);

        if (!existingScenes.has(sceneName)) {
          await callObsRpc('obs_call', { requestType: 'CreateScene', requestData: { sceneName } });
          existingScenes.add(sceneName);
        }

        const listRes = await callObsRpc('obs_call', { requestType: 'GetSceneItemList', requestData: { sceneName } });
        const sceneItems = (listRes.ok && listRes.data && Array.isArray(listRes.data.sceneItems)) ? listRes.data.sceneItems : [];
        const itemMap = new Map();
        for (const it of sceneItems) itemMap.set(it.sourceName, it.sceneItemId);

        if (state.chat.mode !== 'obs_source') {
          for (const [srcName, itemId] of itemMap.entries()) {
            if (/^чат$/i.test(srcName) || /streamelements/i.test(srcName)) {
              await callObsRpc('obs_call', { requestType: 'RemoveSceneItem', requestData: { sceneName, sceneItemId: itemId } });
              itemMap.delete(srcName);
            }
          }
        }

        const ensureBrowserLayer = async (inputName, url) => {
          const settings = { url, width: baseW, height: baseH, fps_custom: true, fps: 30, reroute_audio: false, shutdown: false, restart_when_active: false };
          let sceneItemId = itemMap.get(inputName);
          if (!sceneItemId) {
            const createRes = await callObsRpc('obs_call', { requestType: 'CreateInput', requestData: { sceneName, inputName, inputKind: 'browser_source', inputSettings: settings, sceneItemEnabled: true } });
            if (createRes.ok && createRes.data) sceneItemId = createRes.data.sceneItemId;
            else {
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
              requestData: { sceneName, sceneItemId, sceneItemTransform: { positionX: 0, positionY: 0, rotation: 0, alignment: 5, boundsType: 'OBS_BOUNDS_STRETCH', boundsAlignment: 0, boundsWidth: baseW, boundsHeight: baseH } }
            });
            await callObsRpc('obs_call', { requestType: 'SetSceneItemEnabled', requestData: { sceneName, sceneItemId, sceneItemEnabled: true } });
        await callObsRpc('obs_call', { requestType: 'PressInputPropertiesButton', requestData: { inputName, propertyName: 'refreshnocache' } }).catch(() => {});
          }
          return sceneItemId;
        };

        const ensureExistingSourceInScene = async (sourceName, rectNorm, stretchInner = false) => {
          if (!sourceName || !allKnownInputs.has(sourceName)) return null;
          let sceneItemId = itemMap.get(sourceName);
          if (!sceneItemId) {
            const addRes = await callObsRpc('obs_call', { requestType: 'CreateSceneItem', requestData: { sceneName, sourceName, sceneItemEnabled: true } });
            if (addRes.ok && addRes.data) { sceneItemId = addRes.data.sceneItemId; itemMap.set(sourceName, sceneItemId); }
          }
          if (sceneItemId && rectNorm) {
            await callObsRpc('obs_call', {
              requestType: 'SetSceneItemTransform',
              requestData: {
                sceneName, sceneItemId,
                sceneItemTransform: {
                  positionX: Math.round(rectNorm.x * baseW), positionY: Math.round(rectNorm.y * baseH), rotation: 0, alignment: 5,
                  boundsType: stretchInner ? 'OBS_BOUNDS_SCALE_INNER' : 'OBS_BOUNDS_SCALE_OUTER', boundsAlignment: 0,
                  boundsWidth: Math.max(32, Math.round(rectNorm.w * baseW)), boundsHeight: Math.max(32, Math.round(rectNorm.h * baseH)),
                  cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0
                }
              }
            });
            await callObsRpc('obs_call', { requestType: 'SetSceneItemEnabled', requestData: { sceneName, sceneItemId, sceneItemEnabled: true } });
          }
          return sceneItemId;
        };

        const ensureAudioSourceInScene = async (audioName, volumeDb = null, startMuted = false) => {
          if (!audioName || !allKnownInputs.has(audioName)) return null;
          let sceneItemId = itemMap.get(audioName);
          if (!sceneItemId) {
            const addRes = await callObsRpc('obs_call', { requestType: 'CreateSceneItem', requestData: { sceneName, sourceName: audioName, sceneItemEnabled: true } });
            if (addRes.ok && addRes.data) { sceneItemId = addRes.data.sceneItemId; itemMap.set(audioName, sceneItemId); }
          } else {
            await callObsRpc('obs_call', { requestType: 'SetSceneItemEnabled', requestData: { sceneName, sceneItemId, sceneItemEnabled: true } });
          }
          if (typeof volumeDb === 'number') {
            await callObsRpc('obs_call', { requestType: 'SetInputVolume', requestData: { inputName: audioName, inputVolumeDb: volumeDb } });
          }
          await callObsRpc('obs_call', { requestType: 'SetInputMute', requestData: { inputName: audioName, inputMuted: Boolean(startMuted) } });
          return sceneItemId;
        };

        const orderedBottomToTop = [];
        const scObj = state.scenes[scKey] || defaultScenes(state.tableNum, state.profile)[scKey];
        const slots = (scObj.slots || []).filter(s => s.enabled !== false);
        const hasCommSlot = slots.some(s => s.role === 'comm_cam');

        const expectedPlayersName = 'ML_Players_' + scKey + '_T' + state.tableNum;
        const keepSet = new Set([
          state.sources.table_cam,
          hasCommSlot ? state.sources.comm_cam : '',
          state.chat.mode === 'obs_source' ? state.sources.chat_source : '',
          (scKey === 'comm' || (scKey === 'night' && state.profile === 'stream_commentators')) ? state.sources.comm_mic : '',
          'ML_Frame_' + scKey + '_T' + state.tableNum,
          expectedPlayersName,
          'ML_Stinger_T' + state.tableNum
        ].filter(Boolean));

        for (const [sName, sId] of Array.from(itemMap.entries())) {
          const isDupPlayers = /^ML_Players_/i.test(sName) && sName !== expectedPlayersName;
          const isStaleBgOrCam = /^фон/i.test(sName) || /^ML_BG_/i.test(sName) || (!keepSet.has(sName) && /веб|комм|стол|srt|судь/i.test(sName));
          if (sName === ('ML_Players_T' + state.tableNum) || isDupPlayers || isStaleBgOrCam) {
            await callObsRpc('obs_call', { requestType: 'RemoveSceneItem', requestData: { sceneName, sceneItemId: sId } });
            itemMap.delete(sName);
          }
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

        // В сценарии «Судья-комментатор» на сцене НОЧЬ все микрофоны выключены (только музыка -10 dB); на Студии микрофон судьи включён
        if (state.sources.comm_mic) {
          if (scKey === 'comm') {
            await ensureAudioSourceInScene(state.sources.comm_mic, null, false);
          } else if (scKey === 'night' && state.profile === 'stream_commentators') {
            await ensureAudioSourceInScene(state.sources.comm_mic, null, false);
          } else if (scKey === 'night' && state.profile === 'stream_judge_mic') {
            await callObsRpc('obs_call', { requestType: 'SetInputMute', requestData: { inputName: state.sources.comm_mic, inputMuted: true } });
          }
        }

        // Пункт 12: фоновая музыка OBS отключена на всех сценах

        if (scKey !== 'day') {
          const frId = await ensureBrowserLayer('ML_Frame_' + scKey + '_T' + state.tableNum, origin + '/overlay/scene.html?tournament=' + encodeURIComponent(state.tournamentId) + '&scene=' + scKey + '&table=' + state.tableNum + '&layer=stage');
          if (frId) orderedBottomToTop.push(frId);
        }
        if (scKey === 'day' || scKey === 'night') {
          const extraLayout = scKey === 'night' ? '&layout=night_split' : '';
          const plId = await ensureBrowserLayer(expectedPlayersName, origin + '/overlay/index.html?tournament=' + encodeURIComponent(state.tournamentId) + '&table=' + state.tableNum + '&game=1' + extraLayout);
          if (plId) orderedBottomToTop.push(plId);
        }
        const stId = await ensureBrowserLayer('ML_Stinger_T' + state.tableNum, origin + '/overlay/stinger.html?tournament=' + encodeURIComponent(state.tournamentId) + '&table=' + state.tableNum);
        if (stId) orderedBottomToTop.push(stId);

        for (let idx = 0; idx < orderedBottomToTop.length; idx++) {
          await callObsRpc('obs_call', { requestType: 'SetSceneItemIndex', requestData: { sceneName, sceneItemId: orderedBottomToTop[idx], sceneItemIndex: idx } });
        }
      }

      setStatus('✓ Сцены OBS собраны (30 FPS · 2K)', false);
      UI.showToast('Сцены в OBS успешно собраны');
    } catch (err) {
      setStatus('Ошибка сборки: ' + err.message, true);
      UI.showToast('Ошибка: ' + err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = 'Собрать сцены в OBS';
    }
  }

  function updateObsStatusBadge() {
    if (!backEl) return;
    const pill = backEl.querySelector('#mlsObsPill');
    if (!pill) return;
    if (state.obs.obsConnected) {
      const w = state.obs.videoSettings?.baseWidth || 2560;
      const h = state.obs.videoSettings?.baseHeight || 1440;
      pill.className = 'mls-status-pill ok';
      pill.textContent = '● OBS · ' + w + '×' + h;
    } else {
      pill.className = 'mls-status-pill';
      pill.textContent = '○ Ожидание OBS';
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
    adaptScenesToProfile(state.scenes, state.tableNum, state.profile);
    const sc = state.scenes[state.activeScene] || defaultScenes(state.tableNum, state.profile)[state.activeScene];
    const slots = (sc.slots || []).filter(s => s.enabled !== false);

    canvas.innerHTML =
      '<div class="mls-guide-v" id="mlsGuideV"></div>' +
      '<div class="mls-guide-h" id="mlsGuideH"></div>' +
      (state.activeScene === 'night' ? '<div class="mls-cards-zone">10 карточек игроков внизу кадра</div>' : '');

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
        '<div class="mls-slot-dim">' + pxW + '×' + pxH + '</div>' +
        (isFullDay ? '' : '<div class="mls-handle" data-resize="1"></div>');
      el.addEventListener('pointerdown', (ev) => startDragOrResize(ev, sl, canvas));
      canvas.appendChild(el);
    }
  }

  function startDragOrResize(ev, slot, canvas) {
    if (state.activeScene === 'day' && slot.w >= 0.99 && slot.h >= 0.99) return;
    ev.preventDefault(); ev.stopPropagation();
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
    if (slotEl.setPointerCapture) { try { slotEl.setPointerCapture(ev.pointerId); } catch (_) {} }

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
          const xTargets = [0, 0.018, 0.024, 0.5, 0.976, 0.982, 1];
          const yTargets = [0, 0.022, 0.092, 0.5, 0.728, 0.96, 1];
          for (const o of otherSlots) {
            xTargets.push(o.x, o.x + o.w, o.x + o.w + 0.016, o.x - 0.016);
            yTargets.push(o.y, o.y + o.h, o.y + o.h + 0.018, o.y - 0.018);
          }
          for (const tx of xTargets) {
            if (Math.abs(nx - tx) < SNAP_T) { nx = tx; vLine = tx; break; }
            if (Math.abs((nx + slot.w) - tx) < SNAP_T) { nx = tx - slot.w; vLine = tx; break; }
          }
          for (const ty of yTargets) {
            if (Math.abs(ny - ty) < SNAP_T) { ny = ty; hLine = ty; break; }
            if (Math.abs((ny + slot.h) - ty) < SNAP_T) { ny = ty - slot.h; hLine = ty; break; }
          }
        }
        const maxBot = state.activeScene === 'night' ? 0.722 : 1;
        const minTop = (state.activeScene === 'night' && state.scene_template === 'network_bar') ? 0.064 : 0;
        slot.x = Number(Math.max(0, Math.min(1 - slot.w, nx)).toFixed(4));
        slot.y = Number(Math.max(minTop, Math.min(maxBot - slot.h, ny)).toFixed(4));
      } else {
        const maxBot = state.activeScene === 'night' ? 0.722 : 1;
        let nw = Math.max(0.14, Math.min(1 - slot.x, orig.w + dx));
        let nh = Math.max(0.14, Math.min(maxBot - slot.y, orig.h + dy));
        if (slot.lock169 || (state.lock169Global && slot.role !== 'chat_box')) {
          nh = nw;
          if (slot.y + nh > maxBot) { nh = maxBot - slot.y; nw = nh; }
        }
        slot.w = Number(nw.toFixed(4));
        slot.h = Number(nh.toFixed(4));
      }
      slotEl.style.left = (slot.x * 100) + '%';
      slotEl.style.top = (slot.y * 100) + '%';
      slotEl.style.width = (slot.w * 100) + '%';
      slotEl.style.height = (slot.h * 100) + '%';
      if (dimEl) dimEl.textContent = Math.round(slot.w * baseW) + '×' + Math.round(slot.h * baseH);
      if (guideV) { if (vLine !== null) { guideV.style.left = (vLine * 100) + '%'; guideV.style.display = 'block'; } else guideV.style.display = 'none'; }
      if (guideH) { if (hLine !== null) { guideH.style.top = (hLine * 100) + '%'; guideH.style.display = 'block'; } else guideH.style.display = 'none'; }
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
    const prevRBodyScroll = backEl ? (backEl.querySelector('.mls-rbody')?.scrollTop || 0) : 0;
    const prevBackScroll = backEl ? (backEl.scrollTop || 0) : 0;
    if (!backEl) {
      backEl = document.createElement('div');
      backEl.className = 'mls-back';
      document.body.appendChild(backEl);
      backEl.addEventListener('click', (e) => { if (e.target === backEl) closeStudio(); });
    }
    adaptScenesToProfile(state.scenes, state.tableNum, state.profile);
    const activeProf = PROFILES.find(p => p.id === state.profile) || PROFILES[0];
    const allowedTabs = SCENE_TABS.filter(t => activeProf.scenes.includes(t.key));
    if (allowedTabs.length && !allowedTabs.some(t => t.key === state.activeScene)) state.activeScene = allowedTabs[0].key;

    const makeSourceOpts = (list, curVal) => {
      const set = new Set(list || []);
      if (curVal) set.add(curVal);
      return '<option value="">— Не выбрано —</option>' +
        Array.from(set).map(v => '<option value="' + UI.escapeHtml(v) + '"' + (v === curVal ? ' selected' : '') + '>' + UI.escapeHtml(v) + '</option>').join('');
    };

    const curSceneObj = state.scenes[state.activeScene] || defaultScenes(state.tableNum, state.profile)[state.activeScene];
    const canSwapNightCams = state.activeScene === 'night' && (state.profile === 'stream_commentators' || state.profile === 'stream_judge_mic');
    const isJudgeMode = state.profile === 'stream_judge_mic';

    backEl.innerHTML =
      '<div class="mls-win">' +
        '<div class="mls-top">' +
          '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">' +
            '<strong style="font-size:14.5px;">Настройка эфира и OBS · Стол ' + state.tableNum + '</strong>' +
            '<span class="mls-status-pill" id="mlsObsPill">○ Ожидание OBS</span>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">' +
            '<label style="display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:#CBD5E1;cursor:pointer;padding:4px 9px;border-radius:6px;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.12);" title="При клике на вкладки День / Ночь / Студия / Перерыв сразу переключает активную сцену в OBS, чтобы вы видели изменения вживую!">' +
              '<input type="checkbox" id="mlsLiveObsSwitchChk" ' + (state.liveSyncObs !== false ? 'checked' : '') + ' style="accent-color:#34D399;margin:0;">' +
              '<span>Авто-смена сцены в OBS</span>' +
            '</label>' +
            (window.MafLegendPresets ? '<button type="button" class="mls-btn" data-open-presets="1" data-tournament-id="' + UI.escapeHtml(state.tournamentId || '') + '" title="Применить или сохранить фирменный стиль клуба">Стили клуба</button>' : '') +
            '<button type="button" class="mls-btn" id="mlsCopyDockBtn" title="Вставьте эту ссылку в OBS → Док-панели → Пользовательские док-панели браузера (делается 1 раз)">Ссылка для OBS</button>' +
            '<button type="button" class="mls-btn" id="mlsCopyOverlayBtn" title="Скопировать прямую ссылку игровых плашек стола">Ссылка плашек</button>' +
            '<button type="button" class="mls-btn" id="mlsCloseBtn" style="width:32px;padding:0;">✕</button>' +
          '</div>' +
        '</div>' +

        '<div class="mls-prof-bar">' +
          PROFILES.map(p =>
            '<button type="button" class="mls-prof-btn' + (state.profile === p.id ? ' active' : '') + '" data-prof="' + p.id + '">' +
              '<span class="mls-prof-lbl">' + p.icon + '<span>' + p.label + '</span></span>' +
              '<small>' + p.sub + '</small>' +
            '</button>'
          ).join('') +
        '</div>' +

        '<div class="mls-body">' +
          '<div class="mls-left">' +
            '<div class="mls-toolbar">' +
              '<div class="mls-tabs">' +
                (allowedTabs.length ? allowedTabs.map(t =>
                  '<button type="button" class="mls-tab' + (state.activeScene === t.key ? ' active' : '') + '" data-tab="' + t.key + '">' + t.icon + '<span>' + t.label + '</span></button>'
                ).join('') : '<span style="padding:4px 10px;font-size:12px;color:#A0A6B4;">Без OBS</span>') +
              '</div>' +
              '<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">' +
                (canSwapNightCams ? ('<button type="button" class="mls-btn" id="mlsSwapNightCamsBtn" title="Поменять местами окна Стола и Ведущих">' + SVG.swap + '<span>Поменять камеры</span></button>') : '') +
                '<button type="button" class="mls-btn" id="mlsResetSceneBtn" title="Вернуть стандартное расположение окон">Сброс</button>' +
                '<button type="button" class="mls-btn" id="mlsPreviewBrowserBtn">Превью ↗</button>' +
              '</div>' +
            '</div>' +

            '<div class="mls-stage-wrap"><div class="mls-canvas" id="mlsCanvas"></div></div>' +

            '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">' +
              '<div style="display:flex;align-items:center;gap:12px;font-size:12px;color:#A0A6B4;">' +
                '<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="mlsSnapChk" ' + (state.snapEnabled ? 'checked' : '') + '> Магнит сетки</label>' +
                '<label style="display:inline-flex;align-items:center;gap:5px;cursor:pointer;"><input type="checkbox" id="mlsLock169Chk" ' + (state.lock169Global ? 'checked' : '') + '> 16:9</label>' +
              '</div>' +
              '<div style="display:flex;gap:6px;">' +
                '<button type="button" class="mls-btn" id="mlsTestMajorStinger">Тест перехода</button>' +
                '<button type="button" class="mls-btn" id="mlsTestDnStinger">Тест День↔Ночь</button>' +
              '</div>' +
            '</div>' +
          '</div>' +

          '<div class="mls-right">' +
            '<div class="mls-rtabs">' +
              '<button type="button" class="mls-rtab' + (state.rightTab === 'fx' ? ' active' : '') + '" data-rtab="fx">' + SVG.spark + '<span>Сцены</span></button>' +
              '<button type="button" class="mls-rtab' + (state.rightTab === 'plates' ? ' active' : '') + '" data-rtab="plates">' + SVG.plates + '<span>Плашки</span></button>' +
              '<button type="button" class="mls-rtab' + (state.rightTab === 'devices' ? ' active' : '') + '" data-rtab="devices">' + SVG.cam + '<span>Звук/Кам</span></button>' +
              '<button type="button" class="mls-rtab' + (state.rightTab === 'chat' ? ' active' : '') + '" data-rtab="chat">' + SVG.chat + '<span>Чат</span></button>' +
            '</div>' +

            '<div class="mls-rbody">' +
              (state.rightTab === 'plates' ? (() => {
                const ov = state.overlaySettings || {};
                const curTpl = ov.overlay_template || 'classic';
                const curRed = ov.red_color || '#C41E3A';
                const curSh = ov.sheriff_color || '#E5A93C';
                const curDon = ov.don_variant || 'same';
                const curFont = ov.font_family || 'oswald';
                const curRoleDisp = ov.role_display || 'letters';
                const curIconPack = ov.icon_pack || 'classic';
                const curCard = ov.card_style || 'classic';
                const curHeader = ov.header_style || 'clean';
                const curGrid = ov.rounds_grid_style || 'clean';
                const curRes = ov.results_backdrop === 'blackout' ? 'blackout' : 'glass_arena';
                const curLang = ov.broadcast_lang || 'ru';
                const curLogo = ov.logo_url || state.logoUrl || '';
                const hasFrame = Boolean(ov.portrait_frame);
                const pAlpha = Math.max(10, Math.min(85, Number(ov.portrait_bg_opacity) || 35));
                const hasSavedDa = Boolean(ov.has_da_token || (ov.da_token && String(ov.da_token).trim()));
                const daDur = Math.max(4, Math.min(20, parseInt(ov.da_duration_sec, 10) || 8));
                const segBtn = (k, val, lbl, cur) => '<button type="button" class="mls-btn" data-ov-seg="' + k + '" data-val="' + val + '" style="flex:1;justify-content:center;' + (cur === val ? 'background:#F4F4F6;color:#090A0D;border-color:#F4F4F6;' : '') + '">' + lbl + '</button>';
                return (
                  '<div class="mls-fg"><label>Концепция игровых плашек (10 слотов + ЛХ)</label>' +
                    '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
                      [{id:'classic',l:'Classic Pro',s:'Чистый стандарт'},{id:'apex',l:'Apex Telemetry',s:'Пилон F1 + фолы'},{id:'monolith',l:'Chamber Monolith',s:'Капсулы BLAST'},{id:'console',l:'Royal Editorial',s:'Тёмный ТВ-люкс'}].map(x =>
                        '<button type="button" data-ov-tpl="' + x.id + '" style="padding:7px 8px;border-radius:7px;text-align:left;cursor:pointer;color:#F4F4F6;background:' + (curTpl === x.id ? '#1E222E' : '#101217') + ';border:1px solid ' + (curTpl === x.id ? '#F4F4F6' : 'rgba(255,255,255,0.08)') + ';"><div style="font-size:12px;font-weight:700;">' + x.l + '</div><div style="font-size:10px;color:#8E95A5;">' + x.s + '</div></button>'
                      ).join('') +
                    '</div>' +
                  '</div>' +
                  '<div style="padding:8px 9px;border-radius:8px;background:#101217;border:1px solid rgba(255,255,255,0.08);display:flex;flex-direction:column;gap:7px;">' +
                    '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">' +
                      '<label style="font-size:11px;color:#CBD5E1;font-weight:600;margin:0;">Логотип турнира (шапка и переходы)</label>' +
                      (curLogo ? '<button type="button" class="mls-btn" id="mlsOvLogoClearBtn" style="height:22px;padding:0 7px;font-size:10.5px;color:#FB7185;">Убрать</button>' : '') +
                    '</div>' +
                    '<div style="display:flex;gap:7px;align-items:center;">' +
                      '<div style="width:44px;height:44px;border-radius:7px;background:#090B10;border:1px solid rgba(255,255,255,0.10);display:flex;align-items:center;justify-content:center;flex-shrink:0;overflow:hidden;">' +
                        (curLogo ? '<img src="' + UI.escapeHtml(curLogo) + '" alt="" style="max-width:38px;max-height:38px;object-fit:contain;">' : '<span style="font-size:10px;color:#64748B;">Нет</span>') +
                      '</div>' +
                      '<div style="display:flex;flex-direction:column;gap:5px;flex:1;min-width:0;">' +
                        '<div style="display:flex;gap:5px;">' +
                          '<input type="file" id="mlsOvLogoFileInp" accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml" style="display:none;">' +
                          '<button type="button" class="mls-btn" id="mlsOvLogoUploadBtn" style="flex:1;justify-content:center;">Загрузить файл</button>' +
                          '<button type="button" class="mls-btn" id="mlsOvLogoLibBtn" style="justify-content:center;">Галерея</button>' +
                        '</div>' +
                        '<input type="text" class="mls-inp" id="mlsOvLogoUrlInp" placeholder="Или прямая ссылка https://..." value="' + UI.escapeHtml(curLogo) + '" style="height:28px;font-size:11px;">' +
                      '</div>' +
                    '</div>' +
                    '<div id="mlsOvLogoGalleryBox" style="display:none;grid-template-columns:repeat(4,1fr);gap:5px;max-height:132px;overflow-y:auto;padding-top:4px;"></div>' +
                  '</div>' +
                  '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
                    '<div class="mls-fg"><label>Цвет Мирных</label><input type="color" id="mlsOvRedColor" value="' + UI.escapeHtml(curRed) + '" style="width:100%;height:32px;border-radius:6px;border:1px solid rgba(255,255,255,0.15);background:#090B10;cursor:pointer;"></div>' +
                    '<div class="mls-fg"><label>Цвет Шерифа</label><input type="color" id="mlsOvSheriffColor" value="' + UI.escapeHtml(curSh) + '" style="width:100%;height:32px;border-radius:6px;border:1px solid rgba(255,255,255,0.15);background:#090B10;cursor:pointer;"></div>' +
                  '</div>' +
                  '<div class="mls-fg"><label>Карта Дона (строго без жёлтого)</label><div style="display:flex;gap:5px;">' + segBtn('don_variant','same','Графит',curDon) + segBtn('don_variant','platinum','Платина',curDon) + segBtn('don_variant','onyx','Оникс',curDon) + '</div></div>' +
                  '<div class="mls-fg"><label>Обозначение ролей и язык</label><div style="display:flex;gap:5px;">' + segBtn('role_display','letters','Буквы Д/Ш',curRoleDisp) + segBtn('role_display','icons','Иконки SVG',curRoleDisp) + segBtn('broadcast_lang', curLang === 'en' ? 'ru' : 'en', curLang === 'en' ? 'Язык: EN' : 'Язык: RU', '__') + '</div></div>' +
                  '<div class="mls-fg"><label>Эфирный шрифт</label>' +
                    '<select class="mls-sel" id="mlsOvFontSel">' +
                      [['oswald','Oswald (Broadcast Standard)'],['bebas','Sofia Condensed (Узкий ударный)'],['fira','Fira Condensed (Спортивный)'],['alumni','Alumni Sans (Высокий)'],['tektur','Tektur (Киберспорт)']].map(([v,l]) => '<option value="' + v + '"' + (curFont === v ? ' selected' : '') + '>' + l + '</option>').join('') +
                    '</select>' +
                  '</div>' +
                  '<div class="mls-fg"><label>Подложка портретов игроков (3 : 3.25)</label>' +
                    '<label class="mls-chk-card" style="margin-bottom:4px;"><span>Тёмная рамка за спиной игрока</span><input type="checkbox" id="mlsOvPortraitFrameChk" ' + (hasFrame ? 'checked' : '') + ' style="width:15px;height:15px;"></label>' +
                    (hasFrame ? ('<div style="display:flex;align-items:center;gap:8px;"><input type="range" id="mlsOvPortraitOpacity" min="10" max="85" step="5" value="' + pAlpha + '" style="flex:1;accent-color:#F4F4F6;"><span id="mlsOvPortraitOpacityLbl" style="font-size:11.5px;color:#CBD5E1;min-width:34px;text-align:right;">' + pAlpha + '%</span></div>') : '') +
                  '</div>' +
                  '<div class="mls-fg"><label>Стиль иконок действий</label><div style="display:flex;gap:5px;">' + segBtn('icon_pack','classic','Классика',curIconPack) + segBtn('icon_pack','sharp','Острые',curIconPack) + segBtn('icon_pack','solid','Литые',curIconPack) + '</div></div>' +
                  '<div class="mls-fg"><label>Форма плашек (Classic Pro) и шапка игры</label><div style="display:flex;gap:5px;margin-bottom:5px;">' + segBtn('card_style','classic','Прямая',curCard) + segBtn('card_style','pill','Капсула',curCard) + segBtn('card_style','angled','Скос',curCard) + '</div><div style="display:flex;gap:5px;">' + segBtn('header_style','clean','Чистая шапка',curHeader) + segBtn('header_style','accent_bar','Акцент',curHeader) + segBtn('header_style','capsule','Плашка',curHeader) + '</div></div>' +
                  '<div class="mls-fg"><label>Таблица ходов и фон итогов</label><div style="display:flex;gap:5px;margin-bottom:5px;">' + segBtn('rounds_grid_style','clean','Воздух',curGrid) + segBtn('rounds_grid_style','lines','Линии',curGrid) + segBtn('rounds_grid_style','cells','Ячейки',curGrid) + '</div><div style="display:flex;gap:5px;">' + segBtn('results_backdrop','glass_arena','Итоги: Стекло',curRes) + segBtn('results_backdrop','blackout','Итоги: Тёмный',curRes) + '</div></div>' +
                  '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
                    '<label class="mls-chk-card"><span>Водяной знак итогов</span><input type="checkbox" id="mlsOvWatermarkChk" ' + (ov.results_watermark !== false ? 'checked' : '') + ' style="width:15px;height:15px;"></label>' +
                    '<label class="mls-chk-card"><span>Без нижней тени</span><input type="checkbox" id="mlsOvHideVigChk" ' + (ov.hide_vignette ? 'checked' : '') + ' style="width:15px;height:15px;"></label>' +
                  '</div>' +
                  '<div style="border-top:1px solid rgba(255,255,255,0.08);padding-top:8px;display:flex;flex-direction:column;gap:6px;">' +
                    '<div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">' +
                      '<label style="font-size:11px;color:#94A3B8;font-weight:600;margin:0;">Донаты (DonationAlerts в нашем дизайне)</label>' +
                      (hasSavedDa ? '<span style="font-size:10.5px;color:#34D399;font-weight:600;">● Токен сохранён</span>' : '') +
                    '</div>' +
                    '<div style="display:flex;gap:5px;">' +
                      '<input type="password" class="mls-inp" id="mlsOvDaToken" placeholder="' + (hasSavedDa ? 'Токен привязан (введите новый для замены)' : 'Токен или ссылка виджета DonationAlerts') + '" value="" style="flex:1;">' +
                      (hasSavedDa ? '<button type="button" class="mls-btn" id="mlsOvClearDaBtn" title="Отвязать токен DonationAlerts" style="color:#FB7185;">Стереть</button>' : '') +
                    '</div>' +
                    '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;">' +
                      '<label style="display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:#CBD5E1;flex:1;"><input type="checkbox" id="mlsOvDaEnabled" ' + (ov.da_enabled !== false ? 'checked' : '') + '> Показывать</label>' +
                      '<label style="display:inline-flex;align-items:center;gap:4px;font-size:11px;color:#94A3B8;">Сек: <input type="number" class="mls-inp" id="mlsOvDaDur" min="4" max="20" value="' + daDur + '" style="width:52px;height:26px;padding:0 5px;"></label>' +
                      '<button type="button" class="mls-btn" id="mlsOvTestDonBtn">Тест доната</button>' +
                    '</div>' +
                  '</div>' +
                  '<div style="border-top:1px solid rgba(255,255,255,0.08);padding-top:8px;display:flex;gap:6px;">' +
                    '<button type="button" class="mls-btn" id="mlsOvResetDefaultsBtn" style="flex:1;justify-content:center;">Сбросить плашки по умолчанию</button>' +
                  '</div>'
                );
              })() : '') +
              (state.rightTab === 'devices' ? (
                '<div class="mls-fg"><label>Камера игрового стола</label><select class="mls-sel" id="mlsSrcTableCam">' + makeSourceOpts(state.obs.inputs, state.sources.table_cam) + '</select></div>' +
                (state.profile === 'stream_commentators' || state.profile === 'stream_judge_mic' ? (
                  '<div class="mls-fg"><label>' + (isJudgeMode ? 'Камера судьи' : 'Камера комментаторов') + '</label><select class="mls-sel" id="mlsSrcCommCam">' + makeSourceOpts(state.obs.inputs, state.sources.comm_cam) + '</select></div>' +
                  '<div class="mls-fg"><label>' + (isJudgeMode ? 'Микрофон судьи' : 'Микрофон комментаторов') + ' <span class="ml-help" tabindex="0" data-tip="' + (isJudgeMode ? 'Включается на Студии. На сцене Ночь автоматически выключаются все микрофоны.' : 'Работает на сценах Ночь и Студия.') + '">?</span></label><select class="mls-sel" id="mlsSrcCommMic">' + makeSourceOpts(state.obs.audioInputs, state.sources.comm_mic) + '</select></div>'
                ) : '') +
                '<div class="mls-fg"><label>Звук зала / стола <span class="ml-help" tabindex="0" data-tip="Автоматически глушится ночью и в трансляции, и в колонках ведущих.">?</span></label><select class="mls-sel" id="mlsSrcTableAud">' + makeSourceOpts(state.obs.audioInputs, state.sources.table_audio) + '</select></div>'
              ) : '') +

              (state.rightTab === 'chat' ? (
                '<div class="mls-fg"><label>Источник чата</label>' +
                  '<select class="mls-sel" id="mlsChatMode">' +
                    '<option value="builtin"' + (state.chat.mode === 'builtin' ? ' selected' : '') + '>Встроенный (Twitch + YouTube + VK)</option>' +
                    '<option value="widget_url"' + (state.chat.mode === 'widget_url' ? ' selected' : '') + '>Внешний виджет (URL)</option>' +
                    '<option value="obs_source"' + (state.chat.mode === 'obs_source' ? ' selected' : '') + '>Источник внутри OBS</option>' +
                  '</select>' +
                '</div>' +
                (state.chat.mode === 'builtin' ? (
                  '<div class="mls-fg"><label>Twitch</label><input type="text" class="mls-inp" id="mlsTwitchInp" placeholder="Ник или ссылка канала" value="' + UI.escapeHtml(state.chat.twitch_channel || '') + '"></div>' +
                  '<div class="mls-fg"><label>YouTube Live</label><input type="text" class="mls-inp" id="mlsYoutubeInp" placeholder="Ссылка на стрим или @канал" value="' + UI.escapeHtml(state.chat.youtube_url || '') + '"></div>' +
                  '<div class="mls-fg"><label>VK Video Live</label><input type="text" class="mls-inp" id="mlsVkInp" placeholder="https://live.vkvideo.ru/..." value="' + UI.escapeHtml(state.chat.vk_channel || '') + '"></div>' +
                  '<button type="button" class="mls-btn" id="mlsSendTestChatBtn">Отправить тест в чат</button>'
                ) : '') +
                (state.chat.mode === 'widget_url' ? '<div class="mls-fg"><label>URL виджета</label><input type="text" class="mls-inp" id="mlsWidgetUrlInp" value="' + UI.escapeHtml(state.chat.widget_url || '') + '"></div>' : '') +
                (state.chat.mode === 'obs_source' ? '<div class="mls-fg"><label>Слой в OBS</label><select class="mls-sel" id="mlsSrcChatObs">' + makeSourceOpts(state.obs.inputs, state.sources.chat_source) + '</select></div>' : '')
              ) : '') +

              (state.rightTab === 'fx' ? (
                '<div class="mls-fg"><label>Шаблон ТВ-сцены (Ночь · Студия · Перерыв)</label>' +
                  '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
                    SCENE_TEMPLATES.map(st => '<button type="button" data-sctpl="' + st.id + '" style="display:flex;flex-direction:column;gap:4px;padding:6px;border-radius:7px;background:' + (state.scene_template === st.id ? '#1E222E' : '#101217') + ';border:1px solid ' + (state.scene_template === st.id ? '#F4F4F6' : 'rgba(255,255,255,0.08)') + ';cursor:pointer;text-align:left;color:#F4F4F6;"><div style="width:100%;aspect-ratio:80/46;border-radius:4px;overflow:hidden;">' + st.svg + '</div><div style="font-size:11.5px;font-weight:600;line-height:1.15;">' + st.label + '</div><div style="font-size:10px;color:#8E95A5;">' + st.sub + '</div></button>').join('') +
                  '</div>' +
                '</div>' +
                '<div class="mls-fg"><label>Атмосферный декор фона (под камерами)</label>' +
                  '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
                    DECOR_PACKS.map(dp => '<button type="button" data-decor="' + dp.id + '" style="display:flex;flex-direction:column;gap:4px;padding:6px;border-radius:7px;background:' + (state.decor_pack === dp.id ? '#1E222E' : '#101217') + ';border:1px solid ' + (state.decor_pack === dp.id ? '#F4F4F6' : 'rgba(255,255,255,0.08)') + ';cursor:pointer;text-align:left;color:#F4F4F6;"><div style="width:100%;aspect-ratio:64/36;border-radius:4px;overflow:hidden;">' + dp.svg + '</div><div style="font-size:11.5px;font-weight:600;line-height:1.15;">' + dp.label + '</div><div style="font-size:10px;color:#8E95A5;">' + dp.sub + '</div></button>').join('') +
                  '</div>' +
                '</div>' +
                '<div class="mls-fg"><label style="display:flex;align-items:center;justify-content:space-between;"><span>Стиль стингера перехода (30 FPS)</span><span style="display:inline-flex;gap:4px;"><button type="button" class="mls-btn" id="mlsLocalPlayStingerBtn" style="height:22px;padding:0 8px;font-size:10.5px;">▶ Превью</button><button type="button" class="mls-btn" id="mlsLocalPlayDnBtn" style="height:22px;padding:0 7px;font-size:10.5px;" title="Превью быстрого затвора День↔Ночь">День↔Ночь</button></span></label>' +
                  '<div style="position:relative;width:100%;aspect-ratio:16/9;border-radius:7px;overflow:hidden;border:1px solid rgba(255,255,255,0.12);background:#090C14;margin-bottom:6px;">' +
                    '<iframe id="mlsStingerPreviewFrame" src="/overlay/stinger.html?tournament=' + encodeURIComponent(state.tournamentId || '') + '&table=' + state.tableNum + '&preview=1" style="width:100%;height:100%;border:0;display:block;pointer-events:none;"></iframe>' +
                  '</div>' +
                  '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
                    STINGER_VARIANTS.map(sv => '<button type="button" data-stvar="' + sv.id + '" style="display:flex;flex-direction:column;gap:4px;padding:6px;border-radius:7px;background:' + ((state.stinger.variant || 'diagonal_blade') === sv.id ? '#1E222E' : '#101217') + ';border:1px solid ' + ((state.stinger.variant || 'diagonal_blade') === sv.id ? '#F4F4F6' : 'rgba(255,255,255,0.08)') + ';cursor:pointer;text-align:left;color:#F4F4F6;"><div style="width:100%;aspect-ratio:72/40;border-radius:4px;overflow:hidden;">' + sv.svg + '</div><div style="font-size:11.5px;font-weight:600;line-height:1.15;">' + sv.label + '</div><div style="font-size:10px;color:#8E95A5;">' + sv.sub + '</div></button>').join('') +
                  '</div>' +
                '</div>' +
                '<label class="mls-chk-card">' +
                  '<span>Скрыть баллы лидеров в Студии <span class="ml-help" tabindex="0" data-tip="Защита от «игры в таблицу»: скрывает очки Топ-5 на Студии и Перерыве.">?</span></span>' +
                  '<input type="checkbox" id="mlsHideStandingsChk" ' + (state.hide_standings ? 'checked' : '') + ' style="width:16px;height:16px;">' +
                '</label>' +
                '<label class="mls-chk-card">' +
                  '<span>Авто-палитра фона от логотипа</span>' +
                  '<input type="checkbox" id="mlsAutoLogoPalChk" ' + (state.auto_logo_palette !== false ? 'checked' : '') + ' style="width:16px;height:16px;">' +
                '</label>' +
                '<div style="border-top:1px solid rgba(255,255,255,0.07);padding-top:8px;">' +
                  '<div class="mls-fg"><label>Заголовок на Перерыве</label><input type="text" class="mls-inp" id="mlsBreakHead" value="' + UI.escapeHtml((state.scenes.break && state.scenes.break.headline) || 'СКОРО ПРОДОЛЖИМ') + '"></div>' +
                  '<div style="display:flex;gap:5px;margin-top:6px;">' +
                    '<button type="button" class="mls-btn" data-brk="5" style="flex:1;">5 мин</button>' +
                    '<button type="button" class="mls-btn" data-brk="10" style="flex:1;">10 мин</button>' +
                    '<button type="button" class="mls-btn" data-brk="15" style="flex:1;">15 мин</button>' +
                    '<button type="button" class="mls-btn" data-brk="0" style="flex:1;">Сброс</button>' +
                  '</div>' +
                '</div>' +
                '<details style="border-top:1px solid rgba(255,255,255,0.07);padding-top:8px;">' +
                  '<summary style="font-size:11.5px;color:#94A3B8;cursor:pointer;user-select:none;font-weight:600;">Расширенные тайминги переходов (30 FPS)</summary>' +
                  '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">' +
                    '<div class="mls-fg"><label>Стингер (мс)</label><input type="number" class="mls-inp" id="mlsMajorMs" min="800" max="3200" step="100" value="' + state.stinger.major_ms + '"></div>' +
                    '<div class="mls-fg"><label>День↔Ночь (мс)</label><input type="number" class="mls-inp" id="mlsDnMs" min="350" max="2000" step="50" value="' + state.stinger.dn_ms + '"></div>' +
                  '</div>' +
                '</details>'
              ) : '') +
            '</div>' +
          '</div>' +
        '</div>' +

        '<div class="mls-foot">' +
          '<span class="mls-foot-msg" id="mlsFootMsg">Сцены 30 FPS · 2K создаются автоматически без удаления ваших старых сцен</span>' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<button type="button" class="mls-btn" id="mlsSaveLayoutsBtn">Применить настройки</button>' +
            '<button type="button" class="mls-btn primary" id="mlsBuildObsBtn">Собрать сцены в OBS</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    const newRBody = backEl.querySelector('.mls-rbody');
    if (newRBody && prevRBodyScroll > 0) newRBody.scrollTop = prevRBodyScroll;
    if (prevBackScroll > 0) backEl.scrollTop = prevBackScroll;
    updateObsStatusBadge();
    renderCanvas();

    const syncDrafts = () => {
      const tw = backEl.querySelector('#mlsTwitchInp'); if (tw) state.chat.twitch_channel = tw.value.trim();
      const yt = backEl.querySelector('#mlsYoutubeInp'); if (yt) state.chat.youtube_url = yt.value.trim();
      const vk = backEl.querySelector('#mlsVkInp'); if (vk) state.chat.vk_channel = vk.value.trim();
      const wg = backEl.querySelector('#mlsWidgetUrlInp'); if (wg) state.chat.widget_url = wg.value.trim();
      const bh = backEl.querySelector('#mlsBreakHead'); if (bh && state.scenes.break) state.scenes.break.headline = bh.value;
    };

    backEl.querySelector('#mlsCloseBtn').onclick = closeStudio;
    backEl.querySelector('#mlsCopyDockBtn').onclick = async () => {
      try {
        const r = await API.request('/auth/obs-dock-token');
        await UI.copyToClipboard(location.origin + '/obs-bridge.html?token=' + encodeURIComponent(r.token), backEl);
        UI.showToast('Ссылка Док-панели OBS скопирована');
      } catch (_) {
        await UI.copyToClipboard(location.origin + '/obs-bridge.html?token=' + encodeURIComponent(API.getToken() || ''), backEl);
        UI.showToast('Ссылка Док-панели скопирована');
      }
    };
    backEl.querySelector('#mlsCopyOverlayBtn').onclick = async () => {
      const origin = (window.OVERLAY_CONFIG && window.OVERLAY_CONFIG.BASE_URL) || location.origin;
      await UI.copyToClipboard(origin + '/overlay/index.html?tournament=' + encodeURIComponent(state.tournamentId) + '&table=' + state.tableNum + '&game=1', backEl);
      UI.showToast('Ссылка плашек скопирована');
    };

    backEl.querySelectorAll('[data-prof]').forEach(b => {
      b.onclick = () => {
        syncDrafts();
        state.profile = b.dataset.prof;
        if (state.profile === 'stream_judge_mic') state.sources.bg_music_db = -10;
        adaptScenesToProfile(state.scenes, state.tableNum, state.profile);
        saveLocalSources();
        renderModal();
      };
    });
    const liveObsChk = backEl.querySelector('#mlsLiveObsSwitchChk');
    if (liveObsChk) liveObsChk.onchange = (e) => { state.liveSyncObs = e.target.checked; };

    backEl.querySelectorAll('[data-tab]').forEach(b => {
      b.onclick = () => {
        syncDrafts();
        state.activeScene = b.dataset.tab;
        renderModal();
        if (state.liveSyncObs !== false && state.obs.obsConnected) {
          const tabMeta = SCENE_TABS.find(t => t.key === state.activeScene);
          if (tabMeta) {
            const suffix = state.tableNum > 1 ? (' · Стол ' + state.tableNum) : '';
            callObsRpc('obs_call', { requestType: 'SetCurrentProgramScene', requestData: { sceneName: tabMeta.obsTitle + suffix } });
          }
        }
      };
    });

    const pushOverlaySettingsLive = async (patchObj) => {
      const prev = (state.overlaySettings && typeof state.overlaySettings === 'object') ? { ...state.overlaySettings } : {};
      delete prev.has_da_token;
      delete prev.clear_da_token;
      if (!('da_token' in patchObj)) delete prev.da_token;
      const next = { ...prev, ...patchObj };
      if (next.da_token && String(next.da_token).includes('••••')) delete next.da_token;
      if ('logo_url' in patchObj) state.logoUrl = next.logo_url || '';
      state.overlaySettings = next;
      if (!state.tournamentId) return;
      try {
        const updated = await API.updateTournament(state.tournamentId, { overlay_theme: 'obsidian', overlay_settings: next });
        if (updated && updated.overlay_settings) {
          state.overlaySettings = updated.overlay_settings;
          state.logoUrl = updated.overlay_settings.logo_url || '';
        }
        if (typeof window.__mlUpdateBroadcastStatusStrip === 'function') window.__mlUpdateBroadcastStatusStrip();
        const msgEl = backEl && backEl.querySelector('#mlsFootMsg');
        if (msgEl) { msgEl.style.color = '#34D399'; msgEl.textContent = '✓ Плашки мгновенно обновлены в эфире'; }
      } catch (err) {
        UI.showToast('Ошибка сохранения плашек: ' + err.message, 'error');
      }
    };
    backEl.querySelectorAll('[data-ov-tpl]').forEach(b => {
      b.onclick = async () => { syncDrafts(); await pushOverlaySettingsLive({ overlay_template: b.dataset.ovTpl }); renderModal(); };
    });
    backEl.querySelectorAll('[data-ov-seg]').forEach(b => {
      b.onclick = async () => {
        syncDrafts();
        const k = b.dataset.ovSeg;
        await pushOverlaySettingsLive({ [k]: b.dataset.val });
        renderModal();
      };
    });
    const ovRedInp = backEl.querySelector('#mlsOvRedColor');
    if (ovRedInp) ovRedInp.onchange = () => pushOverlaySettingsLive({ red_color: ovRedInp.value });
    const ovShInp = backEl.querySelector('#mlsOvSheriffColor');
    if (ovShInp) ovShInp.onchange = () => pushOverlaySettingsLive({ sheriff_color: ovShInp.value });
    const ovFontSel = backEl.querySelector('#mlsOvFontSel');
    if (ovFontSel) ovFontSel.onchange = () => pushOverlaySettingsLive({ font_family: ovFontSel.value });
    const ovPFrame = backEl.querySelector('#mlsOvPortraitFrameChk');
    if (ovPFrame) ovPFrame.onchange = async () => { syncDrafts(); await pushOverlaySettingsLive({ portrait_frame: ovPFrame.checked }); renderModal(); };
    const ovPOp = backEl.querySelector('#mlsOvPortraitOpacity');
    if (ovPOp) {
      ovPOp.oninput = () => { const lbl = backEl.querySelector('#mlsOvPortraitOpacityLbl'); if (lbl) lbl.textContent = ovPOp.value + '%'; };
      ovPOp.onchange = () => pushOverlaySettingsLive({ portrait_bg_opacity: Number(ovPOp.value) || 35 });
    }
    const ovWmChk = backEl.querySelector('#mlsOvWatermarkChk');
    if (ovWmChk) ovWmChk.onchange = () => pushOverlaySettingsLive({ results_watermark: ovWmChk.checked });
    const ovVigChk = backEl.querySelector('#mlsOvHideVigChk');
    if (ovVigChk) ovVigChk.onchange = () => pushOverlaySettingsLive({ hide_vignette: ovVigChk.checked });
    const ovLogoUpBtn = backEl.querySelector('#mlsOvLogoUploadBtn');
    const ovLogoFileInp = backEl.querySelector('#mlsOvLogoFileInp');
    if (ovLogoUpBtn && ovLogoFileInp) {
      ovLogoUpBtn.onclick = () => ovLogoFileInp.click();
      ovLogoFileInp.onchange = async () => {
        const file = ovLogoFileInp.files && ovLogoFileInp.files[0];
        if (!file) return;
        try {
          ovLogoUpBtn.disabled = true;
          ovLogoUpBtn.textContent = 'Загрузка...';
          const res = await API.uploadTournamentLogo(file);
          await pushOverlaySettingsLive({ logo_url: res.logo_url || '' });
          UI.showToast('Логотип турнира обновлён');
          renderModal();
        } catch (err) {
          UI.showToast(err.message || 'Ошибка загрузки логотипа', 'error');
        } finally {
          ovLogoUpBtn.disabled = false;
          ovLogoUpBtn.textContent = 'Загрузить файл';
          ovLogoFileInp.value = '';
        }
      };
    }
    const ovLogoUrlInp = backEl.querySelector('#mlsOvLogoUrlInp');
    if (ovLogoUrlInp) ovLogoUrlInp.onchange = async () => { syncDrafts(); await pushOverlaySettingsLive({ logo_url: ovLogoUrlInp.value.trim() }); renderModal(); };
    const ovLogoClrBtn = backEl.querySelector('#mlsOvLogoClearBtn');
    if (ovLogoClrBtn) ovLogoClrBtn.onclick = async () => { syncDrafts(); await pushOverlaySettingsLive({ logo_url: '' }); renderModal(); };
    const ovLogoLibBtn = backEl.querySelector('#mlsOvLogoLibBtn');
    const ovLogoGalBox = backEl.querySelector('#mlsOvLogoGalleryBox');
    if (ovLogoLibBtn && ovLogoGalBox) {
      ovLogoLibBtn.onclick = async () => {
        if (ovLogoGalBox.style.display === 'grid') { ovLogoGalBox.style.display = 'none'; return; }
        ovLogoGalBox.style.display = 'grid';
        ovLogoGalBox.innerHTML = '<span style="grid-column:1/-1;font-size:11px;color:#94A3B8;">Загрузка галереи...</span>';
        try {
          const data = await API.request('/upload/logos');
          const list = Array.isArray(data && data.logos) ? data.logos : [];
          if (!list.length) { ovLogoGalBox.innerHTML = '<span style="grid-column:1/-1;font-size:11px;color:#94A3B8;">Нет ранее загруженных логотипов</span>'; return; }
          ovLogoGalBox.innerHTML = list.map(it => '<button type="button" data-pick-logo="' + UI.escapeHtml(it.logo_url) + '" style="height:46px;padding:4px;border-radius:6px;background:#090B10;border:1px solid rgba(255,255,255,0.12);cursor:pointer;display:flex;align-items:center;justify-content:center;"><img src="' + UI.escapeHtml(it.logo_url) + '" alt="" style="max-width:100%;max-height:36px;object-fit:contain;"></button>').join('');
          ovLogoGalBox.querySelectorAll('[data-pick-logo]').forEach(lb => {
            lb.onclick = async () => { syncDrafts(); await pushOverlaySettingsLive({ logo_url: lb.getAttribute('data-pick-logo') }); renderModal(); };
          });
        } catch (e) {
          ovLogoGalBox.innerHTML = '<span style="grid-column:1/-1;font-size:11px;color:#FB7185;">' + UI.escapeHtml(e.message) + '</span>';
        }
      };
    }
    const ovDaTok = backEl.querySelector('#mlsOvDaToken');
    if (ovDaTok) ovDaTok.onchange = async () => { const v = ovDaTok.value.trim(); if (v) { await pushOverlaySettingsLive({ da_token: v }); renderModal(); } };
    const ovClrDa = backEl.querySelector('#mlsOvClearDaBtn');
    if (ovClrDa) ovClrDa.onclick = async () => { syncDrafts(); await pushOverlaySettingsLive({ da_token: '', clear_da_token: true }); UI.showToast('Токен DonationAlerts удалён'); renderModal(); };
    const ovDaEn = backEl.querySelector('#mlsOvDaEnabled');
    if (ovDaEn) ovDaEn.onchange = () => pushOverlaySettingsLive({ da_enabled: ovDaEn.checked });
    const ovDaDur = backEl.querySelector('#mlsOvDaDur');
    if (ovDaDur) ovDaDur.onchange = () => pushOverlaySettingsLive({ da_duration_sec: Math.max(4, Math.min(20, parseInt(ovDaDur.value, 10) || 8)) });
    const ovTestDon = backEl.querySelector('#mlsOvTestDonBtn');
    if (ovTestDon) ovTestDon.onclick = () => {
      ensureSocket();
      if (sock) sock.emit('send_test_donation', { tournamentId: state.tournamentId });
      UI.showToast('Тестовый донат отправлен в эфир');
    };
    const ovResetDef = backEl.querySelector('#mlsOvResetDefaultsBtn');
    if (ovResetDef) ovResetDef.onclick = async () => {
      if (!confirm('Сбросить дизайн игровых плашек к стандартным значениям? Логотип и токен донатов сохранятся.')) return;
      await pushOverlaySettingsLive({
        overlay_template: 'classic', red_color: '#C41E3A', sheriff_color: '#E5A93C', don_variant: 'same',
        font_family: 'oswald', role_display: 'letters', icon_pack: 'classic', card_style: 'classic',
        header_style: 'clean', rounds_grid_style: 'clean', results_backdrop: 'glass_arena',
        portrait_frame: false, portrait_bg_opacity: 35, results_watermark: true, hide_vignette: false
      });
      renderModal();
    };
    backEl.querySelectorAll('[data-rtab]').forEach(b => {
      b.onclick = () => { syncDrafts(); state.rightTab = b.dataset.rtab; renderModal(); };
    });

    const swapBtn = backEl.querySelector('#mlsSwapNightCamsBtn');
    if (swapBtn) {
      swapBtn.onclick = async () => {
        if (swapNightCamerasInState()) {
          renderCanvas();
          await saveLayoutsToServer(true);
          await pushNightCameraTransformsToObs();
          UI.showToast('Камеры Стола и Ведущих поменяны местами');
        }
      };
    }

    backEl.querySelector('#mlsSnapChk').onchange = (e) => { state.snapEnabled = e.target.checked; };
    backEl.querySelector('#mlsLock169Chk').onchange = (e) => {
      state.lock169Global = e.target.checked;
      if (state.lock169Global) {
        (state.scenes[state.activeScene]?.slots || []).forEach(sl => { if (sl.role !== 'chat_box') { sl.lock169 = true; enforce169Height(sl); } });
        renderCanvas();
      }
    };
    backEl.querySelectorAll('[data-sctpl]').forEach(b => {
      b.onclick = async () => {
        syncDrafts();
        const nextTpl = b.dataset.sctpl;
        state.scene_template = nextTpl;
        currentSceneTpl = nextTpl;
        const found = SCENE_TEMPLATES.find(x => x.id === nextTpl);
        if (found) state.cut_radius = found.cut;
        // Перестраиваем архитектуру расположения окон под выбранную концепцию (сохраняя заголовок Перерыва и таймер!)
        const prevHeadline = state.scenes?.break?.headline || 'СКОРО ПРОДОЛЖИМ';
        const prevUntil = state.scenes?.break?.break_until_ms || 0;
        const fresh = defaultScenes(state.tableNum, state.profile, nextTpl);
        fresh.break.headline = prevHeadline;
        fresh.break.break_until_ms = prevUntil;
        state.scenes = fresh;
        state.night_cams_swapped = false;
        renderModal();
        await saveLayoutsToServer(true);
        await pushAllSceneTransformsToObs();
        UI.showToast('Концепция «' + (found ? found.label : nextTpl) + '» применена в OBS');
      };
    });
    backEl.querySelectorAll('[data-decor]').forEach(b => {
      b.onclick = async () => {
        syncDrafts();
        state.decor_pack = b.dataset.decor;
        state.holiday_mode = (state.decor_pack === 'holiday');
        renderModal();
        await saveLayoutsToServer(true);
        UI.showToast('Атмосферный декор обновлён');
      };
    });
    const playInLocalStingerFrame = (styleMode) => {
      const fr = backEl.querySelector('#mlsStingerPreviewFrame');
      if (!fr || !fr.contentWindow) return;
      const ov = state.overlaySettings || {};
      fr.contentWindow.postMessage({
        type: 'ml_preview_stinger',
        redColor: ov.red_color || '#C41E3A',
        sheriffColor: ov.sheriff_color || '#E5A93C',
        fontFamily: ov.font_family || 'oswald',
        packet: styleMode === 'day_night'
          ? { style: 'day_night', durationMs: Number(state.stinger.dn_ms) || 600 }
          : {
              style: 'major',
              variant: state.stinger.variant || 'diagonal_blade',
              durationMs: Number(state.stinger.major_ms) || 1200,
              title: state.tournamentName || 'MAFLEGEND PRO',
              subtitle: 'ПРЕДПРОСМОТР ПЕРЕХОДА',
              logoUrl: state.logoUrl || ''
            }
      }, location.origin);
    };
    const locPlayBtn = backEl.querySelector('#mlsLocalPlayStingerBtn');
    if (locPlayBtn) locPlayBtn.onclick = () => { syncDrafts(); playInLocalStingerFrame('major'); };
    const locDnBtn = backEl.querySelector('#mlsLocalPlayDnBtn');
    if (locDnBtn) locDnBtn.onclick = () => { syncDrafts(); playInLocalStingerFrame('day_night'); };
    backEl.querySelectorAll('[data-stvar]').forEach(b => {
      b.onclick = async () => {
        syncDrafts();
        state.stinger.variant = b.dataset.stvar;
        backEl.querySelectorAll('[data-stvar]').forEach(el => {
          const act = el.dataset.stvar === state.stinger.variant;
          el.style.background = act ? '#1E222E' : '#101217';
          el.style.borderColor = act ? '#F4F4F6' : 'rgba(255,255,255,0.08)';
        });
        playInLocalStingerFrame('major');
        await saveLayoutsToServer(true);
        if (window.__mlUpdateBroadcastStatusStrip) window.__mlUpdateBroadcastStatusStrip();
      };
    });
    const hsChk = backEl.querySelector('#mlsHideStandingsChk');
    if (hsChk) hsChk.onchange = (e) => { state.hide_standings = e.target.checked; };
    const palChk = backEl.querySelector('#mlsAutoLogoPalChk');
    if (palChk) palChk.onchange = (e) => { state.auto_logo_palette = e.target.checked; };

    backEl.querySelector('#mlsResetSceneBtn').onclick = () => {
      state.scenes[state.activeScene] = defaultScenes(state.tableNum, state.profile)[state.activeScene];
      renderModal();
    };
    backEl.querySelector('#mlsPreviewBrowserBtn').onclick = async () => {
      syncDrafts();
      await saveLayoutsToServer(true);
      window.open('/overlay/scene.html?tournament=' + encodeURIComponent(state.tournamentId) + '&scene=' + state.activeScene + '&table=' + state.tableNum + '&layer=preview', '_blank');
    };

    backEl.querySelector('#mlsTestMajorStinger').onclick = () => {
      ensureSocket();
      if (sock) sock.emit('trigger_stinger', { tournamentId: state.tournamentId, table: state.tableNum, style: 'major', variant: state.stinger.variant || 'diagonal_blade', durationMs: Number(state.stinger.major_ms) || 1200, title: state.tournamentName || 'ПРЯМОЙ ЭФИР', subtitle: 'СТУДИЯ', logoUrl: state.logoUrl || '' });
      UI.showToast('Переход отправлен в OBS');
    };
    backEl.querySelector('#mlsTestDnStinger').onclick = () => {
      ensureSocket();
      if (sock) sock.emit('trigger_stinger', { tournamentId: state.tournamentId, table: state.tableNum, style: 'day_night', durationMs: Number(state.stinger.dn_ms) || 600 });
      UI.showToast('Переход День↔Ночь отправлен');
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
    if (majInp) majInp.onchange = () => { state.stinger.major_ms = Math.max(800, Math.min(3200, parseInt(majInp.value, 10) || 1200)); saveLocalSources(); };
    const dnInp = backEl.querySelector('#mlsDnMs');
    if (dnInp) dnInp.onchange = () => { state.stinger.dn_ms = Math.max(350, Math.min(2000, parseInt(dnInp.value, 10) || 600)); saveLocalSources(); };

    const cmSel = backEl.querySelector('#mlsChatMode');
    if (cmSel) cmSel.onchange = () => { syncDrafts(); state.chat.mode = cmSel.value; renderModal(); };

    const testChatBtn = backEl.querySelector('#mlsSendTestChatBtn');
    if (testChatBtn) {
      testChatBtn.onclick = async () => {
        syncDrafts();
        await saveLayoutsToServer(true);
        ensureSocket();
        if (sock) sock.emit('send_test_chat', { tournamentId: state.tournamentId });
        UI.showToast('Тестовое сообщение отправлено');
      };
    }

    backEl.querySelectorAll('[data-brk]').forEach(b => {
      b.onclick = async () => {
        syncDrafts();
        const mins = parseInt(b.dataset.brk, 10) || 0;
        state.scenes.break.break_until_ms = mins > 0 ? (Date.now() + mins * 60 * 1000) : 0;
        await saveLayoutsToServer(true);
        UI.showToast(mins > 0 ? ('Таймер на ' + mins + ' мин запущен') : 'Таймер сброшен');
      };
    });

    backEl.querySelector('#mlsSaveLayoutsBtn').onclick = () => { syncDrafts(); saveLayoutsToServer(false); };
    backEl.querySelector('#mlsBuildObsBtn').onclick = () => { syncDrafts(); assembleAllInObs(); };
  }

  async function openStudio(opts = {}) {
    const uParams = new URLSearchParams(location.search);
    if (opts.rightTab) state.rightTab = opts.rightTab;
    if (opts.scene) state.activeScene = opts.scene;
    state.tournamentId = opts.tournamentId || uParams.get('id') || uParams.get('tournament') || '';
    state.tableNum = Number(opts.table) || Number(window.selectedAdminTable) || parseInt(uParams.get('table'), 10) || 1;
    loadLocalSources();
    state.scenes = defaultScenes(state.tableNum, state.profile);
    ensureSocket();

    if (state.tournamentId) {
      try {
        const t = await API.getTournament(state.tournamentId);
        state.tournamentName = t.name || '';
        state.totalTables = Math.max(1, Number(t.total_tables) || 1);
        state.overlaySettings = t.overlay_settings || {};
        state.logoUrl = state.overlaySettings.logo_url || '';
        state.holiday_mode = Boolean(state.overlaySettings.holiday_mode || t.scene_layouts?.holiday_mode);
        state.decor_pack = state.overlaySettings.decor_pack || t.scene_layouts?.decor_pack || (state.holiday_mode ? 'holiday' : 'none');
        if (t.scene_layouts && typeof t.scene_layouts === 'object') {
          if (t.scene_layouts.profile) state.profile = t.scene_layouts.profile;
          if (t.scene_layouts.scene_template) { state.scene_template = t.scene_layouts.scene_template; currentSceneTpl = t.scene_layouts.scene_template; }
          if (typeof t.scene_layouts.cut_radius === 'number') state.cut_radius = t.scene_layouts.cut_radius;
          if (typeof t.scene_layouts.auto_logo_palette === 'boolean') state.auto_logo_palette = t.scene_layouts.auto_logo_palette;
          if (typeof t.scene_layouts.hide_standings === 'boolean') state.hide_standings = t.scene_layouts.hide_standings;
          if (typeof t.scene_layouts.holiday_mode === 'boolean') state.holiday_mode = t.scene_layouts.holiday_mode || state.holiday_mode;
          if (t.scene_layouts.stinger) state.stinger = { ...state.stinger, ...t.scene_layouts.stinger };
          if (t.scene_layouts.chat) state.chat = { ...state.chat, ...t.scene_layouts.chat };
          if (t.scene_layouts.sources && typeof t.scene_layouts.sources === 'object') {
            Object.entries(t.scene_layouts.sources).forEach(([sk, sv]) => {
              if (sv !== undefined && sv !== null && sv !== '') state.sources[sk] = sv;
            });
            saveLocalSources();
          }
          if (t.scene_layouts.scenes) {
            state.scenes = { ...defaultScenes(state.tableNum, state.profile), ...t.scene_layouts.scenes };
          }
          adaptScenesToProfile(state.scenes, state.tableNum, state.profile);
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

  window.MafLegendSceneStudio = { open: openStudio, close: closeStudio };
})();
