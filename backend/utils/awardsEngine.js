'use strict';
// Честный спортивный движок турнирных номинаций MafLegend 2.0
// 1. MVP турнира — лидер по сумме чистых дополнительных баллов (судейские плюсы + ЛХ минус штрафы,
//    без накрутки финальным множителем) среди игроков без удалений/КК, прошедших дистанцию турнира.
// 2. Ролевые номинации (Мирный, Шериф, Мафия, Дон) — сглаженный индекс качества на роли с адаптивным
//    порогом дистанции (для коротких 4–6 и длинных 10–18 турниров) и премией за объём побед.

const ROLE_META = {
  civilian: { key: 'best_civilian', title: 'Лучший Мирный', titleEn: 'BEST CIVILIAN', k: 2.0, lhWeight: 0.75, ciWeight: 0.50 },
  sheriff:  { key: 'best_sheriff',  title: 'Лучший Шериф',  titleEn: 'BEST SHERIFF',  k: 1.1, lhWeight: 1.00, ciWeight: 0.50 },
  mafia:    { key: 'best_mafia',    title: 'Лучшая Мафия',  titleEn: 'BEST MAFIA',    k: 1.5, lhWeight: 1.00, ciWeight: 0.50 },
  don:      { key: 'best_don',      title: 'Лучший Дон',    titleEn: 'BEST DON',      k: 1.1, lhWeight: 1.00, ciWeight: 0.50 }
};

function r3(n) { return Math.round((Number(n) || 0) * 1000) / 1000; }
function r2(n) { return Math.round((Number(n) || 0) * 100) / 100; }

function computeMinRoleGames(role, confirmedGamesPerPlayerMax) {
  const g = Math.max(1, Number(confirmedGamesPerPlayerMax) || 1);
  if (role === 'civilian') return Math.max(2, Math.floor(0.40 * g));
  if (role === 'mafia') {
    if (g >= 12) return 3;
    return g >= 6 ? 2 : 1;
  }
  return g >= 10 ? 2 : 1; // sheriff, don
}

