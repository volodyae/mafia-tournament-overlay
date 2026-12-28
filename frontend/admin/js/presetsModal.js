(function () {
  'use strict';

  let modalEl = null;
  let currentContextTournamentId = null;
  let onAppliedCallback = null;
  let presetsCache = [];
  let tournamentsCache = [];
  let expandedMenuId = null;
  let editingChatId = null;

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  function injectStyles() {
    if (document.getElementById('mlPresetsCleanCss')) return;
    const st = document.createElement('style');
    st.id = 'mlPresetsCleanCss';
    st.textContent = `
      .mlp-save-box { background: var(--bg-1, #101216); border: 1px solid var(--line, rgba(255,255,255,0.08)); border-radius: 10px; padding: 14px; margin-bottom: 14px; }
      .mlp-save-grid { display: grid; grid-template-columns: 1.2fr 1fr auto; gap: 8px; align-items: end; }
      @media (max-width: 640px) { .mlp-save-grid { grid-template-columns: 1fr; } }
      .mlp-lbl { display: block; font-size: 11.5px; color: var(--tx-2, #8A8F98); margin-bottom: 5px; font-weight: 500; }
      .mlp-list { display: flex; flex-direction: column; gap: 10px; max-height: 54vh; overflow-y: auto; padding-right: 2px; }
      .mlp-card { background: var(--bg-1, #101216); border: 1px solid var(--line, rgba(255,255,255,0.08)); border-radius: 10px; padding: 12px 14px; transition: border-color .15s; }
      .mlp-card:hover { border-color: rgba(255,255,255,0.16); }
      .mlp-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .mlp-brand { display: flex; align-items: center; gap: 12px; min-width: 0; flex: 1; }
      .mlp-logo { width: 40px; height: 40px; border-radius: 8px; background: var(--bg-2, #171A21); border: 1px solid var(--line); object-fit: contain; flex-shrink: 0; display: flex; align-items: center; justify-content: center; color: var(--tx-2); }
      .mlp-title-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .mlp-name { font-size: 14.5px; font-weight: 600; color: var(--tx-0, #F4F4F6); }
      .mlp-def-badge { font-size: 10.5px; font-weight: 600; padding: 2px 7px; border-radius: 5px; background: rgba(16,185,129,0.13); color: #34D399; border: 1px solid rgba(16,185,129,0.3); }
      .mlp-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-top: 4px; font-size: 12px; color: var(--tx-2, #8A8F98); }
      .mlp-dots { display: inline-flex; align-items: center; gap: 4px; }
      .mlp-dot { width: 10px; height: 10px; border-radius: 50%; border: 1px solid rgba(255,255,255,0.2); }
      .mlp-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
      .mlp-drawer { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--line, rgba(255,255,255,0.07)); display: flex; flex-wrap: wrap; gap: 6px; align-items: center; justify-content: space-between; }
      .mlp-chat-box { margin-top: 10px; padding: 12px; border-radius: 8px; background: var(--bg-0, #090A0D); border: 1px solid var(--line); display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 8px; }
    `;
    document.head.appendChild(st);
  }

  function ensureDom() {
    if (modalEl) return modalEl;
    injectStyles();
    modalEl = document.createElement('div');
    modalEl.id = 'mlAccountPresetsModal';
    modalEl.className = 'modal';
    modalEl.innerHTML = `
      <div class="modal-content" style="max-width: 680px; width: 95vw;">
        <div class="modal-header">
          <div>
            <h3 style="margin:0;">Сохранённые стили клуба</h3>
          </div>
          <button type="button" class="close-btn" id="mlpCloseBtn">&times;</button>
        </div>
        <div class="modal-body" id="mlpBody"></div>
      </div>`;
    document.body.appendChild(modalEl);
    modalEl.querySelector('#mlpCloseBtn').addEventListener('click', close);
    modalEl.addEventListener('click', (e) => { if (e.target === modalEl) close(); });
    return modalEl;
  }

  async function loadAll() {
    const [presets, trns] = await Promise.all([
      API.getPresets().catch(() => []),
      API.getTournaments().catch(() => [])
    ]);
    presetsCache = Array.isArray(presets) ? presets : [];
    tournamentsCache = Array.isArray(trns) ? trns : [];
  }

  function render() {
    const body = ensureDom().querySelector('#mlpBody');
    const srcOptions = tournamentsCache.map(t => {
      const sel = currentContextTournamentId && String(t.id) === String(currentContextTournamentId) ? 'selected' : '';
      const prefix = sel ? 'Текущий: ' : '';
      return `<option value="${esc(t.id)}" ${sel}>${prefix}${esc(t.name)}</option>`;
    }).join('');

    const listHtml = presetsCache.length === 0
      ? `<div style="padding: 28px 16px; text-align: center; color: var(--tx-2); font-size: 13px; border: 1px dashed var(--line); border-radius: 10px;">У вас пока нет сохранённых стилей. Настройте цвета, логотип и сцены на любом турнире и сохраните их выше, чтобы применять к новым турнирам в 1 клик.</div>`
      : presetsCache.map(p => {
          const ov = p.overlay_settings || {};
          const sc = p.scene_layouts || {};
          const chat = sc.chat || {};
          const redC = ov.red_color || '#C41E3A';
          const shC = ov.sheriff_color || '#E5A93C';
          const fontLabel = ({ oswald: 'Oswald', bebas: 'Sofia', fira: 'Fira', alumni: 'Alumni', tektur: 'Tektur' })[ov.font_family] || 'Oswald';
          const tplLabel = ({ classic: 'Classic Pro', apex: 'Apex', monolith: 'Monolith', console: 'Royal Editorial' })[ov.overlay_template || 'classic'] || 'Classic Pro';
          const scLabel = ({ classic_broadcast: 'Сцена: Classic', floating_glass: 'Сцена: Glass', network_bar: 'Сцена: Newsroom', arena_gold: 'Сцена: Arena' })[sc.scene_template || 'classic_broadcast'] || 'Сцена: Classic';
          const stLabel = ({ diagonal_blade: 'Клинок', camera_shutter: 'Затвор', twin_chevrons: 'Сведение', obsidian_eclipse: 'Затмение' })[sc.stinger?.variant || 'diagonal_blade'] || 'Клинок';
          const chatTags = [tplLabel, scLabel, 'Стингер: ' + stLabel, chat.twitch_channel ? 'TW: ' + chat.twitch_channel : '', chat.youtube_url ? 'YT' : '', chat.vk_url ? 'VK' : ''].filter(Boolean).join(' · ');
          const logoHtml = ov.logo_url
            ? `<img src="${esc(ov.logo_url)}" class="mlp-logo" alt="" onerror="this.style.display='none'">`
            : `<div class="mlp-logo"><svg class="ic" viewBox="0 0 24 24" style="width:18px;height:18px;"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg></div>`;
          const isMenuOpen = expandedMenuId === p.id;
          const isChatOpen = editingChatId === p.id;

          return `<div class="mlp-card" data-pid="${esc(p.id)}">
            <div class="mlp-top">
              <div class="mlp-brand">
                ${logoHtml}
                <div style="min-width:0;">
                  <div class="mlp-title-row">
                    <span class="mlp-name">${esc(p.name)}</span>
                    ${p.is_default ? '<span class="mlp-def-badge">По умолчанию</span>' : ''}
                  </div>
                  <div class="mlp-meta">
                    <span class="mlp-dots"><span class="mlp-dot" style="background:${esc(redC)};"></span><span class="mlp-dot" style="background:${esc(shC)};"></span></span>
                    <span>${esc(fontLabel)}</span>
                    ${chatTags ? `<span>· ${esc(chatTags)}</span>` : ''}
                  </div>
                </div>
              </div>
              <div class="mlp-right">
                ${currentContextTournamentId ? `<button type="button" class="btn btn-primary btn-sm" data-act="apply-all" data-id="${esc(p.id)}">Применить</button>` : ''}
                <button type="button" class="btn btn-secondary btn-sm" data-act="toggle-more" data-id="${esc(p.id)}" title="Дополнительные действия" style="padding:0 10px;">${isMenuOpen ? 'Скрыть' : 'Ещё ▾'}</button>
              </div>
            </div>
            ${isMenuOpen ? `
              <div class="mlp-drawer">
                <div style="display:flex; flex-wrap:wrap; gap:6px;">
                  ${currentContextTournamentId ? `
                    <button type="button" class="btn btn-secondary btn-sm" data-act="apply-overlay" data-id="${esc(p.id)}">Только плашки</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-act="apply-scenes" data-id="${esc(p.id)}">Только сцены и чат</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-act="overwrite" data-id="${esc(p.id)}">Обновить из текущего турнира</button>
                  ` : ''}
                  <button type="button" class="btn btn-secondary btn-sm" data-act="edit-chat" data-id="${esc(p.id)}">Каналы чата</button>
                  ${!p.is_default ? `<button type="button" class="btn btn-secondary btn-sm" data-act="make-default" data-id="${esc(p.id)}">Сделать основным</button>` : ''}
                </div>
                <button type="button" class="btn btn-danger btn-sm" data-act="delete" data-id="${esc(p.id)}">Удалить</button>
              </div>
            ` : ''}
            ${isChatOpen ? `
              <div class="mlp-chat-box" data-chat-form="${esc(p.id)}">
                <div><label class="mlp-lbl">Канал Twitch</label><input type="text" class="form-input" data-cf="tw" value="${esc(chat.twitch_channel || '')}" placeholder="hanna_ross"></div>
                <div><label class="mlp-lbl">YouTube (@канал или стрим)</label><input type="text" class="form-input" data-cf="yt" value="${esc(chat.youtube_url || '')}" placeholder="@channel"></div>
                <div><label class="mlp-lbl">VK Video Live</label><input type="text" class="form-input" data-cf="vk" value="${esc(chat.vk_url || '')}" placeholder="live.vkvideo.ru/..."></div>
                <div style="grid-column: 1 / -1; display:flex; justify-content:flex-end; gap:6px; margin-top:4px;">
                  <button type="button" class="btn btn-secondary btn-sm" data-act="cancel-chat">Отмена</button>
                  <button type="button" class="btn btn-primary btn-sm" data-act="save-chat" data-id="${esc(p.id)}">Сохранить каналы</button>
                </div>
              </div>
            ` : ''}
          </div>`;
        }).join('');

    body.innerHTML = `
      <form class="mlp-save-box" id="mlpCreateForm">
        <div class="mlp-save-grid">
          <div>
            <label class="mlp-lbl">Название нового стиля</label>
            <input type="text" id="mlpNewName" class="form-input" placeholder="Например: Основной клубный / Выездной финал" required maxlength="120">
          </div>
          <div>
            <label class="mlp-lbl">Скопировать настройки из</label>
            <select id="mlpSrcTrn" class="form-select">${srcOptions || '<option value="">Нет турниров</option>'}</select>
          </div>
          <button type="submit" class="btn btn-primary" style="height:36px;">Сохранить стиль</button>
        </div>
        <label style="display:inline-flex; align-items:center; gap:8px; font-size:12.5px; color:var(--tx-1); margin-top:10px; cursor:pointer;">
          <input type="checkbox" id="mlpNewDefault" style="width:15px; height:15px; accent-color:var(--acc);">
          <span>Использовать по умолчанию для всех новых турниров</span>
        </label>
      </form>
      <div class="mlp-list">${listHtml}</div>`;

    body.querySelector('#mlpCreateForm').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const name = body.querySelector('#mlpNewName').value.trim();
      const srcId = body.querySelector('#mlpSrcTrn').value;
      const isDef = body.querySelector('#mlpNewDefault').checked;
      if (!name) return;
      try {
        await API.createPreset({ name, from_tournament_id: srcId || null, is_default: isDef });
        UI.showToast('Стиль сохранён');
        await loadAll();
        render();
      } catch (err) { UI.showToast(err.message || 'Ошибка сохранения стиля', 'error'); }
    });

    body.querySelectorAll('[data-act]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const act = btn.getAttribute('data-act');
        const id = btn.getAttribute('data-id');
        try {
          if (act === 'toggle-more') {
            expandedMenuId = expandedMenuId === id ? null : id;
            if (expandedMenuId !== id) editingChatId = null;
            render();
          } else if (act === 'edit-chat') {
            editingChatId = editingChatId === id ? null : id;
            render();
          } else if (act === 'cancel-chat') {
            editingChatId = null;
            render();
          } else if (act === 'save-chat') {
            const box = body.querySelector(`[data-chat-form="${id}"]`);
            await API.updatePreset(id, {
              chat_override: {
                twitch_channel: box.querySelector('[data-cf="tw"]').value.trim(),
                youtube_url: box.querySelector('[data-cf="yt"]').value.trim(),
                vk_url: box.querySelector('[data-cf="vk"]').value.trim()
              }
            });
            editingChatId = null;
            UI.showToast('Каналы чата в стиле обновлены');
            await loadAll();
            render();
          } else if (act === 'make-default') {
            await API.updatePreset(id, { is_default: true });
            UI.showToast('Назначен стилем по умолчанию');
            await loadAll();
            render();
          } else if (act === 'overwrite') {
            if (!currentContextTournamentId) return;
            await API.updatePreset(id, { from_tournament_id: currentContextTournamentId });
            UI.showToast('Стиль обновлён настройками текущего турнира');
            await loadAll();
            render();
          } else if (act === 'delete') {
            if (!confirm('Удалить этот сохранённый стиль?')) return;
            await API.deletePreset(id);
            UI.showToast('Стиль удалён');
            await loadAll();
            render();
          } else if (act === 'apply-all' || act === 'apply-overlay' || act === 'apply-scenes') {
            if (!currentContextTournamentId) return;
            const scope = act === 'apply-overlay' ? 'overlay' : (act === 'apply-scenes' ? 'scenes' : 'all');
            await API.applyPresetToTournament(id, currentContextTournamentId, scope);
            UI.showToast('Стиль применён к турниру');
            if (typeof onAppliedCallback === 'function') onAppliedCallback();
            close();
          }
        } catch (err) { UI.showToast(err.message || 'Ошибка выполнения', 'error'); }
      });
    });
  }

  async function open(opts = {}) {
    currentContextTournamentId = opts.tournamentId || new URLSearchParams(location.search).get('id') || null;
    onAppliedCallback = opts.onApplied || null;
    ensureDom().classList.add('active');
    ensureDom().querySelector('#mlpBody').innerHTML = '<div style="padding:28px;text-align:center;color:var(--tx-2);">Загрузка стилей...</div>';
    await loadAll();
    render();
  }

  function close() {
    if (modalEl) modalEl.classList.remove('active');
  }

  document.addEventListener('click', (e) => {
    const t = e.target.closest('#openAccountPresetsBtn, #custOpenPresetsBtn, #openTournamentPresetsBtn, #openPresetsFromCustomizerBtn, [data-open-presets]');
    if (t) {
      e.preventDefault();
      const explicitTid = t.getAttribute('data-tournament-id') || '';
      if (window.MafLegendSceneStudio && typeof window.MafLegendSceneStudio.close === 'function') {
        window.MafLegendSceneStudio.close();
      }
      open({
        tournamentId: explicitTid || undefined,
        onApplied: () => {
          if (typeof window.__mlUpdateBroadcastStatusStrip === 'function') window.__mlUpdateBroadcastStatusStrip();
          else location.reload();
        }
      });
    }
  });

  window.MafLegendPresets = { open, close };
})();
