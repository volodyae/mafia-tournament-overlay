// c:\mafia-overlay\frontend\admin\js\tournament.js
let tournamentId = null;
let tournament = null;
let games = [];
let players = [];
let allPlayers = []; // Все игроки в системе

// DOM элементы
const tournamentName = document.getElementById('tournamentName');
const tournamentMeta = document.getElementById('tournamentMeta');
const gamesList = document.getElementById('gamesList');
const tournamentPlayers = document.getElementById('tournamentPlayers');
const playersCount = document.getElementById('playersCount');

// элементы модалки управления игроками
const managePlayersModal = document.getElementById('managePlayersModal');
const managePlayersBtn = document.getElementById('managePlayers');
const closePlayersModalBtn = document.getElementById('closePlayersModal');
const playerSearchInput = document.getElementById('playerSearchInput');
const playerSearchResults = document.getElementById('playerSearchResults');
const modalPlayersList = document.getElementById('modalPlayersList');
const modalPlayersCount = document.getElementById('modalPlayersCount');

// Инициализация
document.addEventListener('DOMContentLoaded', () => {
    const urlParams = new URLSearchParams(window.location.search);
    tournamentId = urlParams.get('id');
    
    if (!tournamentId) {
        UI.showToast('Турнир не найден', 'error');
        setTimeout(() => window.location.href = 'index.html', 2000);
        return;
    }
    
    loadTournamentData();
    setupEventListeners();
});

// Загрузка данных турнира
async function loadTournamentData() {
    try {
        tournament = await API.getTournament(tournamentId);
        players = await API.getTournamentPlayers(tournamentId);
        allPlayers = await API.getPlayers();
        
        games = await loadGames();
        
        renderTournamentHeader();
        renderPlayers();
        renderGames();
    } catch (error) {
        UI.showToast('Ошибка загрузки турнира', 'error');
        console.error(error);
    }
}

// Загрузка игр турнира
async function loadGames() {
    try {
        const games = await API.getTournamentGames(tournamentId);
        return games;
    } catch (error) {
        console.error(error);
        return [];
    }
}

// Отрисовка заголовка
function renderTournamentHeader() {
    tournamentName.textContent = tournament.name;
    tournamentMeta.innerHTML = `
        <span class="tc-sys">${tournament.scoring_system === 'msl' ? 'МСЛ' : 'BMF'}</span>
        <span class="tc-dot">·</span>
        <span>${tournament.total_games} игр</span>
        ${tournament.total_tables > 1 ? `<span class="tc-dot">·</span><span>Столов: ${tournament.total_tables}</span>` : ''}
        <span class="tc-dot">·</span>
        <span style="color: var(--tx-2);">${UI.formatDate(tournament.created_at)}</span>
    `;
}

// Отрисовка игроков (основной список)
function renderPlayers() {
    playersCount.textContent = players.length;
    
    if (players.length === 0) {
        UI.showEmpty(tournamentPlayers, 'Нет участников. Добавьте игроков в турнир.');
        return;
    }
    
    tournamentPlayers.innerHTML = players.map(player => `
        <div class="player-card" style="padding: 12px;">
            ${player.photo_url 
                ? `<img src="${UI.escapeHtml(player.photo_url)}" alt="${UI.escapeHtml(player.nickname)}" class="player-photo" style="width: 40px; height: 40px;" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                   <div class="player-placeholder" style="width: 40px; height: 40px; font-size: 16px; display: none;"><svg class="ic" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>`
                : `<div class="player-placeholder" style="width: 40px; height: 40px; font-size: 16px;"><svg class="ic" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>`
            }
            <div class="player-info">
                <h4 style="font-size: 14px;">${UI.escapeHtml(player.nickname)}</h4>
            </div>
        </div>
    `).join('');
}