function computeTournamentAwards({ rows = [], standings = [], overrides = {}, scoringSystem = '' } = {}) {
  const byPlayer = new Map();
  for (const st of standings) {
    byPlayer.set(st.player_id, {
      player_id: st.player_id,
      nickname: st.nickname,
      photo_url: st.photo_url || '',
      standings_rank: byPlayer.size + 1,
      standings_total: Number(st.total_score) || 0,
      games_played: Number(st.games_played) || 0,
      wins: Number(st.wins) || 0,
      is_cut: Boolean(st.is_eliminated_after_cutoff),
      red_games: 0, red_wins: 0,
      black_games: 0, black_wins: 0,
      net_judge_impact: 0,
      pure_extra_total: 0,
      lh_total: 0,
      total_penalties: 0,
      has_red_card_or_removal: false,
      roles: {
        civilian: { games: 0, wins: 0, raw_pts: 0, net_bonus: 0 },
        sheriff:  { games: 0, wins: 0, raw_pts: 0, net_bonus: 0 },
        mafia:    { games: 0, wins: 0, raw_pts: 0, net_bonus: 0 },
        don:      { games: 0, wins: 0, raw_pts: 0, net_bonus: 0 }
      }
    });
  }

  // Авто-детект шкалы МСЛ (победа 2.5 + базовая оценка судьи 2.5) против БМФ (победа 1.0, база судьи 0)
  const isMsl = scoringSystem === 'msl' || rows.some(r => (Number(r.win_score) || 0) >= 2.0);
  const mslBaseJudge = isMsl ? 2.5 : 0;
  const severeCardThreshold = isMsl ? -2.0 : -1.0;

  const roleTotals = {
    civilian: { games: 0, pts: 0 },
    sheriff:  { games: 0, pts: 0 },
    mafia:    { games: 0, pts: 0 },
    don:      { games: 0, pts: 0 }
  };

  let maxPlayerGames = 0;
  let anyCutFlags = false;

  for (const r of rows) {
    if (!byPlayer.has(r.player_id)) {
      byPlayer.set(r.player_id, {
        player_id: r.player_id,
        nickname: r.nickname || 'Игрок',
        photo_url: r.photo_url || '',
        standings_rank: 999,
        standings_total: 0,
        games_played: 0,
        wins: 0,
        is_cut: Boolean(r.is_cut),
        red_games: 0, red_wins: 0,
        black_games: 0, black_wins: 0,
        net_judge_impact: 0,
        pure_extra_total: 0,
        lh_total: 0,
        total_penalties: 0,
        has_red_card_or_removal: false,
        roles: {
          civilian: { games: 0, wins: 0, raw_pts: 0, net_bonus: 0 },
          sheriff:  { games: 0, wins: 0, raw_pts: 0, net_bonus: 0 },
          mafia:    { games: 0, wins: 0, raw_pts: 0, net_bonus: 0 },
          don:      { games: 0, wins: 0, raw_pts: 0, net_bonus: 0 }
        }
      });
    }
    const p = byPlayer.get(r.player_id);
    if (r.is_cut) { p.is_cut = true; anyCutFlags = true; }

    const roleKey = ROLE_META[r.role] ? r.role : 'civilian';
    const meta = ROLE_META[roleKey];
    const winSc = Number(r.win_score) || 0;
    const jBonus = Number(r.judge_bonus) || 0;
    const penSc = Number(r.penalty_score) || 0;
    const cardPen = Number(r.card_penalty) || 0;
    const lhSc = Number(r.lh_score) || 0;
    const ciSc = Number(r.ci_score) || 0;

    // Чистый судейский доп сверх дефолтной базы (в МСЛ база = 2.5, в БМФ база = 0)
    const pureJudgeDelta = isMsl && jBonus >= 1.5 ? (jBonus - mslBaseJudge) : jBonus;
    const netJudgeOnly = pureJudgeDelta + penSc + cardPen;
    // Суммарный чистый дополнительный балл игрока за карту (судейский плюс + ЛХ минус штрафы, без Ci и без финального множителя)
    const pureExtra = netJudgeOnly + lhSc;

    const rolePts = winSc + jBonus + penSc + cardPen + meta.lhWeight * lhSc + meta.ciWeight * ciSc;
    const won = winSc > 0;

    p.net_judge_impact += netJudgeOnly;
    p.pure_extra_total += pureExtra;
    p.lh_total += lhSc;
    p.total_penalties += Math.abs(Math.min(0, penSc)) + Math.abs(Math.min(0, cardPen));
    if (r.card === 'red' || r.elimination_reason === 'removed' || cardPen <= severeCardThreshold) {
      p.has_red_card_or_removal = true;
    }

    if (roleKey === 'mafia' || roleKey === 'don' || r.team === 'black') {
      p.black_games += 1;
      if (won) p.black_wins += 1;
    } else {
      p.red_games += 1;
      if (won) p.red_wins += 1;
    }

    const bucket = p.roles[roleKey];
    bucket.games += 1;
    if (won) bucket.wins += 1;
    bucket.raw_pts += rolePts;
    bucket.net_bonus += pureExtra;

    roleTotals[roleKey].games += 1;
    roleTotals[roleKey].pts += rolePts;
  }

  for (const p of byPlayer.values()) {
    const gp = p.red_games + p.black_games;
    if (!p.games_played) p.games_played = gp;
    if (p.is_cut) anyCutFlags = true;
    if (p.games_played > maxPlayerGames) maxPlayerGames = p.games_played;
  }

  const awards = {};
  const safeOverrides = (overrides && typeof overrides === 'object') ? overrides : {};

  // 1. Ролевые номинации (Мирный, Шериф, Мафия, Дон)
  for (const [roleKey, meta] of Object.entries(ROLE_META)) {
    const totG = roleTotals[roleKey].games;
    const mu = totG > 0 ? (roleTotals[roleKey].pts / totG) : 0;
    const targetMinG = computeMinRoleGames(roleKey, maxPlayerGames);

    const formatRoleEntry = (p, b) => {
      const baseShrink = b.games > 0 ? (b.raw_pts + meta.k * mu) / (b.games + meta.k) : 0;
      // Премия за объём побед на дистанции (+3% за каждую победу сверх 1-й, потолок +15%)
      const volumeMult = 1 + Math.min(0.15, Math.max(0, b.wins - 1) * 0.03);
      const finalScore = r3(baseShrink * volumeMult);
      const wr = b.games > 0 ? Math.round((b.wins / b.games) * 100) : 0;
      return {
        player_id: p.player_id,
        nickname: p.nickname,
        photo_url: p.photo_url,
        standings_rank: p.standings_rank,
        games: b.games,
        wins: b.wins,
        win_rate: wr,
        role_games: b.games,
        role_wins: b.wins,
        role_wr: wr,
        role_raw_pts: r2(b.raw_pts),
        role_avg_pts: b.games > 0 ? r2(b.raw_pts / b.games) : 0,
        role_net_bonus: r2(b.net_bonus),
        shrinkage_score: finalScore,
        award_score: finalScore,
        total_penalties: r2(p.total_penalties)
      };
    };

    const buildCandidates = (minG) => {
      const list = [];
      for (const p of byPlayer.values()) {
        const b = p.roles[roleKey];
        if (b.games < minG || b.wins < 1) continue;
        list.push(formatRoleEntry(p, b));
      }
      list.sort((a, b) =>
        (b.award_score - a.award_score) ||
        (b.role_net_bonus - a.role_net_bonus) ||
        (b.role_wins - a.role_wins) ||
        (b.role_wr - a.role_wr) ||
        (a.total_penalties - a.total_penalties) ||
        (a.standings_rank - b.standings_rank)
      );
      return list;
    };

    let candidates = buildCandidates(targetMinG);
    let effectiveMinG = targetMinG;
    if (candidates.length === 0 && targetMinG > 1) {
      for (let m = targetMinG - 1; m >= 1; m--) {
        candidates = buildCandidates(m);
        if (candidates.length > 0) { effectiveMinG = m; break; }
      }
    }

    const overridePid = safeOverrides[meta.key] ? String(safeOverrides[meta.key]) : '';
    let winner = candidates[0] || null;
    let isManual = false;
    let unassigned = false;

    if (overridePid === '__none__') {
      winner = null;
      isManual = true;
      unassigned = true;
    } else if (overridePid && byPlayer.has(overridePid)) {
      const found = candidates.find(c => c.player_id === overridePid);
      winner = found || formatRoleEntry(byPlayer.get(overridePid), byPlayer.get(overridePid).roles[roleKey]);
      isManual = true;
    }

    awards[meta.key] = {
      key: meta.key,
      role: roleKey,
      title: meta.title,
      title_en: meta.titleEn,
      min_games_required: effectiveMinG,
      prior_mean: r3(mu),
      is_manual_override: isManual,
      unassigned,
      winner,
      candidates: candidates.slice(0, 5)
    };
  }

  // 2. Главная награда: MVP турнира — лидер по сумме чистых дополнительных баллов (судейские плюсы + ЛХ минус штрафы)
  //    среди участников, прошедших турнирную дистанцию (не отсеянных до финала и без красных карточек/удалений).
  const minMvpDistance = maxPlayerGames >= 4 ? Math.ceil(maxPlayerGames * 0.60) : 1;

  const buildMvpPool = (strictEligibility) => {
    const pool = [];
    for (const p of byPlayer.values()) {
      if (p.games_played < 1) continue;
      if (strictEligibility) {
        if (p.has_red_card_or_removal) continue;
        if (anyCutFlags && p.is_cut) continue;
        if (p.games_played < minMvpDistance) continue;
      }
      const redWr = p.red_games > 0 ? (p.red_wins / p.red_games) : 0;
      const blkWr = p.black_games > 0 ? (p.black_wins / p.black_games) : 0;
      const versatile = (p.red_games >= 1 && p.black_games >= 1 && redWr >= 0.5 && blkWr >= 0.5);
      pool.push({
        player_id: p.player_id,
        nickname: p.nickname,
        photo_url: p.photo_url,
        standings_rank: p.standings_rank,
        games_played: p.games_played,
        wins: p.wins,
        standings_total: r2(p.standings_total),
        total_score: r2(p.standings_total),
        extra_points: r2(p.pure_extra_total),
        net_judge_impact: r2(p.net_judge_impact),
        versatile,
        mvp_index: r3(p.pure_extra_total),
        award_score: r3(p.pure_extra_total),
        total_penalties: r2(p.total_penalties)
      });
    }
    pool.sort((a, b) =>
      (b.extra_points - a.extra_points) ||
      (b.net_judge_impact - a.net_judge_impact) ||
      (a.total_penalties - b.total_penalties) ||
      (b.wins - a.wins) ||
      (b.standings_total - a.standings_total) ||
      (a.standings_rank - b.standings_rank)
    );
    return pool;
  };

  let mvpList = buildMvpPool(true);
  if (mvpList.length === 0) mvpList = buildMvpPool(false);

  const mvpOverridePid = safeOverrides.mvp ? String(safeOverrides.mvp) : '';
  let mvpWinner = mvpList[0] || null;
  let mvpManual = false;
  let mvpUnassigned = false;

  if (mvpOverridePid === '__none__') {
    mvpWinner = null;
    mvpManual = true;
    mvpUnassigned = true;
  } else if (mvpOverridePid && byPlayer.has(mvpOverridePid)) {
    const found = mvpList.find(c => c.player_id === mvpOverridePid);
    if (found) {
      mvpWinner = found;
    } else {
      const p = byPlayer.get(mvpOverridePid);
      mvpWinner = {
        player_id: p.player_id,
        nickname: p.nickname,
        photo_url: p.photo_url,
        standings_rank: p.standings_rank,
        games_played: p.games_played,
        wins: p.wins,
        standings_total: r2(p.standings_total),
        total_score: r2(p.standings_total),
        extra_points: r2(p.pure_extra_total),
        net_judge_impact: r2(p.net_judge_impact),
        versatile: false,
        mvp_index: r3(p.pure_extra_total),
        award_score: r3(p.pure_extra_total),
        total_penalties: r2(p.total_penalties)
      };
    }
    mvpManual = true;
  }

  awards.mvp = {
    key: 'mvp',
    role: 'mvp',
    title: 'MVP турнира',
    title_en: 'TOURNAMENT MVP',
    is_manual_override: mvpManual,
    unassigned: mvpUnassigned,
    winner: mvpWinner,
    candidates: mvpList.slice(0, 5)
  };

  return awards;
}

module.exports = {
  ROLE_META,
  computeMinRoleGames,
  computeTournamentAwards
};
