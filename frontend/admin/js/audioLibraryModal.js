(function () {
  'use strict';

  var AUDIO_SRC_KEY = 'ml_judge_audio_source';
  var tracksCache = [];
  var searchQuery = '';
  var previewAudio = null;
  var playingTrackId = null;
  var editingTrackId = null;
  var stylesInjected = false;
  var inlineHost = null;

  function getApiBase() {
    return (window.OVERLAY_CONFIG && window.OVERLAY_CONFIG.API_URL) || (window.location.origin + '/api');
  }

  function getToken() {
    return localStorage.getItem('auth_token') || localStorage.getItem('token') || (window.API && window.API.token) || '';
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function fmtDuration(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    if (!s) return '—:—';
    var m = Math.floor(s / 60), r = s % 60;
    return m + ':' + (r < 10 ? '0' + r : r);
  }

  function fmtSize(bytes) {
    var b = Number(bytes) || 0;
    return b ? ((b / (1024 * 1024)).toFixed(1) + ' МБ') : '';
  }

  function toast(msg, type) {
    if (window.UI && typeof window.UI.showToast === 'function') window.UI.showToast(msg, type || 'success');
  }

  async function apiFetch(pathUrl, opts) {
    var options = opts || {};
    var headers = Object.assign({}, options.headers || {});
    var token = getToken();
    if (token) headers['Authorization'] = 'Bearer ' + token;
    if (options.body && !(options.body instanceof FormData) && !headers['Content-Type']) headers['Content-Type'] = 'application/json';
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
      '.ml-aud-backdrop{position:fixed;inset:0;z-index:9800;background:rgba(5,6,10,0.78);backdrop-filter:blur(8px);display:none;align-items:center;justify-content:center;padding:12px;}',
      '.ml-aud-backdrop.is-open{display:flex;}',
      '.ml-aud-dialog{width:min(780px,100%);height:min(84vh,700px);background:#101217;border:1px solid rgba(255,255,255,0.12);border-radius:12px;display:flex;flex-direction:column;overflow:hidden;color:#F4F4F6;box-shadow:0 24px 64px rgba(0,0,0,0.72);}',
      '.ml-aud-inline-card{width:100%;background:#101217;border:1px solid rgba(255,255,255,0.08);border-radius:10px;display:flex;flex-direction:column;overflow:hidden;color:#F4F4F6;min-height:460px;}',
      '.ml-aud-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.07);flex-shrink:0;flex-wrap:wrap;}',
      '.ml-aud-title-row{display:flex;align-items:center;gap:8px;min-width:0;}',
      '.ml-aud-title{font-size:15px;font-weight:600;color:#F4F4F6;margin:0;display:inline-flex;align-items:center;gap:8px;}',
      '.ml-aud-count{font-size:11.5px;color:#A0A6B4;background:#161922;border:1px solid rgba(255,255,255,0.08);padding:2px 8px;border-radius:999px;font-variant-numeric:tabular-nums;}',
      '.ml-aud-close{width:30px;height:30px;border-radius:6px;border:1px solid rgba(255,255,255,0.08);background:transparent;color:#A0A6B4;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;}',
      '.ml-aud-close:hover{background:#161922;color:#FFF;}',
      '.ml-aud-bar{display:flex;align-items:center;gap:8px;padding:10px 16px;border-bottom:1px solid rgba(255,255,255,0.07);flex-shrink:0;flex-wrap:wrap;}',
      '.ml-aud-search{flex:1 1 180px;height:36px;padding:0 11px;border-radius:7px;border:1px solid rgba(255,255,255,0.12);background:#090A0D;color:#F4F4F6;font-size:13px;outline:none;}',
      '.ml-aud-sel{height:34px;padding:0 10px;border-radius:7px;border:1px solid rgba(255,255,255,0.12);background:#090A0D;color:#F4F4F6;font-size:12.5px;outline:none;max-width:100%;}',
      '.ml-aud-btn{height:36px;padding:0 13px;border-radius:7px;border:1px solid rgba(255,255,255,0.12);background:#161922;color:#F4F4F6;font-size:12.5px;font-weight:500;display:inline-flex;align-items:center;gap:6px;cursor:pointer;white-space:nowrap;}',
      '.ml-aud-btn:hover{background:#1E222E;}',
      '.ml-aud-btn.is-primary{background:#F4F4F6;border-color:#F4F4F6;color:#090A0D;font-weight:600;}',
      '.ml-aud-btn.is-primary:hover{background:#FFFFFF;border-color:#FFFFFF;}',
      '.ml-aud-btn:disabled{opacity:0.5;cursor:not-allowed;}',
      '.ml-aud-list{flex:1 1 auto;min-height:0;overflow-y:auto;padding:6px 12px;}',
      '.ml-aud-inline-card .ml-aud-list{max-height:62vh;}',
      '.ml-aud-row{display:grid;grid-template-columns:34px minmax(0,1fr) auto auto;align-items:center;gap:10px;padding:8px;border-radius:7px;border-bottom:1px solid rgba(255,255,255,0.05);}',
      '.ml-aud-row:hover{background:rgba(255,255,255,0.03);}',
      '.ml-aud-play{width:32px;height:32px;border-radius:7px;border:1px solid rgba(255,255,255,0.1);background:#161922;color:#F4F4F6;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;}',
      '.ml-aud-play.is-playing{background:#F4F4F6;border-color:#F4F4F6;color:#090A0D;}',
      '.ml-aud-name{font-size:13.5px;color:#F4F4F6;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer;}',
      '.ml-aud-edit-wrap{display:flex;align-items:center;gap:6px;}',
      '.ml-aud-edit-inp{width:100%;height:32px;padding:0 8px;border-radius:6px;border:1px solid rgba(244,244,246,0.5);background:#090A0D;color:#FFF;font-size:13px;outline:none;}',
      '.ml-aud-meta{font-size:12px;color:#A0A6B4;font-variant-numeric:tabular-nums;white-space:nowrap;}',
      '@media (max-width:560px){.ml-aud-meta{display:none;}.ml-aud-row{grid-template-columns:34px minmax(0,1fr) auto;}}',
      '.ml-aud-actions{display:inline-flex;align-items:center;gap:4px;}',
      '.ml-aud-icon-btn{width:30px;height:30px;border-radius:6px;border:none;background:transparent;color:#A0A6B4;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;}',
      '.ml-aud-icon-btn:hover{background:#161922;color:#FFF;}',
      '.ml-aud-icon-btn.is-del:hover{background:rgba(225,29,72,0.15);color:#FB7185;}',
      '.ml-aud-empty{padding:36px 16px;text-align:center;color:#686E7E;font-size:13px;}'
    ].join('\n');
    document.head.appendChild(st);
  }

  function buildPanelHtml(prefix, isInline) {
    var curMode = localStorage.getItem(AUDIO_SRC_KEY) || 'builtin';
    return (
      '<div class="ml-aud-head">' +
        '<div class="ml-aud-title-row">' +
          '<h3 class="ml-aud-title">' +
            '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>' +
            '<span>Музыка для ночи</span>' +
          '</h3>' +
          '<span class="ml-aud-count" data-aud-role="count">0</span>' +
          '<span class="ml-help" tabindex="0" data-tip="Любые аудиофайлы автоматически сжимаются в MP3 128 kbps. Двойной клик по названию — переименовать трек.">?</span>' +
        '</div>' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">' +
          '<select class="ml-aud-sel" data-aud-role="mode" title="Источник музыки судьи">' +
            '<option value="builtin"' + (curMode === 'builtin' ? ' selected' : '') + '>Встроенный плеер сайта</option>' +
            '<option value="external_bt"' + (curMode === 'external_bt' ? ' selected' : '') + '>Внешний плеер (Spotify / Яндекс)</option>' +
          '</select>' +
          (isInline ? '' : '<button type="button" class="ml-aud-close" data-aud-role="close" title="Закрыть"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 6L6 18M6 6l12 12"/></svg></button>') +
        '</div>' +
      '</div>' +
      '<div class="ml-aud-bar">' +
        '<input type="search" class="ml-aud-search" data-aud-role="search" placeholder="Поиск трека..." />' +
        '<button type="button" class="ml-aud-btn" data-aud-role="clean" title="Убрать мусор вроде zaycev.net из названий">Чистка имён</button>' +
        '<button type="button" class="ml-aud-btn is-primary" data-aud-role="upload">' +
          '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 16V4m0 0l-4 4m4-4l4 4M4 20h16"/></svg>' +
          '<span>Загрузить треки</span>' +
        '</button>' +
        '<input type="file" data-aud-role="file" multiple accept=".mp3,.wav,.flac,.m4a,.aac,.ogg,.opus,.webm,audio/*" style="display:none" />' +
      '</div>' +
      '<div class="ml-aud-list" data-aud-role="list"></div>'
    );
  }

  function wireContainer(root, isInline) {
    var closeBtn = root.querySelector('[data-aud-role="close"]');
    if (closeBtn) closeBtn.addEventListener('click', closeAudioModal);
    var modeSel = root.querySelector('[data-aud-role="mode"]');
    if (modeSel) modeSel.addEventListener('change', function (e) {
      localStorage.setItem(AUDIO_SRC_KEY, e.target.value);
      localStorage.setItem('ml_judge_external_music', e.target.value === 'external_bt' ? '1' : '0');
      document.querySelectorAll('[data-aud-role="mode"]').forEach(function (s) { s.value = e.target.value; });
      toast(e.target.value === 'external_bt' ? 'Включён режим внешнего плеера' : 'Включён встроенный плеер сайта');
    });
    var sInp = root.querySelector('[data-aud-role="search"]');
    if (sInp) sInp.addEventListener('input', function (e) {
      searchQuery = String(e.target.value || '').trim().toLowerCase();
      renderAllLists();
    });
    var upBtn = root.querySelector('[data-aud-role="upload"]');
    var fileInp = root.querySelector('[data-aud-role="file"]');
    if (upBtn && fileInp) {
      upBtn.addEventListener('click', function () { fileInp.click(); });
      fileInp.addEventListener('change', function (ev) { handleUploadFiles(ev, upBtn); });
    }
    var clBtn = root.querySelector('[data-aud-role="clean"]');
    if (clBtn) clBtn.addEventListener('click', function () { handleOptimizeExisting(clBtn); });
    var listEl = root.querySelector('[data-aud-role="list"]');
    if (listEl) {
      listEl.addEventListener('click', handleListClick);
      listEl.addEventListener('dblclick', function (e) {
        var nameEl = e.target.closest('[data-rename-id]');
        if (nameEl) startRename(nameEl.getAttribute('data-rename-id'));
      });
    }
  }

  function ensureModalDom() {
    injectStyles();
    var el = document.getElementById('mlAudioLibraryBackdrop');
    if (el) return el;
    el = document.createElement('div');
    el.id = 'mlAudioLibraryBackdrop';
    el.className = 'ml-aud-backdrop';
    el.innerHTML = '<div class="ml-aud-dialog" role="dialog" aria-modal="true">' + buildPanelHtml('modal', false) + '</div>';
    document.body.appendChild(el);
    el.addEventListener('click', function (e) { if (e.target === el) closeAudioModal(); });
    wireContainer(el, false);
    return el;
  }

  function stopPreview() {
    if (previewAudio) { previewAudio.pause(); previewAudio.src = ''; }
    playingTrackId = null;
  }

  function notifyGamePlayerUpdated() {
    window.dispatchEvent(new CustomEvent('ml:audio-updated', { detail: { tracks: tracksCache } }));
    if (window.MusicPlayer && typeof window.MusicPlayer.loadTracks === 'function') {
      try { window.MusicPlayer.loadTracks(); } catch (_) {}
    }
  }

  function renderAllLists() {
    var totalBytes = tracksCache.reduce(function (acc, t) { return acc + (Number(t.size_bytes) || 0); }, 0);
    var cntText = tracksCache.length + ' тр.' + (totalBytes > 0 ? (' · ' + (totalBytes / (1024 * 1024)).toFixed(0) + ' МБ') : '');
    document.querySelectorAll('[data-aud-role="count"]').forEach(function (b) { b.textContent = cntText; });

    var filtered = tracksCache.filter(function (t) {
      if (!searchQuery) return true;
      return String(t.display_name || t.name || '').toLowerCase().indexOf(searchQuery) !== -1;
    });

    document.querySelectorAll('[data-aud-role="list"]').forEach(function (listEl) {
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
            '<input type="text" class="ml-aud-edit-inp" value="' + esc(t.display_name || t.name) + '" />' +
            '<button type="button" class="ml-aud-btn" data-action="save-rename" data-id="' + esc(t.id) + '" style="height:30px;padding:0 10px;">OK</button>' +
          '</div>';
        } else {
          html += '<div class="ml-aud-name" data-rename-id="' + esc(t.id) + '" title="' + esc(t.display_name || t.name) + '">' + esc(t.display_name || t.name) + '</div>';
        }
        html += '<div class="ml-aud-meta">' + esc(metaParts.join(' · ')) + '</div>' +
          '<div class="ml-aud-actions">' +
            '<button type="button" class="ml-aud-icon-btn" data-action="rename" data-id="' + esc(t.id) + '" title="Переименовать">' +
              '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>' +
            '</button>' +
            '<button type="button" class="ml-aud-icon-btn is-del" data-action="delete" data-id="' + esc(t.id) + '" title="Удалить">' +
              '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 6h18M8 6V4h8v2m-9 0l1 14h8l1-14"/></svg>' +
            '</button>' +
          '</div></div>';
      }
      listEl.innerHTML = html;
      if (editingTrackId) {
        var inp = listEl.querySelector('.ml-aud-edit-inp');
        if (inp) {
          inp.focus(); inp.select();
          inp.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter') saveRename(editingTrackId, inp.value);
            if (ev.key === 'Escape') { editingTrackId = null; renderAllLists(); }
          });
        }
      }
    });
  }

  function startRename(id) { editingTrackId = id; renderAllLists(); }

  async function saveRename(id, rawVal) {
    var inp = document.querySelector('.ml-aud-edit-inp');
    var val = String(rawVal != null ? rawVal : (inp ? inp.value : '')).trim();
    if (!val) return;
    try {
      var updated = await apiFetch('/audio/' + encodeURIComponent(id), { method: 'PUT', body: JSON.stringify({ display_name: val }) });
      tracksCache = tracksCache.map(function (t) { return t.id === id ? updated : t; });
      editingTrackId = null;
      renderAllLists();
      notifyGamePlayerUpdated();
      toast('Название сохранено');
    } catch (err) { toast(err.message, 'error'); }
  }

  async function handleListClick(e) {
    var btn = e.target.closest('[data-action]');
    if (!btn) return;
    var action = btn.getAttribute('data-action');
    var id = btn.getAttribute('data-id');
    var track = tracksCache.find(function (t) { return t.id === id; });
    if (!track) return;
    if (action === 'play') {
      if (playingTrackId === id) { stopPreview(); renderAllLists(); return; }
      stopPreview();
      previewAudio = new Audio(track.url);
      playingTrackId = id;
      previewAudio.addEventListener('ended', function () { playingTrackId = null; renderAllLists(); });
      previewAudio.play().catch(function () { playingTrackId = null; renderAllLists(); });
      renderAllLists();
    } else if (action === 'rename') startRename(id);
    else if (action === 'save-rename') await saveRename(id);
    else if (action === 'delete') {
      if (!window.confirm('Удалить трек «' + (track.display_name || track.name) + '»?')) return;
      if (playingTrackId === id) stopPreview();
      try {
        await apiFetch('/audio/' + encodeURIComponent(id), { method: 'DELETE' });
        tracksCache = tracksCache.filter(function (t) { return t.id !== id; });
        renderAllLists();
        notifyGamePlayerUpdated();
        toast('Трек удалён');
      } catch (err) { toast(err.message, 'error'); }
    }
  }

  async function handleUploadFiles(e, upBtn) {
    var files = Array.prototype.slice.call(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    var origHtml = upBtn.innerHTML;
    upBtn.disabled = true;
    upBtn.textContent = 'Сжатие ' + files.length + '...';
    try {
      var fd = new FormData();
      files.forEach(function (f) { fd.append('tracks', f); });
      var res = await apiFetch('/audio/upload', { method: 'POST', body: fd });
      tracksCache = Array.isArray(res.tracks) ? res.tracks : tracksCache;
      renderAllLists();
      notifyGamePlayerUpdated();
      toast('Загружено треков: ' + (res.uploaded_count || files.length));
    } catch (err) { toast(err.message, 'error'); }
    finally { upBtn.disabled = false; upBtn.innerHTML = origHtml; }
  }

  async function handleOptimizeExisting(btn) {
    var origHtml = btn.innerHTML;
    btn.disabled = true; btn.textContent = 'Чистка...';
    try {
      var res = await apiFetch('/audio/optimize-existing', { method: 'POST' });
      tracksCache = Array.isArray(res.tracks) ? res.tracks : tracksCache;
      renderAllLists();
      notifyGamePlayerUpdated();
      toast('Очищено имён: ' + (res.renamed_count || 0));
    } catch (err) { toast(err.message, 'error'); }
    finally { btn.disabled = false; btn.innerHTML = origHtml; }
  }

  async function fetchTracks() {
    try {
      var data = await apiFetch('/audio');
      tracksCache = Array.isArray(data) ? data : [];
      renderAllLists();
    } catch (err) {
      document.querySelectorAll('[data-aud-role="list"]').forEach(function (l) {
        l.innerHTML = '<div class="ml-aud-empty">Ошибка загрузки: ' + esc(err.message) + '</div>';
      });
    }
  }

  async function openAudioModal() {
    var el = ensureModalDom();
    el.classList.add('is-open');
    await fetchTracks();
  }

  function closeAudioModal() {
    stopPreview();
    editingTrackId = null;
    var el = document.getElementById('mlAudioLibraryBackdrop');
    if (el) el.classList.remove('is-open');
  }

  async function mountInline(container) {
    if (!container) return;
    injectStyles();
    inlineHost = container;
    if (!container.dataset.audMounted) {
      container.dataset.audMounted = '1';
      container.innerHTML = '<div class="ml-aud-inline-card">' + buildPanelHtml('inline', true) + '</div>';
      wireContainer(container, true);
    }
    await fetchTracks();
  }

  document.addEventListener('click', function (e) {
    var trigger = e.target.closest('[data-open-audio-library], [data-open-audio-lib], [data-open-audio], #openAudioLibraryBtn, #openAudioModalBtn, .open-audio-library-btn');
    if (trigger && !trigger.hasAttribute('data-inline-audio-tab')) {
      e.preventDefault();
      e.stopPropagation();
      openAudioModal();
    }
  }, true);

  var apiObj = { open: openAudioModal, close: closeAudioModal, mountInline: mountInline, stopPreview: stopPreview };
  window.MafLegendAudioLib = apiObj;
  window.MafLegendAudioLibrary = apiObj;
  window.AudioLibrary = apiObj;
  window.AudioLibraryModal = apiObj;
})();