// Отрисовка списка игр
function renderGames() {
    if (!games || games.length === 0) {
        UI.showEmpty(gamesList, 'Игр ещё нет. Попробуйте заново создать турнир.');
        return;
    }

    gamesList.innerHTML = games.map(game => {
        const hasSeating = Number(game.seating_count) === 10;
        const statusText = game.status === 'finished' ? 'Завершена' : (game.status === 'in_progress' ? 'Идёт игра' : 'Не начата');
        const dotCls = game.status === 'finished' ? 'ok' : (hasSeating ? 'warn' : 'muted');

        return `
            <div class="tournament-card open-game" data-id="${game.id}" data-game-number="${game.game_number}">
                <div class="tc-main">
                    <div class="tc-title-row">
                        <span class="status-dot ${dotCls}"></span>
                        <h3>Игра ${game.game_number} <span style="color: var(--tx-2); font-weight: 400;">из ${tournament.total_games}</span></h3>
                    </div>
                    <div class="tc-subline">
                        <span>${hasSeating ? '10/10 за столом' : 'Рассадка не задана'}</span>
                        <span class="tc-dot">·</span>
                        <span style="color: var(--tx-2);">${statusText}</span>
                    </div>
                </div>
                <div class="tc-right">
                    <svg class="ic tc-chevron" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
                </div>
            </div>
        `;
    }).join('');

    document.querySelectorAll('.open-game').forEach(btn => {
        btn.addEventListener('click', () => {
            const gameNum = btn.dataset.gameNumber;
            window.location.href = `game.html?tournament=${tournamentId}&game=${gameNum}`;
        });
    });
}

// === УПРАВЛЕНИЕ ИГРОКАМИ ===

// Открыть модальное окно управления игроками
async function openManagePlayersModal() {
    await populateAvailablePlayersBySearch(''); // показать первых кандидатов
    renderModalPlayersList();
    managePlayersModal.classList.add('active');
    if (playerSearchInput) {
        playerSearchInput.value = '';
        playerSearchInput.focus();
    }
}

// Список доступных игроков по строке поиска
async function populateAvailablePlayersBySearch(query) {
    if (!playerSearchResults) return;

    const q = (query || '').trim().toLowerCase();

    // ID игроков, уже в турнире
    const playerIds = players.map(p => p.id);
    const inTournament = new Set(playerIds);

    let availablePlayers = allPlayers.filter(p => !inTournament.has(p.id));

    if (q) {
        availablePlayers = availablePlayers.filter(p =>
            (p.nickname && p.nickname.toLowerCase().includes(q)) ||
            (p.id && p.id.toLowerCase().includes(q))
        );
    }

    availablePlayers = availablePlayers.slice(0, 20);

    if (availablePlayers.length === 0) {
        playerSearchResults.innerHTML = '<div class="player-search-empty">Ничего не найдено</div>';
        return;
    }

playerSearchResults.innerHTML = availablePlayers.map(p => `
    <div class="player-search-item" onclick="addPlayerToTournament('${p.id}')">
        <div>
            <span class="player-search-name">${UI.escapeHtml(p.nickname)}</span>
        </div>
    </div>
`).join('');

}

// Отрисовать список игроков в модальном окне
function renderModalPlayersList() {
    modalPlayersCount.textContent = players.length;
    
    if (players.length === 0) {
        modalPlayersList.innerHTML = '<div class="empty-state"><p>Нет участников</p></div>';
        return;
    }
    
    modalPlayersList.innerHTML = players.map(player => `
        <div class="player-card" style="display: flex; align-items: center; padding: 12px; margin-bottom: 8px; background: var(--bg-2); border-radius: 8px;">
            ${player.photo_url 
                ? `<img src="${player.photo_url}" alt="${player.nickname}" style="width: 40px; height: 40px; border-radius: 50%; margin-right: 12px; object-fit: cover;" onerror="this.style.display='none';">`
                : `<div style="width: 40px; height: 40px; border-radius: 50%; background: var(--acc); display: flex; align-items: center; justify-content: center; margin-right: 12px; font-size: 20px;"><svg class="ic" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>`
            }
            <div style="flex: 1;">
                <strong>${UI.escapeHtml(player.nickname)}</strong>
            </div>
            <button class="btn btn-danger" onclick="removePlayerFromTournament('${player.id}')" style="padding: 6px 12px; font-size: 14px;">
                Удалить
            </button>
        </div>
    `).join('');
}

