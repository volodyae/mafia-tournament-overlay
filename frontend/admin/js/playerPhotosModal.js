// Профессиональная Медиатека портретов игрока + интерактивный 3 : 3.25 Broadcast WebP-кроппер (Подэтап 3.3)
(function() {
  const OUT_W = 600;
  const OUT_H = 650; // Строгое каноничное соотношение 3 : 3.25 (600 / 650 = 3 / 3.25)
  const VIEW_W = 276;
  const VIEW_H = 299; // 276 * (3.25 / 3) = 299px

  let modalBack = null;
  let ctx = {
    playerId: '',
    nickname: '',
    tournamentId: '',
    currentTournamentCustomUrl: '',
    onUpdated: null
  };
  let gallery = [];
  let cropImg = null;
  let cropState = { scale: 1, minScale: 1, maxScale: 4, x: 0, y: 0, dragging: false, startX: 0, startY: 0 };

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function injectStyles() {
    if (document.getElementById('mlPhotosModalStyles')) return;
    const st = document.createElement('style');
    st.id = 'mlPhotosModalStyles';
    st.textContent = [
      '.mlpm-back { position:fixed; inset:0; z-index:100055; background:rgba(0,0,0,0.82); backdrop-filter:blur(6px); display:none; align-items:center; justify-content:center; padding:16px; }',
      '.mlpm-back.open { display:flex; }',
      '.mlpm-modal { width:min(880px, 100%); max-height:92vh; background:#0D0F14; border:1px solid #242A3A; border-radius:12px; color:#F1F5F9; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 28px 72px rgba(0,0,0,0.82); }',
      '.mlpm-head { display:flex; align-items:center; justify-content:space-between; padding:15px 20px; border-bottom:1px solid #1E2332; background:#11141C; }',
      '.mlpm-head h3 { margin:0; font-size:16px; font-weight:700; color:#F8FAFC; }',
      '.mlpm-sub { font-size:12px; color:#94A3B8; margin-top:2px; }',
      '.mlpm-close { width:32px; height:32px; border-radius:7px; border:1px solid #262C3D; background:#161A24; color:#94A3B8; cursor:pointer; font-size:18px; display:inline-flex; align-items:center; justify-content:center; }',
      '.mlpm-body { padding:18px 20px; overflow-y:auto; display:grid; grid-template-columns:312px 1fr; gap:20px; align-items:start; }',
      '@media (max-width:760px) { .mlpm-body { grid-template-columns:1fr; } }',
      '.mlpm-crop-panel { background:#121620; border:1px solid #222838; border-radius:10px; padding:14px; display:flex; flex-direction:column; gap:10px; }',
      '.mlpm-stage-wrap { width:' + VIEW_W + 'px; height:' + VIEW_H + 'px; margin:0 auto; position:relative; border-radius:8px; overflow:hidden; background:repeating-conic-gradient(#131722 0% 25%, #0C0F17 0% 50%) 50% / 18px 18px; border:1px solid #2C344A; cursor:grab; touch-action:none; user-select:none; }',
      '.mlpm-stage-wrap:active { cursor:grabbing; }',
      '.mlpm-guide { position:absolute; inset:0; pointer-events:none; border:1px solid rgba(245,184,65,0.40); box-shadow:inset 0 0 0 1px rgba(0,0,0,0.45); }',
      '.mlpm-guide::before { content:""; position:absolute; left:0; right:0; top:34%; border-top:1px dashed rgba(245,184,65,0.28); }',
      '.mlpm-guide::after { content:"3 : 3.25"; position:absolute; right:7px; bottom:6px; font-size:10px; font-weight:700; color:rgba(245,184,65,0.75); background:rgba(9,11,16,0.72); padding:1px 5px; border-radius:4px; }',
      '.mlpm-inp { height:34px; border-radius:7px; border:1px solid #262D3F; background:#090B10; color:#F8FAFC; padding:0 10px; font-size:12.5px; width:100%; box-sizing:border-box; }',
      '.mlpm-btn { height:32px; padding:0 11px; border-radius:6px; border:1px solid #283044; background:#171C28; color:#E2E8F0; font-size:12px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; justify-content:center; gap:6px; transition:all .14s ease; }',
      '.mlpm-btn:hover { border-color:#3E4966; color:#fff; }',
      '.mlpm-btn-pri { background:#F4F4F6; border-color:#F4F4F6; color:#090A0D; }',
      '.mlpm-btn-pri:hover { background:#D92342; }',
      '.mlpm-btn-gold { background:rgba(245,184,65,0.16); border-color:rgba(245,184,65,0.45); color:#FBBF24; }',
      '.mlpm-grid { display:grid; grid-template-columns:repeat(auto-fill, minmax(146px, 1fr)); gap:12px; }',
      '.mlpm-card { background:#12151E; border:1px solid #222838; border-radius:10px; overflow:hidden; display:flex; flex-direction:column; transition:border-color .15s ease; }',
      '.mlpm-card.is-pri { border-color:rgba(245,184,65,0.55); }',
      '.mlpm-card.is-tourn { border-color:#4ADE80; box-shadow:0 0 0 1px rgba(74,222,128,0.35); }',
      '.mlpm-pic { width:100%; aspect-ratio:3 / 3.25; background:#090B10; position:relative; overflow:hidden; }',
      '.mlpm-pic img { width:100%; height:100%; object-fit:cover; display:block; }',
      '.mlpm-tag { position:absolute; top:6px; left:6px; font-size:10px; font-weight:700; text-transform:uppercase; padding:2px 6px; border-radius:4px; background:rgba(9,11,16,0.82); color:#FBBF24; border:1px solid rgba(245,184,65,0.42); }',
      '.mlpm-tag.tourn { top:auto; bottom:6px; color:#4ADE80; border-color:rgba(74,222,128,0.45); }',
      '.mlpm-card-body { padding:8px 9px; display:flex; flex-direction:column; gap:6px; }',
      '.mlpm-lbl { font-size:12px; font-weight:600; color:#E2E8F0; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }',
      '.mlpm-card-acts { display:flex; flex-direction:column; gap:4px; }',
      '.mlpm-mini { height:26px; font-size:11px; padding:0 7px; border-radius:5px; }'
    ].join('\n');
    document.head.appendChild(st);
  }

  function clampOffsets() {
    if (!cropImg) return;
    const drawW = cropImg.naturalWidth * cropState.scale;
    const drawH = cropImg.naturalHeight * cropState.scale;
    const minX = Math.min(0, VIEW_W - drawW);
    const minY = Math.min(0, VIEW_H - drawH);
    cropState.x = Math.max(minX, Math.min(0, cropState.x));
    cropState.y = Math.max(minY, Math.min(0, cropState.y));
  }

  function drawCropCanvas() {
    if (!modalBack) return;
    const canvas = modalBack.querySelector('#mlpmCropCanvas');
    if (!canvas) return;
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, VIEW_W, VIEW_H);
    if (!cropImg) {
      c.fillStyle = '#64748B';
      c.font = '500 12px Inter, sans-serif';
      c.textAlign = 'center';
      c.fillText('Выберите файл для кадрирования', VIEW_W / 2, VIEW_H / 2 - 6);
      c.fillText('под пропорцию 3 : 3.25', VIEW_W / 2, VIEW_H / 2 + 14);
      return;
    }
    clampOffsets();
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    c.drawImage(
      cropImg,
      cropState.x,
      cropState.y,
      cropImg.naturalWidth * cropState.scale,
      cropImg.naturalHeight * cropState.scale
    );
  }

  function loadFileIntoCropper(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        cropImg = img;
        const coverScale = Math.max(VIEW_W / img.naturalWidth, VIEW_H / img.naturalHeight);
        cropState.minScale = coverScale;
        cropState.maxScale = coverScale * 4;
        cropState.scale = coverScale;
        cropState.x = (VIEW_W - img.naturalWidth * coverScale) / 2;
        cropState.y = (VIEW_H - img.naturalHeight * coverScale) * 0.25;
        const zoomSlider = modalBack?.querySelector('#mlpmZoomRange');
        if (zoomSlider) {
          zoomSlider.min = '100';
          zoomSlider.max = '380';
          zoomSlider.value = '100';
          zoomSlider.disabled = false;
        }
        drawCropCanvas();
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  async function exportCroppedWebpBlob() {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = OUT_W;
    outCanvas.height = OUT_H;
    const oc = outCanvas.getContext('2d');
    oc.imageSmoothingEnabled = true;
    oc.imageSmoothingQuality = 'high';
    const ratio = OUT_W / VIEW_W;
    oc.drawImage(
      cropImg,
      cropState.x * ratio,
      cropState.y * ratio,
      cropImg.naturalWidth * cropState.scale * ratio,
      cropImg.naturalHeight * cropState.scale * ratio
    );
    return new Promise((resolve, reject) => {
      outCanvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Не удалось сформировать WebP портрет'));
      }, 'image/webp', 0.90);
    });
  }

  async function uploadCroppedPortrait() {
    if (!cropImg) return UI.showToast('Сначала выберите файл фотографии', 'error');
    const saveBtn = modalBack.querySelector('#mlpmUploadCroppedBtn');
    const labelInp = modalBack.querySelector('#mlpmNewLabel');
    const label = (labelInp?.value || '').trim() || (ctx.tournamentId ? 'Турнирный образ' : 'Образ');
    try {
      if (saveBtn) saveBtn.disabled = true;
      const blob = await exportCroppedWebpBlob();
      const formData = new FormData();
      formData.append('photo', new File([blob], 'portrait-' + Date.now() + '.webp', { type: 'image/webp' }));

      const token = API.getToken();
      const baseUrl = (window.OVERLAY_CONFIG && window.OVERLAY_CONFIG.BASE_URL) || location.origin;
      const resp = await fetch(baseUrl + '/api/upload/player-photo', {
        method: 'POST',
        headers: token ? { 'Authorization': 'Bearer ' + token } : {},
        body: formData
      });
      if (!resp.ok) throw new Error('Ошибка загрузки портрета на сервер');
      const upJson = await resp.json();

      const makePrimary = !ctx.tournamentId || gallery.length === 0;
      await API.addPlayerPhoto(ctx.playerId, {
        photo_url: upJson.photo_url,
        label,
        is_primary: makePrimary
      });

      // Если окно открыто из конкретного турнира — сразу назначаем свежий портрет на этот турнир!
      if (ctx.tournamentId) {
        await API.setTournamentPlayerPhoto(ctx.tournamentId, ctx.playerId, upJson.photo_url);
        ctx.currentTournamentCustomUrl = upJson.photo_url;
      }

      cropImg = null;
      if (labelInp) labelInp.value = '';
      UI.showToast(ctx.tournamentId ? 'Портрет откадрирован и применён к турниру' : 'Портрет 3:3.25 добавлен в медиатеку');
      await reloadGallery();
      if (typeof ctx.onUpdated === 'function') ctx.onUpdated();
    } catch (err) {
      UI.showToast(err.message || 'Ошибка сохранения портрета', 'error');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  }

  async function reloadGallery() {
    const data = await API.getPlayerPhotos(ctx.playerId);
    ctx.nickname = data.player?.nickname || ctx.nickname;
    gallery = Array.isArray(data.photos) ? data.photos : [];
    renderModal();
  }

  function renderModal() {
    if (!modalBack) return;
    const cardsHtml = gallery.length ? gallery.map(ph => {
      const isTournSelected = ctx.tournamentId && ctx.currentTournamentCustomUrl && ctx.currentTournamentCustomUrl === ph.photo_url;
      const isEffectiveDefaultInTourn = ctx.tournamentId && !ctx.currentTournamentCustomUrl && ph.is_primary;
      const cardCls = 'mlpm-card' + (ph.is_primary ? ' is-pri' : '') + ((isTournSelected || isEffectiveDefaultInTourn) ? ' is-tourn' : '');
      return '<div class="' + cardCls + '">' +
        '<div class="mlpm-pic">' +
          '<img src="' + esc(ph.photo_url) + '" alt="">' +
          (ph.is_primary ? '<span class="mlpm-tag">Основной</span>' : '') +
          (isTournSelected ? '<span class="mlpm-tag tourn">В этом турнире</span>' : (isEffectiveDefaultInTourn ? '<span class="mlpm-tag tourn">В турнире (авто)</span>' : '')) +
        '</div>' +
        '<div class="mlpm-card-body">' +
          '<div class="mlpm-lbl" title="' + esc(ph.label) + '">' + esc(ph.label || 'Портрет') + '</div>' +
          '<div class="mlpm-card-acts">' +
            (ctx.tournamentId ? (
              isTournSelected
                ? '<button type="button" class="mlpm-btn mlpm-mini" data-act="clear-tourn" data-url="' + esc(ph.photo_url) + '">Сбросить на основной</button>'
                : '<button type="button" class="mlpm-btn mlpm-btn-pri mlpm-mini" data-act="use-tourn" data-url="' + esc(ph.photo_url) + '">Выбрать на этот турнир</button>'
            ) : '') +
            (!ph.is_primary ? '<button type="button" class="mlpm-btn mlpm-btn-gold mlpm-mini" data-act="make-pri" data-id="' + esc(ph.id) + '">Сделать основным</button>' : '') +
            '<div style="display:flex;gap:4px;">' +
              '<button type="button" class="mlpm-btn mlpm-mini" style="flex:1;" data-act="rename" data-id="' + esc(ph.id) + '" data-lbl="' + esc(ph.label || '') + '">Подпись</button>' +
              '<button type="button" class="mlpm-btn mlpm-mini" style="color:#FCA5A5;" data-act="del" data-id="' + esc(ph.id) + '">✕</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';
    }).join('') : '<div style="grid-column:1/-1;text-align:center;padding:34px 16px;border:1px dashed #262E42;border-radius:10px;color:#94A3B8;font-size:13px;">У игрока пока нет загруженных портретов. Загрузите фото слева — кроппер автоматически подготовит чёткий WebP 3 : 3.25 для эфира.</div>';

    modalBack.innerHTML =
      '<div class="mlpm-modal">' +
        '<div class="mlpm-head">' +
          '<div>' +
            '<h3>Медиатека портретов — ' + esc(ctx.nickname) + '</h3>' +
            '<div class="mlpm-sub">' + (ctx.tournamentId ? 'Выберите персональный образ конкретно на этот турнир (обновится в OBS мгновенно) или добавьте новый' : 'Все образы игрока хранятся в каноничной пропорции 3 : 3.25 (WebP 600×650)') + '</div>' +
          '</div>' +
          '<button type="button" class="mlpm-close" id="mlpmCloseX">&times;</button>' +
        '</div>' +
        '<div class="mlpm-body">' +
          '<div class="mlpm-crop-panel">' +
            '<div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#CBD5E1;">Студийный кроппер 3 : 3.25</div>' +
            '<div class="mlpm-stage-wrap" id="mlpmStage">' +
              '<canvas id="mlpmCropCanvas" width="' + VIEW_W + '" height="' + VIEW_H + '"></canvas>' +
              '<div class="mlpm-guide"></div>' +
            '</div>' +
            '<div style="display:flex;align-items:center;gap:8px;">' +
              '<span style="font-size:11px;color:#94A3B8;">Зум</span>' +
              '<input type="range" id="mlpmZoomRange" min="100" max="380" value="100" style="flex:1;" disabled>' +
            '</div>' +
            '<input type="file" id="mlpmFileInp" accept="image/*" style="display:none;">' +
            '<button type="button" class="mlpm-btn" id="mlpmPickFileBtn">Выбрать файл с диска</button>' +
            '<input type="text" id="mlpmNewLabel" class="mlpm-inp" placeholder="Подпись образа (напр. Финал / Смокинг)">' +
            '<button type="button" class="mlpm-btn mlpm-btn-pri" id="mlpmUploadCroppedBtn">' + (ctx.tournamentId ? 'Сохранить и поставить на турнир' : 'Сохранить портрет в медиатеку') + '</button>' +
            '<div style="border-top:1px solid #1E2434;padding-top:8px;display:flex;gap:6px;">' +
              '<input type="url" id="mlpmDirectUrl" class="mlpm-inp" placeholder="Или прямая ссылка https://...">' +
              '<button type="button" class="mlpm-btn" id="mlpmAddUrlBtn">+</button>' +
            '</div>' +
          '</div>' +
          '<div>' +
            '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;">' +
              '<span style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:0.05em;color:#CBD5E1;">Сохранённые образы (' + gallery.length + ')</span>' +
              (ctx.tournamentId && ctx.currentTournamentCustomUrl ? '<button type="button" class="mlpm-btn mlpm-mini" id="mlpmResetTopBtn">Вернуть основной портрет базы</button>' : '') +
            '</div>' +
            '<div class="mlpm-grid">' + cardsHtml + '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    drawCropCanvas();
    wireEvents();
  }

  function wireEvents() {
    modalBack.querySelector('#mlpmCloseX').onclick = () => modalBack.classList.remove('open');
    const fileInp = modalBack.querySelector('#mlpmFileInp');
    modalBack.querySelector('#mlpmPickFileBtn').onclick = () => fileInp.click();
    fileInp.onchange = (e) => { if (e.target.files && e.target.files[0]) loadFileIntoCropper(e.target.files[0]); };

    const stage = modalBack.querySelector('#mlpmStage');
    const zoomRange = modalBack.querySelector('#mlpmZoomRange');

    stage.addEventListener('pointerdown', (e) => {
      if (!cropImg) { fileInp.click(); return; }
      cropState.dragging = true;
      cropState.startX = e.clientX - cropState.x;
      cropState.startY = e.clientY - cropState.y;
      stage.setPointerCapture(e.pointerId);
    });
    stage.addEventListener('pointermove', (e) => {
      if (!cropState.dragging || !cropImg) return;
      cropState.x = e.clientX - cropState.startX;
      cropState.y = e.clientY - cropState.startY;
      drawCropCanvas();
    });
    stage.addEventListener('pointerup', () => { cropState.dragging = false; });
    stage.addEventListener('pointercancel', () => { cropState.dragging = false; });

    stage.addEventListener('wheel', (e) => {
      if (!cropImg) return;
      e.preventDefault();
      const prevScale = cropState.scale;
      const delta = e.deltaY < 0 ? 1.07 : 0.93;
      const nextScale = Math.max(cropState.minScale, Math.min(cropState.maxScale, prevScale * delta));
      const rect = stage.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      cropState.x = cx - ((cx - cropState.x) / prevScale) * nextScale;
      cropState.y = cy - ((cy - cropState.y) / prevScale) * nextScale;
      cropState.scale = nextScale;
      if (zoomRange) zoomRange.value = String(Math.round((nextScale / cropState.minScale) * 100));
      drawCropCanvas();
    }, { passive: false });

    if (zoomRange) {
      zoomRange.oninput = () => {
        if (!cropImg) return;
        const prevScale = cropState.scale;
        const nextScale = cropState.minScale * (Number(zoomRange.value) / 100);
        const cx = VIEW_W / 2;
        const cy = VIEW_H / 2;
        cropState.x = cx - ((cx - cropState.x) / prevScale) * nextScale;
        cropState.y = cy - ((cy - cropState.y) / prevScale) * nextScale;
        cropState.scale = nextScale;
        drawCropCanvas();
      };
    }

    modalBack.querySelector('#mlpmUploadCroppedBtn').onclick = uploadCroppedPortrait;
    modalBack.querySelector('#mlpmAddUrlBtn').onclick = async () => {
      const urlVal = modalBack.querySelector('#mlpmDirectUrl')?.value.trim() || '';
      const lblVal = modalBack.querySelector('#mlpmNewLabel')?.value.trim() || 'По ссылке';
      if (!urlVal) return UI.showToast('Вставьте прямую ссылку на изображение', 'error');
      try {
        await API.addPlayerPhoto(ctx.playerId, { photo_url: urlVal, label: lblVal, is_primary: !ctx.tournamentId });
        if (ctx.tournamentId) {
          await API.setTournamentPlayerPhoto(ctx.tournamentId, ctx.playerId, urlVal);
          ctx.currentTournamentCustomUrl = urlVal;
        }
        UI.showToast('Портрет добавлен');
        await reloadGallery();
        if (typeof ctx.onUpdated === 'function') ctx.onUpdated();
      } catch (err) {
        UI.showToast(err.message, 'error');
      }
    };

    const resetTopBtn = modalBack.querySelector('#mlpmResetTopBtn');
    if (resetTopBtn) {
      resetTopBtn.onclick = async () => {
        await API.setTournamentPlayerPhoto(ctx.tournamentId, ctx.playerId, null);
        ctx.currentTournamentCustomUrl = '';
        UI.showToast('Возвращён основной портрет игрока');
        renderModal();
        if (typeof ctx.onUpdated === 'function') ctx.onUpdated();
      };
    }

    modalBack.querySelectorAll('[data-act]').forEach(btn => {
      btn.onclick = async () => {
        const act = btn.dataset.act;
        const id = btn.dataset.id;
        const url = btn.dataset.url;
        try {
          if (act === 'make-pri') {
            await API.setPrimaryPlayerPhoto(ctx.playerId, id);
            UI.showToast('Основной портрет обновлён');
            await reloadGallery();
            if (typeof ctx.onUpdated === 'function') ctx.onUpdated();
          } else if (act === 'use-tourn' && ctx.tournamentId) {
            await API.setTournamentPlayerPhoto(ctx.tournamentId, ctx.playerId, url);
            ctx.currentTournamentCustomUrl = url;
            UI.showToast('Портрет применён на этот турнир и обновлён в эфире');
            renderModal();
            if (typeof ctx.onUpdated === 'function') ctx.onUpdated();
          } else if (act === 'clear-tourn' && ctx.tournamentId) {
            await API.setTournamentPlayerPhoto(ctx.tournamentId, ctx.playerId, null);
            ctx.currentTournamentCustomUrl = '';
            UI.showToast('Сброшено на основной портрет');
            renderModal();
            if (typeof ctx.onUpdated === 'function') ctx.onUpdated();
          } else if (act === 'rename') {
            const nextLbl = prompt('Подпись образа (например: Финал / Клубное джерси):', btn.dataset.lbl || '');
            if (!nextLbl || !nextLbl.trim()) return;
            await API.updatePlayerPhotoLabel(ctx.playerId, id, nextLbl.trim());
            await reloadGallery();
          } else if (act === 'del') {
            if (!confirm('Удалить этот портрет из медиатеки игрока?')) return;
            await API.deletePlayerPhoto(ctx.playerId, id);
            if (ctx.currentTournamentCustomUrl === url) ctx.currentTournamentCustomUrl = '';
            await reloadGallery();
            if (typeof ctx.onUpdated === 'function') ctx.onUpdated();
          }
        } catch (err) {
          UI.showToast(err.message || 'Ошибка операции', 'error');
        }
      };
    });
  }

  async function openPlayerPhotosModal(opts = {}) {
    if (!opts.playerId) return;
    injectStyles();
    cropImg = null;
    ctx = {
      playerId: opts.playerId,
      nickname: opts.nickname || 'Игрок',
      tournamentId: opts.tournamentId || '',
      currentTournamentCustomUrl: opts.customPhotoUrl || '',
      onUpdated: opts.onUpdated || null
    };
    if (!modalBack) {
      modalBack = document.createElement('div');
      modalBack.className = 'mlpm-back';
      document.body.appendChild(modalBack);
      modalBack.addEventListener('click', (e) => { if (e.target === modalBack) modalBack.classList.remove('open'); });
    }
    modalBack.innerHTML = '<div class="mlpm-modal"><div style="padding:38px;text-align:center;">Загрузка медиатеки...</div></div>';
    modalBack.classList.add('open');
    try {
      await reloadGallery();
    } catch (err) {
      UI.showToast('Ошибка загрузки медиатеки: ' + err.message, 'error');
      modalBack.classList.remove('open');
    }
  }

  window.MafLegendPlayerPhotos = { open: openPlayerPhotosModal };
})();
