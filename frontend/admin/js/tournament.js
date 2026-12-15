
function mlSmartPlayerMatch(nickname, rawQuery) {
    const q = String(rawQuery || '').trim();
    if (!q) return 1;
    const EN = "\x60qwertyuiop[]asdfghjkl;'zxcvbnm,./~QWERTYUIOP{}ASDFGHJKL:\\x22ZXCVBNM<>?";
    const RU = "ёйцукенгшщзхъфывапролджэячсмитьбю.ЁЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮ,";
    let toRu = '', toEn = '';
    for (const ch of q) {
        const iEn = EN.indexOf(ch);
        const iRu = RU.indexOf(ch);
        toRu += iEn >= 0 ? RU[iEn] : ch;
        toEn += iRu >= 0 ? EN[iRu] : ch;
    }
    const skel = (str) => {
        const map = {'а':'a','б':'b','в':'v','г':'g','д':'d','е':'e','ё':'e','ж':'zh','з':'z','и':'i','й':'i','к':'k','л':'l','м':'m','н':'n','о':'o','п':'p','р':'r','с':'s','т':'t','у':'u','ф':'f','х':'h','ц':'ts','ч':'ch','ш':'sh','щ':'sh','ы':'i','э':'e','ю':'yu','я':'ya'};
        let s = String(str || '').toLowerCase().replace(/toxic/g,'токсик').replace(/phoenix/g,'феникс').replace(/sh/g,'ш').replace(/ch/g,'ч').replace(/ph/g,'ф').replace(/ck/g,'к').replace(/x/g,'кс').replace(/c/g,'к').replace(/w/g,'в').replace(/q/g,'к').replace(/y/g,'и');
        let o = '';
        for (const c of s) { if (map[c] !== undefined) o += map[c]; else if (/[a-z0-9]/.test(c)) o += c; }
        return o.replace(/([a-z])\1+/g, '$1');
    };
    const nLow = String(nickname || '').toLowerCase().replace(/ё/g, 'е');
    const cands = [q.toLowerCase().replace(/ё/g, 'е'), toRu.toLowerCase().replace(/ё/g, 'е'), toEn.toLowerCase()];
    for (const c of cands) {
        if (!c) continue;
        if (nLow === c) return 100;
        if (nLow.startsWith(c)) return 92;
        if (nLow.includes(c)) return 85;
    }
    const nSk = skel(nickname);
    if (nSk) {
        for (const c of [q, toRu, toEn]) {
            const cSk = skel(c);
            if (cSk.length >= 2 && nSk.startsWith(cSk)) return 78;
            if (cSk.length >= 2 && nSk.includes(cSk)) return 70;
        }
    }
    return 0;
}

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
    const cutoff = parseInt(tournament.cutoff_after_game, 10) || 0;
    const mult = Number(tournament.final_multiplier) || 1;
    const resetFlag = Boolean(tournament.reset_scores_on_cutoff);
    const cutoffBadge = cutoff > 0
      ? `<span class="tc-dot">·</span><span style="color:var(--acc); font-weight:600;">Отсев после №${cutoff}${mult > 1 ? ` · Финал ×${mult}` : ''}${resetFlag ? ' · с обнулением' : ''}</span>`
      : '';
    const sWeight = Number(tournament.stage_weight) || 1;
    const seriesMetaHtml = tournament.series_id && tournament.series_name
      ? `<button type="button" onclick="window.MafLegendSeries && window.MafLegendSeries.openStandings('${tournament.series_id}')" style="background:rgba(245,184,65,0.14);border:1px solid rgba(245,184,65,0.38);color:#FBBF24;padding:1px 8px;border-radius:5px;font-size:11.5px;font-weight:600;cursor:pointer;">${UI.escapeHtml(tournament.series_name)}${sWeight !== 1 ? ` · ×${sWeight}` : ''}</button><span class="tc-dot">·</span>`
      : '';
    tournamentMeta.innerHTML = `
        ${seriesMetaHtml}
        <span class="tc-sys">${tournament.scoring_system === 'msl' ? 'МСЛ' : 'BMF'}</span>
        <span class="tc-dot">·</span>
        <span>${tournament.total_games} игр</span>
        ${tournament.total_tables > 1 ? `<span class="tc-dot">·</span><span>Столов: ${tournament.total_tables}</span>` : ''}
        ${cutoffBadge}
        <span class="tc-dot">·</span>
        <span style="color: var(--tx-2);">${UI.formatDate(tournament.created_at)}</span>
    `;
}