// Добавить игрока в турнир
window.addPlayerToTournament = async (playerId) => {
    try {
        const response = await API.addPlayersToTournament(tournamentId, [playerId]);
        players = response.players;
        UI.showToast('Игрок добавлен');

        renderPlayers();
        renderModalPlayersList();

        // Очищаем строку поиска после добавления
        if (playerSearchInput) playerSearchInput.value = '';
        await populateAvailablePlayersBySearch('');
    } catch (error) {
        UI.showToast('Ошибка добавления игрока', 'error');
        console.error(error);
    }
};

// Удалить игрока из турнира (без window.confirm)
window.removePlayerFromTournament = async (playerId) => {
    try {
        const response = await API.removePlayerFromTournament(tournamentId, playerId);
        players = response.players;
        UI.showToast('Игрок удален');
        
        renderPlayers();
        renderModalPlayersList();
    } catch (error) {
        UI.showToast('Ошибка удаления игрока', 'error');
        console.error(error);
    }
};


// Обработчики событий
// Обработчики событий
function setupEventListeners() {
    // Управление игроками
    if (managePlayersBtn) {
        managePlayersBtn.addEventListener('click', async () => {
            await openManagePlayersModal();
        });
    }
    
    // Закрытие модального окна управления игроками только по крестику
    if (closePlayersModalBtn) {
        closePlayersModalBtn.addEventListener('click', () => {
            managePlayersModal.classList.remove('active');
        });
    }

    // Живой поиск по игрокам
    if (playerSearchInput) {
        playerSearchInput.addEventListener('input', () => {
            populateAvailablePlayersBySearch(playerSearchInput.value);
        });
    }
}
// === УПРАВЛЕНИЕ ДОСТУПОМ (только суперадмин) ===
const accessModal = document.getElementById('accessModal');
const manageAccessBtn = document.getElementById('manageAccessBtn');
const closeAccessModalBtn = document.getElementById('closeAccessModal');
const accessUsersList = document.getElementById('accessUsersList');

async function openAccessModal() {
    try {
        const data = await API.getTournamentAccess(tournamentId);
        renderAccessUsers(data.users || []);
        accessModal.classList.add('active');
    } catch (error) {
        UI.showToast('Ошибка загрузки списка пользователей', 'error');
        console.error(error);
    }
}

function renderAccessUsers(users) {
    if (users.length === 0) {
        accessUsersList.innerHTML = '<div class="player-search-empty">Нет пользователей для выдачи доступа</div>';
        return;
    }

    accessUsersList.innerHTML = users.map(u => `
        <label class="player-search-item" style="cursor: pointer;">
            <span class="player-search-name">${UI.escapeHtml(u.username)}</span>
            <input type="checkbox" class="access-checkbox" data-user-id="${u.id}" ${u.has_access ? 'checked' : ''}>
        </label>
    `).join('');

    accessUsersList.querySelectorAll('.access-checkbox').forEach(cb => {
        cb.addEventListener('change', async () => {
            const userId = cb.dataset.userId;
            try {
                if (cb.checked) {
                    await API.grantTournamentAccess(tournamentId, userId);
                    UI.showToast('Доступ выдан');
                } else {
                    await API.revokeTournamentAccess(tournamentId, userId);
                    UI.showToast('Доступ отозван');
                }
            } catch (error) {
                UI.showToast('Ошибка изменения доступа', 'error');
                console.error(error);
                cb.checked = !cb.checked; // откатываем визуально при ошибке
            }
        });
    });
}

