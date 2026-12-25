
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

    (function enhancePlayerCardsWithTeams() {
        const hasAnyTeam = Boolean(tournament?.is_team_tournament) || (players || []).some(p => p.team_name && String(p.team_name).trim());
        const managePlBtn = document.getElementById('managePlayers');
        let openTeamsMgrBtn = document.getElementById('openTeamsBuilderBtn');
        if (managePlBtn && managePlBtn.parentElement && !openTeamsMgrBtn) {
            openTeamsMgrBtn = document.createElement('button');
            openTeamsMgrBtn.type = 'button';
            openTeamsMgrBtn.id = 'openTeamsBuilderBtn';
            openTeamsMgrBtn.className = 'btn btn-secondary';
            openTeamsMgrBtn.innerHTML = '<svg class="ic" viewBox="0 0 24 24"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg><span>Составы команд</span>';
            openTeamsMgrBtn.addEventListener('click', () => window.openTeamsBuilderModal());
            managePlBtn.parentElement.insertBefore(openTeamsMgrBtn, managePlBtn.nextSibling);
        }
        if (openTeamsMgrBtn) openTeamsMgrBtn.style.display = hasAnyTeam ? 'inline-flex' : 'none';
        if (!hasAnyTeam) return;
        tournamentPlayers.querySelectorAll('.tourn-photo-btn').forEach(photoBtn => {
            const pid = photoBtn.dataset.playerId;
            const pl = (players || []).find(x => String(x.id) === String(pid));
            if (!pl || photoBtn.parentElement.querySelector('.tourn-team-btn')) return;
            const tLabel = pl.team_name ? String(pl.team_name).trim() : '';
            const infoEl = photoBtn.parentElement.querySelector('.player-info');
            if (infoEl && !infoEl.querySelector('.ml-pl-team-pill')) {
                const pill = document.createElement('div');
                pill.className = 'ml-pl-team-pill';
                pill.style.cssText = 'margin-top:3px;';
                pill.innerHTML = tLabel
                    ? `<span style="display:inline-block;font-size:11px;color:var(--tx-0);background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.13);padding:1px 6px;border-radius:4px;">${UI.escapeHtml(tLabel)}</span>`
                    : `<span style="font-size:11px;color:var(--tx-3);">Без команды</span>`;
                infoEl.appendChild(pill);
            }
            const tBtn = document.createElement('button');
            tBtn.type = 'button';
            tBtn.className = 'btn btn-secondary btn-sm tourn-team-btn';
            tBtn.title = tLabel ? ('Команда: ' + tLabel) : 'Назначить команду';
            tBtn.style.cssText = 'padding:4px 8px;font-size:11.5px;flex-shrink:0;';
            tBtn.innerHTML = '<svg class="ic" viewBox="0 0 24 24" style="width:13px;height:13px;"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg><span>Команда</span>';
            tBtn.addEventListener('click', (ev) => {
                ev.stopPropagation();
                window.openAssignTeamDialog(pl.id, pl.nickname, tLabel);
            });
            photoBtn.parentElement.insertBefore(tBtn, photoBtn);
        });
    })();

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
        const isFin = game.status === 'finished' || Boolean(game.confirmed);
        const wTeam = game.winner_team || '';
        let dotStyle = '';
        let dotCls = '';
        let statusBadgeHtml = `<span>${statusLabels[game.status] || game.status}</span>`;
        if (isFin) {
            if (wTeam === 'red') {
                dotStyle = 'background:#E11D48;box-shadow:0 0 0 2px rgba(225,29,72,0.22);';
                statusBadgeHtml = '<span style="display:inline-flex;align-items:center;padding:1px 7px;border-radius:4px;font-size:11.5px;font-weight:600;background:rgba(225,29,72,0.15);color:#FB7185;border:1px solid rgba(225,29,72,0.32);">Победа мирных</span>';
            } else if (wTeam === 'black') {
                dotStyle = 'background:#F4F4F6;box-shadow:0 0 0 2px rgba(255,255,255,0.16);';
                statusBadgeHtml = '<span style="display:inline-flex;align-items:center;padding:1px 7px;border-radius:4px;font-size:11.5px;font-weight:600;background:#1A1D26;color:#F4F4F6;border:1px solid rgba(255,255,255,0.22);">Победа мафии</span>';
            } else if (wTeam === 'draw') {
                dotCls = 'muted';
                statusBadgeHtml = '<span style="display:inline-flex;align-items:center;padding:1px 7px;border-radius:4px;font-size:11.5px;font-weight:600;background:rgba(148,163,184,0.14);color:#CBD5E1;border:1px solid rgba(255,255,255,0.12);">Ничья</span>';
            } else {
                dotCls = 'done';
            }
        } else if (game.status === 'in_progress' || hasSeating) {
            dotCls = 'live';
        }
        const tablePrefix = totalTables > 1 ? `<span style="color:var(--acc);">СТОЛ ${tNum}</span> · ` : '';
        return `
            <div class="tournament-card open-game" data-game-number="${game.game_number}" data-table-number="${tNum}">
                <div class="tc-main">
                    <div class="tc-title-row">
                        <span class="status-dot ${dotCls}" style="${dotStyle}"></span>
                        <h3 style="font-size: 15px;">${tablePrefix}ИГРА ${game.game_number} <span style="color: var(--tx-2); font-weight: 400;">ИЗ ${tournament.total_games}</span></h3>
                    </div>
                    <div class="tc-meta">
                        <span style="display:inline-flex;align-items:center;gap:4px;"><svg class="ic" viewBox="0 0 24 24" style="width:12.5px;height:12.5px;color:var(--tx-2);"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/></svg>${hasSeating ? '10/10 за столом' : 'Рассадка не задана'}</span>
                        <span class="tc-dot">·</span>
                        ${statusBadgeHtml}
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

playerSearchResults.innerHTML = availablePlayers.map(p => {
    const ava = p.photo_url
      ? `<img src="${UI.escapeHtml(p.photo_url)}" class="player-search-ava" alt="" onerror="this.style.display='none'">`
      : `<span class="player-search-ava"><svg class="ic" viewBox="0 0 24 24" style="width:13px;height:13px;"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg></span>`;
    return `
    <div class="player-search-item" onclick="addPlayerToTournament('${p.id}')">
        <div class="player-search-left">
            ${ava}
            <span class="player-search-name">${UI.escapeHtml(p.nickname)}</span>
        </div>
        <span class="player-search-add-pill">+ Добавить</span>
    </div>`;
}).join('');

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
      let editIsTeamInp = document.getElementById('editIsTeamTournament');
      if (!editIsTeamInp && editForm) {
        const rowWrap = document.createElement('div');
        rowWrap.className = 'form-group';
        rowWrap.style.cssText = 'margin:10px 0 6px; padding:10px 12px; border-radius:8px; background:rgba(255,255,255,0.03); border:1px solid var(--line, rgba(255,255,255,0.08));';
        rowWrap.innerHTML = '<label style="display:flex;align-items:center;gap:10px;font-size:13px;font-weight:500;color:var(--tx-0);cursor:pointer;margin:0;"><input type="checkbox" id="editIsTeamTournament" style="width:16px;height:16px;accent-color:var(--acc);flex-shrink:0;"><span>Командный турнир (командный зачёт и разведение сокомандников)</span></label>';
        const actions = editForm.querySelector('.form-actions') || document.getElementById('saveEditTournamentBtn')?.parentElement;
        if (actions && actions.parentElement) actions.parentElement.insertBefore(rowWrap, actions);
        else editForm.appendChild(rowWrap);
        editIsTeamInp = document.getElementById('editIsTeamTournament');
      }
      if (editIsTeamInp) editIsTeamInp.checked = Boolean(tournament.is_team_tournament);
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

    window.openTeamsBuilderModal = function() {
      let modal = document.getElementById('mlTeamsBuilderModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'mlTeamsBuilderModal';
        modal.className = 'modal';
        modal.innerHTML = `
          <div class="modal-content" style="max-width:880px; width:95vw;">
            <div class="modal-header">
              <div>
                <h3 style="margin:0;">Составы команд</h3>
                <div id="mlTbSub" style="font-size:12px; color:var(--tx-2); margin-top:2px;">Создайте команды слева и кликайте по игрокам справа для добавления в активную команду</div>
              </div>
              <button class="close-btn" type="button" id="mlTbClose">&times;</button>
            </div>
            <div class="modal-body" style="padding-top:12px;">
              <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(300px, 1fr)); gap:14px; align-items:start;">
                <div style="border:1px solid var(--line, rgba(255,255,255,0.08)); border-radius:10px; background:var(--bg-1, #101216); padding:12px;">
                  <form id="mlTbCreateForm" style="display:flex; gap:8px; margin-bottom:10px;">
                    <input type="text" id="mlTbNewTeamInput" class="form-input" placeholder="Название новой команды..." maxlength="160" style="flex:1; height:36px;">
                    <button type="submit" class="btn btn-primary btn-sm" style="height:36px; padding:0 14px; flex-shrink:0;">+ Создать</button>
                  </form>
                  <div id="mlTbTeamsList" style="display:flex; flex-direction:column; gap:8px; max-height:58vh; overflow-y:auto; padding-right:2px;"></div>
                </div>
                <div style="border:1px solid var(--line, rgba(255,255,255,0.08)); border-radius:10px; background:var(--bg-1, #101216); padding:12px;">
                  <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:8px;">
                    <div id="mlTbTargetLabel" style="font-size:12.5px; font-weight:600; color:var(--tx-0);">Выберите или создайте команду слева</div>
                  </div>
                  <input type="text" id="mlTbSearchInput" class="form-input" placeholder="Поиск участника по нику..." style="height:34px; margin-bottom:10px;">
                  <div id="mlTbPlayersPool" style="display:flex; flex-direction:column; gap:6px; max-height:54vh; overflow-y:auto; padding-right:2px;"></div>
                </div>
              </div>
            </div>
          </div>`;
        document.body.appendChild(modal);
        modal.querySelector('#mlTbClose').addEventListener('click', () => modal.classList.remove('active'));
        modal.addEventListener('click', (ev) => { if (ev.target === modal) modal.classList.remove('active'); });
      }

      const emptyTeamsDraft = window.__mlDraftTeamNames || (window.__mlDraftTeamNames = []);
      let selectedTeam = '';

      function collectTeamNames() {
        const set = new Map();
        emptyTeamsDraft.forEach(t => { if (t && !set.has(t.toLowerCase())) set.set(t.toLowerCase(), t); });
        (players || []).forEach(p => {
          const t = p.team_name ? String(p.team_name).trim() : '';
          if (t && !set.has(t.toLowerCase())) set.set(t.toLowerCase(), t);
        });
        return Array.from(set.values()).sort((a, b) => a.localeCompare(b, 'ru'));
      }

      async function assignPlayerQuick(pid, tName) {
        const pl = (players || []).find(x => String(x.id) === String(pid));
        if (!pl) return;
        const prev = pl.team_name;
        pl.team_name = tName || null;
        renderBuilder();
        renderPlayers();
        try {
          await API.setTournamentPlayerTeam(tournamentId, pid, tName || null);
          if (window.__mlRefreshTeamStandingsBar) window.__mlRefreshTeamStandingsBar();
        } catch (err) {
          pl.team_name = prev;
          renderBuilder();
          renderPlayers();
          UI.showToast(err.message || 'Ошибка назначения команды', 'error');
        }
      }

      function renderBuilder() {
        const teamNames = collectTeamNames();
        if (selectedTeam && !teamNames.some(t => t.toLowerCase() === selectedTeam.toLowerCase())) selectedTeam = '';
        if (!selectedTeam && teamNames.length > 0) selectedTeam = teamNames[0];

        const freeCnt = (players || []).filter(p => !(p.team_name && String(p.team_name).trim())).length;
        modal.querySelector('#mlTbSub').textContent = `Команд: ${teamNames.length} · Распределено: ${(players || []).length - freeCnt} из ${(players || []).length} игр.`;

        const targetLbl = modal.querySelector('#mlTbTargetLabel');
        targetLbl.innerHTML = selectedTeam
          ? `Добавляем в: <span style="padding:2px 8px; border-radius:5px; background:var(--acc); color:#090A0D; font-weight:700;">${UI.escapeHtml(selectedTeam)}</span>`
          : '<span style="color:var(--tx-2);">Сначала создайте команду слева</span>';

        const listEl = modal.querySelector('#mlTbTeamsList');
        if (!teamNames.length) {
          listEl.innerHTML = '<div style="padding:22px 12px; text-align:center; color:var(--tx-2); font-size:13px;">Команд пока нет. Введите название выше и нажмите «+ Создать».</div>';
        } else {
          listEl.innerHTML = teamNames.map(tName => {
            const isSel = selectedTeam && selectedTeam.toLowerCase() === tName.toLowerCase();
            const members = (players || []).filter(p => p.team_name && String(p.team_name).trim().toLowerCase() === tName.toLowerCase());
            const chips = members.length
              ? members.map(m => `<span style="display:inline-flex; align-items:center; gap:5px; padding:3px 8px; border-radius:6px; background:rgba(255,255,255,0.07); border:1px solid rgba(255,255,255,0.12); font-size:12px; color:var(--tx-0);">${UI.escapeHtml(m.nickname)}<button type="button" data-kick-pid="${m.id}" title="Убрать из команды" style="background:none; border:none; color:var(--tx-2); cursor:pointer; padding:0 2px; font-size:14px; line-height:1;">&times;</button></span>`).join('')
              : '<span style="font-size:12px; color:var(--tx-3);">Нажмите на участников справа, чтобы добавить в состав</span>';
            return `<div data-select-team="${UI.escapeHtml(tName)}" style="padding:10px 11px; border-radius:8px; cursor:pointer; background:${isSel ? 'rgba(244,244,246,0.08)' : 'rgba(255,255,255,0.025)'}; border:1px solid ${isSel ? 'var(--acc, #F4F4F6)' : 'rgba(255,255,255,0.08)'}; transition:border-color .15s;">
              <div style="display:flex; align-items:center; justify-content:space-between; gap:8px; margin-bottom:6px;">
                <div style="font-weight:600; font-size:13.5px; color:var(--tx-0); display:flex; align-items:center; gap:6px; min-width:0;">
                  <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${UI.escapeHtml(tName)}</span>
                  <span style="font-size:11px; padding:1px 6px; border-radius:10px; background:rgba(255,255,255,0.08); color:var(--tx-1);">${members.length}</span>
                </div>
                <div style="display:flex; gap:4px; flex-shrink:0;">
                  <button type="button" class="btn btn-secondary btn-sm" data-rename-team="${UI.escapeHtml(tName)}" title="Переименовать команду" style="padding:2px 7px; font-size:11px;">Изм.</button>
                  <button type="button" class="btn btn-secondary btn-sm" data-dissolve-team="${UI.escapeHtml(tName)}" title="Расформировать команду" style="padding:2px 7px; font-size:11px; color:#FF6B6B;">&times;</button>
                </div>
              </div>
              <div style="display:flex; flex-wrap:wrap; gap:5px;">${chips}</div>
            </div>`;
          }).join('');
        }

        listEl.querySelectorAll('[data-select-team]').forEach(card => {
          card.addEventListener('click', (ev) => {
            if (ev.target.closest('button')) return;
            selectedTeam = card.getAttribute('data-select-team');
            renderBuilder();
          });
        });
        listEl.querySelectorAll('[data-kick-pid]').forEach(btn => {
          btn.addEventListener('click', (ev) => {
            ev.stopPropagation();
            assignPlayerQuick(btn.getAttribute('data-kick-pid'), null);
          });
        });
        listEl.querySelectorAll('[data-rename-team]').forEach(btn => {
          btn.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            const oldN = btn.getAttribute('data-rename-team');
            const nextN = (prompt('Новое название команды:', oldN) || '').trim();
            if (!nextN || nextN === oldN) return;
            try {
              const dIdx = emptyTeamsDraft.findIndex(x => x.toLowerCase() === oldN.toLowerCase());
              if (dIdx !== -1) emptyTeamsDraft[dIdx] = nextN;
              else emptyTeamsDraft.push(nextN);
              await API.bulkUpdateTournamentTeam(tournamentId, oldN, nextN);
              players = await API.getTournamentPlayers(tournamentId);
              selectedTeam = nextN;
              renderBuilder();
              renderPlayers();
              if (window.__mlRefreshTeamStandingsBar) window.__mlRefreshTeamStandingsBar();
            } catch (e) { UI.showToast(e.message || 'Ошибка переименования', 'error'); }
          });
        });
        listEl.querySelectorAll('[data-dissolve-team]').forEach(btn => {
          btn.addEventListener('click', async (ev) => {
            ev.stopPropagation();
            const oldN = btn.getAttribute('data-dissolve-team');
            if (!confirm(`Расформировать команду «${oldN}»? Игроки останутся в турнире без команды.`)) return;
            try {
              const dIdx = emptyTeamsDraft.findIndex(x => x.toLowerCase() === oldN.toLowerCase());
              if (dIdx !== -1) emptyTeamsDraft.splice(dIdx, 1);
              await API.bulkUpdateTournamentTeam(tournamentId, oldN, null);
              players = await API.getTournamentPlayers(tournamentId);
              if (selectedTeam.toLowerCase() === oldN.toLowerCase()) selectedTeam = '';
              renderBuilder();
              renderPlayers();
              if (window.__mlRefreshTeamStandingsBar) window.__mlRefreshTeamStandingsBar();
            } catch (e) { UI.showToast(e.message || 'Ошибка удаления команды', 'error'); }
          });
        });

        const q = (modal.querySelector('#mlTbSearchInput').value || '').trim();
        const filterFn = (p) => !q || (typeof mlSmartPlayerMatch === 'function' ? mlSmartPlayerMatch(p.nickname, q) > 0 : p.nickname.toLowerCase().includes(q.toLowerCase()));
        const freePlayers = (players || []).filter(p => !(p.team_name && String(p.team_name).trim()) && filterFn(p));
        const busyPlayers = (players || []).filter(p => (p.team_name && String(p.team_name).trim()) && (!selectedTeam || String(p.team_name).trim().toLowerCase() !== selectedTeam.toLowerCase()) && filterFn(p));

        const poolEl = modal.querySelector('#mlTbPlayersPool');
        const renderPoolRow = (p, subText) => `
          <button type="button" data-add-pid="${p.id}" ${!selectedTeam ? 'disabled' : ''} style="display:flex; align-items:center; justify-content:space-between; gap:8px; width:100%; text-align:left; padding:7px 10px; border-radius:7px; background:rgba(255,255,255,0.03); border:1px solid rgba(255,255,255,0.07); color:var(--tx-0); cursor:${selectedTeam ? 'pointer' : 'not-allowed'}; opacity:${selectedTeam ? '1' : '0.55'};">
            <span style="font-size:13px; font-weight:500; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${UI.escapeHtml(p.nickname)}</span>
            <span style="font-size:11.5px; color:var(--tx-2); flex-shrink:0;">${subText}</span>
          </button>`;

        let poolHtml = '';
        if (freePlayers.length) {
          poolHtml += `<div style="font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:0.05em; color:var(--tx-2); margin:2px 0 4px;">Без команды (${freePlayers.length})</div>`;
          poolHtml += freePlayers.map(p => renderPoolRow(p, selectedTeam ? '+ В команду' : '')).join('');
        } else if (!q) {
          poolHtml += `<div style="padding:12px; text-align:center; font-size:12.5px; color:#34D399; border:1px dashed rgba(52,211,153,0.28); border-radius:8px;">Все участники распределены по командам</div>`;
        }
        if (busyPlayers.length) {
          poolHtml += `<div style="font-size:11px; font-weight:600; text-transform:uppercase; letter-spacing:0.05em; color:var(--tx-3); margin:10px 0 4px;">В других командах (${busyPlayers.length})</div>`;
          poolHtml += busyPlayers.map(p => renderPoolRow(p, '⇄ ' + UI.escapeHtml(p.team_name))).join('');
        }
        poolEl.innerHTML = poolHtml || '<div style="padding:16px; text-align:center; color:var(--tx-2); font-size:12.5px;">Ничего не найдено</div>';
        poolEl.querySelectorAll('[data-add-pid]').forEach(btn => {
          btn.addEventListener('click', () => {
            if (!selectedTeam) return;
            assignPlayerQuick(btn.getAttribute('data-add-pid'), selectedTeam);
          });
        });
      }

      const createForm = modal.querySelector('#mlTbCreateForm');
      const newInp = modal.querySelector('#mlTbNewTeamInput');
      createForm.onsubmit = (ev) => {
        ev.preventDefault();
        const val = newInp.value.trim();
        if (!val) return;
        if (!emptyTeamsDraft.some(x => x.toLowerCase() === val.toLowerCase())) emptyTeamsDraft.push(val);
        selectedTeam = val;
        newInp.value = '';
        renderBuilder();
      };
      modal.querySelector('#mlTbSearchInput').oninput = () => renderBuilder();

      renderBuilder();
      modal.classList.add('active');
      setTimeout(() => newInp.focus(), 40);
    };

    window.openAssignTeamDialog = function(playerId, nick, currentTeam) {
      let modal = document.getElementById('mlTeamAssignModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'mlTeamAssignModal';
        modal.className = 'modal';
        modal.innerHTML = `
          <div class="modal-content" style="max-width:440px;">
            <div class="modal-header">
              <h3 id="mlTeamAssignTitle">Команда игрока</h3>
              <button class="close-btn" type="button" id="mlTeamAssignClose">&times;</button>
            </div>
            <div class="modal-body">
              <form id="mlTeamAssignForm">
                <div class="form-group">
                  <label>Название команды</label>
                  <input type="text" id="mlTeamAssignInput" class="form-input" list="mlTeamExistingDatalist" placeholder="Например: Belarus Mafia Family" maxlength="160">
                  <datalist id="mlTeamExistingDatalist"></datalist>
                </div>
                <div id="mlTeamQuickPills" style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:14px;"></div>
                <div class="form-actions">
                  <button type="button" class="btn btn-secondary" id="mlTeamAssignClear">Без команды</button>
                  <button type="submit" class="btn btn-primary">Сохранить</button>
                </div>
              </form>
            </div>
          </div>`;
        document.body.appendChild(modal);
        modal.querySelector('#mlTeamAssignClose').addEventListener('click', () => modal.classList.remove('active'));
        modal.addEventListener('click', (ev) => { if (ev.target === modal) modal.classList.remove('active'); });
      }
      const counts = new Map();
      (players || []).forEach(p => {
        const t = p.team_name ? String(p.team_name).trim() : '';
        if (t) counts.set(t, (counts.get(t) || 0) + 1);
      });
      modal.querySelector('#mlTeamExistingDatalist').innerHTML = Array.from(counts.keys()).map(t => `<option value="${UI.escapeHtml(t)}"></option>`).join('');
      const pills = modal.querySelector('#mlTeamQuickPills');
      pills.innerHTML = Array.from(counts.entries()).map(([t, c]) =>
        `<button type="button" class="btn btn-secondary btn-sm" data-pick-team="${UI.escapeHtml(t)}" style="font-size:11.5px; padding:3px 9px;">${UI.escapeHtml(t)} <span style="opacity:0.6;">(${c})</span></button>`
      ).join('');
      const inp = modal.querySelector('#mlTeamAssignInput');
      inp.value = currentTeam || '';
      modal.querySelector('#mlTeamAssignTitle').textContent = 'Команда · ' + nick;
      pills.querySelectorAll('[data-pick-team]').forEach(b => b.addEventListener('click', () => { saveTeam(b.getAttribute('data-pick-team')); }));

      const saveTeam = async (val) => {
        try {
          await API.setTournamentPlayerTeam(tournamentId, playerId, val);
          tournament = await API.getTournament(tournamentId);
          players = await API.getTournamentPlayers(tournamentId);
          renderTournamentHeader();
          renderPlayers();
          if (window.__mlRefreshTeamStandingsBar) window.__mlRefreshTeamStandingsBar();
          modal.classList.remove('active');
          UI.showToast(val ? `Назначена команда «${val}»` : 'Игрок убран из команды');
        } catch (err) {
          UI.showToast(err.message || 'Ошибка сохранения команды', 'error');
        }
      };
      modal.querySelector('#mlTeamAssignForm').onsubmit = (ev) => { ev.preventDefault(); saveTeam(inp.value.trim()); };
      modal.querySelector('#mlTeamAssignClear').onclick = () => saveTeam('');
      modal.classList.add('active');
      setTimeout(() => inp.focus(), 40);
    };

    (function setupTeamStandingsTabEnhancer() {
      function ensureBar() {
        const stBox = document.getElementById('mlStandingsTableWrap') || document.getElementById('standingsContainer') || document.querySelector('#tab-standings table')?.parentElement;
        if (!stBox || document.getElementById('mlTeamModeSwitchBar')) return;
        const bar = document.createElement('div');
        bar.id = 'mlTeamModeSwitchBar';
        bar.style.cssText = 'display:none; align-items:center; justify-content:space-between; gap:10px; margin-bottom:12px; flex-wrap:wrap;';
        bar.innerHTML = '<div style="display:inline-flex; gap:4px; padding:3px; border-radius:8px; background:var(--bg-1); border:1px solid var(--line);">' +
          '<button type="button" class="btn btn-sm" id="mlStModeIndiv" style="background:var(--acc); color:#090A0D; font-weight:600;">Личный зачёт</button>' +
          '<button type="button" class="btn btn-sm btn-secondary" id="mlStModeTeam">Командный зачёт</button>' +
        '</div><div id="mlTeamStandingsHint" style="font-size:12px; color:var(--tx-2);"></div>';
        stBox.parentNode.insertBefore(bar, stBox);
        const teamWrap = document.createElement('div');
        teamWrap.id = 'mlTeamStandingsWrap';
        teamWrap.style.display = 'none';
        stBox.parentNode.insertBefore(teamWrap, stBox.nextSibling);

        const btnInd = bar.querySelector('#mlStModeIndiv');
        const btnTeam = bar.querySelector('#mlStModeTeam');
        function setMode(m) {
          if (m === 'team') {
            btnTeam.style.background = 'var(--acc)'; btnTeam.style.color = '#090A0D'; btnTeam.classList.remove('btn-secondary');
            btnInd.style.background = 'transparent'; btnInd.style.color = 'var(--tx-1)'; btnInd.classList.add('btn-secondary');
            stBox.style.display = 'none'; teamWrap.style.display = 'block';
            refreshTeamData();
          } else {
            btnInd.style.background = 'var(--acc)'; btnInd.style.color = '#090A0D'; btnInd.classList.remove('btn-secondary');
            btnTeam.style.background = 'transparent'; btnTeam.style.color = 'var(--tx-1)'; btnTeam.classList.add('btn-secondary');
            teamWrap.style.display = 'none'; stBox.style.display = '';
          }
        }
        btnInd.addEventListener('click', () => setMode('indiv'));
        btnTeam.addEventListener('click', () => setMode('team'));

        async function refreshTeamData() {
          try {
            const data = await API.getTournamentTeamStandings(tournamentId);
            const teams = data.teams || [];
            bar.style.display = (Boolean(tournament?.is_team_tournament) || data.is_team_tournament || teams.length > 0) ? 'flex' : 'none';
            const hint = document.getElementById('mlTeamStandingsHint');
            if (hint) hint.textContent = teams.length ? ('Команд: ' + teams.length + ' · Подтверждено игр: ' + (data.confirmed_games_count || 0) + ' из ' + (data.total_scheduled_games || 0)) : '';
            if (!teams.length) {
              teamWrap.innerHTML = '<div style="padding:24px; text-align:center; color:var(--tx-2); border:1px solid var(--line); border-radius:10px;">Участникам ещё не назначены команды. Откройте вкладку «Участники и рассадка» и укажите команды игроков.</div>';
              return;
            }
            teamWrap.innerHTML = '<div style="overflow-x:auto; border:1px solid var(--line); border-radius:10px; background:var(--bg-1);"><table class="ml-table" style="width:100%; border-collapse:collapse;"><thead><tr>' +
              '<th style="width:52px; text-align:center;">#</th><th style="text-align:left;">Команда и состав</th><th style="text-align:center;">Игры</th><th style="text-align:center;">Победы</th><th style="text-align:center;">Доп.</th><th style="text-align:right;">Сумма баллов</th>' +
            '</tr></thead><tbody>' + teams.map((tm, idx) => {
              const roster = (tm.members || []).map(m => UI.escapeHtml(m.nickname) + ' <span style="color:var(--tx-2);">(' + Number(m.total_score).toFixed(2).replace(/\.?0+$/, '') + ')</span>').join(' · ');
              return '<tr style="border-top:1px solid var(--line);">' +
                '<td style="text-align:center; font-weight:700; font-variant-numeric:tabular-nums;">' + (idx + 1) + '</td>' +
                '<td style="padding:10px 12px;"><div style="font-weight:600; color:var(--tx-0);">' + UI.escapeHtml(tm.team_name) + '</div><div style="font-size:12px; color:var(--tx-2); margin-top:2px;">' + roster + '</div></td>' +
                '<td style="text-align:center; font-variant-numeric:tabular-nums;">' + tm.games_played + '</td>' +
                '<td style="text-align:center; font-variant-numeric:tabular-nums;">' + tm.wins + '</td>' +
                '<td style="text-align:center; font-variant-numeric:tabular-nums;">' + (tm.total_extra > 0 ? '+' : '') + Number(tm.total_extra).toFixed(2).replace(/\.?0+$/, '') + '</td>' +
                '<td style="text-align:right; font-weight:700; font-size:15px; font-variant-numeric:tabular-nums; padding-right:14px;">' + Number(tm.total_score).toFixed(2).replace(/\.?0+$/, '') + '</td>' +
              '</tr>';
            }).join('') + '</tbody></table></div>';
          } catch (_) {}
        }
        window.__mlRefreshTeamStandingsBar = refreshTeamData;
        refreshTeamData();
      }
      setTimeout(ensureBar, 400);
      document.addEventListener('click', (ev) => {
        if (ev.target.closest('[data-tab="standings"], [data-t-tab="standings"]')) {
          setTimeout(() => { ensureBar(); if (window.__mlRefreshTeamStandingsBar) window.__mlRefreshTeamStandingsBar(); }, 120);
        }
      });
    })();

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
          is_team_tournament: Boolean(document.getElementById('editIsTeamTournament')?.checked),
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
  const daTokenInput = document.getElementById('ovDaToken');
  const daClearBtn = document.getElementById('ovClearDaTokenBtn');
  const daEnabledCheck = document.getElementById('ovDaEnabled');
  let clearSavedDaToken = false;
  const daDurationInput = document.getElementById('ovDaDuration');
  const testDonationBtn = document.getElementById('ovTestDonationBtn');

  const DEFAULTS = {
    overlay_template: 'classic',
    decor_pack: 'none',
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
    da_token: '',
    da_enabled: true,
    da_duration_sec: 8,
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

    if (!state.decor_pack && state.holiday_mode) state.decor_pack = 'holiday';
    modal.querySelectorAll('.cust-seg[data-setting]').forEach(seg => {
      const key = seg.dataset.setting;
      seg.querySelectorAll('.cust-seg-btn').forEach(b => {
        b.classList.toggle('active', b.dataset.val === state[key]);
      });
    });
    modal.querySelectorAll('.cust-tpl-grid[data-setting]').forEach(grid => {
      const key = grid.dataset.setting;
      grid.querySelectorAll('.cust-tpl-card').forEach(card => {
        card.classList.toggle('active', card.dataset.val === (state[key] || 'classic'));
      });
    });
    clearSavedDaToken = false;
    const hasSavedDa = Boolean(state.has_da_token || (state.da_token && String(state.da_token).trim()));
    if (daTokenInput) {
      daTokenInput.value = '';
      daTokenInput.placeholder = hasSavedDa
        ? 'Токен подключён (вставьте новый для замены)'
        : 'Ссылка виджета DonationAlerts или токен...';
    }
    if (daClearBtn) daClearBtn.style.display = hasSavedDa ? 'inline-flex' : 'none';
    if (daEnabledCheck) daEnabledCheck.checked = state.da_enabled !== false;
    if (daDurationInput) daDurationInput.value = Number(state.da_duration_sec) || 8;

    frameCheck.checked = Boolean(state.portrait_frame);
    opacityRow.style.display = state.portrait_frame ? 'flex' : 'none';
    opacityInput.value = state.portrait_bg_opacity;
    opacityVal.textContent = state.portrait_bg_opacity + '%';

    logoUrlInput.value = state.logo_url || '';
    renderLogoPreview(state.logo_url);

    watermarkCheck.checked = state.results_watermark !== false;
    hideVigCheck.checked = Boolean(state.hide_vignette);
    if (holidayCheck) holidayCheck.checked = Boolean(state.holiday_mode);
    renderLiveCustomizerSample();
  }

  function renderLiveCustomizerSample() {
    const box = document.getElementById('ovLivePreviewStage');
    if (!box) return;
    const fontCss = ({
      oswald: "'Oswald', sans-serif",
      bebas: "'Sofia Sans Extra Condensed', sans-serif",
      fira: "'Fira Sans Extra Condensed', sans-serif",
      alumni: "'Alumni Sans', sans-serif",
      tektur: "'Tektur', sans-serif"
    })[state.font_family] || "'Oswald', sans-serif";
    const tpl = state.overlay_template || 'classic';
    const redC = state.red_color || '#C41E3A';
    const shC = state.sheriff_color || '#E5A93C';
    const donV = state.don_variant || 'same';
    const en = state.broadcast_lang === 'en';
    const isIcons = state.role_display === 'icons';
    const cStyle = state.card_style || 'classic';
    const gStyle = state.rounds_grid_style || 'clean';
    const hStyle = state.header_style || 'clean';

    const donStripBg = donV === 'platinum'
      ? 'linear-gradient(90deg,#64748B,#27303F)'
      : (donV === 'onyx' ? 'linear-gradient(90deg,#0D0F16,#030407)' : 'linear-gradient(90deg,#181A22,#08090D)');
    const donNumBg = donV === 'platinum'
      ? 'linear-gradient(180deg,#E2E8F0,#94A3B8)'
      : (donV === 'onyx' ? '#090B10' : '#1E222E');
    const donNumFg = donV === 'platinum' ? '#090B10' : (donV === 'onyx' ? '#FDE68A' : '#FFFFFF');
    const donBorder = donV === 'onyx' ? '1px solid rgba(229,169,60,0.75)' : (donV === 'platinum' ? '1px solid #FFFFFF' : '1px solid rgba(255,255,255,0.2)');

    const badgeContent = (kind) => {
      if (!isIcons) {
        if (kind === 'don') return en ? 'D' : 'Д';
        if (kind === 'sheriff') return en ? 'S' : 'Ш';
        return '';
      }
      if (kind === 'don') return '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><path d="M3 18h18l-2-9-5 4-2-6-2 6-5-4-2 9z"/></svg>';
      if (kind === 'sheriff') return '<svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor"><polygon points="12 2 15 9 22 9 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9 9 9"/></svg>';
      return '';
    };

    const stripRadius = tpl === 'console' ? '5px' : (cStyle === 'pill' ? '999px' : '3px');
    const stripSkew = (tpl === 'apex' || (tpl === 'classic' && cStyle === 'angled')) ? 'skewX(-12deg)' : 'none';
    const unSkew = stripSkew !== 'none' ? 'skewX(12deg)' : 'none';
    const frameAlpha = state.portrait_frame ? (Math.max(10, Math.min(85, Number(state.portrait_bg_opacity) || 35)) / 100).toFixed(2) : '0';

    const sampleCards = [
      { num: '1', nick: en ? 'CITIZEN' : 'МИРНЫЙ', kind: 'red', stripBg: redC, numBg: 'rgba(0,0,0,0.32)', numFg: '#FFF', accent: redC },
      { num: '4', nick: en ? 'THE DON' : 'ДОН МАФИИ', kind: 'don', stripBg: donStripBg, numBg: donNumBg, numFg: donNumFg, accent: donV === 'onyx' ? '#E5A93C' : '#CBD5E1' },
      { num: '7', nick: en ? 'SHERIFF' : 'ШЕРИФ', kind: 'sheriff', stripBg: shC, numBg: shC, numFg: '#111318', accent: shC }
    ];

    const cellCss = gStyle === 'cells'
      ? 'background:rgba(255,255,255,0.06);border-radius:3px;'
      : (gStyle === 'lines' ? 'border-bottom:1px solid rgba(255,255,255,0.16);' : '');
    const hdrCss = hStyle === 'capsule'
      ? 'background:rgba(15,18,26,0.92);border:1px solid rgba(255,255,255,0.16);border-radius:999px;padding:3px 11px;'
      : (hStyle === 'accent_bar' ? `border-right:3px solid ${redC};padding-right:8px;` : '');
    const logoImg = state.logo_url ? `<img src="${UI.escapeHtml(state.logo_url)}" alt="" style="height:20px;max-width:34px;object-fit:contain;" onerror="this.style.display='none'">` : '';

    box.innerHTML = `
      <div class="cust-ls-top">
        <div style="display:inline-flex;align-items:center;gap:4px;">
          <span style="font-size:10px;color:#94A3B8;margin-right:3px;font-weight:700;letter-spacing:0.06em;">${en ? 'ROUNDS' : 'ХОДЫ'}:</span>
          <span style="width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;font-family:${fontCss};font-size:12px;font-weight:700;background:${redC};color:#FFF;border-radius:3px;${cellCss}">3</span>
          <span style="width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;font-family:${fontCss};font-size:12px;font-weight:700;background:#1E222E;color:#FFF;border-radius:3px;${cellCss}">8</span>
          <span style="width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;font-family:${fontCss};font-size:12px;font-weight:700;background:${shC};color:#111;border-radius:3px;${cellCss}">4</span>
        </div>
        <div style="display:inline-flex;align-items:center;gap:6px;font-family:${fontCss};font-size:13px;font-weight:700;letter-spacing:0.04em;color:#F8FAFC;text-transform:uppercase;${hdrCss}">
          ${logoImg}<span>${UI.escapeHtml((tournament && tournament.name) || 'MAFLEGEND CUP')} · ${en ? 'GAME 1/10' : 'ИГРА 1/10'}</span>
        </div>
      </div>
      <div class="cust-ls-cards">
        ${sampleCards.map(c => {
          const bHtml = c.kind !== 'red'
            ? `<span style="position:absolute;top:5px;right:6px;min-width:19px;height:19px;padding:0 4px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font-family:${fontCss};font-size:11px;font-weight:800;background:${c.kind === 'don' ? donNumBg : shC};color:${c.kind === 'don' ? donNumFg : '#111318'};border:${c.kind === 'don' ? donBorder : '1px solid rgba(255,255,255,0.28)'};z-index:3;">${badgeContent(c.kind)}</span>`
            : '';
          const monoWrap = tpl === 'monolith'
            ? `background:rgba(15,19,29,0.92);border:1px solid rgba(255,255,255,0.12);border-top:2.5px solid ${c.accent};border-radius:6px;padding:4px 4px 3px;`
            : '';
          const pylonHtml = tpl === 'apex'
            ? `<div style="position:absolute;left:3px;top:6px;width:16px;height:32px;background:#0D1018;border:1px solid rgba(255,255,255,0.14);border-top:2px solid ${c.accent};border-radius:2px;display:flex;flex-direction:column;align-items:center;justify-content:space-between;padding:2px 0;font-family:${fontCss};font-size:10px;font-weight:800;color:#FFF;z-index:3;"><span>0${c.num}</span><span style="width:8px;height:2px;background:${c.accent};"></span></div>`
            : '';
          const photoBg = state.portrait_frame ? `rgba(18,22,33,${frameAlpha})` : 'transparent';
          const stripBgFinal = tpl === 'console' ? '#10131B' : c.stripBg;
          const stripExtra = tpl === 'console' ? `border:1px solid rgba(255,255,255,0.14);border-bottom:2px solid ${c.accent};` : (c.kind === 'don' && donV === 'onyx' ? 'box-shadow:inset 0 1.5px 0 #E5A93C;' : '');
          const numBlockBg = tpl === 'console' ? (c.kind === 'red' ? redC : c.numBg) : 'rgba(0,0,0,0.32)';
          const numBlockFg = tpl === 'console' ? (c.kind === 'red' ? '#FFF' : c.numFg) : (c.kind === 'sheriff' && tpl !== 'console' ? '#111318' : '#FFF');
          const nickFg = (tpl !== 'console' && c.kind === 'sheriff') ? '#111318' : '#FFFFFF';
          return `<div style="position:relative;${monoWrap}">
            ${pylonHtml}${bHtml}
            <div style="height:40px;margin:0 auto;border-radius:5px 5px 0 0;background:${photoBg};display:flex;align-items:flex-end;justify-content:center;overflow:hidden;">
              <svg viewBox="0 0 48 38" style="height:37px;width:auto;opacity:0.86;"><circle cx="24" cy="12" r="7.5" fill="#4B5568"/><path d="M9 38C9 27 15.5 22 24 22C32.5 22 39 27 39 38Z" fill="#363E50"/></svg>
            </div>
            <div style="height:24px;border-radius:${stripRadius};background:${stripBgFinal};transform:${stripSkew};display:flex;align-items:center;overflow:hidden;${stripExtra}">
              ${tpl === 'apex' ? '' : `<span style="width:21px;height:100%;display:inline-flex;align-items:center;justify-content:center;font-family:${fontCss};font-size:12px;font-weight:800;background:${numBlockBg};color:${numBlockFg};transform:${unSkew};flex-shrink:0;">${c.num}</span>`}
              <span style="flex:1;text-align:center;font-family:${fontCss};font-size:12px;font-weight:700;letter-spacing:0.03em;color:${nickFg};transform:${unSkew};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 4px;">${c.nick}</span>
            </div>
          </div>`;
        }).join('')}
      </div>`;
  }

  function updateBroadcastSummaryStrip() {
    const pillsEl = document.getElementById('mlBroadcastActivePills');
    if (!pillsEl || !tournament) return;
    const ov = tournament.overlay_settings || {};
    const sl = tournament.scene_layouts || {};
    const tplLabel = ({ classic: 'Classic Pro', apex: 'Apex Telemetry', monolith: 'Chamber Monolith', console: 'Royal Editorial' })[ov.overlay_template || 'classic'] || 'Classic Pro';
    const scLabel = ({ classic_broadcast: 'Broadcast Classic', floating_glass: 'Floating Glass', network_bar: 'Network Newsroom', arena_gold: 'Esports Arena HUD' })[sl.scene_template || 'classic_broadcast'] || 'Broadcast Classic';
    const stLabel = ({ diagonal_blade: 'Клинок', camera_shutter: 'Затвор', twin_chevrons: 'Сведение', obsidian_eclipse: 'Затмение' })[sl.stinger?.variant || 'diagonal_blade'] || 'Клинок';
    const decKey = ov.decor_pack || sl.decor_pack || ((ov.holiday_mode || sl.holiday_mode) ? 'holiday' : 'none');
    const decLabel = ({ none: 'Без частиц', holiday: 'Рождество', gold_finale: 'Золотой Финал', noir_amber: 'Тёмный Нуар' })[decKey] || 'Без частиц';
    const daOn = Boolean(ov.has_da_token) && ov.da_enabled !== false;
    const redC = ov.red_color || '#C41E3A';
    const shC = ov.sheriff_color || '#E5A93C';
    pillsEl.innerHTML =
      `<span class="ml-bcast-pill"><span style="width:8px;height:8px;border-radius:50%;background:${UI.escapeHtml(redC)};"></span><span style="width:8px;height:8px;border-radius:50%;background:${UI.escapeHtml(shC)};margin-left:-3px;"></span>Плашки: <b>${UI.escapeHtml(tplLabel)}</b></span>` +
      `<span class="ml-bcast-pill">ТВ-сцены: <b>${UI.escapeHtml(scLabel)}</b></span>` +
      `<span class="ml-bcast-pill">Стингер: <b>${UI.escapeHtml(stLabel)}</b></span>` +
      `<span class="ml-bcast-pill">Декор: <b>${UI.escapeHtml(decLabel)}</b></span>` +
      `<span class="ml-bcast-pill" style="color:${daOn ? '#34D399' : 'var(--tx-2)'};">Донаты: <b>${daOn ? 'Подключены' : 'Выкл.'}</b></span>`;

    const tbl = window.selectedAdminTable || 1;
    const dLink = document.getElementById('previewLiveDayOverlayBtn');
    const nLink = document.getElementById('previewLiveNightSceneBtn');
    if (dLink) dLink.href = `/overlay/index.html?tournament=${encodeURIComponent(tournamentId)}&table=${tbl}&game=1`;
    if (nLink) nLink.href = `/overlay/scene.html?tournament=${encodeURIComponent(tournamentId)}&scene=night&table=${tbl}&layer=preview`;
  }
  window.__mlUpdateBroadcastStatusStrip = async () => {
    try {
      if (tournamentId) tournament = await API.getTournament(tournamentId);
      updateBroadcastSummaryStrip();
    } catch (_) {}
  };
  setTimeout(updateBroadcastSummaryStrip, 350);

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
    if (window.MafLegendSceneStudio) {
      window.MafLegendSceneStudio.open({ tournamentId, table: window.selectedAdminTable || 1, rightTab: 'plates' });
    } else {
      modal.classList.add('active');
    }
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
    renderLiveCustomizerSample();
  });
  redInput.addEventListener('input', () => {
    state.red_color = redInput.value;
    syncSwatches(redRow, state.red_color);
    renderLiveCustomizerSample();
  });

  sheriffRow.addEventListener('click', (e) => {
    const sw = e.target.closest('.cust-swatch');
    if (!sw) return;
    state.sheriff_color = sw.dataset.color;
    sheriffInput.value = state.sheriff_color;
    syncSwatches(sheriffRow, state.sheriff_color);
    renderLiveCustomizerSample();
  });
  sheriffInput.addEventListener('input', () => {
    state.sheriff_color = sheriffInput.value;
    syncSwatches(sheriffRow, state.sheriff_color);
    renderLiveCustomizerSample();
  });

  modal.querySelectorAll('.cust-seg[data-setting]').forEach(seg => {
    seg.addEventListener('click', (e) => {
      const btn = e.target.closest('.cust-seg-btn');
      if (!btn) return;
      const key = seg.dataset.setting;
      state[key] = btn.dataset.val;
      if (key === 'decor_pack') state.holiday_mode = (btn.dataset.val === 'holiday');
      seg.querySelectorAll('.cust-seg-btn').forEach(b => b.classList.toggle('active', b === btn));
      renderLiveCustomizerSample();
    });
  });

  modal.querySelectorAll('.cust-tpl-grid[data-setting]').forEach(grid => {
    grid.addEventListener('click', (e) => {
      const card = e.target.closest('.cust-tpl-card');
      if (!card) return;
      const key = grid.dataset.setting;
      state[key] = card.dataset.val;
      grid.querySelectorAll('.cust-tpl-card').forEach(c => c.classList.toggle('active', c === card));
      renderLiveCustomizerSample();
    });
  });

  daClearBtn?.addEventListener('click', () => {
    clearSavedDaToken = true;
    state.has_da_token = false;
    if (daTokenInput) {
      daTokenInput.value = '';
      daTokenInput.placeholder = 'Токен будет удалён после нажатия «Применить в эфир»';
    }
    daClearBtn.style.display = 'none';
  });

  testDonationBtn?.addEventListener('click', () => {
    try {
      const sock = window.io ? window.io((window.OVERLAY_CONFIG && window.OVERLAY_CONFIG.SOCKET_URL) || location.origin, { auth: { token: API.getToken() } }) : null;
      if (sock) {
        sock.on('connect', () => {
          sock.emit('send_test_donation', { tournamentId });
          setTimeout(() => { try { sock.disconnect(); } catch (_) {} }, 1200);
        });
      }
      UI.showToast('Тестовый донат отправлен в эфир');
    } catch (_) {}
  });

  frameCheck.addEventListener('change', () => {
    state.portrait_frame = frameCheck.checked;
    opacityRow.style.display = state.portrait_frame ? 'flex' : 'none';
    renderLiveCustomizerSample();
  });

  opacityInput.addEventListener('input', () => {
    state.portrait_bg_opacity = Number(opacityInput.value) || 35;
    opacityVal.textContent = state.portrait_bg_opacity + '%';
    renderLiveCustomizerSample();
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
      state.holiday_mode = (state.decor_pack === 'holiday');
    const typedDa = daTokenInput ? daTokenInput.value.trim() : '';
    if (typedDa) {
      state.da_token = typedDa;
      delete state.clear_da_token;
    } else if (clearSavedDaToken) {
      state.da_token = '';
      state.clear_da_token = true;
    } else {
      delete state.da_token;
      delete state.clear_da_token;
    }
    if (daEnabledCheck) state.da_enabled = daEnabledCheck.checked;
    if (daDurationInput) state.da_duration_sec = Math.max(4, Math.min(20, parseInt(daDurationInput.value, 10) || 8));

      const updated = await API.updateTournament(tournamentId, {
        overlay_theme: 'obsidian',
        overlay_settings: state
      });
      if (tournament) {
        tournament.overlay_theme = updated.overlay_theme;
        tournament.overlay_settings = updated.overlay_settings;
        loadStateFromTournament();
        updateBroadcastSummaryStrip();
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
              ${tTables > 1 ? `<span class="game-stage">СТОЛ ${g.table_number}</span>` : ''}
            </div>
            <table class="slots-table">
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
    @page { size: A4; margin: 0; }
    body { background: #FFFFFF; padding: 0; margin: 0; }
    .toolbar { display: none !important; }
    .sheet { box-shadow: none; padding: 10mm 11mm; max-width: 100%; }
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