// Отрисовка игроков (основной список)
function renderPlayers() {
    playersCount.textContent = players.length;

    const cutoffBar = document.getElementById('cutoffActionBar');
    const cutoffText = document.getElementById('cutoffStatusText');
    const cutoff = parseInt(tournament?.cutoff_after_game, 10) || 0;
    if (cutoffBar && cutoffText) {
        if (cutoff > 0 && players.length > 10) {
            const cutCnt = players.filter(p => p.is_eliminated_after_cutoff).length;
            const finCnt = players.length - cutCnt;
            const doneQual = parseInt(tournament?.confirmed_qual_games, 10) || 0;
            cutoffBar.style.display = 'flex';
            cutoffText.innerHTML = cutCnt > 0
                ? `<b>Финал сформирован:</b> ${finCnt} в финале · ${cutCnt} выбыло`
                : `<b>Отбор (игры 1–${cutoff}):</b> сыграно ${doneQual} из ${cutoff}`;
        } else {
            cutoffBar.style.display = 'none';
        }
    }

    if (players.length === 0) {
        UI.showEmpty(tournamentPlayers, 'Нет участников. Добавьте игроков в турнир.');
        return;
    }

    tournamentPlayers.innerHTML = players.map(player => {
        const isCut = Boolean(player.is_eliminated_after_cutoff);
        return `
        <div class="player-card" style="padding: 12px; display:flex; align-items:center; gap:10px; ${isCut ? 'opacity: 0.52; border-color: rgba(255,255,255,0.05);' : ''}">
            ${player.photo_url
                ? `<img src="${UI.escapeHtml(player.photo_url)}" alt="${UI.escapeHtml(player.nickname)}" class="player-photo" style="width: 40px; height: 40px;" onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';">
                   <div class="player-placeholder" style="width: 40px; height: 40px; font-size: 16px; display: none;"><svg class="ic" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>`
                : `<div class="player-placeholder" style="width: 40px; height: 40px; font-size: 16px;"><svg class="ic" viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></div>`
            }
            <div class="player-info" style="flex:1; min-width:0;">
                <h4 style="font-size: 14px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${UI.escapeHtml(player.nickname)}</h4>
                ${cutoff > 0 ? `<div style="font-size:11px; margin-top:2px; color:${isCut ? '#FF6B6B' : 'var(--tx-2)'};">${isCut ? 'Выбыл после отбора' : 'В финале'}</div>` : (player.custom_photo_url ? `<div style="font-size:10.5px; margin-top:2px; color:#4ADE80;">Образ турнира</div>` : '')}
            </div>
            <button type="button" class="btn btn-secondary btn-sm tourn-photo-btn" data-player-id="${player.id}" data-nick="${UI.escapeHtml(player.nickname)}" data-custom-url="${UI.escapeHtml(player.custom_photo_url || '')}" title="Выбрать или откадрировать портрет игрока на этот турнир" style="padding:4px 9px; font-size:11.5px; flex-shrink:0;">
              <svg class="ic" viewBox="0 0 24 24" style="width:13px;height:13px;"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg><span>Фото${Number(player.photos_count) > 1 ? ` · ${player.photos_count}` : ''}</span>
            </button>
            ${cutoff > 0 && players.length > 10 ? `
              <button type="button" class="btn btn-secondary btn-sm toggle-cutoff-btn" data-player-id="${player.id}" data-cut="${isCut ? '1' : '0'}" style="padding:4px 9px; font-size:11.5px; flex-shrink:0;">
                ${isCut ? 'Вернуть' : 'Отсеять'}
              </button>
            ` : ''}
        </div>`;
    }).join('');

    tournamentPlayers.querySelectorAll('.tourn-photo-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            if (window.MafLegendPlayerPhotos) {
                window.MafLegendPlayerPhotos.open({
                    playerId: btn.dataset.playerId,
                    nickname: btn.dataset.nick,
                    tournamentId,
                    customPhotoUrl: btn.dataset.customUrl || '',
                    onUpdated: async () => {
                        players = await API.getTournamentPlayers(tournamentId);
                        renderPlayers();
                    }
                });
            }
        });
    });

    tournamentPlayers.querySelectorAll('.toggle-cutoff-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
            const pid = btn.dataset.playerId;
            const currentlyCut = btn.dataset.cut === '1';
            try {
                btn.disabled = true;
                await API.setPlayerCutoffStatus(tournamentId, pid, !currentlyCut);
                tournament = await API.getTournament(tournamentId);
                players = await API.getTournamentPlayers(tournamentId);
                renderPlayers();
                UI.showToast(!currentlyCut ? 'Игрок помечен выбывшим после отбора' : 'Игрок возвращён в финал');
            } catch (err) {
                UI.showToast(err.message || 'Ошибка обновления статуса', 'error');
            } finally {
                btn.disabled = false;
            }
        });
    });
}

// Текущий выбранный фильтр стола в админке турнира (1..N или 0 = все столы)
let selectedAdminTable = 1;

function renderTableTabs() {
    const bar = document.getElementById('tablesTabsBar');
    const list = document.getElementById('tablesTabsList');
    const copyBtn = document.getElementById('copyTableOverlayUrlBtn');
    const copyTxt = document.getElementById('copyTableOverlayUrlText');
    if (!bar || !list) return;

    const totalTables = Math.max(1, parseInt(tournament?.total_tables, 10) || 1);
    if (totalTables <= 1) {
        bar.style.display = 'none';
        selectedAdminTable = 1;
        return;
    }

    if (selectedAdminTable > totalTables) selectedAdminTable = 1;
    bar.style.display = 'flex';

    let tabsHtml = '';
    for (let t = 1; t <= totalTables; t++) {
        const active = selectedAdminTable === t;
        tabsHtml += `<button type="button" class="btn ${active ? 'btn-primary' : 'btn-secondary'} btn-sm table-tab-btn" data-table="${t}">Стол ${t}</button>`;
    }
    tabsHtml += `<button type="button" class="btn ${selectedAdminTable === 0 ? 'btn-primary' : 'btn-secondary'} btn-sm table-tab-btn" data-table="0">Все столы (${games.length})</button>`;
    list.innerHTML = tabsHtml;

    if (copyBtn && copyTxt) {
        if (selectedAdminTable > 0) {
            copyBtn.style.display = 'inline-flex';
            copyTxt.textContent = `Ссылка OBS · Стол ${selectedAdminTable}`;
            copyBtn.onclick = async () => {
                const base = window.OVERLAY_CONFIG?.BASE_URL || window.location.origin;
                const url = `${base}/overlay/index.html?tournament=${tournamentId}&table=${selectedAdminTable}&game=1`;
                const ok = await UI.copyToClipboard(url, copyBtn);
                if (ok) UI.showToast(`Скопирована ссылка OBS для Стола №${selectedAdminTable}`);
                else window.prompt('Скопируйте ссылку:', url);
            };
        } else {
            copyBtn.style.display = 'none';
        }
    }

    list.querySelectorAll('.table-tab-btn').forEach(b => {
        b.addEventListener('click', () => {
            selectedAdminTable = parseInt(b.dataset.table, 10) || 0;
            renderGames();
        });
    });
}

