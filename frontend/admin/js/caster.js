(function initMafLegendCasterRoom() {
  'use strict';

  if (!API.isAuthenticated()) {
    window.location.href = 'login.html';
    return;
  }

  const params = new URLSearchParams(location.search);
  const tournamentId = params.get('tournament') || params.get('id') || '';
  let tableNumber = Math.max(1, parseInt(params.get('table'), 10) || 1);
  let currentGameNumber = Math.max(1, parseInt(params.get('game'), 10) || 1);

  if (!tournamentId) {
    window.location.href = 'index.html';
    return;
  }

  const PAPER_KEY = 'ml_caster_paper_input_' + tournamentId;
  let tournament = null;
  let allGames = [];
  let gameData = null;
  let sock = null;
  let obsState = { obsConnected: false, currentScene: '', audioInputs: [] };
  let activeDossierPid = '';
  let paperInputMode = localStorage.getItem(PAPER_KEY) === '1';
  const SCENE_OBS_MAP = { day: 'ML — День', night: 'ML — Ночь', comm: 'ML — Студия', break: 'ML — Перерыв' };

  function snap30(ms) {
    const f = 1000 / 30;
    return Math.max(f, Math.round(ms / f) * f);
  }

  function syncUrlBar() {
    const u = new URL(location.href);
    u.searchParams.set('tournament', tournamentId);
    u.searchParams.set('table', String(tableNumber));
    u.searchParams.set('game', String(currentGameNumber));
    history.replaceState(null, '', u.toString());
    const backBtn = document.getElementById('mlcBackTournamentBtn');
    if (backBtn) backBtn.href = 'tournament.html?id=' + encodeURIComponent(tournamentId);
    const judgeLink = document.getElementById('mlcOpenJudgeProtocolBtn');
    if (judgeLink) judgeLink.href = 'game.html?tournament=' + encodeURIComponent(tournamentId) + '&table=' + tableNumber + '&game=' + currentGameNumber;
  }

  function resolveObsSceneName(slotKey) {
    const base = SCENE_OBS_MAP[slotKey] || 'ML — День';
    const totalTbl = Math.max(1, Number(tournament?.total_tables) || 1);
    return totalTbl > 1 ? (base + ' · Стол ' + tableNumber) : base;
  }

  function detectActiveSceneSlot() {
    const cur = String(obsState.currentScene || '');
    for (const [k, title] of Object.entries(SCENE_OBS_MAP)) {
      if (cur.startsWith(title)) return k;
    }
    return '';
  }

  function renderObsStatus() {
    const badge = document.getElementById('mlcObsBadge');
    if (badge) {
      if (obsState.obsConnected) {
        badge.className = 'mlc-pill ok';
        badge.textContent = '● OBS подключён' + (obsState.currentScene ? (' · ' + obsState.currentScene) : '');
      } else {
        badge.className = 'mlc-pill warn';
        badge.textContent = '○ OBS не подключён';
      }
    }
    const activeSlot = detectActiveSceneSlot();
    document.querySelectorAll('.mlc-scene-btn[data-scene]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.scene === activeSlot);
    });
  }

  function buildAudioStepsForScene(targetKey) {
    const sl = (tournament && tournament.scene_layouts) || {};
    const prof = sl.profile || 'stream_commentators';
    const src = sl.sources || {};
    const tblAudio = src.table_audio || '';
    const micInput = src.comm_mic || '';
    const steps = [];
    if (src.bg_music) steps.push({ type: 'mute', inputName: src.bg_music, muted: true });
    if (targetKey === 'night') {
      if (tblAudio) {
        steps.push({ type: 'mute', inputName: tblAudio, muted: true });
        steps.push({ type: 'monitor', inputName: tblAudio, monitorType: 'OBS_MONITORING_TYPE_NONE' });
      }
      if (micInput) steps.push({ type: 'mute', inputName: micInput, muted: prof === 'stream_judge_mic' });
    } else if (targetKey === 'day') {
      if (tblAudio) {
        steps.push({ type: 'mute', inputName: tblAudio, muted: false });
        steps.push({ type: 'monitor', inputName: tblAudio, monitorType: 'OBS_MONITORING_TYPE_MONITOR_AND_OUTPUT' });
      }
      if (micInput && (prof === 'stream_commentators' || prof === 'stream_judge_mic')) {
        steps.push({ type: 'mute', inputName: micInput, muted: true });
      }
    } else if (targetKey === 'comm' || targetKey === 'break') {
      if (tblAudio) {
        steps.push({ type: 'mute', inputName: tblAudio, muted: true });
        steps.push({ type: 'monitor', inputName: tblAudio, monitorType: 'OBS_MONITORING_TYPE_NONE' });
      }
      if (micInput) steps.push({ type: 'mute', inputName: micInput, muted: targetKey !== 'comm' });
    }
    return steps;
  }

  function switchLiveObsScene(targetKey) {

    if (!sock) return UI.showToast('Нет соединения с сервером', 'error');
    if (!obsState.obsConnected) {
      if (window.MafLegendSceneStudio) window.MafLegendSceneStudio.open({ tournamentId, table: tableNumber, rightTab: 'fx' });
      return UI.showToast('Подключите док-панель в OBS («Ссылка для OBS»)', 'error');
    }
    const sl = (tournament && tournament.scene_layouts) || {};
    const prevKey = detectActiveSceneSlot();
    const isDayNight = (prevKey === 'day' && targetKey === 'night') || (prevKey === 'night' && targetKey === 'day');
    const durMs = Math.round(snap30(isDayNight ? (Number(sl.stinger?.dn_ms) || 600) : (Number(sl.stinger?.major_ms) || 1200)));
    const cutMs = Math.round(snap30(durMs * 0.5));
    const targetSceneName = resolveObsSceneName(targetKey);
    const labelMap = { day: 'ДЕНЬ', night: 'НОЧЬ', comm: 'СТУДИЯ', break: 'ПЕРЕРЫВ' };
    const totalTbl = Math.max(1, Number(tournament?.total_tables) || 1);
    const sub = totalTbl > 1 ? (labelMap[targetKey] + ' · СТОЛ ' + tableNumber) : labelMap[targetKey];

    sock.emit('trigger_stinger', {
      tournamentId,
      table: tableNumber,
      style: isDayNight ? 'day_night' : 'major',
      variant: sl.stinger?.variant || 'diagonal_blade',
      durationMs: durMs,
      cutMs,
      title: tournament?.name || '',
      subtitle: sub,
      logoUrl: tournament?.overlay_settings?.logo_url || ''
    });

    setTimeout(() => {
      const steps = buildAudioStepsForScene(targetKey);
      steps.push({ type: 'scene', sceneName: targetSceneName, instantCut: true });
      sock.emit('obs_command', { action: 'batch', steps });
      obsState.currentScene = targetSceneName;
      renderObsStatus();
    }, cutMs);
  }

  async function pushPlayerDossierFromDb(seat) {
    if (!seat || !seat.player_id) return;
    if (activeDossierPid === seat.player_id) {
      await API.broadcastStudioDossier({ tournamentId, active: false });
      activeDossierPid = '';
      renderSeats();
      UI.showToast('Досье скрыто с экрана Студии');
      return;
    }
    try {
      const prof = await API.getPlayerProfile(seat.player_id);
      const s = prof.summary || {};
      const r = prof.roles || {};
      const partners = Array.isArray(prof.best_partners) ? prof.best_partners : [];
      const mapPartner = (p) => ({
        key: 'ml_' + p.id,
        nickname: p.nickname,
        photo_url: p.photo_url || '',
        red_wr: Number(p.wr) || 0,
        red_wins: Number(p.wins) || 0,
        red_games: Number(p.games) || 0,
        black_wr: Number(p.wr) || 0,
        black_wins: Number(p.wins) || 0,
        black_games: Number(p.games) || 0
      });
      const gp = Number(s.games_played) || 0;
      const fnd = Number(s.first_night_deaths) || 0;
      const dossierPlayer = {
        key: 'ml_' + seat.player_id,
        nickname: seat.nickname || prof.player?.nickname || 'Игрок',
        photo_url: seat.photo_url || prof.player?.photo_url || '',
        rank: s.mlr ? ('MLR ' + s.mlr) : 1,
        stages_played: Math.max(1, Number(s.tournaments_count) || 1),
        games: gp,
        winrate: Number(s.winrate) || 0,
        avg_points: Number(s.avg_score) || 0,
        total_points: Number(s.total_score) || 0,
        dop_points: Number(s.judge_bonus) || 0,
        lh_points: Number(s.lh_ci) || 0,
        mvp_games: 0,
        max_win_streak: 0,
        dop_rate: gp > 0 ? Math.min(100, Math.round((Math.max(0, Number(s.judge_bonus) || 0) / gp) * 100)) : 0,
        roles: {
          citizen: { label: 'Мирный', count: r.civilian?.games || 0, draw_pct: gp ? Math.round(((r.civilian?.games || 0) / gp) * 100) : 0, wins: r.civilian?.wins || 0, wr: r.civilian?.wr || 0 },
          sheriff: { label: 'Шериф', count: r.sheriff?.games || 0, draw_pct: gp ? Math.round(((r.sheriff?.games || 0) / gp) * 100) : 0, wins: r.sheriff?.wins || 0, wr: r.sheriff?.wr || 0 },
          mafia:   { label: 'Мафия', count: r.mafia?.games || 0, draw_pct: gp ? Math.round(((r.mafia?.games || 0) / gp) * 100) : 0, wins: r.mafia?.wins || 0, wr: r.mafia?.wr || 0 },
          don:     { label: 'Дон', count: r.don?.games || 0, draw_pct: gp ? Math.round(((r.don?.games || 0) / gp) * 100) : 0, wins: r.don?.wins || 0, wr: r.don?.wr || 0 }
        },
        pairs: {
          best_red: partners.slice(0, 2).map(mapPartner),
          best_black: partners.slice(0, 2).map(mapPartner),
          worst_red: [],
          worst_black: []
        },
        first_shot: {
          times: fnd,
          rate_pct: gp > 0 ? Math.round((fnd / gp) * 100) : 0,
          lh_2of3: 0,
          lh_3of3: 0,
          lh_attempts: fnd
        },
        best_seat: { seat: seat.position, wr: Number(s.winrate) || 0, wins: Number(s.wins) || 0, games: gp }
      };
      await API.broadcastStudioDossier({
        tournamentId,
        active: true,
        targetSlot: 'comm_cam',
        seriesTitle: tournament?.name || 'MafLegend',
        player: dossierPlayer
      });
      activeDossierPid = seat.player_id;
      renderSeats();
      UI.showToast('Досье «' + dossierPlayer.nickname + '» выведено на сцену Студия');
    } catch (err) {
      UI.showToast(err.message || 'Не удалось загрузить профиль игрока', 'error');
    }
  }

  function computeSeatElimStatus(seat) {
    if (!gameData) return 'alive';
    const rounds = Array.isArray(gameData.rounds) ? gameData.rounds : [];
    for (const r of rounds) {
      if (!r.mafia_miss && r.mafia_kill_player_id === seat.player_id) return 'killed';
      const vo = Array.isArray(r.voted_out_players) ? r.voted_out_players : [];
      if (vo.includes(seat.player_id)) return 'voted';
    }
    if (seat.is_eliminated) return 'removed';
    return 'alive';
  }

  async function setPaperSeatStatus(seat, nextState) {
    if (!gameData || !seat) return;
    const gid = gameData.id;
    const rounds = (gameData.rounds || []).slice().sort((a, b) => a.round_number - b.round_number);
    try {
      for (const r of rounds) {
        const killedHere = !r.mafia_miss && r.mafia_kill_player_id === seat.player_id;
        const vo = Array.isArray(r.voted_out_players) ? r.voted_out_players : [];
        const votedHere = vo.includes(seat.player_id);
        if (killedHere || votedHere) {
          const nextVo = vo.filter(id => id !== seat.player_id);
          await API.updateRound(gid, r.round_number, {
            mafia_kill_player_id: killedHere ? null : r.mafia_kill_player_id,
            mafia_miss: killedHere ? true : Boolean(r.mafia_miss),
            voted_out_players: nextVo,
            nobody_voted_out: nextVo.length === 0
          });
        }
      }
      if (seat.is_eliminated && nextState !== 'removed') {
        await API.setPlayerElimination(gid, seat.player_id, false);
      }

      if (nextState === 'removed') {
        await API.setPlayerElimination(gid, seat.player_id, true);
      } else if (nextState === 'killed') {
        const nextRn = rounds.length + 1;
        await API.addRound(gid, {
          round_number: nextRn,
          mafia_kill_player_id: seat.player_id,
          mafia_miss: false,
          don_check_player_id: null,
          don_check_none: true,
          sheriff_check_player_id: null,
          sheriff_check_none: true,
          voted_out_players: [],
          nobody_voted_out: true
        });
      } else if (nextState === 'voted') {
        if (rounds.length > 0) {
          const lastR = rounds[rounds.length - 1];
          const curVo = Array.isArray(lastR.voted_out_players) ? lastR.voted_out_players.slice() : [];
          if (!curVo.includes(seat.player_id)) curVo.push(seat.player_id);
          await API.updateRound(gid, lastR.round_number, {
            voted_out_players: curVo,
            nobody_voted_out: false
          });
        } else {
          await API.addRound(gid, {
            round_number: 1,
            mafia_kill_player_id: null,
            mafia_miss: true,
            don_check_player_id: null,
            don_check_none: true,
            sheriff_check_player_id: null,
            sheriff_check_none: true,
            voted_out_players: [seat.player_id],
            nobody_voted_out: false
          });
        }
      }
      if (sock) sock.emit('game_updated', { gameId: gid });
      await loadActiveGame();
    } catch (err) {
      UI.showToast(err.message || 'Ошибка обновления статуса игрока', 'error');
    }
  }

  function renderSeats() {
    const grid = document.getElementById('mlcSeatsGrid');
    const quickBar = document.getElementById('mlcPaperQuickBar');
    const subHint = document.getElementById('mlcTableSubHint');
    const headTitle = document.getElementById('mlcTableHeadTitle');
    if (!grid) return;

    if (quickBar) quickBar.style.display = paperInputMode ? 'flex' : 'none';
    if (subHint) {
      subHint.textContent = paperInputMode
        ? 'Режим ввода с бумаги активен: отмечайте роли, фолы, выставления и уходы игроков — плашки в стриме обновляются мгновенно.'
        : 'Безопасный режим: протокол судьи защищён от случайных кликов. Нажмите «Досье», чтобы вывести карточку игрока в Студию.';
    }
    if (headTitle) {
      headTitle.textContent = `Стол ${tableNumber} · Игра ${currentGameNumber}` + (gameData?.status === 'finished' ? ' (Завершена)' : '');
    }

    const seating = Array.isArray(gameData?.seating) ? gameData.seating.slice().sort((a, b) => a.position - b.position) : [];
    if (!seating.length) {
      grid.innerHTML = `<div style="grid-column:1/-1;padding:26px;text-align:center;color:#94A3B8;border:1px dashed rgba(255,255,255,0.12);border-radius:10px;">В Игре №${currentGameNumber} (Стол ${tableNumber}) ещё не назначена рассадка. <a href="game.html?tournament=${encodeURIComponent(tournamentId)}&table=${tableNumber}&game=${currentGameNumber}" style="color:#F4F4F6;text-decoration:underline;">Открыть игру для рассадки ↗</a></div>`;
      return;
    }

    const lhSel = document.getElementById('mlcLhKilledSel');
    const lhInp = document.getElementById('mlcLhSuspectsInp');
    if (lhSel) {
      const bm = gameData?.best_move || null;
      lhSel.innerHTML = seating.map(s => `<option value="${UI.escapeHtml(s.player_id)}" ${bm && bm.first_killed_player_id === s.player_id ? 'selected' : ''}>№${s.position} ${UI.escapeHtml(s.nickname)}</option>`).join('');
      if (lhInp && bm && !lhInp.matches(':focus')) {
        const byPid = new Map(seating.map(s => [s.player_id, s.position]));
        const nums = [bm.suspect_1, bm.suspect_2, bm.suspect_3].map(id => byPid.get(id)).filter(Boolean);
        lhInp.value = nums.join(' ');
      }
    }

    const nomSet = new Set((gameData?.nominees || []).map(n => n.player_id));
    const roleMap = { civilian: 'Мирный', sheriff: 'Шериф', mafia: 'Мафия', don: 'Дон' };
    const statusLabels = { alive: 'В игре', killed: 'Убит ночью', voted: 'Заголосован', removed: 'Удалён' };

    grid.innerHTML = seating.map(seat => {
      const rKey = seat.role || 'civilian';
      const stKey = computeSeatElimStatus(seat);
      const isDos = activeDossierPid === seat.player_id;
      const isNom = nomSet.has(seat.player_id);
      const fouls = Number(seat.fouls) || 0;
      const avaHtml = seat.photo_url
        ? `<img class="mlc-seat-ava" src="${UI.escapeHtml(seat.photo_url)}" alt="" onerror="this.style.visibility='hidden'">`
        : `<div class="mlc-seat-ava" style="display:flex;align-items:center;justify-content:center;color:#64748B;font-size:11px;font-weight:700;">${seat.position}</div>`;

      return `<div class="mlc-seat-card ${isDos ? 'is-dossier-on' : ''} ${stKey !== 'alive' ? 'is-elim' : ''}" data-pid="${UI.escapeHtml(seat.player_id)}">
        <div class="mlc-seat-main">
          <div class="mlc-seat-num">${seat.position}</div>
          ${avaHtml}
          <div class="mlc-seat-info">
            <div class="mlc-seat-nick">${UI.escapeHtml(seat.nickname)}</div>
            <div class="mlc-seat-sub">
              <span class="mlc-role-tag r-${UI.escapeHtml(rKey)}">${roleMap[rKey] || 'Мирный'}</span>
              <span>Фолов: <b>${fouls}</b></span>
              ${isNom ? '<span style="color:#FBBF24;font-weight:700;">· Выставлен</span>' : ''}
              ${stKey !== 'alive' ? `<span style="color:#FB7185;">· ${statusLabels[stKey]}</span>` : ''}
            </div>
          </div>
          <button type="button" class="btn ${isDos ? 'btn-primary' : 'btn-secondary'} btn-sm" data-act="dossier" data-pid="${UI.escapeHtml(seat.player_id)}" title="Вывести досье игрока на сцену Студия">${isDos ? 'В Студии ✓' : 'Досье'}</button>
        </div>
        ${paperInputMode ? `
          <div class="mlc-paper-tools">
            <div style="display:inline-flex;gap:3px;">
              ${[['civilian','Мир'],['sheriff','Шер'],['mafia','Маф'],['don','Дон']].map(([rk, rl]) =>
                `<button type="button" class="mlc-mini-btn ${rKey === rk ? 'active' : ''}" data-act="role" data-pos="${seat.position}" data-role="${rk}">${rl}</button>`
              ).join('')}
            </div>
            <div style="display:inline-flex;gap:3px;align-items:center;">
              <button type="button" class="mlc-mini-btn" data-act="foul" data-pid="${UI.escapeHtml(seat.player_id)}" data-delta="1">+Фол (${fouls})</button>
              ${fouls > 0 ? `<button type="button" class="mlc-mini-btn" data-act="foul" data-pid="${UI.escapeHtml(seat.player_id)}" data-delta="-1">−1</button>` : ''}
              <button type="button" class="mlc-mini-btn nom ${isNom ? 'active' : ''}" data-act="nom" data-pid="${UI.escapeHtml(seat.player_id)}" title="Выставить / снять с голосования">Выст.</button>
            </div>
            <select class="form-select" data-act="status" data-pid="${UI.escapeHtml(seat.player_id)}" style="height:26px;font-size:11px;padding:0 6px;width:auto;">
              <option value="alive" ${stKey === 'alive' ? 'selected' : ''}>В игре</option>
              <option value="killed" ${stKey === 'killed' ? 'selected' : ''}>Убит ночью</option>
              <option value="voted" ${stKey === 'voted' ? 'selected' : ''}>Заголосован</option>
              <option value="removed" ${stKey === 'removed' ? 'selected' : ''}>Удалён</option>
            </select>
          </div>
        ` : ''}
      </div>`;
    }).join('');

    grid.querySelectorAll('button[data-act="dossier"]').forEach(btn => {
      btn.onclick = () => {
        const seat = seating.find(s => String(s.player_id) === String(btn.dataset.pid));
        if (seat) pushPlayerDossierFromDb(seat);
      };
    });

    if (paperInputMode) {
      grid.querySelectorAll('button[data-act="role"]').forEach(btn => {
        btn.onclick = async () => {
          const pos = parseInt(btn.dataset.pos, 10);
          const nextRole = btn.dataset.role;
          const rolesPayload = seating.map(s => {
            const r = s.position === pos ? nextRole : (s.role || 'civilian');
            return { position: s.position, role: r, team: (r === 'mafia' || r === 'don') ? 'black' : 'red' };
          });
          try {
            await API.assignRoles(gameData.id, rolesPayload);
            if (sock) sock.emit('roles_changed', { gameId: gameData.id, positions: [pos] });
            await loadActiveGame();
          } catch (e) { UI.showToast(e.message || 'Ошибка смены роли', 'error'); }
        };
      });

      grid.querySelectorAll('button[data-act="foul"]').forEach(btn => {
        btn.onclick = async () => {
          try {
            await API.setPlayerFoul(gameData.id, btn.dataset.pid, parseInt(btn.dataset.delta, 10));
            if (sock) sock.emit('game_updated', { gameId: gameData.id });
            await loadActiveGame();
          } catch (e) { UI.showToast(e.message || 'Ошибка фолов', 'error'); }
        };
      });

      grid.querySelectorAll('button[data-act="nom"]').forEach(btn => {
        btn.onclick = async () => {
          const pid = btn.dataset.pid;
          const curList = (gameData.nominees || []).map(n => n.player_id);
          const idx = curList.indexOf(pid);
          if (idx >= 0) curList.splice(idx, 1); else curList.push(pid);
          try {
            await API.updateNominees(gameData.id, curList);
            if (sock) sock.emit('game_updated', { gameId: gameData.id });
            await loadActiveGame();
          } catch (e) { UI.showToast(e.message || 'Ошибка голосования', 'error'); }
        };
      });

      grid.querySelectorAll('select[data-act="status"]').forEach(sel => {
        sel.onchange = () => {
          const seat = seating.find(s => String(s.player_id) === String(sel.dataset.pid));
          if (seat) setPaperSeatStatus(seat, sel.value);
        };
      });
    }
  }

  function findGameForTableAndNum(tbl, gNum) {
    return allGames.find(g => (Number(g.table_number) || 1) === tbl && Number(g.game_number) === gNum)
      || allGames.find(g => Number(g.game_number) === gNum)
      || allGames[0]
      || null;
  }

  async function loadActiveGame() {
    const target = findGameForTableAndNum(tableNumber, currentGameNumber);
    if (!target) {
      gameData = null;
      renderSeats();
      return;
    }
    const prevGid = gameData?.id || '';
    gameData = await API.getGame(target.id);
    if (sock && gameData?.id && gameData.id !== prevGid) {
      sock.emit('join_game', gameData.id);
    }
    syncUrlBar();
    renderSeats();
  }

  function populateSelectors() {
    const totalTbl = Math.max(1, Number(tournament?.total_tables) || 1);
    const tblSel = document.getElementById('mlcTableSel');
    if (tblSel) {
      tblSel.style.display = totalTbl > 1 ? '' : 'none';
      tblSel.innerHTML = Array.from({ length: totalTbl }, (_, i) => `<option value="${i + 1}" ${i + 1 === tableNumber ? 'selected' : ''}>Стол ${i + 1}</option>`).join('');
    }
    const tblGames = allGames.filter(g => (Number(g.table_number) || 1) === tableNumber).sort((a, b) => a.game_number - b.game_number);
    const gSel = document.getElementById('mlcGameSel');
    if (gSel) {
      gSel.innerHTML = tblGames.map(g => `<option value="${g.game_number}" ${Number(g.game_number) === currentGameNumber ? 'selected' : ''}>Игра ${g.game_number}${g.confirmed ? ' ✓' : ''}</option>`).join('');
    }
    const teamBtn = document.getElementById('mlcShowTeamStandingsBtn');
    if (teamBtn) teamBtn.style.display = tournament?.is_team_tournament ? '' : 'none';
  }

  async function switchActiveOverlayGame(nextNum) {
    const prevId = gameData?.id || '';
    currentGameNumber = nextNum;
    populateSelectors();
    await loadActiveGame();
    if (sock && prevId) {
      sock.emit('switch_overlay_game', {
        tournamentId,
        currentGameId: prevId,
        nextGameNumber: currentGameNumber,
        table: tableNumber
      });
      UI.showToast(`Эфир переключён на Игру ${currentGameNumber}`);
    }
  }

  function prependFeedCard(feedId, htmlStr, isDon) {
    const box = document.getElementById(feedId);
    if (!box) return;
    if (box.querySelector('div[style*="text-align:center"]')) box.innerHTML = '';
    const item = document.createElement('div');
    item.className = 'mlc-feed-item' + (isDon ? ' don' : '');
    item.innerHTML = htmlStr;
    box.insertBefore(item, box.firstChild);
    while (box.children.length > 40) box.removeChild(box.lastChild);
  }

  function initSocket() {
    if (!window.io) return;
    const base = window.OVERLAY_CONFIG?.SOCKET_URL || location.origin;
    sock = window.io(base, { auth: { token: API.getToken() }, transports: ['websocket', 'polling'] });
    sock.on('connect', () => {
      sock.emit('join_scene_overlay', { tournamentId });
      if (gameData?.id) sock.emit('join_game', gameData.id);
      sock.emit('obs_rpc', { reqId: 'caster_ping_' + Date.now(), method: 'ping_status' }, (res) => {
        if (res && typeof res === 'object') { obsState = { ...obsState, ...res }; renderObsStatus(); }
      });
    });
    sock.on('obs_status', (st) => {
      obsState = { ...obsState, ...(st || {}) };
      renderObsStatus();
    });
    sock.on('game_updated', () => { loadActiveGame().catch(() => {}); });
    sock.on('roles_changed', () => { loadActiveGame().catch(() => {}); });
    sock.on('live_chat_message', (msg = {}) => {
      const plat = String(msg.platform || 'chat').toUpperCase();
      prependFeedCard('mlcChatFeed', `<div style="display:flex;justify-content:space-between;font-size:11px;color:#94A3B8;"><b>${UI.escapeHtml(msg.author || 'Зритель')}</b><span>${UI.escapeHtml(plat)}</span></div><div>${UI.escapeHtml(msg.text || '')}</div>`, false);
    });
    sock.on('donation_alert', (d = {}) => {
      prependFeedCard('mlcDonationsFeed', `<div style="display:flex;justify-content:space-between;align-items:center;"><b>${UI.escapeHtml(d.username || 'Аноним')}</b><strong style="color:#FCD34D;">${UI.escapeHtml((d.amount || '') + ' ' + (d.currency || ''))}</strong></div>${d.message ? `<div style="color:#CBD5E1;">${UI.escapeHtml(d.message)}</div>` : ''}`, true);
    });
  }

  async function boot() {
    const paperChk = document.getElementById('mlcPaperModeChk');
    const paperWrap = document.getElementById('mlcPaperToggleWrap');
    if (paperChk) {
      paperChk.checked = paperInputMode;
      paperWrap?.classList.toggle('active', paperInputMode);
      paperChk.onchange = () => {
        paperInputMode = paperChk.checked;
        localStorage.setItem(PAPER_KEY, paperInputMode ? '1' : '0');
        paperWrap?.classList.toggle('active', paperInputMode);
        renderSeats();
      };
    }

    document.getElementById('mlcShowAwardsBtn')?.addEventListener('click', () => {
      if (sock && gameData) {
        sock.emit('show_tournament_awards', { gameId: gameData.id, tournamentId });
        UI.showToast('Экран номинаций выведен в эфир');
      }
    });

    document.querySelectorAll('.mlc-scene-btn[data-scene]').forEach(btn => {
      btn.addEventListener('click', () => switchLiveObsScene(btn.dataset.scene));
    });

    document.getElementById('mlcOpenStudioBtn')?.addEventListener('click', () => {
      if (window.MafLegendSceneStudio) {
        window.MafLegendSceneStudio.open({
          tournamentId,
          table: tableNumber,
          rightTab: 'fx'
        });
      }
    });

    document.getElementById('mlcHideDossierBtn')?.addEventListener('click', async () => {
      await API.broadcastStudioDossier({ tournamentId, active: false }).catch(() => {});
      activeDossierPid = '';
      renderSeats();
      UI.showToast('Досье скрыто');
    });

    document.getElementById('mlcSaveLhBtn')?.addEventListener('click', async () => {
      if (!gameData) return;
      const killedPid = document.getElementById('mlcLhKilledSel')?.value || '';
      const raw = document.getElementById('mlcLhSuspectsInp')?.value || '';
      const nums = raw.split(/[^0-9]+/).map(x => parseInt(x, 10)).filter(n => n >= 1 && n <= 10);
      const byPos = new Map((gameData.seating || []).map(s => [Number(s.position), s.player_id]));
      try {
        await API.setBestMove(gameData.id, {
          first_killed_player_id: killedPid,
          suspect_1: byPos.get(nums[0]) || null,
          suspect_2: byPos.get(nums[1]) || null,
          suspect_3: byPos.get(nums[2]) || null
        });
        if (sock) sock.emit('best_move_declared', { gameId: gameData.id });
        await loadActiveGame();
        UI.showToast('Лучший ход обновлён на плашках');
      } catch (e) { UI.showToast(e.message || 'Ошибка записи ЛХ', 'error'); }
    });

    document.getElementById('mlcClearNomineesBtn')?.addEventListener('click', async () => {
      if (!gameData) return;
      await API.updateNominees(gameData.id, []).catch(() => {});
      if (sock) sock.emit('game_updated', { gameId: gameData.id });
      await loadActiveGame();
    });

    document.getElementById('mlcShowStandingsBtn')?.addEventListener('click', () => {
      if (sock && gameData) {
        sock.emit('show_tournament_standings', { gameId: gameData.id, tournamentId });
        UI.showToast('Таблица турнира выведена в эфир');
      }
    });
    document.getElementById('mlcShowTeamStandingsBtn')?.addEventListener('click', () => {
      if (sock && gameData) {
        sock.emit('show_team_standings', { gameId: gameData.id, tournamentId });
        UI.showToast('Командный зачёт выведен в эфир');
      }
    });
    document.getElementById('mlcHideResultsBtn')?.addEventListener('click', () => {
      if (sock && gameData) {
        sock.emit('hide_results_overlay', { gameId: gameData.id });
        UI.showToast('Таблица скрыта с экрана');
      }
    });
    document.getElementById('mlcTestDonationBtn')?.addEventListener('click', () => {
      if (sock) {
        sock.emit('send_test_donation', { tournamentId });
        UI.showToast('Тестовый донат отправлен');
      }
    });
    document.getElementById('mlcSendTestChatBtn')?.addEventListener('click', () => {
      if (sock) {
        sock.emit('send_test_chat', { tournamentId });
        UI.showToast('Тестовое сообщение отправлено');
      }
    });

    document.getElementById('mlcTableSel')?.addEventListener('change', async (e) => {
      tableNumber = parseInt(e.target.value, 10) || 1;
      populateSelectors();
      await loadActiveGame();
      renderObsStatus();
    });
    document.getElementById('mlcGameSel')?.addEventListener('change', (e) => {
      switchActiveOverlayGame(parseInt(e.target.value, 10) || 1);
    });
    document.getElementById('mlcPrevGameBtn')?.addEventListener('click', () => {
      if (currentGameNumber > 1) switchActiveOverlayGame(currentGameNumber - 1);
    });
    document.getElementById('mlcNextGameBtn')?.addEventListener('click', () => {
      const maxG = Number(tournament?.total_games) || 99;
      if (currentGameNumber < maxG) switchActiveOverlayGame(currentGameNumber + 1);
    });

    try {
      const [trn, games] = await Promise.all([
        API.getTournament(tournamentId),
        API.getTournamentGames(tournamentId)
      ]);
      tournament = trn;
      allGames = Array.isArray(games) ? games : [];
      document.getElementById('mlcTrnTitle').textContent = trn.name || 'Турнир';
      if (!params.get('game')) {
        const activeOrNext = allGames
          .filter(g => (Number(g.table_number) || 1) === tableNumber)
          .sort((a, b) => a.game_number - b.game_number)
          .find(g => !g.confirmed);
        if (activeOrNext) currentGameNumber = Number(activeOrNext.game_number) || 1;
      }
      populateSelectors();
      await loadActiveGame();
      initSocket();
      window.__mlUpdateBroadcastStatusStrip = async () => {
        tournament = await API.getTournament(tournamentId).catch(() => tournament);
      };
    } catch (err) {
      UI.showToast(err.message || 'Ошибка загрузки пульта кастера', 'error');
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
