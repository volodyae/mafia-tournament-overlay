// Модуль импорта турниров, составов и рассадок (Shiffer.info / MafiaUniverse / Таблица)
// Дизайн: строгая геометрия Linear/Vercel (радиусы 6px/10px, чистые 1.5px SVG, без эмодзи)
(function () {
  const STYLE_ID = 'ml-import-modal-styles';
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = `
      .ml-imp-modal .modal-content {
        max-width: 820px;
        width: calc(100vw - 24px);
        max-height: calc(100vh - 36px);
        display: flex;
        flex-direction: column;
        border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.1);
        background: #0d0e11;
        box-shadow: 0 24px 64px rgba(0,0,0,0.7);
        padding: 0;
        overflow: hidden;
      }
      .ml-imp-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 16px 20px;
        border-bottom: 1px solid rgba(255,255,255,0.08);
      }
      .ml-imp-head h3 { margin: 0; font-size: 16px; font-weight: 600; letter-spacing: -0.01em; color: #f4f4f6; }
      .ml-imp-sub { font-size: 12px; color: #8a8f98; margin-top: 2px; }
      .ml-imp-body {
        padding: 18px 20px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .ml-imp-source-box { display: flex; flex-direction: column; gap: 8px; }
      .ml-imp-source-row { display: flex; gap: 8px; align-items: flex-start; }
      .ml-imp-textarea {
        flex: 1;
        min-height: 42px;
        max-height: 150px;
        resize: vertical;
        padding: 9px 12px;
        border-radius: 6px;
        border: 1px solid rgba(255,255,255,0.12);
        background: #14161a;
        color: #f4f4f6;
        font-family: inherit;
        font-size: 13px;
        line-height: 1.45;
      }
      .ml-imp-textarea:focus { outline: none; border-color: #f5a623; }
      .ml-imp-btn {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        height: 38px;
        padding: 0 14px;
        border-radius: 6px;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
        border: 1px solid rgba(255,255,255,0.12);
        background: #181a1f;
        color: #e5e7eb;
        white-space: nowrap;
        transition: background 0.15s, border-color 0.15s;
      }
      .ml-imp-btn:hover { background: #20232a; border-color: rgba(255,255,255,0.2); }
      .ml-imp-btn-primary { background: #f5a623; border-color: #f5a623; color: #111215; font-weight: 600; }
      .ml-imp-btn-primary:hover { background: #ffb53a; border-color: #ffb53a; }
      .ml-imp-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .ml-imp-hint { font-size: 12px; color: #7d828c; line-height: 1.4; }
      .ml-imp-meta-grid {
        display: grid;
        grid-template-columns: 1fr 120px 100px 100px;
        gap: 10px;
        padding: 12px;
        border-radius: 8px;
        border: 1px solid rgba(255,255,255,0.08);
        background: #121418;
      }
      .ml-imp-field label { display: block; font-size: 11px; color: #8a8f98; margin-bottom: 4px; text-transform: uppercase; letter-spacing: 0.04em; }
      .ml-imp-input, .ml-imp-select {
        width: 100%;
        height: 34px;
        padding: 0 10px;
        border-radius: 6px;
        border: 1px solid rgba(255,255,255,0.12);
        background: #0d0e11;
        color: #f4f4f6;
        font-size: 13px;
        font-variant-numeric: tabular-nums;
      }
      .ml-imp-stats {
        display: flex;
        flex-wrap: wrap;
        gap: 16px;
        align-items: center;
        justify-content: space-between;
        padding: 10px 12px;
        border-radius: 6px;
        background: #13151a;
        border: 1px solid rgba(255,255,255,0.07);
        font-size: 12.5px;
        color: #c6cad2;
        font-variant-numeric: tabular-nums;
      }
      .ml-imp-stat-items { display: flex; flex-wrap: wrap; gap: 14px; }
      .ml-imp-table-wrap {
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 8px;
        overflow: hidden;
      }
      .ml-imp-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .ml-imp-table th {
        text-align: left;
        padding: 8px 12px;
        font-size: 11px;
        font-weight: 600;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #8a8f98;
        background: #13151a;
        border-bottom: 1px solid rgba(255,255,255,0.08);
      }
      .ml-imp-table td {
        padding: 7px 12px;
        border-bottom: 1px solid rgba(255,255,255,0.05);
        vertical-align: middle;
      }
      .ml-imp-table tr:last-child td { border-bottom: none; }
      .ml-imp-badge {
        display: inline-block;
        padding: 2px 7px;
        border-radius: 4px;
        font-size: 11px;
        font-weight: 500;
        border: 1px solid transparent;
      }
      .ml-badge-exact { background: rgba(16,185,129,0.1); color: #34d399; border-color: rgba(16,185,129,0.22); }
      .ml-badge-phonetic { background: rgba(245,166,35,0.12); color: #fbbf24; border-color: rgba(245,166,35,0.28); }
      .ml-badge-new { background: rgba(148,163,184,0.1); color: #cbd5e1; border-color: rgba(148,163,184,0.2); }
      .ml-imp-player-cell { display: flex; align-items: center; gap: 8px; }
      .ml-imp-ava {
        width: 24px;
        height: 30px;
        border-radius: 4px;
        object-fit: cover;
        background: #1c1f26;
        border: 1px solid rgba(255,255,255,0.1);
        flex-shrink: 0;
      }
      .ml-imp-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 14px 20px;
        border-top: 1px solid rgba(255,255,255,0.08);
        background: #101216;
      }
      .ml-imp-checks { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12.5px; color: #b6bbc4; }
      .ml-imp-checks label { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
      @media (max-width: 720px) {
        .ml-imp-meta-grid { grid-template-columns: 1fr 1fr; }
        .ml-imp-source-row { flex-direction: column; }
        .ml-imp-source-row .ml-imp-btn { width: 100%; justify-content: center; }
      }
    `;
    document.head.appendChild(st);
  }

  const esc = (s) => (window.UI && UI.escapeHtml) ? UI.escapeHtml(String(s ?? '')) : String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let allDbPlayers = [];
  let currentPreview = null;
  let currentMode = 'create';
  let currentTargetTournamentId = null;
  let onSuccessCallback = null;

  function ensureModalDom() {
    let el = document.getElementById('mlImportModal');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'mlImportModal';
    el.className = 'modal ml-imp-modal';
    el.innerHTML = `
      <div class="modal-content">
        <div class="ml-imp-head">
          <div>
            <h3 id="mlImpTitle">Импорт турнира и состава</h3>
            <div class="ml-imp-sub" id="mlImpSubtitle">Shiffer.info, MafiaUniverse.org или таблица рассадки</div>
          </div>
          <button class="close-btn" id="mlImpCloseBtn" type="button">&times;</button>
        </div>
        <div class="ml-imp-body">
          <div class="ml-imp-source-box">
            <div class="ml-imp-source-row">
              <textarea id="mlImpInput" class="ml-imp-textarea" rows="2" placeholder="Ссылка (Shiffer / MafiaUniverse), либо скопированная страница «Игры» (Ctrl+A -> Ctrl+C), либо таблица рассадки..."></textarea>
              <input type="file" id="mlImpFileInput" accept=".html,.htm,.txt" style="display:none;">
              <button type="button" class="ml-imp-btn" id="mlImpFileBtn" title="Загрузить сохранённую HTML-страницу вкладки «Игры» с MafiaUniverse (.html / .txt)">HTML / Файл</button>
              <button type="button" class="ml-imp-btn ml-imp-btn-primary" id="mlImpParseBtn">Загрузить превью</button>
            </div>
            <div class="ml-imp-hint">Поддерживает ссылки Shiffer.info, MafiaUniverse, выделение закрытой вкладки «Игры» (Ctrl+A / Ctrl+U) и HTML-файлы. Автоматически связывает фонетические ники (Bender / Бендер, Kёln / Кёльн, SiD / SID).</div>
          </div>
          <div id="mlImpPreviewArea" style="display:none; flex-direction:column; gap:14px;"></div>
        </div>
        <div class="ml-imp-foot" id="mlImpFooter" style="display:none;">
          <div class="ml-imp-checks" id="mlImpChecks"></div>
          <div style="display:flex; gap:8px;">
            <button type="button" class="ml-imp-btn" id="mlImpCancelBtn">Отмена</button>
            <button type="button" class="ml-imp-btn ml-imp-btn-primary" id="mlImpExecuteBtn">Импортировать</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(el);

    const close = () => el.classList.remove('active');
    el.querySelector('#mlImpCloseBtn').addEventListener('click', close);
    el.querySelector('#mlImpCancelBtn').addEventListener('click', close);
    el.addEventListener('click', (e) => { if (e.target === el) close(); });

    const fileInp = el.querySelector('#mlImpFileInput');
    el.querySelector('#mlImpFileBtn').addEventListener('click', () => fileInp.click());
    fileInp.addEventListener('change', async () => {
      const f = fileInp.files && fileInp.files[0];
      if (!f) return;
      const txt = await f.text();
      el.querySelector('#mlImpInput').value = txt;
      fileInp.value = '';
      runPreview();
    });
    el.querySelector('#mlImpParseBtn').addEventListener('click', runPreview);
    el.querySelector('#mlImpExecuteBtn').addEventListener('click', runExecute);
    return el;
  }

  async function openImportModal({ mode = 'create', tournamentId = null, tournamentName = '', onSuccess = null } = {}) {
    currentMode = mode;
    currentTargetTournamentId = tournamentId;
    onSuccessCallback = onSuccess;
    currentPreview = null;

    const el = ensureModalDom();
    el.querySelector('#mlImpTitle').textContent = mode === 'into_existing'
      ? `Импорт состава и рассадки в «${tournamentName || 'турнир'}»`
      : 'Импорт нового турнира по ссылке или списку';
    el.querySelector('#mlImpExecuteBtn').textContent = mode === 'into_existing'
      ? 'Загрузить в турнир'
      : 'Создать турнир';
    el.querySelector('#mlImpPreviewArea').style.display = 'none';
    el.querySelector('#mlImpFooter').style.display = 'none';
    el.classList.add('active');

    try {
      allDbPlayers = await API.getPlayers();
    } catch (_) {
      allDbPlayers = [];
    }
  }

  function badgeForMatch(type) {
    if (type === 'exact') return '<span class="ml-imp-badge ml-badge-exact">В базе (точно)</span>';
    if (type === 'alias' || type === 'homoglyph') return '<span class="ml-imp-badge ml-badge-exact">В базе (алиас)</span>';
    if (type === 'phonetic' || type === 'fuzzy') return '<span class="ml-imp-badge ml-badge-phonetic">Фонетика RU/EN</span>';
    return '<span class="ml-imp-badge ml-badge-new">Новый игрок</span>';
  }

  async function runPreview() {
    const inputEl = document.getElementById('mlImpInput');
    const btn = document.getElementById('mlImpParseBtn');
    const val = inputEl.value.trim();
    if (!val) {
      UI.showToast('Вставьте ссылку или текст для импорта', 'error');
      return;
    }
    btn.disabled = true;
    const origText = btn.textContent;
    btn.textContent = 'Анализ...';
    try {
      currentPreview = await API.previewTournamentImport(val);
      renderPreview();
    } catch (err) {
      UI.showToast(err.message || 'Ошибка загрузки превью', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  function renderPreview() {
    const area = document.getElementById('mlImpPreviewArea');
    const foot = document.getElementById('mlImpFooter');
    const checks = document.getElementById('mlImpChecks');
    if (!currentPreview) return;

    const t = currentPreview.tournament;
    const st = currentPreview.stats;

    const metaHtml = currentMode === 'create' ? `
      <div class="ml-imp-meta-grid">
        <div class="ml-imp-field">
          <label>Название турнира</label>
          <input type="text" id="mlImpMetaName" class="ml-imp-input" value="${esc(t.name)}">
        </div>
        <div class="ml-imp-field">
          <label>Система</label>
          <select id="mlImpMetaSys" class="ml-imp-select">
            <option value="bmf" ${t.scoring_system === 'bmf' ? 'selected' : ''}>BMF</option>
            <option value="msl" ${t.scoring_system === 'msl' ? 'selected' : ''}>МСЛ</option>
          </select>
        </div>
        <div class="ml-imp-field">
          <label>Туров (игр)</label>
          <input type="number" id="mlImpMetaGames" class="ml-imp-input" min="1" max="200" value="${Number(t.total_games) || 5}">
        </div>
        <div class="ml-imp-field">
          <label>Столов</label>
          <input type="number" id="mlImpMetaTables" class="ml-imp-input" min="1" max="30" value="${Number(t.total_tables) || 1}">
        </div>
        <div class="ml-imp-field" style="grid-column: span 2;">
          <label>Серия / сезон (опционально)</label>
          <select id="mlImpMetaSeries" class="ml-imp-select">
            <option value="">— Отдельный турнир вне серии —</option>
          </select>
        </div>
        <div class="ml-imp-field" style="grid-column: span 2;">
          <label>Пресет оформления и ТВ-сцен</label>
          <select id="mlImpMetaPreset" class="ml-imp-select">
            <option value="">Основной пресет клуба (авто)</option>
            <option value="__none__">Чистый эталон без пресета</option>
          </select>
        </div>
      </div>
    ` : '';

    const optionsHtml = [
      '<option value="">+ Создать как нового игрока</option>',
      '<option value="__skip__">✕ Пропустить (не импортировать)</option>'
    ]
      .concat(allDbPlayers.map(p => `<option value="${esc(p.id)}">${esc(p.nickname)}${p.photo_url ? ' (есть фото)' : ''}</option>`))
      .join('');

    const rowsHtml = currentPreview.players.map((p, idx) => {
      const matchedId = p.matched_player ? p.matched_player.id : '';
      const photo = p.matched_player?.photo_url || p.remote_photo_url || '';
      const avaTag = photo
        ? `<img class="ml-imp-ava" src="${esc(photo)}" alt="">`
        : `<span class="ml-imp-ava" style="display:inline-block;"></span>`;
      return `
        <tr data-idx="${idx}">
          <td>
            <div class="ml-imp-player-cell">
              ${avaTag}
              <div>
                <div style="font-weight:500; color:#f4f4f6;">${esc(p.clean_nickname)}</div>
                ${p.team_name ? `<div style="font-size:11px; color:#8a8f98;">${esc(p.team_name)}</div>` : ''}
              </div>
            </div>
          </td>
          <td class="ml-match-status">${badgeForMatch(p.match_type)}</td>
          <td>
            <select class="ml-imp-select ml-player-bind-select" data-idx="${idx}" data-init-id="${esc(matchedId)}">
              ${optionsHtml}
            </select>
          </td>
        </tr>
      `;
    }).join('');

    const noticeHtml = currentPreview.notice ? `<div style="padding:9px 12px; border-radius:6px; border:1px solid rgba(245,166,35,0.28); background:rgba(245,166,35,0.08); color:#e5c07b; font-size:12px; line-height:1.45;">${esc(currentPreview.notice)}</div>` : '';
    area.innerHTML = `
      ${noticeHtml}
      ${metaHtml}
      <div class="ml-imp-stats">
        <div class="ml-imp-stat-items">
          <span>Участников: <b>${st.total_players}</b></span>
          <span>Найдено в вашей базе: <b style="color:#34d399;">${st.matched_existing}</b></span>
          <span>Новых: <b>${st.new_players}</b></span>
          <span>Игр с готовой рассадкой: <b>${st.seated_games}</b></span>
        </div>
      </div>
      <div class="ml-imp-table-wrap">
        <table class="ml-imp-table">
          <thead>
            <tr>
              <th style="width:36%;">Ник в источнике</th>
              <th style="width:22%;">Статус сверки</th>
              <th>Привязка к вашей базе (сохраняет ваше фото и запоминает алиас)</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </div>
    `;

    area.querySelectorAll('.ml-player-bind-select').forEach(sel => {
      const initId = sel.getAttribute('data-init-id');
      if (initId) sel.value = initId;
      sel.addEventListener('change', () => {
        const row = sel.closest('tr');
        const statusCell = row.querySelector('.ml-match-status');
        statusCell.innerHTML = sel.value === '__skip__'
          ? '<span class="ml-imp-badge" style="background:rgba(255,69,58,0.14);color:#ff6961;">Пропущен</span>'
          : (sel.value
              ? '<span class="ml-imp-badge ml-badge-exact">Привязан вручную (запомним)</span>'
              : '<span class="ml-imp-badge ml-badge-new">Новый игрок</span>');
      });
    });

    const hasRemotePhotos = currentPreview.players.some(p => p.remote_photo_url);
    const hasSeating = st.seated_games > 0;
    checks.innerHTML = `
      ${hasSeating ? `<label><input type="checkbox" id="mlImpChkSeating" checked> Импортировать рассадку (${st.seated_games} игр)</label>` : ''}
      ${hasSeating && currentMode === 'into_existing' ? `<label><input type="checkbox" id="mlImpChkOverwrite"> Перезаписать несыгранные рассадки</label>` : ''}
      ${hasRemotePhotos ? `<label><input type="checkbox" id="mlImpChkPhotos" checked> Подтянуть фото с сайта для новых игроков</label>` : ''}
    `;

    area.style.display = 'flex';
    foot.style.display = 'flex';
    if (currentMode === 'create' && window.API && typeof API.getPresets === 'function') {
      const srSel = document.getElementById('mlImpMetaSeries');
      if (srSel && typeof API.getSeriesList === 'function') {
        API.getSeriesList().then(sList => {
          if (!Array.isArray(sList) || !sList.length) return;
          srSel.innerHTML = '<option value="">— Отдельный турнир вне серии —</option>' +
            sList.map(s => '<option value="' + esc(s.id) + '">' + esc(s.name) + '</option>').join('');
        }).catch(() => {});
      }
      const prSel = document.getElementById('mlImpMetaPreset');
      if (prSel) {
        API.getPresets().then(list => {
          if (!Array.isArray(list) || !list.length) return;
          prSel.innerHTML = '<option value="">Авто (пресет по умолчанию)</option>' +
            list.map(pr => '<option value="' + esc(pr.id) + '"' + (pr.is_default ? ' selected' : '') + '>' + esc(pr.name) + (pr.is_default ? ' · По умолчанию' : '') + '</option>').join('') +
            '<option value="__none__">Чистый эталон без пресета</option>';
        }).catch(() => {});
      }
    }
  }

  async function runExecute() {
    if (!currentPreview) return;
    const btn = document.getElementById('mlImpExecuteBtn');
    btn.disabled = true;
    const origText = btn.textContent;
    btn.textContent = 'Импорт...';

    try {
      const selects = Array.from(document.querySelectorAll('#mlImpPreviewArea .ml-player-bind-select'));
      const useRemotePhotos = document.getElementById('mlImpChkPhotos') ? document.getElementById('mlImpChkPhotos').checked : false;
      const importSeating = document.getElementById('mlImpChkSeating') ? document.getElementById('mlImpChkSeating').checked : true;
      const overwriteSeating = document.getElementById('mlImpChkOverwrite') ? document.getElementById('mlImpChkOverwrite').checked : false;

      const mappings = currentPreview.players.map((p, idx) => ({
        external_key: p.external_key,
        imported_nickname: p.clean_nickname,
        matched_player_id: selects[idx] ? (selects[idx].value || null) : null,
        create_nickname: p.clean_nickname,
        remote_photo_url: p.remote_photo_url || null,
        use_remote_photo: useRemotePhotos
      }));

      const tournamentMeta = currentMode === 'create' ? {
        name: document.getElementById('mlImpMetaName')?.value || currentPreview.tournament.name,
        scoring_system: document.getElementById('mlImpMetaSys')?.value || 'bmf',
        total_games: parseInt(document.getElementById('mlImpMetaGames')?.value, 10) || 5,
        total_tables: parseInt(document.getElementById('mlImpMetaTables')?.value, 10) || 1,
        preset_id: document.getElementById('mlImpMetaPreset')?.value || '',
        series_id: document.getElementById('mlImpMetaSeries')?.value || null
      } : null;

      const res = await API.executeTournamentImport({
        mode: currentMode,
        target_tournament_id: currentTargetTournamentId,
        source: currentPreview.source,
        tournament_meta: tournamentMeta,
        player_mappings: mappings,
        seating_games: currentPreview.seating_games,
        import_seating: importSeating,
        overwrite_unplayed_seating: overwriteSeating
      });

      document.getElementById('mlImportModal').classList.remove('active');
      const msgParts = ['Импорт завершён'];
      if (res.created_players > 0) msgParts.push(`новых игроков: ${res.created_players}`);
      if (res.saved_aliases > 0) msgParts.push(`запомнено алиасов: ${res.saved_aliases}`);
      if (res.imported_seating_games > 0) msgParts.push(`рассажено игр: ${res.imported_seating_games}`);
      UI.showToast(msgParts.join(' · '));

      if (typeof onSuccessCallback === 'function') {
        onSuccessCallback(res);
      } else if (currentMode === 'create' && res.tournament_id) {
        window.location.href = `tournament.html?id=${encodeURIComponent(res.tournament_id)}`;
      }
    } catch (err) {
      UI.showToast(err.message || 'Ошибка выполнения импорта', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = origText;
    }
  }

  window.MafLegendImport = { open: openImportModal };
})();
