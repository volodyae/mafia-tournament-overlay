// Менеджер Серий турниров, кубкового зачёта сезона и генерации Гранд-финала (Подэтап 3.2)
(function() {
  let seriesList = [];
  let presetsList = [];
  let tournamentsList = [];
  let selectedFilter = 'all';
  let modalBack = null;
  let activeView = 'manage'; // 'manage' | 'standings'
  let activeSeriesId = '';
  let standingsData = null;

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function injectStyles() {
    if (document.getElementById('mlSeriesStyles')) return;
    const st = document.createElement('style');
    st.id = 'mlSeriesStyles';
    st.textContent = [
      '.mls-strip { display:flex; align-items:center; justify-content:space-between; gap:10px; flex-wrap:wrap; padding:8px 10px; background:#10131B; border:1px solid #1E2433; border-radius:10px; }',
      '.mls-pills { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }',
      '.mls-pill { height:30px; padding:0 11px; border-radius:7px; border:1px solid #242B3D; background:#151924; color:#CBD5E1; font-size:12px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:6px; transition:all .14s ease; }',
      '.mls-pill:hover { border-color:#3B4663; color:#fff; }',
      '.mls-pill.active { background:#F4F4F6; border-color:#F4F4F6; color:#090A0D; }',
      '.mls-pill.active .mls-pill-cnt { background:rgba(9,10,13,0.14); color:#090A0D; }',
      '.mls-pill-cnt { font-size:10.5px; color:#94A3B8; background:rgba(255,255,255,0.07); padding:1px 6px; border-radius:4px; }',
      '.mls-stand-btn { height:30px; padding:0 12px; border-radius:7px; border:1px solid rgba(255,255,255,0.16); background:#161922; color:#F4F4F6; font-size:12px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }',
      '.mls-stand-btn:hover { background:#1E222E; }',
      '.mls-back { position:fixed; inset:0; z-index:100045; background:rgba(0,0,0,0.80); backdrop-filter:blur(6px); display:none; align-items:center; justify-content:center; padding:16px; }',
      '.mls-back.open { display:flex; }',
      '.mls-modal { width:min(960px, 100%); max-height:92vh; background:#0D0F14; border:1px solid #242A3A; border-radius:12px; color:#F1F5F9; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 28px 70px rgba(0,0,0,0.80); }',
      '.mls-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:15px 20px; border-bottom:1px solid #1D2230; background:#11141C; }',
      '.mls-head h3 { margin:0; font-size:16px; font-weight:700; color:#F8FAFC; }',
      '.mls-sub { font-size:12px; color:#94A3B8; margin-top:2px; }',
      '.mls-close { width:32px; height:32px; border-radius:7px; border:1px solid #262C3D; background:#161A24; color:#94A3B8; cursor:pointer; font-size:18px; display:inline-flex; align-items:center; justify-content:center; }',
      '.mls-body { padding:18px 20px; overflow-y:auto; display:flex; flex-direction:column; gap:16px; }',
      '.mls-box { background:#121620; border:1px solid #23293A; border-radius:10px; padding:14px 16px; display:flex; flex-direction:column; gap:12px; }',
      '.mls-grid-4 { display:grid; grid-template-columns:1.6fr 0.8fr 0.8fr 0.9fr; gap:10px; align-items:end; }',
      '@media (max-width:780px) { .mls-grid-4 { grid-template-columns:1fr 1fr; } }',
      '.mls-field { display:flex; flex-direction:column; gap:5px; }',
      '.mls-field label { font-size:11.5px; color:#94A3B8; font-weight:500; }',
      '.mls-inp, .mls-sel { height:36px; border-radius:7px; border:1px solid #262D3F; background:#090B10; color:#F8FAFC; padding:0 10px; font-size:13px; }',
      '.mls-card { background:#12151E; border:1px solid #222736; border-radius:10px; padding:14px 16px; display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }',
      '.mls-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }',
      '.mls-btn { height:32px; padding:0 11px; border-radius:6px; border:1px solid #283044; background:#171C28; color:#E2E8F0; font-size:12px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:6px; }',
      '.mls-btn:hover { border-color:#3E4966; color:#fff; }',
      '.mls-btn-gold { background:#F4F4F6; border-color:#F4F4F6; color:#090A0D; }',
      '.mls-btn-gold:hover { background:#FFFFFF; color:#090A0D; }',
      '.mls-btn-pri { background:#F4F4F6; border-color:#F4F4F6; color:#090A0D; }',
      '.mls-btn-pri:hover { background:#FFFFFF; }',
      '.mls-table-wrap { overflow-x:auto; border:1px solid #202636; border-radius:10px; background:#0B0D12; }',
      '.mls-table { width:100%; border-collapse:collapse; font-size:12.5px; font-variant-numeric:tabular-nums; }',
      '.mls-table th { text-align:left; padding:10px 10px; background:#121620; color:#94A3B8; font-size:11px; text-transform:uppercase; letter-spacing:0.05em; border-bottom:1px solid #202636; white-space:nowrap; }',
      '.mls-table td { padding:9px 10px; border-bottom:1px solid #181C28; color:#E2E8F0; white-space:nowrap; }',
      '.mls-table tr.is-qual { background:rgba(34,197,94,0.05); }',
      '.mls-table tr.is-cutoff td { border-bottom:2px solid rgba(245,184,65,0.55); }',
      '.mls-rank { display:inline-flex; width:24px; height:24px; border-radius:6px; align-items:center; justify-content:center; font-weight:700; font-size:12px; background:#181D2A; color:#94A3B8; }',
      '.mls-rank.is-qual { background:rgba(245,184,65,0.18); color:#FBBF24; border:1px solid rgba(245,184,65,0.38); }',
      '.mls-ava { width:26px; height:28px; border-radius:5px; object-fit:cover; background:#161A24; vertical-align:middle; margin-right:8px; }',
      '.mls-dropped { opacity:0.42; text-decoration:line-through; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  async function refreshSeriesData() {
    if (!window.API || typeof API.getSeriesList !== 'function') return;
    try {
      seriesList = await API.getSeriesList();
      if (!Array.isArray(seriesList)) seriesList = [];
      populateCreateDropdown();
      renderFilterStrip();
    } catch (_) {}
  }

  function populateCreateDropdown() {
    const sel = document.getElementById('createSeriesSelect');
    if (!sel) return;
    sel.innerHTML = '<option value="">— Отдельный турнир вне серии —</option>' +
      seriesList.map(s => '<option value="' + esc(s.id) + '">' + esc(s.name) + ' (' + (s.scoring_system === 'msl' ? 'МСЛ' : 'BMF') + ')</option>').join('');
  }

  function renderFilterStrip() {
    const bar = document.getElementById('seriesFilterBar');
    if (!bar) return;
    injectStyles();
    if (!seriesList.length) {
      bar.style.display = 'none';
      return;
    }
    bar.style.display = 'block';
    const allT = window.allLoadedTournaments || [];
    const standaloneCnt = allT.filter(t => !t.series_id).length;
    const activeSeriesObj = seriesList.find(s => s.id === selectedFilter);

    bar.innerHTML =
      '<div class="mls-strip">' +
        '<div class="mls-pills">' +
          '<button type="button" class="mls-pill' + (selectedFilter === 'all' ? ' active' : '') + '" data-sf="all">Все турниры <span class="mls-pill-cnt">' + allT.length + '</span></button>' +
          seriesList.map(s =>
            '<button type="button" class="mls-pill' + (selectedFilter === s.id ? ' active' : '') + '" data-sf="' + esc(s.id) + '">' +
              esc(s.name) + ' <span class="mls-pill-cnt">' + (Number(s.tournaments_count) || 0) + ' эт.</span>' +
            '</button>'
          ).join('') +
          '<button type="button" class="mls-pill' + (selectedFilter === '__standalone__' ? ' active' : '') + '" data-sf="__standalone__">Вне серий <span class="mls-pill-cnt">' + standaloneCnt + '</span></button>' +
        '</div>' +
        (activeSeriesObj ? (
          '<div style="display:flex;gap:6px;align-items:center;">' +
            '<button type="button" class="mls-stand-btn" id="mlsQuickStandingsBtn">Таблица сезона и Гранд-финал</button>' +
          '</div>'
        ) : '') +
      '</div>';

    bar.querySelectorAll('[data-sf]').forEach(b => {
      b.onclick = () => {
        selectedFilter = b.dataset.sf;
        renderFilterStrip();
        window.dispatchEvent(new CustomEvent('ml:series-filter-changed', { detail: { seriesId: selectedFilter } }));
      };
    });
    const qsBtn = bar.querySelector('#mlsQuickStandingsBtn');
    if (qsBtn && activeSeriesObj) {
      qsBtn.onclick = () => openStandingsView(activeSeriesObj.id);
    }
  }

  async function ensureModalShell() {
    injectStyles();
    if (!modalBack) {
      modalBack = document.createElement('div');
      modalBack.className = 'mls-back';
      document.body.appendChild(modalBack);
      modalBack.addEventListener('click', (e) => { if (e.target === modalBack) modalBack.classList.remove('open'); });
    }
    const [sRes, pRes, tRes] = await Promise.all([
      API.getSeriesList().catch(() => []),
      API.getPresets ? API.getPresets().catch(() => []) : Promise.resolve([]),
      API.getTournaments().catch(() => [])
    ]);
    seriesList = Array.isArray(sRes) ? sRes : [];
    presetsList = Array.isArray(pRes) ? pRes : [];
    tournamentsList = Array.isArray(tRes) ? tRes : [];
  }

  function renderManageView() {
    activeView = 'manage';
    const presetOpts = '<option value="">Основной пресет клуба (авто)</option>' +
      presetsList.map(p => '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>').join('') +
      '<option value="__none__">Без привязки пресета</option>';

    const listHtml = seriesList.length ? seriesList.map(s => {
      const bestTxt = Number(s.count_best_stages) > 0 ? ('Лучшие ' + s.count_best_stages + ' эт.') : 'Все этапы';
      return '<div class="mls-card">' +
        '<div>' +
          '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
            '<strong style="font-size:15px;color:#F8FAFC;">' + esc(s.name) + '</strong>' +
            '<span class="mls-pill-cnt">' + (s.scoring_system === 'msl' ? 'МСЛ' : 'BMF') + '</span>' +
            '<span class="mls-pill-cnt">Проход: Топ-' + (Number(s.qualify_top_n) || 10) + '</span>' +
            '<span class="mls-pill-cnt">Зачёт: ' + bestTxt + '</span>' +
            (s.preset_name ? '<span class="mls-pill-cnt">Пресет: ' + esc(s.preset_name) + '</span>' : '') +
          '</div>' +
          '<div style="font-size:12px;color:#94A3B8;margin-top:4px;">Турниров в серии: <strong style="color:#E2E8F0;">' + (Number(s.tournaments_count) || 0) + '</strong> · Подтверждено игр: <strong style="color:#E2E8F0;">' + (Number(s.confirmed_games_count) || 0) + '</strong></div>' +
        '</div>' +
        '<div class="mls-actions">' +
          '<button type="button" class="mls-btn mls-btn-gold" data-act="standings" data-id="' + esc(s.id) + '"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="margin-right:5px;vertical-align:-2px;"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>Таблица сезона и Финал</button>' +
          '<button type="button" class="mls-btn" data-act="sync-dossier" data-id="' + esc(s.id) + '" title="Собрать полное ТВ-досье по всем играм этой серии для показа в Студии">Обновить ТВ-досье</button>' +
          '<button type="button" class="mls-btn" data-act="delete" data-id="' + esc(s.id) + '" style="color:#FCA5A5;">Удалить</button>' +
        '</div>' +
      '</div>';
    }).join('') : '<div style="text-align:center;padding:28px;border:1px dashed #252C3D;border-radius:10px;color:#94A3B8;font-size:13px;">Серий пока нет. Создайте сезон выше (например, «Капитанский стол 6.0»), привязывайте к нему отборочные турниры и выводите сводный кубковый зачёт и Гранд-финал в 1 клик.</div>';

    modalBack.innerHTML =
      '<div class="mls-modal">' +
        '<div class="mls-head">' +
          '<div style="display:flex;align-items:center;"><h3>Серии и сезоны</h3><span class="ml-help" tabindex="0" data-tip="Объединяйте отборочные турниры в один сезон для автоматического подсчёта кубкового рейтинга и формирования Финала.">?</span></div>' +
          '<button type="button" class="mls-close" id="mlsCloseX">&times;</button>' +
        '</div>' +
        '<div class="mls-body">' +
          '<div class="mls-box">' +
            '<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#CBD5E1;">Создать новую серию / сезон</div>' +
            '<div class="mls-grid-4">' +
              '<div class="mls-field"><label>Название сезона / лиги</label><input type="text" id="mlsNewName" class="mls-inp" placeholder="Капитанский стол 6.0"></div>' +
              '<div class="mls-field"><label>Система оценки</label><select id="mlsNewSys" class="mls-sel"><option value="bmf">BMF</option><option value="msl">МСЛ</option></select></div>' +
              '<div class="mls-field"><label>Квота в Финал (Топ-N)</label><input type="number" id="mlsNewTop" class="mls-inp" min="2" max="60" value="10"></div>' +
              '<div class="mls-field"><label>Лучших этапов в зачёт (0 = все)</label><input type="number" id="mlsNewBest" class="mls-inp" min="0" max="50" value="0"></div>' +
            '</div>' +
            '<div style="display:flex;flex-wrap:wrap;gap:10px;align-items:flex-end;">' +
              '<div class="mls-field" style="flex:1 1 220px;min-width:0;"><label>Шаблон оформления для турниров серии</label><select id="mlsNewPreset" class="mls-sel" style="width:100%;">' + presetOpts + '</select></div>' +
              '<button type="button" class="btn btn-primary" id="mlsCreateBtn" style="height:38px;flex:1 0 160px;">+ Создать серию</button>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:10px;">' + listHtml + '</div>' +
        '</div>' +
      '</div>';

    modalBack.querySelector('#mlsCloseX').onclick = () => modalBack.classList.remove('open');
    modalBack.querySelector('#mlsCreateBtn').onclick = async (ev) => {
      const btn = ev.currentTarget;
      const name = modalBack.querySelector('#mlsNewName')?.value.trim() || '';
      if (!name) return UI.showToast('Введите название серии', 'error');
      try {
        btn.disabled = true;
        await API.createSeries({
          name,
          scoring_system: modalBack.querySelector('#mlsNewSys')?.value || 'bmf',
          qualify_top_n: parseInt(modalBack.querySelector('#mlsNewTop')?.value, 10) || 10,
          count_best_stages: parseInt(modalBack.querySelector('#mlsNewBest')?.value, 10) || 0,
          preset_id: modalBack.querySelector('#mlsNewPreset')?.value || ''
        });
        UI.showToast('Серия «' + name + '» создана');
        await ensureModalShell();
        populateCreateDropdown();
        renderFilterStrip();
        renderManageView();
      } catch (err) {
        UI.showToast('Ошибка: ' + err.message, 'error');
      } finally {
        btn.disabled = false;
      }
    };

    modalBack.querySelectorAll('[data-act]').forEach(btn => {
      btn.onclick = async () => {
        const act = btn.dataset.act;
        const sid = btn.dataset.id;
        if (act === 'standings') {
          await openStandingsView(sid);
        } else if (act === 'sync-dossier') {
          try {
            btn.disabled = true;
            const res = await API.syncInternalSeriesAnalytics(sid);
            UI.showToast('ТВ-досье серии обновлено (' + res.games_count + ' игр). Откройте «Статистика серии» для вывода в Студию!');
          } catch (err) {
            UI.showToast(err.message || 'Ошибка синхронизации досье', 'error');
          } finally {
            btn.disabled = false;
          }
        } else if (act === 'delete') {
          if (!confirm('Удалить оболочку серии? Все входящие в неё турниры и игры останутся в сохранности.')) return;
          try {
            await API.deleteSeries(sid);
            if (selectedFilter === sid) selectedFilter = 'all';
            await ensureModalShell();
            populateCreateDropdown();
            renderFilterStrip();
            window.dispatchEvent(new CustomEvent('ml:series-updated'));
            renderManageView();
          } catch (err) {
            UI.showToast(err.message, 'error');
          }
        }
      };
    });
  }

  async function openStandingsView(seriesId) {
    await ensureModalShell();
    activeSeriesId = seriesId;
    activeView = 'standings';
    modalBack.classList.add('open');
    modalBack.innerHTML = '<div class="mls-modal"><div class="mls-body" style="text-align:center;padding:42px;">Расчёт кубкового зачёта серии...</div></div>';
    try {
      standingsData = await API.getSeriesStandings(seriesId);
      renderStandingsView();
    } catch (err) {
      UI.showToast('Ошибка загрузки зачёта: ' + err.message, 'error');
      renderManageView();
    }
  }

  function renderStandingsView() {
    const { series, stages, standings } = standingsData;
    const topQuota = Number(series.qualify_top_n) || 10;

    const unboundTournaments = tournamentsList.filter(t => t.series_id !== series.id);
    const attachOpts = '<option value="">+ Привязать существующий турнир к этой серии...</option>' +
      unboundTournaments.map(t => '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>').join('');

    const stageHeaders = stages.map((st, idx) =>
      '<th title="' + esc(st.name) + '"><a href="tournament.html?id=' + esc(st.id) + '" style="color:#CBD5E1;text-decoration:none;">Эт. ' + (idx + 1) + (Number(st.stage_weight) !== 1 ? ' ×' + Number(st.stage_weight) : '') + '</a></th>'
    ).join('');

    const rowsHtml = standings.length ? standings.map((p, idx) => {
      const isCutoffLine = (idx + 1) === topQuota;
      const cls = (p.qualified ? 'is-qual ' : '') + (isCutoffLine ? 'is-cutoff' : '');
      const ava = p.photo_url ? '<img class="mls-ava" src="' + esc(p.photo_url) + '" alt="">' : '';
      const stageCells = stages.map(st => {
        const cell = p.stage_scores[st.id];
        if (!cell) return '<td style="color:#475569;">—</td>';
        const isCounted = p.counted_stage_ids.includes(st.id);
        return '<td class="' + (isCounted ? '' : 'mls-dropped') + '">' + cell.weighted.toFixed(2) + '</td>';
      }).join('');

      return '<tr class="' + cls + '">' +
        '<td><span class="mls-rank' + (p.qualified ? ' is-qual' : '') + '">' + p.rank + '</span></td>' +
        '<td>' + ava + '<strong>' + esc(p.nickname) + '</strong></td>' +
        '<td style="font-weight:700;color:#FBBF24;font-size:13.5px;">' + p.series_score.toFixed(2) + '</td>' +
        '<td>' + p.total_extra.toFixed(2) + '</td>' +
        '<td>' + p.games_played + ' (' + p.stages_played + ' эт.)</td>' +
        '<td>' + p.wins + ' (' + p.win_rate + '%)</td>' +
        stageCells +
      '</tr>';
    }).join('') : '<tr><td colspan="' + (6 + stages.length) + '" style="text-align:center;padding:28px;color:#94A3B8;">В привязанных турнирах пока нет подтверждённых игр. Привяжите этапы или завершите первую игру.</td></tr>';

    modalBack.innerHTML =
      '<div class="mls-modal">' +
        '<div class="mls-head">' +
          '<div style="display:flex;align-items:center;gap:10px;">' +
            '<button type="button" class="mls-btn" id="mlsBackToListBtn">&larr; Все серии</button>' +
            '<div><h3>' + esc(series.name) + ' — Кубковый зачёт</h3><div class="mls-sub">Этапов: ' + stages.length + ' · Проходная зона Гранд-финала: Топ-' + topQuota + (Number(series.count_best_stages) > 0 ? (' · В зачёт идут лучшие ' + series.count_best_stages + ' этапов') : '') + '</div></div>' +
          '</div>' +
          '<button type="button" class="mls-close" id="mlsCloseX">&times;</button>' +
        '</div>' +
        '<div class="mls-body">' +
          '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">' +
            '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">' +
              '<select id="mlsQuickAttachSel" class="mls-sel" style="max-width:300px;">' + attachOpts + '</select>' +
              '<button type="button" class="mls-btn" id="mlsSyncDossierBtn">Обновить ТВ-досье серии</button>' +
            '</div>' +
            '<div style="display:flex;gap:8px;align-items:center;">' +
              '<button type="button" class="mls-btn mls-btn-pri" id="mlsCreateGrandFinalBtn">Сформировать Гранд-финал (Топ-' + topQuota + ')</button>' +
            '</div>' +
          '</div>' +
          '<div class="mls-table-wrap">' +
            '<table class="mls-table">' +
              '<thead><tr><th>#</th><th>Игрок</th><th>Сумма</th><th>Доп</th><th>Игр</th><th>Побед</th>' + stageHeaders + '</tr></thead>' +
              '<tbody>' + rowsHtml + '</tbody>' +
            '</table>' +
          '</div>' +
        '</div>' +
      '</div>';

    modalBack.querySelector('#mlsCloseX').onclick = () => modalBack.classList.remove('open');
    modalBack.querySelector('#mlsBackToListBtn').onclick = () => renderManageView();

    const attachSel = modalBack.querySelector('#mlsQuickAttachSel');
    if (attachSel) {
      attachSel.onchange = async () => {
        const tid = attachSel.value;
        if (!tid) return;
        try {
          await API.updateTournament(tid, { series_id: series.id });
          UI.showToast('Турнир добавлен в серию');
          window.dispatchEvent(new CustomEvent('ml:series-updated'));
          await openStandingsView(series.id);
        } catch (err) {
          UI.showToast(err.message, 'error');
        }
      };
    }

    const syncBtn = modalBack.querySelector('#mlsSyncDossierBtn');
    if (syncBtn) {
      syncBtn.onclick = async () => {
        try {
          syncBtn.disabled = true;
          const res = await API.syncInternalSeriesAnalytics(series.id);
          UI.showToast('ТВ-досье серии собрано по ' + res.games_count + ' играм!');
        } catch (err) {
          UI.showToast(err.message, 'error');
        } finally {
          syncBtn.disabled = false;
        }
      };
    }

    const gfBtn = modalBack.querySelector('#mlsCreateGrandFinalBtn');
    if (gfBtn) {
      gfBtn.onclick = async () => {
        if (!standings.length) return UI.showToast('В серии ещё нет сыгранных игр для отбора финалистов', 'error');
        const defGames = topQuota > 10 ? 20 : 10;
        const gPrompt = prompt('Количество игр в Гранд-финале (при 12 участниках автоматически включится отсев после 12-й игры):', String(defGames));
        if (gPrompt === null) return;
        try {
          gfBtn.disabled = true;
          const res = await API.createSeriesGrandFinal(series.id, {
            top_n: topQuota,
            total_games: parseInt(gPrompt, 10) || defGames
          });
          UI.showToast('Гранд-финал создан! Переходим в турнир...');
          setTimeout(() => { window.location.href = 'tournament.html?id=' + res.tournament_id; }, 450);
        } catch (err) {
          UI.showToast(err.message, 'error');
        } finally {
          gfBtn.disabled = false;
        }
      };
    }
  }

  async function openManager() {
    await ensureModalShell();
    renderManageView();
    modalBack.classList.add('open');
  }

  document.addEventListener('DOMContentLoaded', () => {
    refreshSeriesData();
    window.addEventListener('ml:tournaments-loaded', () => renderFilterStrip());
    window.addEventListener('ml:series-refresh-silent', () => refreshSeriesData());

    const openBtn = document.getElementById('openSeriesManagerBtn');
    if (openBtn) openBtn.addEventListener('click', () => openManager());
  });

  window.MafLegendSeries = {
    open: openManager,
    openStandings: openStandingsView,
    refresh: refreshSeriesData
  };
})();
