let tournaments = [];
let activeSeriesFilter = 'all';

const tournamentsList = document.getElementById('tournamentsList');
const createTournamentBtn = document.getElementById('createTournamentBtn');
const createTournamentModal = document.getElementById('createTournamentModal');
const createTournamentForm = document.getElementById('createTournamentForm');
const closeModal = document.getElementById('closeModal');
const cancelBtn = document.getElementById('cancelBtn');

document.addEventListener('DOMContentLoaded', () => {
    loadTournaments();
    setupEventListeners();
    setupNumberInputs();
    window.addEventListener('ml:series-filter-changed', (ev) => {
        activeSeriesFilter = (ev.detail && ev.detail.seriesId) || 'all';
        renderTournaments();
    });
    window.addEventListener('ml:series-updated', () => {
        loadTournaments();
    });
});

async function loadTournaments() {
    try {
        UI.showLoading(tournamentsList);
        tournaments = await API.getTournaments();
        window.allLoadedTournaments = tournaments;
        renderTournaments();
        window.dispatchEvent(new CustomEvent('ml:tournaments-loaded', { detail: tournaments }));
    } catch (error) {
        UI.showToast('Ошибка загрузки турниров', 'error');
        console.error(error);
    }
}

function renderTournaments() {
    const filtered = tournaments.filter(t => {
        if (activeSeriesFilter === 'all') return true;
        if (activeSeriesFilter === '__standalone__') return !t.series_id;
        return t.series_id === activeSeriesFilter;
    });

    if (filtered.length === 0) {
        UI.showEmpty(tournamentsList, activeSeriesFilter === 'all'
            ? 'Нет турниров. Создайте первый турнир!'
            : 'В выбранной серии пока нет этапов.');
        return;
    }

    tournamentsList.innerHTML = filtered.map(tournament => {
        const sysLabel = tournament.scoring_system === 'msl' ? 'МСЛ' : 'BMF';
        const isActive = tournament.status === 'active';
        const weightNum = Number(tournament.stage_weight) || 1;
        const seriesBadge = tournament.series_name
            ? `<span style="display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:4px;background:rgba(245,184,65,0.13);border:1px solid rgba(245,184,65,0.34);color:#FBBF24;font-size:11px;font-weight:600;">${UI.escapeHtml(tournament.series_name)}${weightNum !== 1 ? ' · ×' + weightNum : ''}</span><span class="tc-dot">·</span>`
            : '';
        return `
        <div class="tournament-card open-tournament" data-id="${tournament.id}">
            <div class="tc-main">
                <div class="tc-title-row">
                    <span class="status-dot ${isActive ? 'ok' : 'muted'}" title="${isActive ? 'Активен' : 'Завершён'}"></span>
                    <h3>${UI.escapeHtml(tournament.name)}</h3>
                </div>
                <div class="tc-subline">
                    ${seriesBadge}
                    <span class="tc-sys">${sysLabel}</span>
                    <span class="tc-dot">·</span>
                    <span>${tournament.total_games} игр</span>
                    ${tournament.total_tables > 1 ? `<span class="tc-dot">·</span><span>${tournament.total_tables} ст.</span>` : ''}
                    <span class="tc-dot">·</span>
                    <span style="color: var(--tx-2);">${UI.formatDate(tournament.created_at)}</span>
                </div>
            </div>
            <div class="tc-right">
                <button type="button" class="btn btn-ghost-danger delete-tournament" data-id="${tournament.id}" title="Удалить турнир">
                    <svg class="ic" viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                </button>
                <svg class="ic tc-chevron" viewBox="0 0 24 24"><path d="M9 18l6-6-6-6"/></svg>
            </div>
        </div>`;
    }).join('');

    document.querySelectorAll('.open-tournament').forEach(card => {
        card.addEventListener('click', (e) => {
            if (e.target.closest('.delete-tournament')) return;
            window.location.href = `tournament.html?id=${card.dataset.id}`;
        });
    });

    document.querySelectorAll('.delete-tournament').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteTournament(btn.dataset.id);
        });
    });
}

async function deleteTournament(tournamentId) {
    const tournament = tournaments.find(t => t.id === tournamentId);
    if (!tournament) return;

    if (!UI.confirm(`Удалить турнир "${tournament.name}"? Все игры будут удалены!`)) {
        return;
    }

    try {
        await API.deleteTournament(tournamentId);
        UI.showToast('Турнир удалён');
        loadTournaments();
        window.dispatchEvent(new CustomEvent('ml:series-refresh-silent'));
    } catch (error) {
        UI.showToast('Ошибка удаления турнира', 'error');
    }
}

createTournamentForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const presetSelVal = document.getElementById('createPresetSelect')?.value || '';
    const seriesSelVal = document.getElementById('createSeriesSelect')?.value || '';
    const data = {
        name: document.getElementById('tournamentName').value.trim(),
        scoring_system: document.getElementById('scoringSystem')?.value || 'bmf',
        total_games: parseInt(document.getElementById('totalGames').value, 10),
        total_tables: parseInt(document.getElementById('totalTables').value, 10),
        preset_id: presetSelVal,
        series_id: seriesSelVal || null,
        player_ids: []
    };

    try {
        await API.createTournament(data);
        UI.showToast('Турнир создан');
        createTournamentModal.classList.remove('active');
        createTournamentForm.reset();
        loadTournaments();
        window.dispatchEvent(new CustomEvent('ml:series-refresh-silent'));
    } catch (error) {
        UI.showToast('Ошибка создания турнира', 'error');
    }
});

createTournamentBtn.addEventListener('click', () => {
    const sSel = document.getElementById('createSeriesSelect');
    if (sSel && activeSeriesFilter && activeSeriesFilter !== 'all' && activeSeriesFilter !== '__standalone__') {
        sSel.value = activeSeriesFilter;
    }
    createTournamentModal.classList.add('active');
});

function setupEventListeners() {
    closeModal.addEventListener('click', () => createTournamentModal.classList.remove('active'));
    cancelBtn.addEventListener('click', () => createTournamentModal.classList.remove('active'));
    createTournamentModal.addEventListener('click', (e) => {
        if (e.target === createTournamentModal) createTournamentModal.classList.remove('active');
    });
}

function setupNumberInputs() {
    document.querySelectorAll('.btn-plus').forEach(btn => {
        btn.addEventListener('click', () => {
            const input = document.getElementById(btn.dataset.target);
            const max = parseInt(input.max, 10);
            const current = parseInt(input.value, 10);
            if (current < max) input.value = current + 1;
        });
    });
    document.querySelectorAll('.btn-minus').forEach(btn => {
        btn.addEventListener('click', () => {
            const input = document.getElementById(btn.dataset.target);
            const min = parseInt(input.min, 10);
            const current = parseInt(input.value, 10);
            if (current > min) input.value = current - 1;
        });
    });
}
