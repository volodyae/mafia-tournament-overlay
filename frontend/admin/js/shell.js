(function initMafLegendShell() {
  const LANG_KEY = 'ml_ui_lang';
  const I18N = {
    ru: {
      nav_tournaments: 'Соревнования',
      nav_players: 'Игроки и MLR',
      nav_studio: 'Организация',
      nav_system: 'Платформа',
      search: 'Быстрый переход',
      cmd_placeholder: 'Перейти к турниру или разделу...',
      pass_title: 'Сменить пароль',
      logout_title: 'Выйти',
      tournaments_h2: 'Соревнования',
      tab_tournaments: 'Все турниры',
      tab_series: 'Серии и сезоны',
      import_btn: 'Импорт',
      new_tournament: '+ Новый турнир',
      quick_filter: 'Поиск турнира...',
      players_h2: 'Игроки и рейтинг MLR',
      add_player: 'Добавить игрока',
      studio_h2: 'Организация · Стили и Медиа',
      st_tab_dossier: 'Досье серии',
      st_tab_presets: 'Фирменные стили клуба',
      st_tab_audio: 'Музыка для ночи',
      users_h2: 'Платформа и пользователи',
      add_user: '+ Добавить',
      trn_tab_games: 'Игры и столы',
      trn_tab_roster: 'Состав и рассадка',
      trn_tab_standings: 'Таблица результатов',
      trn_tab_broadcast: 'Эфир и OBS',
      trn_back: 'Соревнования',
      trn_settings: 'Настройки'
    },
    en: {
      nav_tournaments: 'Competitions',
      nav_players: 'Players & MLR',
      nav_studio: 'Organization',
      nav_system: 'Platform',
      search: 'Quick jump',
      cmd_placeholder: 'Jump to tournament or section...',
      pass_title: 'Change password',
      logout_title: 'Sign out',
      tournaments_h2: 'Competitions',
      tab_tournaments: 'All Tournaments',
      tab_series: 'Series & Seasons',
      import_btn: 'Import',
      new_tournament: '+ New Tournament',
      quick_filter: 'Search tournament...',
      players_h2: 'Players & MLR',
      add_player: 'Add Player',
      studio_h2: 'Organization · Styles & Media',
      st_tab_dossier: 'Series Dossiers',
      st_tab_presets: 'Club Styles',
      st_tab_audio: 'Night Music',
      users_h2: 'Platform & Users',
      add_user: '+ Add User',
      trn_tab_games: 'Games',
      trn_tab_roster: 'Roster & Seating',
      trn_tab_standings: 'Standings',
      trn_tab_broadcast: 'Broadcast (OBS)',
      trn_back: 'All Tournaments',
      trn_settings: 'Settings'
    }
  };

  function getLang() {
    const saved = localStorage.getItem(LANG_KEY);
    return saved === 'en' ? 'en' : 'ru';
  }

  function t(key) {
    const lang = getLang();
    return (I18N[lang] && I18N[lang][key]) || I18N.ru[key] || key;
  }

  function ensureAsyncInterFont() {
    if (document.getElementById('mlAsyncInterFont')) return;
    const l = document.createElement('link');
    l.id = 'mlAsyncInterFont';
    l.rel = 'stylesheet';
    l.media = 'print';
    l.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap';
    l.onload = function() { this.media = 'all'; };
    document.head.appendChild(l);
  }

  function applyPlatinumFavicon() {
    let link = document.querySelector("link[rel~='icon']");
    if (!link) {
      link = document.createElement('link');
      link.rel = 'icon';
      document.head.appendChild(link);
    }
    link.href = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'><rect width='32' height='32' rx='8' fill='%23F4F4F6'/><path d='M8 22V10l8 6.5L24 10v12' fill='none' stroke='%23090A0D' stroke-width='2.8' stroke-linecap='round' stroke-linejoin='round'/></svg>";
  }

  function getActiveSection() {
    const p = location.pathname.toLowerCase();
    if (p.includes('players.html')) return 'players';
    if (p.includes('analytics.html')) return 'studio';
    if (p.includes('users.html')) return 'system';
    return 'tournaments';
  }

  function renderHeader() {
    if (document.body.dataset.noShell === '1') return;
    const active = getActiveSection();
    const user = (window.API && typeof API.getUser === 'function') ? API.getUser() : null;
    const isSuper = (window.API && typeof API.isSuperadmin === 'function') ? API.isSuperadmin() : false;
    const urlParams = new URLSearchParams(location.search);
    const tid = urlParams.get('id') || urlParams.get('tournament') || '';
    const studioHref = tid ? ('analytics.html?tournament=' + encodeURIComponent(tid)) : 'analytics.html';
    const lang = getLang();

    let bar = document.getElementById('mlTopbar');
    if (!bar) {
      bar = document.createElement('header');
      bar.id = 'mlTopbar';
      bar.className = 'ml-topbar';
      document.body.insertBefore(bar, document.body.firstChild);
    }

    bar.innerHTML =
      '<div class="ml-topbar-inner">' +
        '<div class="ml-brand-group">' +
          '<a href="index.html" class="ml-brand">' +
            '<span class="ml-brand-mark"><svg viewBox="0 0 24 24"><path d="M4 18V6l8 6.5L20 6v12"/></svg></span>' +
            '<span>MafLegend</span>' +
          '</a>' +
          '<nav class="ml-nav">' +
            '<a href="index.html" class="ml-nav-link ' + (active === 'tournaments' ? 'active' : '') + '"><svg class="ic" viewBox="0 0 24 24" style="width:14px;height:14px;"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg><span>' + t('nav_tournaments') + '</span></a>' +
            '<a href="players.html" class="ml-nav-link ' + (active === 'players' ? 'active' : '') + '"><svg class="ic" viewBox="0 0 24 24" style="width:14px;height:14px;"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg><span>' + t('nav_players') + '</span></a>' +
            '<a href="' + studioHref + '" class="ml-nav-link ' + (active === 'studio' ? 'active' : '') + '"><svg class="ic" viewBox="0 0 24 24" style="width:14px;height:14px;"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg><span>' + t('nav_studio') + '</span></a>' +
            (isSuper ? ('<a href="users.html" class="ml-nav-link ' + (active === 'system' ? 'active' : '') + '"><svg class="ic" viewBox="0 0 24 24" style="width:14px;height:14px;"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg><span>' + t('nav_system') + '</span></a>') : '') +
          '</nav>' +
        '</div>' +
        '<div class="ml-topbar-right">' +
          '<button type="button" class="ml-cmdk-btn" id="mlOpenCmdBtn" title="Нажмите / для быстрого перехода">' +
            '<svg class="ic" viewBox="0 0 24 24" style="width:13px;height:13px;"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
            '<span class="ml-cmdk-label">' + t('search') + '</span>' +
            '<span class="ml-kbd">/</span>' +
          '</button>' +
          '<div class="ml-lang-seg">' +
            '<button type="button" class="ml-lang-btn ' + (lang === 'ru' ? 'active' : '') + '" data-lang="ru">RU</button>' +
            '<button type="button" class="ml-lang-btn ' + (lang === 'en' ? 'active' : '') + '" data-lang="en">EN</button>' +
          '</div>' +
          '<div class="ml-user-chip">' +
            '<span class="ml-user-name">' + (user && user.username ? user.username : '') + '</span>' +
            '<button type="button" class="ml-icon-btn" id="mlChangePassBtn" title="' + t('pass_title') + '">' +
              '<svg class="ic" viewBox="0 0 24 24"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>' +
            '</button>' +
            '<button type="button" class="ml-icon-btn" id="mlLogoutBtn" title="' + t('logout_title') + '">' +
              '<svg class="ic" viewBox="0 0 24 24"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    bar.querySelectorAll('.ml-lang-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        localStorage.setItem(LANG_KEY, btn.dataset.lang);
        applyPageI18n();
        renderHeader();
        window.dispatchEvent(new CustomEvent('ml:lang-changed', { detail: { lang: btn.dataset.lang } }));
      });
    });

    document.getElementById('mlOpenCmdBtn')?.addEventListener('click', openCmdPalette);
    document.getElementById('mlLogoutBtn')?.addEventListener('click', () => API.logout());
    document.getElementById('mlChangePassBtn')?.addEventListener('click', openPasswordModal);
  }

  function applyPageI18n() {
    document.querySelectorAll('[data-i18n]').forEach(el => {
      const key = el.getAttribute('data-i18n');
      if (key) el.textContent = t(key);
    });
    document.querySelectorAll('[data-i18n-placeholder]').forEach(el => {
      const key = el.getAttribute('data-i18n-placeholder');
      if (key) el.setAttribute('placeholder', t(key));
    });
  }

  function ensurePasswordModal() {
    let modal = document.getElementById('changePasswordModal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'changePasswordModal';
      modal.className = 'modal';
      modal.innerHTML =
        '<div class="modal-content" style="max-width:400px;">' +
          '<div class="modal-header"><h3>Смена пароля</h3><button class="close-btn" id="closePasswordModal">&times;</button></div>' +
          '<div class="modal-body">' +
            '<form id="changePasswordForm">' +
              '<div class="form-group"><label>Текущий пароль</label><input type="password" id="currentPassword" class="form-input" required></div>' +
              '<div class="form-group"><label>Новый пароль</label><input type="password" id="newPassword" class="form-input" placeholder="Минимум 6 символов" required></div>' +
              '<div class="form-group"><label>Повторите пароль</label><input type="password" id="confirmPassword" class="form-input" required></div>' +
              '<div class="form-actions">' +
                '<button type="button" class="btn btn-secondary" id="cancelPasswordBtn">Отмена</button>' +
                '<button type="submit" class="btn btn-primary">Сохранить</button>' +
              '</div>' +
            '</form>' +
          '</div>' +
        '</div>';
      document.body.appendChild(modal);
    }
    if (!modal.dataset.boundShell) {
      modal.dataset.boundShell = '1';
      modal.querySelector('#closePasswordModal')?.addEventListener('click', () => modal.classList.remove('active'));
      modal.querySelector('#cancelPasswordBtn')?.addEventListener('click', () => modal.classList.remove('active'));
      modal.addEventListener('click', (e) => { if (e.target === modal) modal.classList.remove('active'); });
      modal.querySelector('#changePasswordForm')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const cur = document.getElementById('currentPassword').value;
        const np = document.getElementById('newPassword').value;
        const cp = document.getElementById('confirmPassword').value;
        if (np.length < 6) return UI.showToast('Минимум 6 символов', 'error');
        if (np !== cp) return UI.showToast('Пароли не совпадают', 'error');
        try {
          await API.request('/auth/change-password', { method: 'POST', body: JSON.stringify({ current_password: cur, new_password: np }) });
          UI.showToast('Пароль обновлён');
          modal.classList.remove('active');
        } catch (err) {
          UI.showToast(err.message || 'Ошибка смены пароля', 'error');
        }
      });
    }
    return modal;
  }

  function openPasswordModal() {
    const m = ensurePasswordModal();
    const f = m.querySelector('form');
    if (f) f.reset();
    m.classList.add('active');
  }

  let cmdBackdrop = null;
  let cmdItems = [];
  let cmdActiveIdx = 0;

  async function openCmdPalette() {
    if (!cmdBackdrop) {
      cmdBackdrop = document.createElement('div');
      cmdBackdrop.className = 'ml-cmd-backdrop';
      cmdBackdrop.innerHTML =
        '<div class="ml-cmd-box">' +
          '<div class="ml-cmd-input-row">' +
            '<svg class="ic" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>' +
            '<input type="text" class="ml-cmd-input" id="mlCmdInput" autocomplete="off">' +
            '<span class="ml-kbd">ESC</span>' +
          '</div>' +
          '<div class="ml-cmd-list" id="mlCmdList"></div>' +
        '</div>';
      document.body.appendChild(cmdBackdrop);
      cmdBackdrop.addEventListener('click', (e) => { if (e.target === cmdBackdrop) cmdBackdrop.classList.remove('open'); });
      const inp = cmdBackdrop.querySelector('#mlCmdInput');
      inp.addEventListener('input', () => renderCmdResults(inp.value));
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { cmdBackdrop.classList.remove('open'); return; }
        if (e.key === 'ArrowDown') { e.preventDefault(); cmdActiveIdx = Math.min(cmdItems.length - 1, cmdActiveIdx + 1); highlightCmd(); }
        if (e.key === 'ArrowUp') { e.preventDefault(); cmdActiveIdx = Math.max(0, cmdActiveIdx - 1); highlightCmd(); }
        if (e.key === 'Enter' && cmdItems[cmdActiveIdx]) { e.preventDefault(); cmdItems[cmdActiveIdx].run(); cmdBackdrop.classList.remove('open'); }
      });
    }
    const inp = cmdBackdrop.querySelector('#mlCmdInput');
    inp.placeholder = t('cmd_placeholder');
    inp.value = '';
    cmdBackdrop.classList.add('open');
    setTimeout(() => inp.focus(), 20);

    const baseActions = [
      { title: t('nav_tournaments'), sub: 'Раздел', run: () => { location.href = 'index.html'; } },
      { title: t('tab_series'), sub: 'Сезоны клуба', run: () => { if (window.MafLegendSeries) window.MafLegendSeries.open(); else location.href = 'index.html#series'; } },
      { title: t('nav_players'), sub: 'База и фото', run: () => { location.href = 'players.html'; } },
      { title: t('st_tab_dossier'), sub: t('nav_studio'), run: () => { location.href = 'analytics.html#dossier'; } },
      { title: t('st_tab_presets'), sub: t('nav_studio'), run: () => { if (window.MafLegendPresets) window.MafLegendPresets.open(); else location.href = 'analytics.html#presets'; } },
      { title: t('st_tab_audio'), sub: t('nav_studio'), run: () => { if (window.MafLegendAudioLib) window.MafLegendAudioLib.open(); else location.href = 'analytics.html#audio'; } }
    ];
    try {
      const trns = window.allLoadedTournaments || (window.API ? await API.getTournaments() : []);
      const trnActions = (Array.isArray(trns) ? trns.slice(0, 25) : []).map(tr => ({
        title: tr.name,
        sub: (tr.scoring_system === 'msl' ? 'МСЛ' : 'BMF') + ' · ' + tr.total_games + ' игр',
        run: () => { location.href = 'tournament.html?id=' + encodeURIComponent(tr.id); }
      }));
      cmdBackdrop._allActions = [...baseActions, ...trnActions];
    } catch (_) {
      cmdBackdrop._allActions = baseActions;
    }
    renderCmdResults('');
  }

  function renderCmdResults(q) {
    const list = cmdBackdrop.querySelector('#mlCmdList');
    const needle = String(q || '').trim().toLowerCase();
    const all = cmdBackdrop._allActions || [];
    cmdItems = needle ? all.filter(a => a.title.toLowerCase().includes(needle) || (a.sub || '').toLowerCase().includes(needle)) : all.slice(0, 12);
    cmdActiveIdx = 0;
    if (!cmdItems.length) {
      list.innerHTML = '<div style="padding:18px;text-align:center;color:var(--tx-2);font-size:12.5px;">Ничего не найдено</div>';
      return;
    }
    list.innerHTML = cmdItems.map((it, idx) =>
      '<button type="button" class="ml-cmd-item ' + (idx === 0 ? 'active' : '') + '" data-idx="' + idx + '">' +
        '<span>' + (window.UI ? UI.escapeHtml(it.title) : it.title) + '</span>' +
        '<small>' + (window.UI ? UI.escapeHtml(it.sub || '') : (it.sub || '')) + '</small>' +
      '</button>'
    ).join('');
    list.querySelectorAll('.ml-cmd-item').forEach(b => {
      b.addEventListener('click', () => {
        const item = cmdItems[Number(b.dataset.idx)];
        if (item) { item.run(); cmdBackdrop.classList.remove('open'); }
      });
    });
  }

  function highlightCmd() {
    if (!cmdBackdrop) return;
    cmdBackdrop.querySelectorAll('.ml-cmd-item').forEach((b, idx) => b.classList.toggle('active', idx === cmdActiveIdx));
  }

  // Firefox-safe shortcut: '/' (outside inputs) or Alt+K
  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName) ? e.target.tagName.toUpperCase() : '';
    const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target && e.target.isContentEditable);
    if (!inInput && !e.ctrlKey && !e.metaKey && !e.altKey && e.key === '/') {
      e.preventDefault();
      openCmdPalette();
      return;
    }
    if (e.altKey && (e.key === 'k' || e.key === 'K' || e.key === 'л' || e.key === 'Л')) {
      e.preventDefault();
      openCmdPalette();
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    ensureAsyncInterFont();
    applyPlatinumFavicon();
    renderHeader();
    applyPageI18n();
  });

  window.MafLegendShell = { t, getLang, openCmdPalette };
})();