// Отрисовка списка игр (с поддержкой многостоловых турниров 1..30 столов)
function renderGames() {
    renderTableTabs();

    if (games.length === 0) {
        UI.showEmpty(gamesList, 'В этом турнире нет игр');
        return;
    }

    const totalTables = Math.max(1, parseInt(tournament?.total_tables, 10) || 1);
    const filteredGames = (totalTables > 1 && selectedAdminTable > 0)
        ? games.filter(g => (parseInt(g.table_number, 10) || 1) === selectedAdminTable)
        : games.slice().sort((a, b) => (a.game_number - b.game_number) || ((a.table_number || 1) - (b.table_number || 1)));

    const statusLabels = {
        not_started: 'Не начата',
        in_progress: 'Идёт игра',
        finished: 'Завершена'
    };

    gamesList.innerHTML = filteredGames.map(game => {
        const tNum = parseInt(game.table_number, 10) || 1;
        const hasSeating = Number(game.seating_count) === 10;
        const dotCls = game.status === 'finished' ? 'done' : (game.status === 'in_progress' || hasSeating ? 'live' : '');
        const tablePrefix = totalTables > 1 ? `<span style="color:var(--acc);">СТОЛ ${tNum}</span> · ` : '';
        return `
            <div class="tournament-card open-game" data-game-number="${game.game_number}" data-table-number="${tNum}">
                <div class="tc-main">
                    <div class="tc-title-row">
                        <span class="status-dot ${dotCls}"></span>
                        <h3 style="font-size: 15px;">${tablePrefix}ИГРА ${game.game_number} <span style="color: var(--tx-2); font-weight: 400;">ИЗ ${tournament.total_games}</span></h3>
                    </div>
                    <div class="tc-meta">
                        <span style="display:inline-flex;align-items:center;gap:4px;"><svg class="ic" viewBox="0 0 24 24" style="width:12.5px;height:12.5px;color:var(--tx-2);"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>${hasSeating ? '10/10 за столом' : 'Рассадка не задана'}</span>
                        <span class="tc-dot">·</span>
                        <span>${statusLabels[game.status] || game.status}</span>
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
            const tableNum = parseInt(btn.dataset.tableNumber, 10) || 1;
            const tableParam = totalTables > 1 ? `&table=${tableNum}` : '';
            window.location.href = `game.html?tournament=${tournamentId}${tableParam}&game=${gameNum}`;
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
        availablePlayers = availablePlayers
            .map(p => ({ p, sc: Math.max(mlSmartPlayerMatch(p.nickname, query), (p.id && p.id.toLowerCase().includes(q)) ? 50 : 0) }))
            .filter(x => x.sc > 0)
            .sort((a, b) => b.sc - a.sc)
            .map(x => x.p);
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
        UI.showToast(error.message || 'Ошибка добавления игрока', 'error');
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
  const cutoffInput = document.getElementById('editCutoffAfterGame');
  const multInput = document.getElementById('editFinalMultiplier');
  const resetScoresInput = document.getElementById('editResetScoresOnCutoff');
  const autoCutoffBtn = document.getElementById('applyAutoCutoffBtn');

  autoCutoffBtn?.addEventListener('click', async () => {
    if (!UI.confirm('Определить Топ-10 по итогам отборочных игр и отсеять остальных участников?')) return;
    try {
      autoCutoffBtn.disabled = true;
      const res = await API.applyAutoCutoff(tournamentId, 10);
      tournament = await API.getTournament(tournamentId);
      players = await API.getTournamentPlayers(tournamentId);
      renderPlayers();
      UI.showToast(`Готово! Финалистов: ${res.finalists_count}, отсеяно: ${res.eliminated_count}`);
    } catch (err) {
      UI.showToast(err.message || 'Ошибка авто-отсева', 'error');
    } finally {
      autoCutoffBtn.disabled = false;
    }
  });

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
      if (cutoffInput) cutoffInput.value = parseInt(tournament.cutoff_after_game, 10) || 0;
      if (multInput) multInput.value = Number(tournament.final_multiplier) || 1;
      if (resetScoresInput) resetScoresInput.checked = Boolean(tournament.reset_scores_on_cutoff);
      const editSeriesSel = document.getElementById('editSeriesSelect');
      const editWeightInp = document.getElementById('editStageWeight');
      if (editWeightInp) editWeightInp.value = Number(tournament.stage_weight) || 1;
      if (editSeriesSel && typeof API.getSeriesList === 'function') {
        try {
          const sList = await API.getSeriesList();
          editSeriesSel.innerHTML = '<option value="">— Вне серии —</option>' +
            (Array.isArray(sList) ? sList : []).map(s => `<option value="${UI.escapeHtml(s.id)}">${UI.escapeHtml(s.name)}</option>`).join('');
          editSeriesSel.value = tournament.series_id || '';
        } catch (_) {}
      }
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
          total_tables: parseInt(tablesInput.value, 10),
          cutoff_after_game: parseInt(cutoffInput?.value, 10) || 0,
          final_multiplier: Number(String(multInput?.value || '1').replace(',', '.')) || 1,
          reset_scores_on_cutoff: Boolean(resetScoresInput?.checked),
          series_id: document.getElementById('editSeriesSelect')?.value || null,
          stage_weight: Number(String(document.getElementById('editStageWeight')?.value || '1').replace(',', '.')) || 1
        };
        if (!sysSelect.disabled) {
          payload.scoring_system = sysSelect.value;
        }
        const updated = await API.updateTournament(tournamentId, payload);
        tournament = updated;
        games = await API.getTournamentGames(tournamentId);
        players = await API.getTournamentPlayers(tournamentId);
        renderTournamentHeader();
        renderPlayers();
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
  const holidayCheck = document.getElementById('ovHolidayMode');

  const DEFAULTS = {
    broadcast_lang: 'ru',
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
    holiday_mode: false,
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
    if (holidayCheck) holidayCheck.checked = Boolean(state.holiday_mode);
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

  // Кнопка выбора из ранее загруженных логотипов турниров
  if (logoUrlInput && logoUrlInput.parentElement && !document.getElementById('ovPickSavedLogoBtn')) {
    const pickBtn = document.createElement('button');
    pickBtn.type = 'button';
    pickBtn.className = 'btn btn-secondary';
    pickBtn.id = 'ovPickSavedLogoBtn';
    pickBtn.style.cssText = 'height:30px; padding:0 10px; font-size:12px;';
    pickBtn.textContent = 'Из загруженных';
    logoUrlInput.parentElement.insertBefore(pickBtn, clearLogoBtn || logoUrlInput);

    let galBox = null;
    pickBtn.addEventListener('click', async () => {
      if (galBox && galBox.style.display !== 'none') { galBox.style.display = 'none'; return; }
      if (!galBox) {
        galBox = document.createElement('div');
        galBox.id = 'mlLogoLibraryWrap';
        galBox.style.cssText = 'margin-top:8px; padding:8px; background:#0D0F16; border:1px solid #262B3B; border-radius:8px; display:grid; grid-template-columns:repeat(auto-fill, minmax(76px, 1fr)); gap:8px; width:100%; max-height:170px; overflow-y:auto;';
        logoUrlInput.closest('.cust-row')?.insertAdjacentElement('afterend', galBox);
      }
      galBox.style.display = 'grid';
      galBox.innerHTML = '<span style="font-size:11px;color:#94A3B8;grid-column:1/-1;">Загрузка сохранённых логотипов...</span>';
      try {
        const data = await API.request('/upload/logos');
        const list = Array.isArray(data?.logos) ? data.logos : [];
        if (!list.length) {
          galBox.innerHTML = '<span style="font-size:11px;color:#94A3B8;grid-column:1/-1;">Пока нет сохранённых логотипов</span>';
          return;
        }
        galBox.innerHTML = list.map(item =>
          '<button type="button" data-lurl="' + UI.escapeHtml(item.logo_url) + '" title="' + UI.escapeHtml(item.label || '') + '" style="background:#151823;border:1px solid #2A3042;border-radius:6px;padding:6px;height:56px;cursor:pointer;display:flex;align-items:center;justify-content:center;">' +
            '<img src="' + UI.escapeHtml(item.logo_url) + '" style="max-width:100%;max-height:42px;object-fit:contain;">' +
          '</button>'
        ).join('');
        galBox.querySelectorAll('[data-lurl]').forEach(b => {
          b.onclick = () => {
            state.logo_url = b.dataset.lurl;
            logoUrlInput.value = state.logo_url;
            renderLogoPreview(state.logo_url);
            galBox.style.display = 'none';
            UI.showToast('Выбран сохранённый логотип');
          };
        });
      } catch (e) {
        galBox.innerHTML = '<span style="font-size:11px;color:#F87171;grid-column:1/-1;">Ошибка: ' + UI.escapeHtml(e.message) + '</span>';
      }
    });
  }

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
      if (holidayCheck) state.holiday_mode = holidayCheck.checked;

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


// ===== МОДУЛЬ СПРАВЕДЛИВОЙ 3D-РАССАДКИ (ТУРЫ × СТОЛЫ × СЛОТЫ) И ПЕЧАТИ ПРОТОКОЛОВ A4 =====
(function initSeatingGeneratorModal() {
  document.addEventListener('DOMContentLoaded', () => {
    const openBtn = document.getElementById('openSeatingGeneratorBtn');
    const modal = document.getElementById('seatingGeneratorModal');
    const closeBtn = document.getElementById('closeSeatingGeneratorModal');
    const stageSelect = document.getElementById('seatingGenStageSelect');
    const overwriteCb = document.getElementById('seatingGenOverwrite');
    const runBtn = document.getElementById('runSeatingGeneratorBtn');
    const printBtn = document.getElementById('printSeatingSheetBtn');
    const tabFairBtn = document.getElementById('seatingTabFairnessBtn');
    const tabSchedBtn = document.getElementById('seatingTabScheduleBtn');
    const fairBox = document.getElementById('seatingFairnessContainer');
    const schedBox = document.getElementById('seatingScheduleContainer');

    if (!openBtn || !modal) return;

    let latestReportData = null;

    function switchTab(tab) {
      const isFair = tab === 'fairness';
      fairBox.style.display = isFair ? 'block' : 'none';
      schedBox.style.display = isFair ? 'none' : 'block';
      tabFairBtn.style.borderColor = isFair ? 'var(--acc)' : '';
      tabFairBtn.style.color = isFair ? 'var(--tx-0)' : '';
      tabSchedBtn.style.borderColor = !isFair ? 'var(--acc)' : '';
      tabSchedBtn.style.color = !isFair ? 'var(--tx-0)' : '';
    }

    tabFairBtn?.addEventListener('click', () => switchTab('fairness'));
    tabSchedBtn?.addEventListener('click', () => switchTab('schedule'));
    closeBtn?.addEventListener('click', () => modal.classList.remove('active'));

    function populateStageOptions(statsData) {
      const total = parseInt(tournament?.total_games, 10) || 0;
      const tTables = Math.max(1, parseInt(tournament?.total_tables, 10) || 1);
      const cutoff = parseInt(tournament?.cutoff_after_game, 10) || 0;
      const cutCnt = statsData?.cut_players_count ?? players.filter(pl => pl.is_eliminated_after_cutoff).length;
      const tablesNote = tTables > 1 ? ` · ${tTables} столов` : '';

      if (cutoff > 0 && cutoff < total) {
        const finLabel = cutCnt > 0
          ? `Финал: туры ${cutoff + 1}–${total} (Топ-${players.length - cutCnt} финалистов)`
          : `Финал: туры ${cutoff + 1}–${total} (доступно после проведения отсева)`;
        stageSelect.innerHTML = `
          <option value="qual" ${cutCnt === 0 ? 'selected' : ''}>Отборочный этап: туры 1–${cutoff} (${players.length} уч.${tablesNote})</option>
          <option value="finals" ${cutCnt > 0 ? 'selected' : ''}>${finLabel}</option>
        `;
      } else {
        stageSelect.innerHTML = `
          <option value="all" selected>Весь турнир: туры 1–${total} (${players.length} уч.${tablesNote})</option>
        `;
      }
    }

    function renderSeatingReport(data) {
      latestReportData = data;
      const pStats = data.player_stats || [];
      const sched = data.schedule || [];
      const tTables = Math.max(1, parseInt(data.total_tables || tournament?.total_tables, 10) || 1);

      if (printBtn) {
        printBtn.style.display = sched.length > 0 ? 'inline-flex' : 'none';
      }

      if (!data.seated_games_count) {
        fairBox.innerHTML = '<div class="empty-state" style="padding:24px;"><p>Рассадка ещё не создана. Выберите этап выше и нажмите «Сгенерировать рассадку».</p></div>';
        schedBox.innerHTML = fairBox.innerHTML;
        return;
      }

      const rowsHtml = pStats.map(st => {
        const slotCells = st.slots.map(cnt => {
          const bg = cnt === 0 ? 'transparent' : (cnt >= 3 ? 'rgba(245,166,35,0.22)' : 'rgba(255,255,255,0.05)');
          const col = cnt === 0 ? 'var(--tx-3)' : 'var(--tx-0)';
          return `<td style="text-align:center; padding:6px 4px; background:${bg}; color:${col}; font-variant-numeric:tabular-nums; border-radius:4px;">${cnt || '·'}</td>`;
        }).join('');

        const tablesCellHtml = tTables > 1
          ? `<td style="text-align:center; padding:6px 6px; font-size:12px; color:#A5F3FC; white-space:nowrap; font-variant-numeric:tabular-nums;">${(st.tables || []).join(' / ')}</td>`
          : '';

        const avgColor = (st.avg_seat >= 4.8 && st.avg_seat <= 6.2) ? '#30A46C' : '#F5A623';
        return `
          <tr style="border-bottom: 1px solid rgba(255,255,255,0.06); ${st.is_eliminated_after_cutoff ? 'opacity:0.58;' : ''}">
            <td style="padding:7px 8px; font-weight:600; white-space:nowrap;">
              ${UI.escapeHtml(st.nickname)}
              ${st.is_eliminated_after_cutoff ? '<span style="font-size:10px; color:#FF6B6B; margin-left:4px;">ОТБОР</span>' : ''}
            </td>
            <td style="text-align:center; padding:7px 6px; font-weight:600;">${st.games_count}</td>
            ${tablesCellHtml}
            ${slotCells}
            <td style="text-align:center; padding:7px 6px; font-size:12px; color:var(--tx-1); white-space:nowrap;">${st.early_1_3}/${st.mid_4_7}/${st.late_8_10}</td>
            <td style="text-align:center; padding:7px 8px; font-weight:700; color:${avgColor};">${st.games_count ? st.avg_seat.toFixed(2) : '—'}</td>
            <td style="text-align:center; padding:7px 6px; font-size:12px; color:var(--tx-1); white-space:nowrap;">
              ${st.max_neighbor_times ? `${st.max_neighbor_times}× (${UI.escapeHtml(st.max_neighbor_nick)})` : '—'}
            </td>
          </tr>
        `;
      }).join('');

      fairBox.innerHTML = `
        <div style="font-size:12px; color:var(--tx-2); margin-bottom:8px;">
          Рассажено столов-игр: <b style="color:var(--tx-0);">${data.seated_games_count}</b>${tTables > 1 ? ` (столов: <b style="color:#A5F3FC;">${tTables}</b>)` : ''} · Эталон ср. слота: <b style="color:#30A46C;">5.50</b> · Зоны: 1–3 / 4–7 / 8–10
        </div>
        <table style="width:100%; border-collapse:collapse; font-size:13px;">
          <thead>
            <tr style="border-bottom:1px solid var(--line-strong); color:var(--tx-2); font-size:11px; text-transform:uppercase;">
              <th style="text-align:left; padding:6px 8px;">Игрок</th>
              <th style="padding:6px;">Игр</th>
              ${tTables > 1 ? `<th style="padding:6px;" title="Распределение игр участника по столам 1..${tTables}">По столам (1–${tTables})</th>` : ''}
              <th>№1</th><th>№2</th><th>№3</th><th>№4</th><th>№5</th><th>№6</th><th>№7</th><th>№8</th><th>№9</th><th>№10</th>
              <th style="padding:6px;">Зоны</th>
              <th style="padding:6px;">Ср. слот</th>
              <th style="padding:6px;">Макс. сосед</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      `;

      const cutoff = parseInt(tournament?.cutoff_after_game, 10) || 0;
      const schedRows = sched.map(g => {
        const byPos = new Map(g.seats.map(s => [s.position, s.nickname]));
        const cells = Array.from({ length: 10 }, (_, idx) => {
          const nick = byPos.get(idx + 1) || '—';
          return `<td style="padding:6px 6px; font-size:12.5px; white-space:nowrap;">${UI.escapeHtml(nick)}</td>`;
        }).join('');
        const activeRest = g.resting.filter(r => !(cutoff > 0 && g.game_number > cutoff && r.is_cut));
        const restText = activeRest.length > 0 ? activeRest.map(r => UI.escapeHtml(r.nickname)).join(', ') : '—';
        const isFinalGame = cutoff > 0 && g.game_number > cutoff;
        const label = tTables > 1 ? `Тур ${g.game_number} · Стол ${g.table_number}` : `Игра ${g.game_number}`;
        return `
          <tr style="border-bottom: 1px solid rgba(255,255,255,0.06);">
            <td style="padding:6px 8px; font-weight:700; color:${isFinalGame ? '#FCD34D' : 'var(--acc)'}; white-space:nowrap;">
              ${label}${isFinalGame ? ' ★' : ''}
            </td>
            ${cells}
            <td style="padding:6px 8px; font-size:12px; color:var(--tx-2); white-space:nowrap;">${restText}</td>
          </tr>
        `;
      }).join('');

      schedBox.innerHTML = `
        <table style="width:100%; border-collapse:collapse; font-size:12.5px;">
          <thead>
            <tr style="border-bottom:1px solid var(--line-strong); color:var(--tx-2); font-size:11px; text-transform:uppercase;">
              <th style="text-align:left; padding:6px 8px;">${tTables > 1 ? 'Тур / Стол' : 'Игра'}</th>
              <th>1</th><th>2</th><th>3</th><th>4</th><th>5</th><th>6</th><th>7</th><th>8</th><th>9</th><th>10</th>
              <th style="text-align:left; padding:6px 8px;">Отдыхают в туре</th>
            </tr>
          </thead>
          <tbody>${schedRows}</tbody>
        </table>
      `;
    }

    // Улучшенный печатный документ A4 / PDF (по столам для каждого судьи / по турам на стену в зал / персональные карточки игроков!)
    function openPrintableSeatingDocument() {
      if (!latestReportData || !latestReportData.schedule || latestReportData.schedule.length === 0) {
        UI.showToast('Сначала создайте рассадку для печати', 'error');
        return;
      }

      const sched = latestReportData.schedule;
      const pStats = latestReportData.player_stats || [];
      const tTables = Math.max(1, parseInt(latestReportData.total_tables || tournament?.total_tables, 10) || 1);
      const tName = UI.escapeHtml(tournament?.name || 'Турнир');
      const sysName = tournament?.scoring_system === 'msl' ? 'МСЛ' : 'BMF';
      const cutoff = parseInt(tournament?.cutoff_after_game, 10) || 0;
      const totalG = parseInt(tournament?.total_games, 10) || 1;
      const dateStr = UI.formatDate(tournament?.created_at || new Date().toISOString());

      function buildCardHtml(g) {
        const byPos = new Map(g.seats.map(s => [s.position, s.nickname]));
        const isFin = cutoff > 0 && g.game_number > cutoff;
        const activeRest = g.resting.filter(r => !(isFin && r.is_cut));
        const restHtml = (activeRest.length > 0 && activeRest.length <= 15)
          ? `<div class="game-rest"><span>Отдыхают:</span> ${activeRest.map(r => UI.escapeHtml(r.nickname)).join(', ')}</div>`
          : '';
        const rows = Array.from({ length: 10 }, (_, idx) => {
          const pos = idx + 1;
          const nick = UI.escapeHtml(byPos.get(pos) || '');
          return `<tr><td class="slot-num">${pos}</td><td class="slot-nick">${nick}</td></tr>`;
        }).join('');

        return `
          <div class="game-card" data-stage="${isFin ? 'finals' : 'qual'}" data-table="${g.table_number}" data-round="${g.game_number}">
            <div class="game-card-head">
              <span class="game-title">ИГРА №${g.game_number}${isFin ? ' · ФИНАЛ' : ''}</span>
              <span class="game-stage">СТОЛ ${g.table_number}</span>
            </div>
            <table class="slots-table">
              <thead><tr><th style="width:32px;">№</th><th>Игрок</th></tr></thead>
              <tbody>${rows}</tbody>
            </table>
            ${restHtml}
          </div>
        `;
      }

      // 1) Секции ПО СТОЛАМ (отдельный комплект листов каждому ведущему Стола 1 .. Стола T!)
      let byTableSectionsHtml = '';
      for (let t = 1; t <= tTables; t++) {
        const tableGames = sched.filter(g => g.table_number === t).sort((a, b) => a.game_number - b.game_number);
        if (tableGames.length === 0) continue;
        byTableSectionsHtml += `
          <div class="table-print-section" data-table-sec="${t}">
            ${tTables > 1 ? `<div class="sec-banner">СТОЛ №${t} — ПРОТОКОЛ ВЕДУЩЕГО (${tableGames.length} ИГР)</div>` : ''}
            <div class="cards-grid">${tableGames.map(buildCardHtml).join('')}</div>
          </div>
        `;
      }

      // 2) Секции ПО ТУРАМ (на стену в игровой зал: Тур 1 -> Столы 1..6, Тур 2 -> Столы 1..6)
      const roundNums = Array.from(new Set(sched.map(g => g.game_number))).sort((a, b) => a - b);
      const byRoundSectionsHtml = roundNums.map(rNum => {
        const rGames = sched.filter(g => g.game_number === rNum).sort((a, b) => a.table_number - b.table_number);
        const isFin = cutoff > 0 && rNum > cutoff;
        return `
          <div class="round-print-section" data-stage="${isFin ? 'finals' : 'qual'}">
            <div class="sec-banner">ТУР (ИГРА) №${rNum}${isFin ? ' · ФИНАЛ' : ''} — ВСЕ СТОЛЫ (1–${rGames.length})</div>
            <div class="cards-grid">${rGames.map(buildCardHtml).join('')}</div>
          </div>
        `;
      }).join('');

      // 3) Сводная шахматка
      const matrixRowsHtml = sched.map(g => {
        const byPos = new Map(g.seats.map(s => [s.position, s.nickname]));
        const isFin = cutoff > 0 && g.game_number > cutoff;
        const activeRest = g.resting.filter(r => !(isFin && r.is_cut));
        const restStr = (activeRest.length > 0 && activeRest.length <= 12) ? activeRest.map(r => UI.escapeHtml(r.nickname)).join(', ') : '—';
        const cols = Array.from({ length: 10 }, (_, i) => `<td>${UI.escapeHtml(byPos.get(i + 1) || '—')}</td>`).join('');
        const gTitle = tTables > 1 ? `Тур ${g.game_number} · Ст.${g.table_number}` : `Игра ${g.game_number}`;
        return `<tr data-stage="${isFin ? 'finals' : 'qual'}" data-table="${g.table_number}"><td class="m-gnum">${gTitle}</td>${cols}${tTables === 1 ? `<td class="m-rest">${restStr}</td>` : ''}</tr>`;
      }).join('');

      // 4) Персональные маршрутные листы участников (идеально для турниров на 20-60+ человек!)
      const playerSlipsHtml = pStats.map(st => {
        const steps = (st.route || []).sort((a, b) => a.game_number - b.game_number).map(r =>
          `<div class="p-step"><span>Игра ${r.game_number}</span><b>${tTables > 1 ? 'Стол ' + r.table_number + ' · ' : ''}Слот ${r.position}</b></div>`
        ).join('');
        return `
          <div class="player-slip">
            <div class="player-slip-head">
              <b>${UI.escapeHtml(st.nickname)}</b>
              <span>Игр: ${st.games_count} · Ср. слот: ${st.games_count ? st.avg_seat.toFixed(1) : '—'}</span>
            </div>
            <div class="player-slip-grid">${steps}</div>
          </div>
        `;
      }).join('');

      const tableOptionsHtml = Array.from({ length: tTables }, (_, i) => `<option value="${i + 1}">Только Стол №${i + 1}</option>`).join('');

      const printDoc = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="UTF-8">
<title>${tName} — Рассадка</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, Arial, sans-serif;
    color: #111827; background: #E5E7EB; padding: 18px;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .toolbar {
    max-width: 1080px; margin: 0 auto 14px; padding: 12px 16px;
    background: #18181B; color: #FAFAFA; border-radius: 12px;
    display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px;
    box-shadow: 0 10px 25px rgba(0,0,0,0.18);
  }
  .toolbar-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; font-size: 12.5px; }
  .toolbar select, .toolbar button {
    height: 34px; padding: 0 11px; border-radius: 8px;
    border: 1px solid #3F3F46; background: #27272A; color: #FAFAFA; font-size: 12.5px; cursor: pointer;
  }
  .toolbar button.print-cta {
    background: #F5A623; border-color: #F5A623; color: #111827; font-weight: 700; padding: 0 18px;
  }
  .toolbar-tip { width: 100%; font-size: 11.5px; color: #A1A1AA; margin-top: 2px; }
  .sheet {
    max-width: 1080px; margin: 0 auto; background: #FFFFFF; padding: 22px 26px;
    border-radius: 10px; box-shadow: 0 4px 20px rgba(0,0,0,0.08);
  }
  .doc-header {
    display: flex; justify-content: space-between; align-items: flex-end;
    border-bottom: 2px solid #111827; padding-bottom: 9px; margin-bottom: 14px;
  }
  .doc-header h1 { font-size: 20px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.01em; }
  .doc-sub { font-size: 12px; color: #4B5563; margin-top: 2px; font-weight: 500; }
  .doc-meta { text-align: right; font-size: 12px; color: #374151; line-height: 1.35; }

  .sec-banner {
    background: #F3F4F6; border-left: 4px solid #111827;
    padding: 6px 12px; font-size: 13px; font-weight: 800; letter-spacing: 0.04em;
    margin: 10px 0 10px; text-transform: uppercase;
  }
  .table-print-section + .table-print-section { margin-top: 22px; page-break-before: always; break-before: page; }
  .round-print-section + .round-print-section { margin-top: 18px; page-break-inside: avoid; }

  .cards-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 11px; }
  body.cols-2 .cards-grid { grid-template-columns: repeat(2, 1fr); gap: 14px; }

  .game-card {
    border: 1.5px solid #1F2937; border-radius: 6px; overflow: hidden;
    break-inside: avoid; page-break-inside: avoid; background: #FFF;
  }
  .game-card-head {
    background: #111827; color: #FFFFFF; padding: 5px 9px;
    display: flex; justify-content: space-between; align-items: center;
  }
  .game-title { font-size: 12.5px; font-weight: 800; letter-spacing: 0.03em; }
  .game-stage { font-size: 10.5px; font-weight: 700; letter-spacing: 0.06em; background: rgba(255,255,255,0.16); padding: 1px 6px; border-radius: 4px; }
  .slots-table { width: 100%; border-collapse: collapse; font-size: 12px; table-layout: fixed; }
  body.cols-2 .slots-table { font-size: 13px; }
  .slots-table th {
    background: #F3F4F6; color: #374151; font-size: 9.5px; text-transform: uppercase;
    padding: 3px 5px; border-bottom: 1px solid #D1D5DB; text-align: left;
  }
  .slots-table th:first-child { text-align: center; }
  .slots-table td { padding: 3.5px 5px; border-bottom: 1px solid #E5E7EB; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .slots-table tr:last-child td { border-bottom: none; }
  .slots-table tr:nth-child(even) td { background: #FAFAFA; }
  .slot-num { text-align: center; font-weight: 800; border-right: 1px solid #E5E7EB; }
  .slot-nick { font-weight: 600; color: #111827; }
  .slot-role, .slot-fouls { border-left: 1px solid #E5E7EB; }
  .game-rest { padding: 4px 8px; background: #F3F4F6; border-top: 1px solid #D1D5DB; font-size: 10.5px; color: #374151; }
  .game-rest span { font-weight: 700; color: #111827; }

  .view-by-round, .view-matrix, .view-slips { display: none; }
  body.mode-rounds .view-by-table { display: none; }
  body.mode-rounds .view-by-round { display: block; }
  body.mode-matrix .view-by-table { display: none; }
  body.mode-matrix .view-matrix { display: block; }
  body.mode-slips .view-by-table { display: none; }
  body.mode-slips .view-slips { display: grid; grid-template-columns: repeat(2, 1fr); gap: 12px; }

  .matrix-table { width: 100%; border-collapse: collapse; font-size: 11px; }
  .matrix-table th { background: #111827; color: #FFF; padding: 5px; font-size: 10px; text-transform: uppercase; border: 1px solid #111827; }
  .matrix-table td { padding: 4px 5px; border: 1px solid #D1D5DB; white-space: nowrap; }
  .matrix-table tr:nth-child(even) td { background: #F9FAFB; }
  .m-gnum { font-weight: 800; background: #F3F4F6 !important; }

  .player-slip { border: 1.5px solid #1F2937; border-radius: 7px; overflow: hidden; break-inside: avoid; page-break-inside: avoid; }
  .player-slip-head { background: #111827; color: #FFF; padding: 6px 10px; display: flex; justify-content: space-between; font-size: 13px; }
  .player-slip-head span { font-size: 11px; opacity: 0.85; font-weight: 400; }
  .player-slip-grid { display: grid; grid-template-columns: repeat(2, 1fr); padding: 6px 8px; gap: 3px 12px; font-size: 11.5px; }
  .p-step { display: flex; justify-content: space-between; border-bottom: 1px dashed #E5E7EB; padding: 2px 0; }

  @media print {
    @page { size: A4; margin: 9mm; }
    body { background: #FFFFFF; padding: 0; }
    .toolbar { display: none !important; }
    .sheet { box-shadow: none; padding: 0; max-width: 100%; }
  }
</style>
</head>
<body class="cols-3">
  <div class="toolbar">
    <div class="toolbar-controls">
      <label>Формат:
        <select id="viewModeSel">
          <option value="tables3">По столам — ведущим (3 в ряд, каждый стол с нового листа)</option>
          <option value="tables2">По столам — крупно (2 в ряд для судейского планшета)</option>
          ${tTables > 1 ? '<option value="rounds">По турам — на стену в зал (все столы каждого тура вместе)</option>' : ''}
          <option value="slips">Маршрутные карточки игроков (кто за каким столом и слотом)</option>
          <option value="matrix">Сводная шахматка (одной таблицей)</option>
        </select>
      </label>
      ${tTables > 1 ? `
      <label>Стол:
        <select id="tableFilterSel">
          <option value="all">Все столы (1–${tTables})</option>
          ${tableOptionsHtml}
        </select>
      </label>` : ''}
      ${cutoff > 0 ? `
      <label>Этап:
        <select id="stageFilterSel">
          <option value="all">Все игры</option>
          <option value="qual">Отбор (1–${cutoff})</option>
          <option value="finals">Финал (${cutoff + 1}–${totalG})</option>
        </select>
      </label>` : ''}
    </div>
    <button class="print-cta" onclick="window.print()">Печать / Сохранить PDF</button>
    <div class="toolbar-tip">Совет: в окне печати браузера снимите галочку «Верхние и нижние колонтитулы», чтобы убрать техническую ссылку http://... с краёв листа.</div>
  </div>

  <div class="sheet">
    <div class="doc-header">
      <div>
        <h1>${tName}</h1>
        <div class="doc-sub">Система: ${sysName} · Игр (туров): ${totalG}${tTables > 1 ? ` · Столов: ${tTables}` : ''}${cutoff > 0 ? ` · Отсев после №${cutoff}` : ''}</div>
      </div>
      <div class="doc-meta">
        <div>Участников: <b>${pStats.length}</b></div>
        <div>Дата: ${dateStr}</div>
      </div>
    </div>

    <div class="view-by-table">${byTableSectionsHtml}</div>
    <div class="view-by-round">${byRoundSectionsHtml}</div>
    <div class="view-slips">${playerSlipsHtml}</div>
    <div class="view-matrix">
      <table class="matrix-table">
        <thead>
          <tr>
            <th style="text-align:left;">${tTables > 1 ? 'Тур / Стол' : 'Игра'}</th>
            <th>1</th><th>2</th><th>3</th><th>4</th><th>5</th><th>6</th><th>7</th><th>8</th><th>9</th><th>10</th>
            ${tTables === 1 ? '<th style="text-align:left;">Отдыхают</th>' : ''}
          </tr>
        </thead>
        <tbody>${matrixRowsHtml}</tbody>
      </table>
    </div>
  </div>

  <script>
    const viewSel = document.getElementById('viewModeSel');
    const tableSel = document.getElementById('tableFilterSel');
    const stageSel = document.getElementById('stageFilterSel');

    viewSel.addEventListener('change', () => {
      document.body.className = '';
      const v = viewSel.value;
      if (v === 'tables3') document.body.classList.add('cols-3');
      else if (v === 'tables2') document.body.classList.add('cols-2');
      else if (v === 'rounds') document.body.classList.add('mode-rounds', 'cols-3');
      else if (v === 'slips') document.body.classList.add('mode-slips');
      else if (v === 'matrix') document.body.classList.add('mode-matrix');
    });

    function applyFilters() {
      const tVal = tableSel ? tableSel.value : 'all';
      const sVal = stageSel ? stageSel.value : 'all';
      document.querySelectorAll('[data-table-sec]').forEach(sec => {
        sec.style.display = (tVal === 'all' || sec.getAttribute('data-table-sec') === tVal) ? '' : 'none';
      });
      document.querySelectorAll('.game-card, .matrix-table tbody tr').forEach(el => {
        const okT = tVal === 'all' || !el.hasAttribute('data-table') || el.getAttribute('data-table') === tVal;
        const okS = sVal === 'all' || !el.hasAttribute('data-stage') || el.getAttribute('data-stage') === sVal;
        el.style.display = (okT && okS) ? '' : 'none';
      });
    }

    if (tableSel) tableSel.addEventListener('change', applyFilters);
    if (stageSel) stageSel.addEventListener('change', applyFilters);
  </script>
</body>
</html>`;

      const win = window.open('', '_blank');
      if (!win) {
        UI.showToast('Разрешите всплывающие окна в браузере для открытия листа печати', 'error');
        return;
      }
      win.document.open();
      win.document.write(printDoc);
      win.document.close();
    }

    printBtn?.addEventListener('click', openPrintableSeatingDocument);

    async function openModal() {
      modal.classList.add('active');
      fairBox.innerHTML = '<div class="loading-state"><p>Загрузка матрицы рассадки...</p></div>';
      try {
        const stats = await API.getTournamentSeatingStats(tournamentId);
        populateStageOptions(stats);
        renderSeatingReport(stats);
      } catch (err) {
        fairBox.innerHTML = '';
        UI.showToast(err.message || 'Ошибка загрузки статистики рассадки', 'error');
      }
    }

    openBtn.addEventListener('click', openModal);

    runBtn?.addEventListener('click', async () => {
      const stage = stageSelect.value;
      const overwrite = Boolean(overwriteCb?.checked);
      try {
        runBtn.disabled = true;
        const origText = runBtn.textContent;
        runBtn.textContent = '3D-оптимизация столов и слотов...';
        const res = await API.generateTournamentSeating(tournamentId, {
          stage,
          overwrite_unplayed: overwrite
        });
        renderSeatingReport(res);
        games = await API.getTournamentGames(tournamentId);
        renderGames();
        UI.showToast(`Сгенерирована рассадка: ${res.generated_games_count} игр!`);
        runBtn.textContent = origText;
      } catch (err) {
        runBtn.textContent = 'Сгенерировать рассадку';
        UI.showToast(err.message || 'Ошибка генерации рассадки', 'error');
      } finally {
        runBtn.disabled = false;
      }
    });
  });
})();
