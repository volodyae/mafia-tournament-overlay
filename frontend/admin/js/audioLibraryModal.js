// Менеджер облачной фонотеки судьи (загрузка любых форматов -> MP3 128 kbps, чистка названий, режим внешнего плеера Bluetooth)
// Дизайн: строгая геометрия Linear/Vercel (радиусы 6px/10px, 1.5px SVG, tabular-nums, без эмодзи)
(function () {
  const STYLE_ID = 'ml-audio-lib-styles';
  if (!document.getElementById(STYLE_ID)) {
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = `
      .ml-aud-modal .modal-content {
        max-width: 780px;
        width: calc(100vw - 24px);
        max-height: calc(100vh - 36px);
        display: flex;
        flex-direction: column;
        border-radius: 10px;
        border: 1px solid rgba(255,255,255,0.1);
        background: #0d0e11;
        box-shadow: 0 24px 64px rgba(0,0,0,0.72);
        padding: 0;
        overflow: hidden;
      }
      .ml-aud-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 15px 20px;
        border-bottom: 1px solid rgba(255,255,255,0.08);
      }
      .ml-aud-head h3 { margin: 0; font-size: 16px; font-weight: 600; color: #f4f4f6; letter-spacing: -0.01em; }
      .ml-aud-sub { font-size: 12px; color: #8a8f98; margin-top: 2px; }
      .ml-aud-body {
        padding: 16px 20px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .ml-aud-toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 12px;
        border-radius: 8px;
        border: 1px dashed rgba(255,255,255,0.14);
        background: #121418;
      }
      .ml-aud-toolbar.dragover { border-color: #f5a623; background: rgba(245,166,35,0.06); }
      .ml-aud-btn {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        height: 34px;
        padding: 0 12px;
        border-radius: 6px;
        font-size: 12.5px;
        font-weight: 500;
        cursor: pointer;
        border: 1px solid rgba(255,255,255,0.12);
        background: #181a1f;
        color: #e5e7eb;
        transition: background 0.15s, border-color 0.15s;
      }
      .ml-aud-btn:hover { background: #22252d; border-color: rgba(255,255,255,0.2); }
      .ml-aud-btn-primary { background: #f5a623; border-color: #f5a623; color: #111215; font-weight: 600; }
      .ml-aud-btn-primary:hover { background: #ffb53a; border-color: #ffb53a; }
      .ml-aud-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .ml-aud-mode-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 12px;
        border-radius: 8px;
        border: 1px solid rgba(255,255,255,0.08);
        background: #13151a;
        font-size: 12.5px;
        color: #d1d5db;
      }
      .ml-aud-table-wrap {
        border: 1px solid rgba(255,255,255,0.08);
        border-radius: 8px;
        overflow: hidden;
      }
      .ml-aud-table { width: 100%; border-collapse: collapse; font-size: 13px; font-variant-numeric: tabular-nums; }
      .ml-aud-table th {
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
      .ml-aud-table td {
        padding: 6px 10px;
        border-bottom: 1px solid rgba(255,255,255,0.05);
        vertical-align: middle;
      }
      .ml-aud-table tr:last-child td { border-bottom: none; }
      .ml-aud-name-input {
        width: 100%;
        height: 30px;
        padding: 0 8px;
        border-radius: 5px;
        border: 1px solid transparent;
        background: transparent;
        color: #f4f4f6;
        font-size: 13px;
        font-family: inherit;
      }
      .ml-aud-name-input:hover { border-color: rgba(255,255,255,0.1); background: #14161b; }
      .ml-aud-name-input:focus { outline: none; border-color: #f5a623; background: #14161b; }
      .ml-aud-icon-btn {
        width: 28px;
        height: 28px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        border-radius: 5px;
        border: 1px solid rgba(255,255,255,0.09);
        background: #17191e;
        color: #cbd5e1;
        cursor: pointer;
      }
      .ml-aud-icon-btn:hover { background: #23262e; color: #fff; }
      .ml-aud-icon-btn.danger:hover { border-color: rgba(239,68,68,0.45); color: #f87171; }
      .ml-aud-meta { color: #8a8f98; font-size: 12px; white-space: nowrap; }
    `;
    document.head.appendChild(st);
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let previewAudio = new Audio();
  let previewTrackId = null;

  function fmtDur(sec) {
    const s = Math.max(0, parseInt(sec, 10) || 0);
    if (!s) return '—';
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${m}:${r < 10 ? '0' : ''}${r}`;
  }

  function fmtSize(bytes) {
    const b = Number(bytes) || 0;
    if (!b) return '—';
    return (b / (1024 * 1024)).toFixed(1) + ' МБ';
  }

  function isExternalAudioMode() {
    return localStorage.getItem('ml_judge_external_music') === '1';
  }

  function ensureModal() {
    let el = document.getElementById('mlAudioLibraryModal');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'mlAudioLibraryModal';
    el.className = 'modal ml-aud-modal';
    el.innerHTML = `
      <div class="modal-content">
        <div class="ml-aud-head">
          <div>
            <h3>Облачная фонотека судьи</h3>
            <div class="ml-aud-sub">Авто-конвертация любых форматов в MP3 128 kbps и очистка названий для Bluetooth-колонки зала</div>
          </div>
          <button class="close-btn" id="mlAudCloseBtn" type="button">&times;</button>
        </div>
        <div class="ml-aud-body">
          <div class="ml-aud-mode-row">
            <div>
              <div style="font-weight:500; color:#f4f4f6;">Источник музыки судьи на этом устройстве</div>
              <div style="font-size:11.5px; color:#8a8f98;">Если судья включает Яндекс.Музыку / Spotify / VK со своего телефона по Bluetooth — встроенный плеер не перехватывает звук.</div>
            </div>
            <select id="mlAudSourceMode" class="ml-aud-btn" style="height:32px;">
              <option value="0">Встроенный плеер сайта (MP3 128k)</option>
              <option value="1">Внешнее приложение (Spotify / Яндекс / VK)</option>
            </select>
          </div>

          <div class="ml-aud-toolbar" id="mlAudDropzone">
            <div style="font-size:12.5px; color:#9ca3af;">
              Перетащите аудиофайлы (MP3, M4A, WAV, FLAC, OGG, AAC) или выберите с телефона / ПК.<br>
              <span style="color:#6b7280; font-size:11.5px;">Исходники автоматически сжимаются до 128 kbps и удаляются. Кликните по названию трека, чтобы переименовать.</span>
            </div>
            <div style="display:flex; gap:8px; flex-wrap:wrap;">
              <input type="file" id="mlAudFileInput" multiple accept="audio/*,video/mp4,.mp3,.m4a,.wav,.flac,.ogg,.aac,.opus" style="display:none;">
              <button type="button" class="ml-aud-btn" id="mlAudOptimizeBtn" title="Пережать старые тяжёлые треки в 128 kbps и очистить мусорные имена">Оптимизировать базу</button>
              <button type="button" class="ml-aud-btn ml-aud-btn-primary" id="mlAudUploadBtn">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                <span>Загрузить треки</span>
              </button>
            </div>
          </div>

          <div id="mlAudStatsLine" style="font-size:12px; color:#8a8f98;">Загрузка списка...</div>

          <div class="ml-aud-table-wrap">
            <table class="ml-aud-table">
              <thead>
                <tr>
                  <th style="width:40px;"></th>
                  <th>Исполнитель — Название</th>
                  <th style="width:72px;">Время</th>
                  <th style="width:82px;">Размер</th>
                  <th style="width:44px;"></th>
                </tr>
              </thead>
              <tbody id="mlAudTableBody"></tbody>
            </table>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(el);

    const close = () => {
      previewAudio.pause();
      previewTrackId = null;
      el.classList.remove('active');
    };
    el.querySelector('#mlAudCloseBtn').addEventListener('click', close);
    el.addEventListener('click', (e) => { if (e.target === el) close(); });

    const modeSel = el.querySelector('#mlAudSourceMode');
    modeSel.value = isExternalAudioMode() ? '1' : '0';
    modeSel.addEventListener('change', () => {
      localStorage.setItem('ml_judge_external_music', modeSel.value);
      window.dispatchEvent(new CustomEvent('ml_audio_mode_changed', { detail: { external: modeSel.value === '1' } }));
      UI.showToast(modeSel.value === '1' ? 'Режим: внешняя музыка (Spotify / Яндекс / VK)' : 'Режим: встроенный плеер MafLegend');
    });

    const fileInput = el.querySelector('#mlAudFileInput');
    el.querySelector('#mlAudUploadBtn').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', async () => {
      if (fileInput.files && fileInput.files.length > 0) {
        await handleUploadFiles(fileInput.files);
        fileInput.value = '';
      }
    });

    const dz = el.querySelector('#mlAudDropzone');
    dz.addEventListener('dragover', (e) => { e.preventDefault(); dz.classList.add('dragover'); });
    dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
    dz.addEventListener('drop', async (e) => {
      e.preventDefault();
      dz.classList.remove('dragover');
      if (e.dataTransfer?.files?.length) await handleUploadFiles(e.dataTransfer.files);
    });

    el.querySelector('#mlAudOptimizeBtn').addEventListener('click', handleOptimizeExisting);
    previewAudio.addEventListener('ended', () => { previewTrackId = null; refreshPlayButtons(); });
    return el;
  }

  async function handleUploadFiles(fileList) {
    const btn = document.getElementById('mlAudUploadBtn');
    btn.disabled = true;
    const orig = btn.innerHTML;
    btn.textContent = `Конвертация (${fileList.length})...`;
    try {
      const res = await API.uploadAudioTracks(fileList);
      const cnt = (res.created || []).length;
      UI.showToast(`Сконвертировано в MP3 128 kbps: ${cnt} тр.`);
      if (res.errors && res.errors.length) UI.showToast(res.errors[0], 'error');
      await loadAndRender();
      if (window.MusicPlayer && typeof window.MusicPlayer.loadTracks === 'function') {
        window.MusicPlayer.loadTracks();
      }
    } catch (err) {
      UI.showToast(err.message || 'Ошибка загрузки аудио', 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  }

  async function handleOptimizeExisting() {
    const btn = document.getElementById('mlAudOptimizeBtn');
    btn.disabled = true;
    const orig = btn.textContent;
    btn.textContent = 'Сжатие в 128k...';
    try {
      const res = await API.optimizeAudioLibrary();
      UI.showToast(`Готово: пережато ${res.transcoded_count} тр. (освобождено ${res.saved_mb} МБ)`);
      await loadAndRender();
      if (window.MusicPlayer && typeof window.MusicPlayer.loadTracks === 'function') {
        window.MusicPlayer.loadTracks();
      }
    } catch (err) {
      UI.showToast(err.message || 'Ошибка оптимизации', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }

  function refreshPlayButtons() {
    document.querySelectorAll('#mlAudTableBody .ml-aud-play-btn').forEach(b => {
      const active = b.dataset.id === previewTrackId && !previewAudio.paused;
      b.innerHTML = active
        ? '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M3 2h4v12H3V2zm6 0h4v12H9V2z"/></svg>'
        : '<svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2l10 6-10 6V2z"/></svg>';
    });
  }

  async function loadAndRender() {
    const tbody = document.getElementById('mlAudTableBody');
    const statsEl = document.getElementById('mlAudStatsLine');
    try {
      const tracks = await API.getAudioTracks();
      const totalBytes = tracks.reduce((s, t) => s + (Number(t.size_bytes) || 0), 0);
      statsEl.textContent = `Треков в фонотеке: ${tracks.length} · Общий объём: ${fmtSize(totalBytes)} · Поток: MP3 128 kbps`;

      if (tracks.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" style="text-align:center; padding:24px; color:#7d828c;">Фонотека пуста. Загрузите треки перед турниром.</td></tr>';
        return;
      }

      tbody.innerHTML = tracks.map(t => `
        <tr data-id="${esc(t.id)}">
          <td>
            <button type="button" class="ml-aud-icon-btn ml-aud-play-btn" data-id="${esc(t.id)}" data-url="${esc(t.url)}" title="Прослушать">
              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor"><path d="M4 2l10 6-10 6V2z"/></svg>
            </button>
          </td>
          <td>
            <input type="text" class="ml-aud-name-input" data-id="${esc(t.id)}" data-orig="${esc(t.name)}" value="${esc(t.name)}" title="Измените название и нажмите Enter">
          </td>
          <td class="ml-aud-meta">${fmtDur(t.duration_sec)}</td>
          <td class="ml-aud-meta">${fmtSize(t.size_bytes)}</td>
          <td>
            <button type="button" class="ml-aud-icon-btn danger ml-aud-del-btn" data-id="${esc(t.id)}" title="Удалить трек">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>
            </button>
          </td>
        </tr>
      `).join('');

      tbody.querySelectorAll('.ml-aud-play-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.id;
          const baseUrl = window.OVERLAY_CONFIG?.BASE_URL || '';
          if (previewTrackId === id && !previewAudio.paused) {
            previewAudio.pause();
            previewTrackId = null;
          } else {
            previewTrackId = id;
            previewAudio.src = baseUrl + btn.dataset.url;
            previewAudio.play();
          }
          refreshPlayButtons();
        });
      });

      tbody.querySelectorAll('.ml-aud-name-input').forEach(inp => {
        const saveRename = async () => {
          const next = inp.value.trim();
          const orig = inp.getAttribute('data-orig');
          if (!next || next === orig) { inp.value = orig; return; }
          try {
            await API.renameAudioTrack(inp.dataset.id, next);
            inp.setAttribute('data-orig', next);
            UI.showToast('Название сохранено');
            if (window.MusicPlayer && typeof window.MusicPlayer.loadTracks === 'function') {
              window.MusicPlayer.loadTracks();
            }
          } catch (err) {
            inp.value = orig;
            UI.showToast(err.message || 'Ошибка переименования', 'error');
          }
        };
        inp.addEventListener('blur', saveRename);
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inp.blur(); } });
      });

      tbody.querySelectorAll('.ml-aud-del-btn').forEach(btn => {
        btn.addEventListener('click', async () => {
          if (!confirm('Удалить этот трек из фонотеки?')) return;
          try {
            await API.deleteAudioTrack(btn.dataset.id);
            await loadAndRender();
            if (window.MusicPlayer && typeof window.MusicPlayer.loadTracks === 'function') {
              window.MusicPlayer.loadTracks();
            }
          } catch (err) {
            UI.showToast(err.message || 'Ошибка удаления', 'error');
          }
        });
      });
    } catch (err) {
      statsEl.textContent = 'Ошибка загрузки фонотеки: ' + err.message;
    }
  }

  function openAudioLibrary() {
    const el = ensureModal();
    el.querySelector('#mlAudSourceMode').value = isExternalAudioMode() ? '1' : '0';
    el.classList.add('active');
    loadAndRender();
  }

  document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('[data-open-audio-lib]').forEach(btn => {
      btn.addEventListener('click', (e) => { e.preventDefault(); openAudioLibrary(); });
    });
  });

  window.MafLegendAudioLib = { open: openAudioLibrary, isExternalMode: isExternalAudioMode };
})();
