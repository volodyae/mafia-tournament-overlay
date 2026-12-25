// MafLegend Player Career Card Modal — Roles Breakdown, Best Partners & Recent Games History
(function() {
  if (window.MafLegendPlayerProfile) return;

  let backEl = null;
  const esc = (s) => (window.UI ? UI.escapeHtml(String(s ?? '')) : String(s ?? ''));

  function injectStyles() {
    if (document.getElementById('ml-player-prof-css')) return;
    const st = document.createElement('style');
    st.id = 'ml-player-prof-css';
    st.textContent = [
      '.mlpp-back{position:fixed;inset:0;z-index:9920;background:rgba(4,5,8,0.78);backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;padding:12px;}',
      '.mlpp-back.open{display:flex;}',
      '.mlpp-win{width:min(760px,100%);max-height:90vh;background:#101217;border:1px solid rgba(255,255,255,0.14);border-radius:12px;display:flex;flex-direction:column;overflow:hidden;color:#F4F4F6;box-shadow:0 28px 72px rgba(0,0,0,0.78);}',
      '.mlpp-head{padding:14px 18px;border-bottom:1px solid rgba(255,255,255,0.07);display:flex;align-items:center;justify-content:space-between;gap:12px;}',
      '.mlpp-body{padding:16px 18px;overflow-y:auto;display:flex;flex-direction:column;gap:14px;}',
      '.mlpp-hero{display:flex;align-items:center;gap:14px;}',
      '.mlpp-ava{width:64px;aspect-ratio:3/3.25;border-radius:8px;object-fit:cover;background:#161922;border:1px solid rgba(255,255,255,0.12);flex-shrink:0;}',
      '.mlpp-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:8px;}',
      '.mlpp-kpi{background:#090A0D;border:1px solid rgba(255,255,255,0.07);border-radius:8px;padding:9px 11px;}',
      '.mlpp-kpi small{display:block;font-size:10.5px;text-transform:uppercase;letter-spacing:0.04em;color:#686E7E;font-weight:600;}',
      '.mlpp-kpi b{display:block;font-size:16px;margin-top:2px;font-variant-numeric:tabular-nums;}',
      '.mlpp-roles{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;}',
      '@media(max-width:640px){.mlpp-roles{grid-template-columns:repeat(2,1fr);}}',
      '.mlpp-role{background:#090A0D;border:1px solid rgba(255,255,255,0.07);border-radius:8px;padding:10px;}',
      '.mlpp-bar{height:3px;border-radius:2px;background:#1E222E;overflow:hidden;margin:6px 0;}',
      '.mlpp-bar>i{display:block;height:100%;background:#F4F4F6;}'
    ].join('\n');
    document.head.appendChild(st);
  }

  async function openProfile(playerId) {
    if (!playerId) return;
    injectStyles();
    if (!backEl) {
      backEl = document.createElement('div');
      backEl.className = 'mlpp-back';
      document.body.appendChild(backEl);
      backEl.addEventListener('click', (e) => { if (e.target === backEl) backEl.classList.remove('open'); });
    }
    backEl.innerHTML = '<div class="mlpp-win"><div class="mlpp-body" style="padding:36px;text-align:center;color:#A0A6B4;">Загрузка карточки игрока...</div></div>';
    backEl.classList.add('open');

    try {
      const d = await API.getPlayerProfile(playerId);
      const p = d.player, s = d.summary;
      const roleOrder = ['civilian', 'sheriff', 'mafia', 'don'];
      backEl.innerHTML =
        '<div class="mlpp-win">' +
          '<div class="mlpp-head">' +
            '<strong style="font-size:15px;">Профиль игрока</strong>' +
            '<button type="button" class="close-btn" id="mlppCloseBtn">&times;</button>' +
          '</div>' +
          '<div class="mlpp-body">' +
            '<div class="mlpp-hero">' +
              (p.photo_url ? `<img class="mlpp-ava" src="${esc(p.photo_url)}" alt="">` : '<div class="mlpp-ava"></div>') +
              '<div>' +
                `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;"><h3 style="font-size:20px;font-weight:700;">${esc(p.nickname)}</h3><span style="padding:2px 8px;border-radius:6px;background:#161922;border:1px solid rgba(255,255,255,0.16);font-size:12.5px;font-weight:700;">${s.mlr || 1000} MLR${!s.calibrated ? ' · калибр.' : ''}</span></div>` +
                `<div style="font-size:12.5px;color:#A0A6B4;margin-top:3px;">Турниров: <b>${s.tournaments_count}</b> · Партий: <b>${s.games_played}</b> · Побед: <b>${s.wins}</b> (${s.winrate}%)</div>` +
              '</div>' +
            '</div>' +
            '<div class="mlpp-kpis">' +
              `<div class="mlpp-kpi"><small>Рейтинг MLR</small><b>${s.mlr || 1000}</b></div>` +
              `<div class="mlpp-kpi"><small>Средний балл</small><b>${s.avg_score}</b></div>` +
              `<div class="mlpp-kpi"><small>Винрейт</small><b>${s.winrate}%</b></div>` +
              `<div class="mlpp-kpi"><small>Доп. судьи</small><b>${s.judge_bonus >= 0 ? '+' + s.judge_bonus : s.judge_bonus}</b></div>` +
              `<div class="mlpp-kpi"><small>ЛХ + Ci</small><b>${s.lh_ci >= 0 ? '+' + s.lh_ci : s.lh_ci}</b></div>` +
              `<div class="mlpp-kpi"><small>1-й отстрел</small><b>${s.first_night_deaths}</b></div>` +
            '</div>' +
            '<div class="mlpp-roles">' +
              roleOrder.map(rk => {
                const rb = d.roles[rk];
                return `<div class="mlpp-role">` +
                  `<div style="display:flex;justify-content:space-between;font-size:12px;font-weight:600;"><span>${esc(rb.label)}</span><span style="color:#686E7E;">${rb.games}</span></div>` +
                  `<div style="font-size:18px;font-weight:700;margin-top:3px;">${rb.wr}%</div>` +
                  `<div class="mlpp-bar"><i style="width:${Math.max(3, rb.wr)}%"></i></div>` +
                  `<div style="font-size:11px;color:#A0A6B4;">${rb.wins}В · Ср. ${rb.avg}</div>` +
                `</div>`;
              }).join('') +
            '</div>' +
            (d.best_partners && d.best_partners.length ? (
              '<div><div style="font-size:11px;font-weight:600;text-transform:uppercase;color:#686E7E;margin-bottom:6px;">Лучшие напарники по команде</div>' +
              '<div style="display:flex;gap:6px;flex-wrap:wrap;">' +
                d.best_partners.map(bp => `<span style="padding:5px 10px;border-radius:7px;background:#090A0D;border:1px solid rgba(255,255,255,0.08);font-size:12px;"><b>${esc(bp.nickname)}</b> · ${bp.wr}% <small style="color:#686E7E;">(${bp.wins}/${bp.games})</small></span>`).join('') +
              '</div></div>'
            ) : '') +
            '<div><div style="font-size:11px;font-weight:600;text-transform:uppercase;color:#686E7E;margin-bottom:6px;">Последние подтверждённые партии</div>' +
              (d.recent_games.length ? (
                '<div class="ml-table-wrap"><table class="ml-table"><thead><tr><th>Турнир</th><th>Игра</th><th>Роль</th><th>Исход</th><th style="text-align:right;">Балл</th></tr></thead><tbody>' +
                  d.recent_games.map(g => `<tr>
                    <td><a href="tournament.html?id=${encodeURIComponent(g.tournament_id)}" style="font-weight:500;">${esc(g.tournament_name)}</a></td>
                    <td>№${g.game_number}${g.table_number > 1 ? ' · Ст.' + g.table_number : ''} (сл. ${g.position || '—'})</td>
                    <td>${esc(g.role_label)}</td>
                    <td>${g.winner_team === 'draw' ? '<span style="color:#CBD5E1;font-weight:600;">Ничья</span>' : (g.won ? (g.winner_team === 'red' ? '<span style="display:inline-block;padding:1px 7px;border-radius:4px;font-size:11.5px;font-weight:600;background:rgba(225,29,72,0.15);color:#FB7185;border:1px solid rgba(225,29,72,0.32);">Победа · Мир</span>' : '<span style="display:inline-block;padding:1px 7px;border-radius:4px;font-size:11.5px;font-weight:600;background:#1A1D26;color:#F4F4F6;border:1px solid rgba(255,255,255,0.24);">Победа · Маф</span>') : '<span style="color:#7D8494;font-weight:500;">Поражение (' + (g.winner_team === 'red' ? 'Мир' : 'Маф') + ')</span>')}</td>
                    <td style="text-align:right;font-weight:700;">${g.total_score}</td>
                  </tr>`).join('') +
                '</tbody></table></div>'
              ) : '<div style="color:#686E7E;font-size:12.5px;">У игрока ещё нет завершённых партий на платформе.</div>') +
            '</div>' +
          '</div>' +
        '</div>';
      backEl.querySelector('#mlppCloseBtn')?.addEventListener('click', () => backEl.classList.remove('open'));
    } catch (err) {
      backEl.innerHTML = `<div class="mlpp-win"><div class="mlpp-body" style="padding:32px;text-align:center;color:#FB7185;">${esc(err.message || 'Ошибка загрузки профиля')}</div></div>`;
    }
  }

  window.MafLegendPlayerProfile = { open: openProfile };
})();
