let tournaments = [];
let seriesInlineCache = [];
let activeSeriesFilter = 'all';
let quickQuery = '';

const tournamentsList = document.getElementById('tournamentsList');
const seriesInlinePane = document.getElementById('seriesInlinePane');
const tournamentsPane = document.getElementById('tournamentsPane');
const createTournamentBtn = document.getElementById('createTournamentBtn');
const createTournamentModal = document.getElementById('createTournamentModal');
const createTournamentForm = document.getElementById('createTournamentForm');
if (createTournamentForm && !document.getElementById('createIsTeamTournament')) {
    const actionsEl = createTournamentForm.querySelector('.form-actions') || createTournamentForm.lastElementChild;
    const wrap = document.createElement('div');
    wrap.className = 'form-group';
    wrap.style.cssText = 'margin:8px 0 4px;padding:10px 12px;border-radius:8px;background:rgba(255,255,255,0.03);border:1px solid var(--line,rgba(255,255,255,0.08));';
    wrap.innerHTML = '<label style="display:flex;align-items:center;gap:10px;font-size:13px;font-weight:500;color:var(--tx-0);cursor:pointer;margin:0;"><input type="checkbox" id="createIsTeamTournament" style="width:16px;height:16px;accent-color:var(--acc);flex-shrink:0;"><span>Командный турнир (командный зачёт и разведение сокомандников)</span></label>';
    if (actionsEl && actionsEl.parentNode === createTournamentForm) createTournamentForm.insertBefore(wrap, actionsEl);
    else createTournamentForm.appendChild(wrap);
}
const closeModal = document.getElementById('closeModal');
const cancelBtn = document.getElementById('cancelBtn');

document.addEventListener('DOMContentLoaded', () => {
  loadTournaments();
  loadSeriesInline();
  setupEventListeners();
  setupNumberInputs();
  setupMainViewTabs();

  const qInp = document.getElementById('tournamentQuickSearch');
  if (qInp) {
    qInp.addEventListener('input', () => {
      quickQuery = qInp.value.trim().toLowerCase();
      renderTournaments();
    });
  }

  window.addEventListener('ml:series-filter-changed', (ev) => {
    activeSeriesFilter = (ev.detail && ev.detail.seriesId) || 'all';
    renderTournaments();
  });
  window.addEventListener('ml:series-updated', () => {
    loadTournaments();
    loadSeriesInline();
  });
  window.addEventListener('ml:series-refresh-silent', () => {
    loadSeriesInline();
  });
});

function setupMainViewTabs() {
  const tabs = document.querySelectorAll('[data-main-view]');
  const searchWrap = document.getElementById('tournamentsSearchWrap');
  const seriesActWrap = document.getElementById('seriesHeaderActWrap');
  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      const mode = tab.getAttribute('data-main-view');
      tabs.forEach(t => t.classList.toggle('active', t === tab));
      if (mode === 'series') {
        if (tournamentsPane) tournamentsPane.style.display = 'none';
        if (seriesInlinePane) seriesInlinePane.style.display = 'block';
        if (searchWrap) searchWrap.style.display = 'none';
        if (seriesActWrap) seriesActWrap.style.display = 'block';
        loadSeriesInline();
      } else {
        if (tournamentsPane) tournamentsPane.style.display = 'block';
        if (seriesInlinePane) seriesInlinePane.style.display = 'none';
        if (searchWrap) searchWrap.style.display = 'flex';
        if (seriesActWrap) seriesActWrap.style.display = 'none';
      }
    });
  });
}

async function loadSeriesInline() {
  if (!window.API || typeof API.getSeriesList !== 'function') return;
  try {
    seriesInlineCache = await API.getSeriesList();
    if (!Array.isArray(seriesInlineCache)) seriesInlineCache = [];
    const cntEl = document.getElementById('tabSeriesCount');
    if (cntEl) cntEl.textContent = String(seriesInlineCache.length);
    renderSeriesInlinePane();
  } catch (_) {}
}

