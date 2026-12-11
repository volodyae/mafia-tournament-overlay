(function () {
  'use strict';

  var AUDIO_SRC_KEY = 'ml_judge_audio_source';
  var tracksCache = [];
  var searchQuery = '';
  var previewAudio = null;
  var playingTrackId = null;
  var editingTrackId = null;
  var stylesInjected = false;

  function getApiBase() {
    return (window.OVERLAY_CONFIG && window.OVERLAY_CONFIG.API_URL) || (window.location.origin + '/api');
  }

  function getToken() {
    return localStorage.getItem('auth_token') || localStorage.getItem('token') || (window.API && window.API.token) || '';
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function fmtDuration(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return '—:—';
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' + r : r);
  }

  function fmtSize(bytes) {
    var b = Number(bytes) || 0;
    if (!b) return '';
    return (b / (1024 * 1024)).toFixed(1) + ' МБ';
  }

  function toast(msg, type) {
    if (window.UI && typeof window.UI.showToast === 'function') {
      window.UI.showToast(msg, type || 'success');
    }
  }

  async function apiFetch(pathUrl, opts) {
    var options = opts || {};
    var headers = Object.assign({}, options.headers || {});
    var token = getToken();
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    var res = await fetch(getApiBase() + pathUrl, Object.assign({}, options, { headers: headers }));
    var data = await res.json().catch(function () { return {}; });
    if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
    return data;
  }

  function injectStyles() {
    if (stylesInjected) return;
    stylesInjected = true;
    var st = document.createElement('style');
    st.id = 'ml-audio-modal-styles';
    st.textContent = [
      '.ml-aud-backdrop{position:fixed;inset:0;z-index:9800;background:rgba(5,6,10,0.78);backdrop-filter:blur(8px);display:none;align-items:center;justify-content:center;padding:16px;}',
      '.ml-aud-backdrop.is-open{display:flex;}',
      '.ml-aud-dialog{width:min(760px,100%);height:min(82vh,700px);background:#111318;border:1px solid rgba(255,255,255,0.11);border-radius:10px;display:flex;flex-direction:column;overflow:hidden;color:#F3F4F6;font-family:Inter,-apple-system,BlinkMacSystemFont,sans-serif;box-shadow:0 24px 64px rgba(0,0,0,0.68);}',
      '.ml-aud-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.08);flex-shrink:0;flex-wrap:wrap;}',
      '.ml-aud-title-row{display:flex;align-items:center;gap:8px;min-width:0;}',
      '.ml-aud-title{font-size:15px;font-weight:600;color:#F9FAFB;margin:0;}',
      '.ml-aud-count{font-size:12px;color:#9CA3AF;background:rgba(255,255,255,0.05);border:1px solid rgba(255,255,255,0.08);padding:2px 8px;border-radius:6px;font-variant-numeric:tabular-nums;}',
      '.ml-aud-help{position:relative;display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;border-radius:50%;border:1px solid rgba(255,255,255,0.18);color:#9CA3AF;font-size:11px;font-weight:600;cursor:help;}',
      '.ml-aud-help-pop{display:none;position:absolute;top:24px;left:0;width:280px;padding:9px 11px;background:#1A1D24;border:1px solid rgba(255,255,255,0.14);border-radius:6px;color:#D1D5DB;font-size:12px;font-weight:400;line-height:1.45;z-index:30;box-shadow:0 12px 30px rgba(0,0,0,0.55);}',
      '.ml-aud-help:hover .ml-aud-help-pop,.ml-aud-help:focus .ml-aud-help-pop{display:block;}',
      '.ml-aud-close{width:30px;height:30px;border-radius:6px;border:1px solid rgba(255,255,255,0.08);background:transparent;color:#9CA3AF;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;}',
      '.ml-aud-close:hover{background:rgba(255,255,255,0.06);color:#FFF;}',
      '.ml-aud-bar{display:flex;align-items:center;gap:8px;padding:10px 16px;border-bottom:1px solid rgba(255,255,255,0.07);flex-shrink:0;flex-wrap:wrap;}',
      '.ml-aud-search{flex:1 1 170px;height:34px;padding:0 10px;border-radius:6px;border:1px solid rgba(255,255,255,0.1);background:#0B0D11;color:#F3F4F6;font-size:13px;outline:none;}',
      '.ml-aud-sel{height:34px;padding:0 9px;border-radius:6px;border:1px solid rgba(255,255,255,0.12);background:#0B0D11;color:#E5E7EB;font-size:12.5px;outline:none;}',
      '.ml-aud-btn{height:34px;padding:0 12px;border-radius:6px;border:1px solid rgba(255,255,255,0.12);background:#181B22;color:#E5E7EB;font-size:12.5px;font-weight:500;display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap;}',
      '.ml-aud-btn:hover{background:#222630;}',
      '.ml-aud-btn.is-primary{background:#E11D48;border-color:#E11D48;color:#FFF;}',
      '.ml-aud-btn.is-primary:hover{background:#BE123C;}',
      '.ml-aud-btn:disabled{opacity:0.5;cursor:not-allowed;}',
      '.ml-aud-list{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:6px 12px;}',
      '.ml-aud-list::-webkit-scrollbar{width:7px;}',
      '.ml-aud-list::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.18);border-radius:4px;}',
      '.ml-aud-row{display:grid;grid-template-columns:32px 1fr auto auto;align-items:center;gap:10px;padding:7px 8px;border-radius:6px;border-bottom:1px solid rgba(255,255,255,0.045);}',
      '.ml-aud-row:hover{background:rgba(255,255,255,0.035);}',
      '.ml-aud-play{width:30px;height:30px;border-radius:6px;border:1px solid rgba(255,255,255,0.1);background:#161920;color:#E5E7EB;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;}',
      '.ml-aud-play.is-playing{background:#E11D48;border-color:#E11D48;color:#FFF;}',
      '.ml-aud-name{font-size:13.5px;color:#F3F4F6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;}',
      '.ml-aud-edit-wrap{display:flex;align-items:center;gap:6px;}',
      '.ml-aud-edit-inp{width:100%;height:30px;padding:0 8px;border-radius:6px;border:1px solid rgba(225,29,72,0.65);background:#090B0E;color:#FFF;font-size:13px;outline:none;}',
      '.ml-aud-meta{font-size:12px;color:#9CA3AF;font-variant-numeric:tabular-nums;white-space:nowrap;}',
      '.ml-aud-actions{display:inline-flex;align-items:center;gap:4px;}',
      '.ml-aud-icon-btn{width:28px;height:28px;border-radius:6px;border:none;background:transparent;color:#9CA3AF;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;}',
      '.ml-aud-icon-btn:hover{background:rgba(255,255,255,0.07);color:#FFF;}',
      '.ml-aud-icon-btn.is-del:hover{background:rgba(239,68,68,0.14);color:#F87171;}',
      '.ml-aud-empty{padding:36px 16px;text-align:center;color:#6B7280;font-size:13px;}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function ensureDom() {
    injectStyles();
    var oldModal = document.getElementById('mlAudioModal');
    if (oldModal) oldModal.remove();

    var el = document.getElementById('mlAudioLibraryBackdrop');
    if (el) return el;

    var curMode = localStorage.getItem(AUDIO_SRC_KEY) || 'builtin';
    el = document.createElement('div');
    el.id = 'mlAudioLibraryBackdrop';
    el.className = 'ml-aud-backdrop';
    el.innerHTML =
      '<div class="ml-aud-dialog" role="dialog" aria-modal="true">' +
        '<div class="ml-aud-head">' +
          '<div class="ml-aud-title-row">' +
            '<h3 class="ml-aud-title">Фонотека</h3>' +
            '<span class="ml-aud-count" id="mlAudCountBadge">0</span>' +
            '<span class="ml-aud-help" tabindex="0">?' +
              '<span class="ml-aud-help-pop">Файлы любого формата автоматически сжимаются в MP3 128 kbps с удалением исходника. Клик по карандашу или двойной клик по названию — переименовать.</span>' +
            '</span>' +
          '</div>' +
          '<div style="display:flex;align-items:center;gap:8px;">' +
            '<select class="ml-aud-sel" id="mlAudSourceModeSel" title="Источник музыки судьи">' +
              '<option value="builtin"' + (curMode === 'builtin' ? ' selected' : '') + '>Плеер сайта (MP3 128k)</option>' +
              '<option value="external_bt"' + (curMode === 'external_bt' ? ' selected' : '') + '>Своё приложение (Spotify / Яндекс)</option>' +
            '</select>' +
            '<button type="button" class="ml-aud-close" id="mlAudCloseBtn" title="Закрыть">' +
              '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"/></svg>' +
            '</button>' +
          '</div>' +
        '</div>' +
        '<div class="ml-aud-bar">' +
          '<input type="search" class="ml-aud-search" id="mlAudSearchInp" placeholder="Поиск по исполнителю или треку..." />' +
          '<button type="button" class="ml-aud-btn" id="mlAudCleanBtn">' +
            '<span>Авто-чистка имён</span>' +
          '</button>' +
          '<button type="button" class="ml-aud-btn is-primary" id="mlAudUploadBtn">' +
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 16V4m0 0l-4 4m4-4l4 4M4 20h16"/></svg>' +
            '<span>Загрузить треки</span>' +
          '</button>' +
          '<input type="file" id="mlAudFileInp" multiple accept=".mp3,.wav,.flac,.m4a,.aac,.ogg,.opus,.webm,audio/*" style="display:none" />' +
        '</div>' +
        '<div class="ml-aud-list" id="mlAudList"></div>' +
      '</div>';

    document.body.appendChild(el);

    el.addEventListener('click', function (e) {
      if (e.target === el) closeAudioModal();
    });
    document.getElementById('mlAudCloseBtn').addEventListener('click', closeAudioModal);
    document.getElementById('mlAudSourceModeSel').addEventListener('change', function (e) {
      localStorage.setItem(AUDIO_SRC_KEY, e.target.value);
      localStorage.setItem('ml_judge_external_music', e.target.value === 'external_bt' ? '1' : '0');
      toast(e.target.value === 'external_bt' ? 'Включён режим внешнего Bluetooth-плеера' : 'Включён встроенный плеер сайта');
    });
    document.getElementById('mlAudSearchInp').addEventListener('input', function (e) {
      searchQuery = String(e.target.value || '').trim().toLowerCase();
      renderList();
    });
    document.getElementById('mlAudUploadBtn').addEventListener('click', function () {
      document.getElementById('mlAudFileInp').click();
    });
    document.getElementById('mlAudFileInp').addEventListener('change', handleUploadFiles);
    document.getElementById('mlAudCleanBtn').addEventListener('click', handleOptimizeExisting);
    document.getElementById('mlAudList').addEventListener('click', handleListClick);
    document.getElementById('mlAudList').addEventListener('dblclick', function (e) {
      var nameEl = e.target.closest('[data-rename-id]');
      if (nameEl) startRename(nameEl.getAttribute('data-rename-id'));
    });

    return el;
  }

  function stopPreview() {
    if (previewAudio) {
      previewAudio.pause();
      previewAudio.src = '';
    }
    playingTrackId = null;
  }

  function notifyGamePlayerUpdated() {
    window.dispatchEvent(new CustomEvent('ml:audio-updated', { detail: { tracks: tracksCache } }));
    if (window.MusicPlayer && typeof window.MusicPlayer.loadTracks === 'function') {
      try { window.MusicPlayer.loadTracks(); } catch (_) {}
    }
  }

  function renderList() {
    var listEl = document.getElementById('mlAudList');
    var badgeEl = document.getElementById('mlAudCountBadge');
    if (!listEl) return;

    var totalBytes = tracksCache.reduce(function (acc, t) { return acc + (Number(t.size_bytes) || 0); }, 0);
    if (badgeEl) {
      badgeEl.textContent = tracksCache.length + ' тр.' + (totalBytes > 0 ? (' · ' + (totalBytes / (1024 * 1024)).toFixed(0) + ' МБ') : '');
    }

    var filtered = tracksCache.filter(function (t) {
      if (!searchQuery) return true;
      return String(t.display_name || t.name || '').toLowerCase().indexOf(searchQuery) !== -1;
    });

    if (!filtered.length) {
      listEl.innerHTML = '<div class="ml-aud-empty">' + (tracksCache.length ? 'Ничего не найдено' : 'Фонотека пуста. Нажмите «Загрузить треки».') + '</div>';
      return;
    }

    var html = '';
    for (var i = 0; i < filtered.length; i++) {
      var t = filtered[i];
      var isPlaying = playingTrackId === t.id;
      var isEditing = editingTrackId === t.id;
      var metaParts = [fmtDuration(t.duration_sec)];
      var sz = fmtSize(t.size_bytes);
      if (sz) metaParts.push(sz);

      html += '<div class="ml-aud-row" data-track-id="' + esc(t.id) + '">' +
        '<button type="button" class="ml-aud-play' + (isPlaying ? ' is-playing' : '') + '" data-action="play" data-id="' + esc(t.id) + '" title="Прослушать">' +
          (isPlaying
            ? '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/></svg>'
            : '<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor"><polygon points="7,5 19,12 7,19"/></svg>') +
        '</button>';

      if (isEditing) {
        html += '<div class="ml-aud-edit-wrap">' +
          '<input type="text" class="ml-aud-edit-inp" id="mlAudEditInp" value="' + esc(t.display_name || t.name) + '" />' +
          '<button type="button" class="ml-aud-btn" data-action="save-rename" data-id="' + esc(t.id) + '" style="height:30px;padding:0 10px;">OK</button>' +
        '</div>';
      } else {
        html += '<div class="ml-aud-name" data-rename-id="' + esc(t.id) + '" title="' + esc(t.display_name || t.name) + '">' + esc(t.display_name || t.name) + '</div>';
      }

      html += '<div class="ml-aud-meta">' + esc(metaParts.join(' · ')) + '</div>' +
        '<div class="ml-aud-actions">' +
          '<button type="button" class="ml-aud-icon-btn" data-action="rename" data-id="' + esc(t.id) + '" title="Переименовать">' +
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>' +
          '</button>' +
          '<button type="button" class="ml-aud-icon-btn is-del" data-action="delete" data-id="' + esc(t.id) + '" title="Удалить">' +
            '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14"/></svg>' +
          '</button>' +
        '</div>' +
      '</div>';
    }
    listEl.innerHTML = html;

    if (editingTrackId) {
      var inp = document.getElementById('mlAudEditInp');
      if (inp) {
        inp.focus();
        inp.select();
        inp.addEventListener('keydown', function (ev) {
          if (ev.key === 'Enter') saveRename(editingTrackId);
          if (ev.key === 'Escape') { editingTrackId = null; renderList(); }
        });
      }
    }
  }

  function startRename(id) {
    editingTrackId = id;
    renderList();
  }

  async function saveRename(id) {
    var inp = document.getElementById('mlAudEditInp');
    if (!inp) return;
    var val = String(inp.value || '').trim();
    if (!val) return;
    try {
      var updated = await apiFetch('/audio/' + encodeURIComponent(id), {
        method: 'PUT',
        body: JSON.stringify({ display_name: val })
      });
      tracksCache = tracksCache.map(function (t) { return t.id === id ? updated : t; });
      editingTrackId = null;
      renderList();
      notifyGamePlayerUpdated();
      toast('Название сохранено');
    } catch (err) {
      toast(err.message, 'error');
    }
  }

  async function handleListClick(e) {
    var btn = e.target.closest('[data-action]');
    if (!btn) return;
    var action = btn.getAttribute('data-action');
    var id = btn.getAttribute('data-id');
    var track = tracksCache.find(function (t) { return t.id === id; });
    if (!track) return;

    if (action === 'play') {
      if (playingTrackId === id) {
        stopPreview();
        renderList();
        return;
      }
      stopPreview();
      previewAudio = new Audio(track.url);
      playingTrackId = id;
      previewAudio.addEventListener('ended', function () {
        playingTrackId = null;
        renderList();
      });
      previewAudio.play().catch(function () {
        playingTrackId = null;
        renderList();
      });
      renderList();
    } else if (action === 'rename') {
      startRename(id);
    } else if (action === 'save-rename') {
      await saveRename(id);
    } else if (action === 'delete') {
      if (!window.confirm('Удалить трек «' + (track.display_name || track.name) + '»?')) return;
      if (playingTrackId === id) stopPreview();
      try {
        await apiFetch('/audio/' + encodeURIComponent(id), { method: 'DELETE' });
        tracksCache = tracksCache.filter(function (t) { return t.id !== id; });
        renderList();
        notifyGamePlayerUpdated();
        toast('Трек удалён');
      } catch (err) {
        toast(err.message, 'error');
      }
    }
  }

  async function handleUploadFiles(e) {
    var files = Array.prototype.slice.call(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;

    var upBtn = document.getElementById('mlAudUploadBtn');
    var origHtml = upBtn.innerHTML;
    upBtn.disabled = true;
    upBtn.textContent = 'Конвертация ' + files.length + '...';

    try {
      var fd = new FormData();
      files.forEach(function (f) { fd.append('tracks', f); });
      var res = await apiFetch('/audio/upload', { method: 'POST', body: fd });
      tracksCache = Array.isArray(res.tracks) ? res.tracks : tracksCache;
      renderList();
      notifyGamePlayerUpdated();
      toast('Загружено и сжато в MP3 128k: ' + (res.uploaded_count || files.length));
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      upBtn.disabled = false;
      upBtn.innerHTML = origHtml;
    }
  }

  async function handleOptimizeExisting() {
    var btn = document.getElementById('mlAudCleanBtn');
    var origHtml = btn.innerHTML;
    btn.disabled = true;
    btn.textContent = 'Обработка...';
    try {
      var res = await apiFetch('/audio/optimize-existing', { method: 'POST' });
      tracksCache = Array.isArray(res.tracks) ? res.tracks : tracksCache;
      renderList();
      notifyGamePlayerUpdated();
      var mb = ((Number(res.saved_bytes) || 0) / (1024 * 1024)).toFixed(1);
      toast('Очищено имён: ' + (res.renamed_count || 0) + (Number(mb) > 0 ? (' · сжато -' + mb + ' МБ') : ''));
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }

  async function openAudioModal() {
    var el = ensureDom();
    el.classList.add('is-open');
    var listEl = document.getElementById('mlAudList');
    if (listEl && !tracksCache.length) {
      listEl.innerHTML = '<div class="ml-aud-empty">Загрузка фонотеки...</div>';
    }
    try {
      var data = await apiFetch('/audio');
      tracksCache = Array.isArray(data) ? data : [];
      renderList();
    } catch (err) {
      if (listEl) listEl.innerHTML = '<div class="ml-aud-empty">Ошибка загрузки: ' + esc(err.message) + '</div>';
    }
  }

  function closeAudioModal() {
    stopPreview();
    editingTrackId = null;
    var el = document.getElementById('mlAudioLibraryBackdrop');
    if (el) el.classList.remove('is-open');
  }

    document.addEventListener('click', function (e) {
    var trigger = e.target.closest('[data-open-audio-library], [data-open-audio], #openAudioLibraryBtn, #openAudioModalBtn, #navAudioBtn, #navAudioLibraryBtn, .open-audio-library-btn');
    if (!trigger) {
      var linkOrBtn = e.target.closest('a, button');
      if (linkOrBtn && String(linkOrBtn.textContent || '').trim() === 'Фонотека') {
        trigger = linkOrBtn;
      }
    }
    if (trigger) {
      e.preventDefault();
      e.stopPropagation();
      openAudioModal();
    }
  }, true);

  var apiObj = { open: openAudioModal, close: closeAudioModal };
  window.MafLegendAudioLibrary = apiObj;
  window.AudioLibrary = apiObj;
  window.AudioLibraryModal = apiObj;
})();