// Показываем кнопку только суперадмину и вешаем обработчики
document.addEventListener('DOMContentLoaded', () => {
    if (manageAccessBtn && API.isSuperadmin()) {
        manageAccessBtn.style.display = 'inline-block';
        manageAccessBtn.addEventListener('click', openAccessModal);
    }
    if (closeAccessModalBtn) {
        closeAccessModalBtn.addEventListener('click', () => {
            accessModal.classList.remove('active');
        });
    }
    if (accessModal) {
        accessModal.addEventListener('click', (e) => {
            if (e.target === accessModal) accessModal.classList.remove('active');
        });
    }
});



// ===== TOURNAMENT SETTINGS & OVERLAY CUSTOMIZER =====
(function initTournamentSettingsAndCustomizer() {
  const editBtn = document.getElementById('editTournamentBtn');
  const editModal = document.getElementById('editTournamentModal');
  const closeEditBtn = document.getElementById('closeEditTournamentModal');
  const cancelEditBtn = document.getElementById('cancelEditTournamentBtn');
  const editForm = document.getElementById('editTournamentForm');
  const nameInput = document.getElementById('editTournamentName');
  const sysSelect = document.getElementById('editScoringSystem');
  const lockHint = document.getElementById('editScoringLockHint');
  const gamesInput = document.getElementById('editTotalGames');
  const tablesInput = document.getElementById('editTotalTables');

  if (editBtn && editModal) {
    const closeEdit = () => editModal.classList.remove('active');
    closeEditBtn?.addEventListener('click', closeEdit);
    cancelEditBtn?.addEventListener('click', closeEdit);
    editModal.addEventListener('click', (e) => { if (e.target === editModal) closeEdit(); });

    editBtn.addEventListener('click', async () => {
      try {
        const fresh = await API.getTournament(tournamentId);
        tournament = fresh;
      } catch (_) {}
      if (!tournament) return;
      nameInput.value = tournament.name || '';
      sysSelect.value = tournament.scoring_system === 'msl' ? 'msl' : 'bmf';
      const locked = Boolean(tournament.has_results);
      sysSelect.disabled = locked;
      if (lockHint) lockHint.style.display = locked ? 'block' : 'none';
      gamesInput.value = tournament.total_games || 10;
      tablesInput.value = tournament.total_tables || 1;
      editModal.classList.add('active');
    });

    editForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = document.getElementById('saveEditTournamentBtn');
      try {
        if (saveBtn) saveBtn.disabled = true;
        const payload = {
          name: nameInput.value.trim(),
          total_games: parseInt(gamesInput.value, 10),
          total_tables: parseInt(tablesInput.value, 10)
        };
        if (!sysSelect.disabled) {
          payload.scoring_system = sysSelect.value;
        }
        const updated = await API.updateTournament(tournamentId, payload);
        tournament = updated;
        games = await API.getTournamentGames(tournamentId);
        renderTournamentHeader();
        renderGames();
        UI.showToast('Настройки турнира сохранены');
        closeEdit();
      } catch (err) {
        UI.showToast(err.message || 'Ошибка сохранения', 'error');
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });
  }

  const openBtn = document.getElementById('openOverlayThemeBtn');
  const modal = document.getElementById('overlayThemeModal');
  if (!openBtn || !modal) return;

  const closeBtn = document.getElementById('closeOverlayThemeModal');
  const cancelBtn = document.getElementById('cancelOverlayThemeBtn');
  const resetBtn = document.getElementById('resetOverlayThemeBtn');
  const saveBtn = document.getElementById('saveOverlayThemeBtn');

  const redRow = document.getElementById('redPaletteRow');
  const redInput = document.getElementById('ovRedColor');
  const sheriffRow = document.getElementById('sheriffPaletteRow');
  const sheriffInput = document.getElementById('ovSheriffColor');

  const frameCheck = document.getElementById('ovPortraitFrame');
  const opacityRow = document.getElementById('ovPortraitOpacityRow');
  const opacityInput = document.getElementById('ovPortraitOpacity');
  const opacityVal = document.getElementById('ovPortraitOpacityVal');

  const logoPreview = document.getElementById('ovLogoPreview');
  const logoFileInput = document.getElementById('ovLogoFileInput');
  const uploadLogoBtn = document.getElementById('ovUploadLogoBtn');
  const clearLogoBtn = document.getElementById('ovClearLogoBtn');
  const logoUrlInput = document.getElementById('ovLogoUrl');

  const watermarkCheck = document.getElementById('ovResultsWatermark');
  const hideVigCheck = document.getElementById('ovHideVignette');

  const DEFAULTS = {
    red_color: '#C41E3A',
    sheriff_color: '#E5A93C',
    don_variant: 'same',
    role_display: 'letters',
    font_family: 'oswald',
    icon_pack: 'classic',
    card_style: 'classic',
    portrait_frame: false,
    portrait_bg_opacity: 35,
    rounds_grid_style: 'clean',
    header_style: 'clean',
    results_backdrop: 'glass_arena',
    results_watermark: true,
    hide_vignette: false,
    logo_url: ''
  };

  let state = { ...DEFAULTS };

  function syncSwatches(row, hex) {
    const up = (hex || '').toUpperCase();
    row.querySelectorAll('.cust-swatch').forEach(btn => {
      btn.classList.toggle('active', (btn.dataset.color || '').toUpperCase() === up);
    });
  }

  function renderLogoPreview(url) {
    if (!logoPreview) return;
    const clean = (url || '').trim();
    if (!clean) {
      logoPreview.innerHTML = '<span style="font-size:11px; color:var(--tx-3);">Нет лого</span>';
      return;
    }
    const img = document.createElement('img');
    img.src = clean;
    img.alt = 'Logo';
    img.onerror = () => {
      logoPreview.innerHTML = '<span style="font-size:11px; color:#E5484D;">Ошибка URL</span>';
    };
    logoPreview.innerHTML = '';
    logoPreview.appendChild(img);
  }

  function applyStateToUI() {
    redInput.value = state.red_color;
    syncSwatches(redRow, state.red_color);

    sheriffInput.value = state.sheriff_color;
    syncSwatches(sheriffRow, state.sheriff_color);

    modal.querySelectorAll('.cust-seg[data-setting]').forEach(seg => {
      const key = seg.dataset.setting;
      seg.querySelectorAll('.cust-seg-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.val === state[key]);
      });
    });

    frameCheck.checked = Boolean(state.portrait_frame);
    opacityRow.style.display = state.portrait_frame ? 'flex' : 'none';
    opacityInput.value = state.portrait_bg_opacity;
    opacityVal.textContent = state.portrait_bg_opacity + '%';

    logoUrlInput.value = state.logo_url || '';
    renderLogoPreview(state.logo_url);

    watermarkCheck.checked = state.results_watermark !== false;
    hideVigCheck.checked = Boolean(state.hide_vignette);
  }

  function loadStateFromTournament() {
    const raw = (tournament && tournament.overlay_settings && typeof tournament.overlay_settings === 'object')
      ? tournament.overlay_settings
      : {};
    state = { ...DEFAULTS, ...raw };
    if (!/^#[0-9A-Fa-f]{6}$/.test(state.red_color || '')) state.red_color = DEFAULTS.red_color;
    if (!/^#[0-9A-Fa-f]{6}$/.test(state.sheriff_color || '')) state.sheriff_color = DEFAULTS.sheriff_color;
    applyStateToUI();
  }

  openBtn.addEventListener('click', () => {
    loadStateFromTournament();
    modal.classList.add('active');
  });

  const closeModal = () => modal.classList.remove('active');
  closeBtn?.addEventListener('click', closeModal);
  cancelBtn?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => { if (e.target === modal) closeModal(); });

  redRow.addEventListener('click', (e) => {
    const sw = e.target.closest('.cust-swatch');
    if (!sw) return;
    state.red_color = sw.dataset.color;
    redInput.value = state.red_color;
    syncSwatches(redRow, state.red_color);
  });
  redInput.addEventListener('input', () => {
    state.red_color = redInput.value;
    syncSwatches(redRow, state.red_color);
  });

  sheriffRow.addEventListener('click', (e) => {
    const sw = e.target.closest('.cust-swatch');
    if (!sw) return;
    state.sheriff_color = sw.dataset.color;
    sheriffInput.value = state.sheriff_color;
    syncSwatches(sheriffRow, state.sheriff_color);
  });
  sheriffInput.addEventListener('input', () => {
    state.sheriff_color = sheriffInput.value;
    syncSwatches(sheriffRow, state.sheriff_color);
  });

  modal.querySelectorAll('.cust-seg[data-setting]').forEach(seg => {
    seg.addEventListener('click', (e) => {
      const btn = e.target.closest('.cust-seg-btn');
      if (!btn) return;
      const key = seg.dataset.setting;
      state[key] = btn.dataset.val;
      seg.querySelectorAll('.cust-seg-btn').forEach(b => b.classList.toggle('active', b === btn));
    });
  });

  frameCheck.addEventListener('change', () => {
    state.portrait_frame = frameCheck.checked;
    opacityRow.style.display = state.portrait_frame ? 'flex' : 'none';
  });

  opacityInput.addEventListener('input', () => {
    state.portrait_bg_opacity = Number(opacityInput.value) || 35;
    opacityVal.textContent = state.portrait_bg_opacity + '%';
  });

  uploadLogoBtn?.addEventListener('click', () => logoFileInput?.click());
  logoFileInput?.addEventListener('change', async () => {
    const file = logoFileInput.files?.[0];
    if (!file) return;
    try {
      uploadLogoBtn.disabled = true;
      uploadLogoBtn.textContent = 'Загрузка...';
      const res = await API.uploadTournamentLogo(file);
      state.logo_url = res.logo_url || '';
      logoUrlInput.value = state.logo_url;
      renderLogoPreview(state.logo_url);
      UI.showToast('Логотип загружен');
    } catch (err) {
      UI.showToast(err.message || 'Ошибка загрузки логотипа', 'error');
    } finally {
      uploadLogoBtn.disabled = false;
      uploadLogoBtn.textContent = 'Загрузить с устройства';
      logoFileInput.value = '';
    }
  });

  clearLogoBtn?.addEventListener('click', () => {
    state.logo_url = '';
    logoUrlInput.value = '';
    renderLogoPreview('');
  });

  logoUrlInput?.addEventListener('input', () => {
    state.logo_url = logoUrlInput.value.trim();
    renderLogoPreview(state.logo_url);
  });

  resetBtn?.addEventListener('click', () => {
    state = { ...DEFAULTS };
    applyStateToUI();
  });

  saveBtn?.addEventListener('click', async () => {
    try {
      saveBtn.disabled = true;
      state.logo_url = logoUrlInput.value.trim();
      state.results_watermark = watermarkCheck.checked;
      state.hide_vignette = hideVigCheck.checked;

      const updated = await API.updateTournament(tournamentId, {
        overlay_theme: 'obsidian',
        overlay_settings: state
      });
      if (tournament) {
        tournament.overlay_theme = updated.overlay_theme;
        tournament.overlay_settings = updated.overlay_settings;
      }
      saveBtn.textContent = '✓ В эфире!';
      saveBtn.classList.add('btn-applied-ok');
      if (saveBtn._feedbackTimer) clearTimeout(saveBtn._feedbackTimer);
      saveBtn._feedbackTimer = setTimeout(() => {
        saveBtn.textContent = 'Применить в эфир';
        saveBtn.classList.remove('btn-applied-ok');
      }, 1700);
      UI.showToast('Применено в эфир');
    } catch (err) {
      UI.showToast('Ошибка сохранения: ' + err.message, 'error');
    } finally {
      saveBtn.disabled = false;
    }
  });
})();