function renderSeriesInlinePane() {
  if (!seriesInlinePane) return;
  if (!seriesInlineCache.length) {
    seriesInlinePane.innerHTML =
      '<div class="empty-state">' +
        '<p style="margin-bottom:12px;">У вас пока нет созданных кубковых серий или сезонов.</p>' +
        '<button type="button" class="btn btn-primary" id="inlineCreateFirstSeriesBtn">+ Создать первую серию сезона</button>' +
      '</div>';
    const b = document.getElementById('inlineCreateFirstSeriesBtn');
    if (b) b.onclick = () => window.MafLegendSeries && window.MafLegendSeries.open();
    return;
  }

  seriesInlinePane.innerHTML = '<div class="tournaments-list">' + seriesInlineCache.map(s => {
    const bestLbl = Number(s.count_best_stages) > 0 ? ('Лучшие ' + s.count_best_stages + ' эт.') : 'Все этапы';
    return '<div class="tournament-card" data-sid="' + UI.escapeHtml(s.id) + '">' +
      '<div class="tc-main">' +
        '<div class="tc-title-row">' +
          '<span class="status-dot warn"></span>' +
          '<h3>' + UI.escapeHtml(s.name) + '</h3>' +
        '</div>' +
        '<div class="tc-subline">' +
          '<span class="tc-sys">' + (s.scoring_system === 'msl' ? 'МСЛ' : 'BMF') + '</span>' +
          '<span class="tc-dot">·</span>' +
          '<span>Этапов: ' + (Number(s.tournaments_count) || 0) + '</span>' +
          '<span class="tc-dot">·</span>' +
          '<span>Игр: ' + (Number(s.confirmed_games_count) || 0) + '</span>' +
          '<span class="tc-dot">·</span>' +
          '<span>Топ-' + (Number(s.qualify_top_n) || 10) + ' (' + bestLbl + ')</span>' +
        '</div>' +
      '</div>' +
      '<div class="tc-right">' +
        '<button type="button" class="btn btn-secondary btn-sm open-series-cup" data-id="' + UI.escapeHtml(s.id) + '">Таблица и Финал</button>' +
      '</div>' +
    '</div>';
  }).join('') + '</div>';

  seriesInlinePane.querySelectorAll('[data-sid]').forEach(card => {
    card.onclick = () => window.MafLegendSeries && window.MafLegendSeries.openStandings(card.getAttribute('data-sid'));
  });
}

async function loadTournaments() {
  try {
    UI.showLoading(tournamentsList);
    tournaments = await API.getTournaments();
    window.allLoadedTournaments = tournaments;
    const cntEl = document.getElementById('tabTournamentsCount');
    if (cntEl) cntEl.textContent = String(tournaments.length);
    renderTournaments();
    window.dispatchEvent(new CustomEvent('ml:tournaments-loaded', { detail: tournaments }));
  } catch (error) {
    UI.showToast('Ошибка загрузки турниров', 'error');
  }
}

function renderTournaments() {
  const filtered = tournaments.filter(t => {
    if (activeSeriesFilter === '__standalone__' && t.series_id) return false;
    if (activeSeriesFilter !== 'all' && activeSeriesFilter !== '__standalone__' && t.series_id !== activeSeriesFilter) return false;
    if (quickQuery && !String(t.name || '').toLowerCase().includes(quickQuery) && !String(t.series_name || '').toLowerCase().includes(quickQuery)) return false;
    return true;
  });

  if (filtered.length === 0) {
    UI.showEmpty(tournamentsList, tournaments.length === 0
      ? 'Турниров пока нет. Нажмите «+ Новый турнир» или «Импорт».'
      : 'Нет турниров по выбранному фильтру.');
    return;
  }

  tournamentsList.innerHTML = filtered.map(tournament => {
    const sysLabel = tournament.scoring_system === 'msl' ? 'МСЛ' : 'BMF';
    const isActive = tournament.status === 'active';
    const weightNum = Number(tournament.stage_weight) || 1;
    const seriesBadge = tournament.series_name
      ? `<span class="status-pill warn" style="padding:1px 7px;font-size:11px;">${UI.escapeHtml(tournament.series_name)}${weightNum !== 1 ? ' · ×' + weightNum : ''}</span>`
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
            ${tournament.is_team_tournament ? `<span style="display:inline-flex;align-items:center;padding:1px 7px;border-radius:4px;background:rgba(255,255,255,0.07);border:1px solid rgba(255,255,255,0.14);color:var(--tx-0);font-size:11px;font-weight:600;">КОМАНДНЫЙ</span><span class="tc-dot">·</span>` : ''}<span class="tc-sys">${sysLabel}</span>
            <span class="tc-dot">·</span>
            <span style="display:inline-flex;align-items:center;gap:4px;"><svg class="ic" viewBox="0 0 24 24" style="width:12.5px;height:12.5px;color:var(--tx-2);"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>${tournament.total_games} игр</span>
            ${tournament.total_tables > 1 ? `<span class="tc-dot">·</span><span>${tournament.total_tables} ст.</span>` : ''}
            <span class="tc-dot">·</span>
            <span style="color: var(--tx-2); display:inline-flex; align-items:center; gap:4px;"><svg class="ic" viewBox="0 0 24 24" style="width:12.5px;height:12.5px;"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>${UI.formatDate(tournament.created_at)}</span>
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
  if (!UI.confirm(`Удалить турнир "${tournament.name}"? Все игры будут удалены!`)) return;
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
    is_team_tournament: Boolean(document.getElementById('createIsTeamTournament')?.checked),
        player_ids: []
  };
  try {
    const created = await API.createTournament(data);
    UI.showToast('Турнир создан');
    createTournamentModal.classList.remove('active');
    createTournamentForm.reset();
    if (created && created.id) {
      window.location.href = 'tournament.html?id=' + created.id;
      return;
    }
    loadTournaments();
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
