// Менеджер клубных пресетов эфира, оверлея, ТВ-сцен и каналов мультичата (Этап 3.1)
(function() {
  const FONT_LABELS = {
    oswald: 'Oswald Broadcast',
    bebas: 'Sofia Sans Condensed',
    fira: 'Fira Sans Condensed',
    alumni: 'Alumni Sans',
    tektur: 'Tektur Cyber'
  };

  const PROFILE_LABELS = {
    stream_commentators: 'С комментаторами · 4 сцены',
    stream_no_comm: 'Без комментаторов · 3 сцены',
    stream_judge_mic: 'Судья-комментатор · 4 сцены',
    plates_only: 'Только плашки · 1 сцена',
    no_stream: 'Без трансляции'
  };

  let presets = [];
  let tournamentsCache = [];
  let contextTournamentId = '';
  let contextTournamentName = '';
  let modalBack = null;

  function esc(str) {
    return String(str ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function injectStyles() {
    if (document.getElementById('mlPresetsStyles')) return;
    const st = document.createElement('style');
    st.id = 'mlPresetsStyles';
    st.textContent = [
      '.mlp-back { position:fixed; inset:0; z-index:100040; background:rgba(0,0,0,0.78); backdrop-filter:blur(6px); display:none; align-items:center; justify-content:center; padding:18px; }',
      '.mlp-back.open { display:flex; }',
      '.mlp-modal { width:min(820px, 100%); max-height:90vh; background:#0D0F14; border:1px solid #242938; border-radius:12px; color:#F1F5F9; display:flex; flex-direction:column; overflow:hidden; box-shadow:0 24px 64px rgba(0,0,0,0.75); }',
      '.mlp-head { display:flex; align-items:center; justify-content:space-between; padding:16px 20px; border-bottom:1px solid #1E2330; background:#11141C; }',
      '.mlp-head h3 { margin:0; font-size:16px; font-weight:700; letter-spacing:0.01em; color:#F8FAFC; }',
      '.mlp-sub { font-size:12px; color:#94A3B8; margin-top:2px; }',
      '.mlp-close { width:32px; height:32px; border-radius:7px; border:1px solid #262C3D; background:#161A24; color:#94A3B8; cursor:pointer; font-size:18px; line-height:1; display:inline-flex; align-items:center; justify-content:center; }',
      '.mlp-close:hover { color:#fff; border-color:#3B435B; }',
      '.mlp-body { padding:18px 20px; overflow-y:auto; display:flex; flex-direction:column; gap:16px; }',
      '.mlp-capture-box { background:#121620; border:1px solid #23293A; border-radius:10px; padding:14px 16px; display:flex; flex-direction:column; gap:10px; }',
      '.mlp-cap-title { font-size:12px; font-weight:700; text-transform:uppercase; letter-spacing:0.06em; color:#CBD5E1; }',
      '.mlp-cap-grid { display:grid; grid-template-columns:1.3fr 1fr auto; gap:10px; align-items:end; }',
      '@media (max-width:720px) { .mlp-cap-grid { grid-template-columns:1fr; } }',
      '.mlp-field { display:flex; flex-direction:column; gap:5px; }',
      '.mlp-field label { font-size:11.5px; color:#94A3B8; font-weight:500; }',
      '.mlp-inp, .mlp-sel { height:36px; border-radius:7px; border:1px solid #262D3F; background:#090B10; color:#F8FAFC; padding:0 11px; font-size:13px; outline:none; }',
      '.mlp-inp:focus, .mlp-sel:focus { border-color:#C41E3A; }',
      '.mlp-chk-row { display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:10px; padding-top:2px; }',
      '.mlp-chk { display:inline-flex; align-items:center; gap:7px; font-size:12.5px; color:#CBD5E1; cursor:pointer; user-select:none; }',
      '.mlp-list { display:flex; flex-direction:column; gap:10px; }',
      '.mlp-empty { text-align:center; padding:28px 16px; border:1px dashed #252B3B; border-radius:10px; color:#94A3B8; font-size:13px; }',
      '.mlp-card { background:#12151E; border:1px solid #222736; border-radius:10px; padding:14px 16px; display:flex; flex-direction:column; gap:11px; transition:border-color .15s ease; }',
      '.mlp-card.is-def { border-color:rgba(244,244,246,0.28); background:#13161E; }',
      '.mlp-card-top { display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; }',
      '.mlp-card-id { display:flex; align-items:center; gap:12px; min-width:0; }',
      '.mlp-logo-box { width:40px; height:40px; border-radius:8px; background:#090B10; border:1px solid #262C3D; display:flex; align-items:center; justify-content:center; overflow:hidden; flex-shrink:0; }',
      '.mlp-logo-box img { width:100%; height:100%; object-fit:contain; }',
      '.mlp-name-row { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }',
      '.mlp-name { font-size:14.5px; font-weight:700; color:#F8FAFC; }',
      '.mlp-badge-def { font-size:10.5px; font-weight:600; padding:2px 7px; border-radius:4px; background:rgba(255,255,255,0.08); color:#F4F4F6; border:1px solid rgba(255,255,255,0.16); }',
      '.mlp-meta-pills { display:flex; align-items:center; gap:6px; flex-wrap:wrap; margin-top:4px; }',
      '.mlp-pill { display:inline-flex; align-items:center; gap:5px; font-size:11px; color:#CBD5E1; background:#191E2B; border:1px solid #272E40; padding:2px 8px; border-radius:5px; }',
      '.mlp-swatch { width:10px; height:10px; border-radius:50%; display:inline-block; border:1px solid rgba(255,255,255,0.25); }',
      '.mlp-actions { display:flex; align-items:center; gap:6px; flex-wrap:wrap; }',
      '.mlp-btn { height:31px; padding:0 10px; border-radius:6px; border:1px solid #283044; background:#171C28; color:#E2E8F0; font-size:12px; font-weight:600; cursor:pointer; display:inline-flex; align-items:center; gap:5px; transition:all .14s ease; }',
      '.mlp-btn:hover { border-color:#3E4966; color:#fff; background:#1E2433; }',
      '.mlp-btn-pri { background:#F4F4F6; border-color:#F4F4F6; color:#090A0D; }',
      '.mlp-btn-pri:hover { background:#FFFFFF; border-color:#FFFFFF; }',
      '.mlp-btn-del { color:#FCA5A5; border-color:rgba(239,68,68,0.28); }',
      '.mlp-btn-del:hover { background:rgba(239,68,68,0.14); border-color:#EF4444; color:#FEE2E2; }',
      '.mlp-chat-edit { border-top:1px solid #1E2332; padding-top:10px; display:none; grid-template-columns:1fr 1fr 1fr auto; gap:8px; align-items:end; }',
      '.mlp-chat-edit.open { display:grid; }',
      '@media (max-width:720px) { .mlp-chat-edit.open { grid-template-columns:1fr; } }'
    ].join('\n');
    document.head.appendChild(st);
  }

  async function refreshCreateDropdown() {
    const sel = document.getElementById('createPresetSelect');
    if (!sel || !window.API || typeof API.getPresets !== 'function') return;
    try {
      const list = await API.getPresets();
      presets = Array.isArray(list) ? list : [];
      if (!presets.length) {
        sel.innerHTML = '<option value="">Эталон MafLegend (пресетов пока нет)</option>';
        return;
      }
      sel.innerHTML =
        '<option value="">Авто (основной пресет клуба)</option>' +
        presets.map(p => '<option value="' + esc(p.id) + '"' + (p.is_default ? ' selected' : '') + '>' + esc(p.name) + (p.is_default ? ' · По умолчанию' : '') + '</option>').join('') +
        '<option value="__none__">Чистый эталон без пресета</option>';
    } catch (_) {}
  }

  async function loadAllData() {
    const [pList, tList] = await Promise.all([
      API.getPresets().catch(() => []),
      API.getTournaments().catch(() => [])
    ]);
    presets = Array.isArray(pList) ? pList : [];
    tournamentsCache = Array.isArray(tList) ? tList : [];
  }

  function renderModalContent() {
    if (!modalBack) return;
    const srcOptions = contextTournamentId
      ? '<option value="' + esc(contextTournamentId) + '" selected>Текущий турнир: ' + esc(contextTournamentName || 'Открытый турнир') + '</option>' +
        tournamentsCache.filter(t => t.id !== contextTournamentId).map(t => '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>').join('')
      : tournamentsCache.map(t => '<option value="' + esc(t.id) + '">' + esc(t.name) + '</option>').join('');

    const cardsHtml = presets.length ? presets.map(p => {
      const os = p.overlay_settings || {};
      const sl = p.scene_layouts || {};
      const chat = sl.chat || {};
      const redCol = os.red_color || '#C41E3A';
      const sherCol = os.sheriff_color || '#E5A93C';
      const fontLbl = FONT_LABELS[os.font_family || 'oswald'] || 'Oswald';
      const profLbl = PROFILE_LABELS[sl.profile || 'stream_commentators'] || 'С комментаторами';
      const logoHtml = os.logo_url
        ? '<img src="' + esc(os.logo_url) + '" alt="">'
        : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#64748B" stroke-width="1.8"><path d="M12 2L2 7l10 5 10-5-10-5Z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>';

      const chatTags = [];
      if (chat.twitch_channel) chatTags.push('TW: ' + chat.twitch_channel.replace(/^https?:\/\/(www\.)?twitch\.tv\//i, ''));
      if (chat.youtube_url) chatTags.push('YT Live');
      if (chat.vk_channel) chatTags.push('VK Live');

      return '<div class="mlp-card' + (p.is_default ? ' is-def' : '') + '" data-pid="' + esc(p.id) + '">' +
        '<div class="mlp-card-top">' +
          '<div class="mlp-card-id">' +
            '<div class="mlp-logo-box">' + logoHtml + '</div>' +
            '<div>' +
              '<div class="mlp-name-row">' +
                '<span class="mlp-name">' + esc(p.name) + '</span>' +
                (p.is_default ? '<span class="mlp-badge-def">По умолчанию</span>' : '') +
              '</div>' +
              '<div class="mlp-meta-pills">' +
                '<span class="mlp-pill"><span class="mlp-swatch" style="background:' + esc(redCol) + '"></span><span class="mlp-swatch" style="background:' + esc(sherCol) + '"></span>' + esc(fontLbl) + '</span>' +
                '<span class="mlp-pill">' + esc((p.scoring_system || 'bmf').toUpperCase()) + '</span>' +
                '<span class="mlp-pill">' + esc(profLbl) + '</span>' +
                (chatTags.length ? '<span class="mlp-pill">' + esc(chatTags.join(' · ')) + '</span>' : '') +
              '</div>' +
            '</div>' +
          '</div>' +
          '<div class="mlp-actions">' +
            (contextTournamentId ? (
              '<button type="button" class="mlp-btn mlp-btn-pri" data-act="apply-all" data-id="' + esc(p.id) + '"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" style="margin-right:5px;vertical-align:-2px;"><polyline points="20 6 9 17 4 12"/></svg>Применить шаблон</button>' +
              '<button type="button" class="mlp-btn" data-act="apply-overlay" data-id="' + esc(p.id) + '" title="Применить только цвета, шрифт, логотип и стиль плашек">Только оверлей</button>' +
              '<button type="button" class="mlp-btn" data-act="apply-scenes" data-id="' + esc(p.id) + '" title="Применить только раскладку ТВ-сцен, звук OBS и каналы чата">Только ТВ-сцены и Чат</button>' +
              '<button type="button" class="mlp-btn" data-act="overwrite" data-id="' + esc(p.id) + '" title="Обновить этот пресет настройками открытого турнира">Перезаписать с турнира</button>'
            ) : '') +
            '<button type="button" class="mlp-btn" data-act="toggle-chat" data-id="' + esc(p.id) + '">Каналы стрима</button>' +
            (!p.is_default ? '<button type="button" class="mlp-btn" data-act="make-default" data-id="' + esc(p.id) + '">Сделать основным</button>' : '') +
            '<button type="button" class="mlp-btn mlp-btn-del" data-act="delete" data-id="' + esc(p.id) + '">Удалить</button>' +
          '</div>' +
        '</div>' +
        '<div class="mlp-chat-edit" id="mlpChatRow_' + esc(p.id) + '">' +
          '<div class="mlp-field"><label>Канал Twitch (свой или гостевой)</label><input type="text" class="mlp-inp" data-f="tw" value="' + esc(chat.twitch_channel || '') + '" placeholder="twitch.tv/channel"></div>' +
          '<div class="mlp-field"><label>Стрим / @канал YouTube</label><input type="text" class="mlp-inp" data-f="yt" value="' + esc(chat.youtube_url || '') + '" placeholder="youtube.com/watch?v=..."></div>' +
          '<div class="mlp-field"><label>Канал VK Video Live</label><input type="text" class="mlp-inp" data-f="vk" value="' + esc(chat.vk_channel || '') + '" placeholder="live.vkvideo.ru/..."></div>' +
          '<button type="button" class="mlp-btn mlp-btn-pri" data-act="save-chat" data-id="' + esc(p.id) + '" style="height:36px;">Сохранить каналы</button>' +
        '</div>' +
      '</div>';
    }).join('') : '<div class="mlp-empty">У вас пока нет сохранённых пресетов клуба. Выберите эталонный турнир выше и нажмите «Сохранить пресет» — все цвета, шрифт, логотип, ТВ-сцены, микрофоны OBS и каналы чата сохранятся в один пакет.</div>';

    modalBack.innerHTML =
      '<div class="mlp-modal">' +
        '<div class="mlp-head">' +
          '<div style="display:flex;align-items:center;">' +
            '<h3>Шаблоны оформления и стрима</h3>' +
            '<span class="ml-help" tabindex="0" data-tip="Шаблон хранит цвета плашек, логотип, раскладку сцен OBS и каналы чата для быстрого запуска новых турниров.">?</span>' +
          '</div>' +
          '<button type="button" class="mlp-close" id="mlpCloseBtn">&times;</button>' +
        '</div>' +
        '<div class="mlp-body">' +
          '<div class="mlp-capture-box">' +
            '<div class="mlp-cap-title">Создать новый пресет из настроенного турнира</div>' +
            '<div class="mlp-cap-grid">' +
              '<div class="mlp-field">' +
                '<label>Название пресета</label>' +
                '<input type="text" id="mlpNewName" class="mlp-inp" placeholder="Например: Капитанский стол — Основной / Гостевой Twitch">' +
              '</div>' +
              '<div class="mlp-field">' +
                '<label>Взять все настройки из турнира</label>' +
                '<select id="mlpSourceTournament" class="mlp-sel">' +
                  (srcOptions || '<option value="">— Сначала создайте хотя бы один турнир —</option>') +
                '</select>' +
              '</div>' +
              '<button type="button" class="btn btn-primary" id="mlpCreateBtn" style="height:36px; white-space:nowrap;">Сохранить пресет</button>' +
            '</div>' +
            '<div class="mlp-chk-row">' +
              '<label class="mlp-chk"><input type="checkbox" id="mlpNewDefaultChk" ' + (!presets.length ? 'checked' : '') + '> Назначить пресетом клуба по умолчанию для всех новых турниров</label>' +
            '</div>' +
          '</div>' +
          '<div class="mlp-list">' + cardsHtml + '</div>' +
        '</div>' +
      '</div>';

    modalBack.querySelector('#mlpCloseBtn').onclick = closeModal;
    const createBtn = modalBack.querySelector('#mlpCreateBtn');
    if (createBtn) {
      createBtn.onclick = async () => {
        const nameInp = modalBack.querySelector('#mlpNewName');
        const srcSel = modalBack.querySelector('#mlpSourceTournament');
        const defChk = modalBack.querySelector('#mlpNewDefaultChk');
        const name = (nameInp?.value || '').trim();
        const sourceTid = srcSel?.value || '';
        if (!name) return UI.showToast('Введите название пресета', 'error');
        if (!sourceTid) return UI.showToast('Выберите исходный турнир', 'error');
        try {
          createBtn.disabled = true;
          await API.createPreset({
            name,
            source_tournament_id: sourceTid,
            is_default: Boolean(defChk?.checked)
          });
          UI.showToast('Пресет «' + name + '» сохранён');
          await loadAllData();
          await refreshCreateDropdown();
          renderModalContent();
        } catch (err) {
          UI.showToast('Ошибка: ' + err.message, 'error');
        } finally {
          createBtn.disabled = false;
        }
      };
    }

    modalBack.querySelectorAll('[data-act]').forEach(btn => {
      btn.onclick = async () => {
        const act = btn.dataset.act;
        const pid = btn.dataset.id;
        if (!pid) return;

        if (act === 'toggle-chat') {
          const row = modalBack.querySelector('#mlpChatRow_' + pid);
          if (row) row.classList.toggle('open');
          return;
        }

        if (act === 'save-chat') {
          const row = modalBack.querySelector('#mlpChatRow_' + pid);
          if (!row) return;
          const tw = row.querySelector('[data-f="tw"]')?.value.trim() || '';
          const yt = row.querySelector('[data-f="yt"]')?.value.trim() || '';
          const vk = row.querySelector('[data-f="vk"]')?.value.trim() || '';
          try {
            btn.disabled = true;
            await API.updatePreset(pid, {
              chat_override: { mode: 'builtin', twitch_channel: tw, youtube_url: yt, vk_channel: vk }
            });
            UI.showToast('Каналы стрима в пресете обновлены');
            await loadAllData();
            renderModalContent();
          } catch (err) {
            UI.showToast('Ошибка: ' + err.message, 'error');
          } finally {
            btn.disabled = false;
          }
          return;
        }

        if (act === 'make-default') {
          try {
            await API.updatePreset(pid, { is_default: true });
            UI.showToast('Назначен основным пресетом по умолчанию');
            await loadAllData();
            await refreshCreateDropdown();
            renderModalContent();
          } catch (err) {
            UI.showToast('Ошибка: ' + err.message, 'error');
          }
          return;
        }

        if (act === 'overwrite' && contextTournamentId) {
          try {
            btn.disabled = true;
            await API.updatePreset(pid, { source_tournament_id: contextTournamentId });
            UI.showToast('Пресет обновлён настройками текущего турнира');
            await loadAllData();
            renderModalContent();
          } catch (err) {
            UI.showToast('Ошибка: ' + err.message, 'error');
          } finally {
            btn.disabled = false;
          }
          return;
        }

        if ((act === 'apply-all' || act === 'apply-overlay' || act === 'apply-scenes') && contextTournamentId) {
          const scope = act === 'apply-overlay' ? 'overlay' : (act === 'apply-scenes' ? 'scenes' : 'all');
          try {
            btn.disabled = true;
            const res = await API.applyPresetToTournament(pid, contextTournamentId, scope);
            if ((scope === 'all' || scope === 'scenes') && res.tournament && res.tournament.scene_layouts) {
              const sl = res.tournament.scene_layouts;
              if (sl.sources) {
                localStorage.setItem('ml_scene_studio_sources_v3', JSON.stringify(sl.sources));
              }
            }
            UI.showToast('Пресет «' + (res.preset_name || '') + '» мгновенно применён в эфир');
            closeModal();
            setTimeout(() => window.location.reload(), 350);
          } catch (err) {
            UI.showToast('Ошибка применения: ' + err.message, 'error');
          } finally {
            btn.disabled = false;
          }
          return;
        }

        if (act === 'delete') {
          if (!confirm('Удалить этот пресет из аккаунта?')) return;
          try {
            await API.deletePreset(pid);
            UI.showToast('Пресет удалён');
            await loadAllData();
            await refreshCreateDropdown();
            renderModalContent();
          } catch (err) {
            UI.showToast('Ошибка удаления: ' + err.message, 'error');
          }
        }
      };
    });
  }

  async function openPresetsModal(opts = {}) {
    injectStyles();
    const uParams = new URLSearchParams(window.location.search);
    contextTournamentId = opts.tournamentId || uParams.get('id') || '';
    contextTournamentName = opts.tournamentName || document.getElementById('tournamentName')?.textContent?.trim() || '';

    if (!modalBack) {
      modalBack = document.createElement('div');
      modalBack.className = 'mlp-back';
      document.body.appendChild(modalBack);
      modalBack.addEventListener('click', (e) => { if (e.target === modalBack) closeModal(); });
    }
    modalBack.innerHTML = '<div class="mlp-modal"><div class="mlp-body" style="text-align:center;padding:36px;">Загрузка пресетов...</div></div>';
    modalBack.classList.add('open');

    await loadAllData();
    renderModalContent();
  }

  function closeModal() {
    if (modalBack) modalBack.classList.remove('open');
  }

  document.addEventListener('DOMContentLoaded', () => {
    refreshCreateDropdown();

    const createTournamentBtn = document.getElementById('createTournamentBtn');
    if (createTournamentBtn) {
      createTournamentBtn.addEventListener('click', () => refreshCreateDropdown());
    }

    const accBtn = document.getElementById('openAccountPresetsBtn');
    if (accBtn) accBtn.addEventListener('click', () => openPresetsModal());

    const trnBtn = document.getElementById('openTournamentPresetsBtn');
    if (trnBtn) trnBtn.addEventListener('click', () => openPresetsModal());

    const custBtn = document.getElementById('openPresetsFromCustomizerBtn');
    if (custBtn) {
      custBtn.addEventListener('click', () => {
        document.getElementById('overlayThemeModal')?.classList.remove('active');
        openPresetsModal();
      });
    }
  });

  window.MafLegendPresets = { open: openPresetsModal, refreshDropdown: refreshCreateDropdown };
})();
