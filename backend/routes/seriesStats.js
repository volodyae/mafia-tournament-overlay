const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const { requireAuth, requireActiveSubscription, hasTournamentAccess } = require('../middleware/auth');
const { matchImportedPlayers, stripEmojiAndNoise, normalizeExact } = require('../utils/nickMatcher');

let cachedActiveDossierByTournament = new Map(); // tournamentId -> dossierPayload | null

async function fetchJsonWithTimeout(url, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'MafLegend-Analytics/2.0',
        'Accept': 'application/json, text/plain, */*'
      }
    });
    if (!resp.ok) throw new Error('HTTP ' + resp.status + ' при обращении к ' + url);
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

function parseShifferInput(rawInput) {
  const s = String(rawInput || '').trim();
  if (!s) return { kind: 'series', id: '20', url: 'https://app.shiffer.info/#/turnirlist?type=20' };
  const seriesMatch = s.match(/[?&]type=(\d+)/i) || s.match(/^series:(\d+)$/i);
  if (seriesMatch) return { kind: 'series', id: seriesMatch[1], url: s };
  const clubMatch = s.match(/shiffer\.info\/(?:#\/Turnir\/|api\/club\/)(\d+)/i) || s.match(/^(\d+)$/);
  if (clubMatch) return { kind: 'club', id: clubMatch[1], url: s };
  throw new Error('Укажите ссылку на серию Shiffer (например https://app.shiffer.info/#/turnirlist?type=20) или турнир (#/Turnir/ID)');
}

function computeComprehensiveStats(gamesList, clubsById, shifferPlayersById, dbMatchByExtKey, seriesTitle) {
  // Фильтруем только реально завершённые игры (где розданы баллы или проставлен победитель и есть роли)
  const validGames = [];
  for (const g of (Array.isArray(gamesList) ? gamesList : [])) {
    const gps = Array.isArray(g.gameplayer) ? g.gameplayer : [];
    if (gps.length < 8) continue;
    let scoreSum = 0;
    let nonCitRoles = 0;
    for (const gp of gps) {
      scoreSum += Math.abs(Number(gp.score) || 0) + Math.abs(Number(gp.score_dop) || 0);
      if (Number(gp.role_id) > 1) nonCitRoles++;
    }
    if (scoreSum === 0 && nonCitRoles === 0) continue;
    if (g.winner_id !== 0 && g.winner_id !== 1) continue;
    validGames.push(g);
  }

  // Сортируем хронологически: по дате, club_id и номеру игры
  validGames.sort((a, b) => {
    const da = String(a.date || '');
    const db = String(b.date || '');
    if (da !== db) return da.localeCompare(db);
    if (Number(a.club_id) !== Number(b.club_id)) return Number(a.club_id) - Number(b.club_id);
    return (Number(a.number) || 0) - (Number(b.number) || 0);
  });

  const players = new Map();
  const uniqueClubs = new Set();
  let redWinsTotal = 0;
  let blackWinsTotal = 0;

  function getOrCreatePlayer(gp) {
    const rawNick = stripEmojiAndNoise(gp.PlayerName || ('Игрок #' + gp.player_id));
    const extKey = gp.player_id ? ('shiffer_' + gp.player_id) : ('nick_' + normalizeExact(rawNick));
    if (players.has(extKey)) return players.get(extKey);

    const dbMatched = dbMatchByExtKey.get(extKey);
    const shPlayer = gp.player_id ? shifferPlayersById.get(Number(gp.player_id)) : null;
    const shPhoto = shPlayer && shPlayer.img && !String(shPlayer.img).includes('no-foto') && !String(shPlayer.img).includes('no-image')
      ? ('https://shiffer.info/images/' + String(shPlayer.img).replace(/^\/+/, ''))
      : null;

    const pObj = {
      key: extKey,
      shiffer_id: gp.player_id || null,
      local_player_id: dbMatched?.id || null,
      nickname: dbMatched?.nickname || rawNick,
      shiffer_nickname: rawNick,
      photo_url: dbMatched?.photo_url || shPhoto || null,
      tournaments_set: new Set(),
      games: 0,
      wins: 0,
      losses: 0,
      total_points: 0,
      win_points: 0,
      dop_points: 0,
      penalty_points: 0,
      lh_points: 0,
      games_with_dop: 0,
      mvp_games: 0,
      roles: {
        citizen: { count: 0, wins: 0, dop: 0, pts: 0 },
        sheriff: { count: 0, wins: 0, dop: 0, pts: 0 },
        mafia:   { count: 0, wins: 0, dop: 0, pts: 0 },
        don:     { count: 0, wins: 0, dop: 0, pts: 0 }
      },
      first_shot: {
        times: 0,
        red_times: 0,
        black_times: 0,
        lh_attempts: 0,
        lh_sum_blacks: 0,
        lh_3of3: 0,
        lh_2of3: 0,
        lh_1of3: 0,
        lh_0of3: 0
      },
      seats: Array.from({ length: 10 }, (_, idx) => ({ seat: idx + 1, games: 0, wins: 0 })),
      streaks: { curWin: 0, maxWin: 0, curLoss: 0, maxLoss: 0 },
      partners: new Map(), // extKey -> { key, nickname, photo_url, redGames, redWins, blackGames, blackWins, oppGames, oppWins }
      recent_games: []
    };
    players.set(extKey, pObj);
    return pObj;
  }

  for (const g of validGames) {
    if (g.club_id) uniqueClubs.add(Number(g.club_id));
    const redWon = Number(g.winner_id) === 0;
    if (redWon) redWinsTotal++; else blackWinsTotal++;

    const gps = g.gameplayer || [];
    const fsPlayerId = g.gamefirstshot && g.gamefirstshot.player_id ? Number(g.gamefirstshot.player_id) : null;
    const fsScore = g.gamefirstshot ? (Number(g.gamefirstshot.score) || 0) : 0;

    // Подсчёт чёрных в ЛХ этой игры
    let blacksInBest = 0;
    let bestCount = 0;
    for (const gp of gps) {
      if (Number(gp.best) === 1) {
        bestCount++;
        if (Number(gp.role_id) === 2 || Number(gp.role_id) === 3) blacksInBest++;
      }
    }

    // Находим максимальный балл за игру (MVP партии)
    let maxGameTotal = -999;
    const seatEntries = gps.map(gp => {
      const p = getOrCreatePlayer(gp);
      const roleId = Number(gp.role_id) || 1;
      const isRed = (roleId === 1 || roleId === 4);
      const won = (isRed && redWon) || (!isRed && !redWon);
      const sc = Number(gp.score) || 0;
      const dop = Number(gp.score_dop) || 0;
      const minus = Number(gp.score_minus) || 0;
      const lh = (fsPlayerId && Number(gp.player_id) === fsPlayerId) ? fsScore : 0;
      const tot = sc + dop + minus + lh;
      if (tot > maxGameTotal) maxGameTotal = tot;
      return { gp, p, roleId, isRed, won, sc, dop, minus, lh, tot };
    });

    const clubMeta = clubsById.get(Number(g.club_id));
    const stageName = clubMeta?.name || ('Турнир #' + (g.club_id || ''));

    for (const item of seatEntries) {
      const { gp, p, roleId, isRed, won, sc, dop, minus, lh, tot } = item;
      if (g.club_id) p.tournaments_set.add(Number(g.club_id));
      p.games++;
      if (won) {
        p.wins++;
        p.streaks.curWin++;
        if (p.streaks.curWin > p.streaks.maxWin) p.streaks.maxWin = p.streaks.curWin;
        p.streaks.curLoss = 0;
      } else {
        p.losses++;
        p.streaks.curLoss++;
        if (p.streaks.curLoss > p.streaks.maxLoss) p.streaks.maxLoss = p.streaks.curLoss;
        p.streaks.curWin = 0;
      }

      p.total_points += tot;
      p.win_points += sc;
      p.dop_points += dop;
      p.penalty_points += minus;
      p.lh_points += lh;
      if (dop > 0) p.games_with_dop++;
      if (maxGameTotal > 1.01 && Math.abs(tot - maxGameTotal) < 0.001) p.mvp_games++;

      const rKey = roleId === 4 ? 'sheriff' : (roleId === 3 ? 'don' : (roleId === 2 ? 'mafia' : 'citizen'));
      p.roles[rKey].count++;
      if (won) p.roles[rKey].wins++;
      p.roles[rKey].dop += (dop + minus);
      p.roles[rKey].pts += tot;

      const box = parseInt(gp.boxNumber, 10);
      if (box >= 1 && box <= 10) {
        p.seats[box - 1].games++;
        if (won) p.seats[box - 1].wins++;
      }

      if (fsPlayerId && Number(gp.player_id) === fsPlayerId) {
        p.first_shot.times++;
        if (isRed) {
          p.first_shot.red_times++;
          if (bestCount > 0) {
            p.first_shot.lh_attempts++;
            p.first_shot.lh_sum_blacks += blacksInBest;
            if (blacksInBest >= 3) p.first_shot.lh_3of3++;
            else if (blacksInBest === 2) p.first_shot.lh_2of3++;
            else if (blacksInBest === 1) p.first_shot.lh_1of3++;
            else p.first_shot.lh_0of3++;
          }
        } else {
          p.first_shot.black_times++;
        }
      }

      // Связки с другими игроками за этим столом
      for (const other of seatEntries) {
        if (other.p.key === p.key) continue;
        let rel = p.partners.get(other.p.key);
        if (!rel) {
          rel = {
            key: other.p.key,
            nickname: other.p.nickname,
            photo_url: other.p.photo_url,
            together_games: 0,
            together_wins: 0,
            red_games: 0,
            red_wins: 0,
            black_games: 0,
            black_wins: 0,
            opp_games: 0,
            opp_wins: 0
          };
          p.partners.set(other.p.key, rel);
        }
        if (isRed === other.isRed) {
          rel.together_games++;
          if (won) rel.together_wins++;
          if (isRed) {
            rel.red_games++;
            if (won) rel.red_wins++;
          } else {
            rel.black_games++;
            if (won) rel.black_wins++;
          }
        } else {
          rel.opp_games++;
          if (won) rel.opp_wins++;
        }
      }

      p.recent_games.push({
        date: g.date || '',
        stage: stageName,
        game_number: Number(g.number) || 1,
        seat: box || null,
        role: rKey,
        won,
        total: Number(tot.toFixed(2)),
        dop: Number((dop + minus).toFixed(2))
      });
    }
  }

  const pct = (num, den) => den > 0 ? Number(((num / den) * 100).toFixed(1)) : 0;

  const serializedPlayers = Array.from(players.values()).map(p => {
    const redCount = p.roles.citizen.count + p.roles.sheriff.count;
    const redWins = p.roles.citizen.wins + p.roles.sheriff.wins;
    const blackCount = p.roles.mafia.count + p.roles.don.count;
    const blackWins = p.roles.mafia.wins + p.roles.don.wins;

    const partnersArr = Array.from(p.partners.values()).map(r => ({
      ...r,
      together_wr: pct(r.together_wins, r.together_games),
      red_wr: pct(r.red_wins, r.red_games),
      black_wr: pct(r.black_wins, r.black_games),
      opp_wr: pct(r.opp_wins, r.opp_games)
    }));

    // Лучшие / худшие связки в чёрной команде (минимум 2 совместные чёрные игры, фоллбэк 1 если мало игр)
    const blackMin = partnersArr.some(x => x.black_games >= 3) ? 3 : (partnersArr.some(x => x.black_games >= 2) ? 2 : 1);
    const blackPool = partnersArr.filter(x => x.black_games >= blackMin);
    const bestBlackPairs = [...blackPool].sort((a, b) => (b.black_wr - a.black_wr) || (b.black_wins - a.black_wins) || (b.black_games - a.black_games)).slice(0, 3);
    const worstBlackPairs = [...blackPool].sort((a, b) => (a.black_wr - b.black_wr) || (b.black_games - a.black_games)).slice(0, 3);

    // Лучшие / худшие связки за красных (минимум 5 совместных красных игр, адаптивный порог)
    const redMin = partnersArr.some(x => x.red_games >= 5) ? 5 : (partnersArr.some(x => x.red_games >= 3) ? 3 : 2);
    const redPool = partnersArr.filter(x => x.red_games >= redMin);
    const bestRedPairs = [...redPool].sort((a, b) => (b.red_wr - a.red_wr) || (b.red_wins - a.red_wins) || (b.red_games - a.red_games)).slice(0, 3);
    const worstRedPairs = [...redPool].sort((a, b) => (a.red_wr - b.red_wr) || (b.red_games - a.red_games)).slice(0, 3);

    // Общие лучшие / худшие напарники (в одной команде любого цвета)
    const togMin = partnersArr.some(x => x.together_games >= 6) ? 6 : (partnersArr.some(x => x.together_games >= 3) ? 3 : 2);
    const togPool = partnersArr.filter(x => x.together_games >= togMin);
    const bestOverallPairs = [...togPool].sort((a, b) => (b.together_wr - a.together_wr) || (b.together_wins - a.together_wins)).slice(0, 3);
    const worstOverallPairs = [...togPool].sort((a, b) => (a.together_wr - b.together_wr) || (b.together_games - a.together_games)).slice(0, 3);

    // Самый неудобный соперник (когда по разные стороны баррикад — у игрока минимальный винрейт против него)
    const oppMin = partnersArr.some(x => x.opp_games >= 5) ? 5 : 3;
    const nemesisList = partnersArr.filter(x => x.opp_games >= oppMin)
      .sort((a, b) => (a.opp_wr - b.opp_wr) || (b.opp_games - a.opp_games)).slice(0, 2);

    const seatsFormatted = p.seats.map(s => ({ ...s, wr: pct(s.wins, s.games) }));
    const bestSeatObj = [...seatsFormatted].filter(s => s.games >= 2).sort((a, b) => (b.wr - a.wr) || (b.games - a.games))[0] || null;

    return {
      key: p.key,
      shiffer_id: p.shiffer_id,
      local_player_id: p.local_player_id,
      nickname: p.nickname,
      shiffer_nickname: p.shiffer_nickname,
      photo_url: p.photo_url,
      stages_played: p.tournaments_set.size,
      games: p.games,
      wins: p.wins,
      losses: p.losses,
      winrate: pct(p.wins, p.games),
      total_points: Number(p.total_points.toFixed(2)),
      avg_points: p.games > 0 ? Number((p.total_points / p.games).toFixed(3)) : 0,
      dop_points: Number(p.dop_points.toFixed(2)),
      avg_dop: p.games > 0 ? Number((p.dop_points / p.games).toFixed(3)) : 0,
      penalty_points: Number(p.penalty_points.toFixed(2)),
      lh_points: Number(p.lh_points.toFixed(2)),
      dop_rate: pct(p.games_with_dop, p.games),
      mvp_games: p.mvp_games,
      max_win_streak: p.streaks.maxWin,
      max_loss_streak: p.streaks.maxLoss,
      teams: {
        red:   { count: redCount,   draw_pct: pct(redCount, p.games),   wins: redWins,   wr: pct(redWins, redCount) },
        black: { count: blackCount, draw_pct: pct(blackCount, p.games), wins: blackWins, wr: pct(blackWins, blackCount) }
      },
      roles: {
        citizen: { label: 'Мирный', count: p.roles.citizen.count, draw_pct: pct(p.roles.citizen.count, p.games), wins: p.roles.citizen.wins, wr: pct(p.roles.citizen.wins, p.roles.citizen.count), dop: Number(p.roles.citizen.dop.toFixed(2)), avg_pts: p.roles.citizen.count ? Number((p.roles.citizen.pts / p.roles.citizen.count).toFixed(2)) : 0 },
        sheriff: { label: 'Шериф',  count: p.roles.sheriff.count, draw_pct: pct(p.roles.sheriff.count, p.games), wins: p.roles.sheriff.wins, wr: pct(p.roles.sheriff.wins, p.roles.sheriff.count), dop: Number(p.roles.sheriff.dop.toFixed(2)), avg_pts: p.roles.sheriff.count ? Number((p.roles.sheriff.pts / p.roles.sheriff.count).toFixed(2)) : 0 },
        mafia:   { label: 'Мафия',  count: p.roles.mafia.count,   draw_pct: pct(p.roles.mafia.count, p.games),   wins: p.roles.mafia.wins,   wr: pct(p.roles.mafia.wins, p.roles.mafia.count),   dop: Number(p.roles.mafia.dop.toFixed(2)),   avg_pts: p.roles.mafia.count ? Number((p.roles.mafia.pts / p.roles.mafia.count).toFixed(2)) : 0 },
        don:     { label: 'Дон',    count: p.roles.don.count,     draw_pct: pct(p.roles.don.count, p.games),     wins: p.roles.don.wins,     wr: pct(p.roles.don.wins, p.roles.don.count),     dop: Number(p.roles.don.dop.toFixed(2)),     avg_pts: p.roles.don.count ? Number((p.roles.don.pts / p.roles.don.count).toFixed(2)) : 0 }
      },
      first_shot: {
        ...p.first_shot,
        rate_pct: pct(p.first_shot.times, p.games),
        avg_lh_blacks: p.first_shot.lh_attempts > 0 ? Number((p.first_shot.lh_sum_blacks / p.first_shot.lh_attempts).toFixed(2)) : 0
      },
      raw_partners: partnersArr,
      pairs: {
        best_black: bestBlackPairs,
        worst_black: worstBlackPairs,
        best_red: bestRedPairs,
        worst_red: worstRedPairs,
        best_overall: bestOverallPairs,
        worst_overall: worstOverallPairs,
        nemesis: nemesisList
      },
      seats: seatsFormatted,
      best_seat: bestSeatObj,
      recent_games: p.recent_games.slice(-12).reverse()
    };
  }).sort((a, b) => (b.total_points - a.total_points) || (b.winrate - a.winrate) || (b.games - a.games));

  serializedPlayers.forEach((p, idx) => { p.rank = idx + 1; });

  return {
    series_title: seriesTitle,
    fetched_at: new Date().toISOString(),
    summary: {
      total_games: validGames.length,
      total_stages: uniqueClubs.size,
      total_players: serializedPlayers.length,
      red_wins: redWinsTotal,
      black_wins: blackWinsTotal,
      red_wr: pct(redWinsTotal, validGames.length),
      black_wr: pct(blackWinsTotal, validGames.length)
    },
    players: serializedPlayers
  };
}

// Получить список всех сохранённых слепков аналитики (публично для оверлея и админки)
router.get('/snapshots', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const r = await pool.query('SELECT series_key, title, source_url, updated_at FROM series_analytics_snapshots ORDER BY updated_at DESC');
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

function buildPairsForAllowedSet(rawPartners, allowedKeysSet, playerMetaByKey) {
  const list = (Array.isArray(rawPartners) ? rawPartners : [])
    .filter(r => !allowedKeysSet || allowedKeysSet.has(r.key))
    .map(r => {
      const fresh = playerMetaByKey.get(r.key);
      return fresh ? { ...r, nickname: fresh.nickname, photo_url: fresh.photo_url || r.photo_url } : r;
    });

  const blackMin = list.some(x => x.black_games >= 3) ? 3 : (list.some(x => x.black_games >= 2) ? 2 : 1);
  const blackPool = list.filter(x => x.black_games >= blackMin);
  const best_black = [...blackPool].filter(x => x.black_wr >= 50).sort((a, b) => (b.black_wr - a.black_wr) || (b.black_wins - a.black_wins) || (b.black_games - a.black_games)).slice(0, 3);
  const worst_black = [...blackPool].filter(x => x.black_wr < 50).sort((a, b) => (a.black_wr - b.black_wr) || (b.black_games - a.black_games)).slice(0, 3);

  const redMin = list.some(x => x.red_games >= 4) ? 4 : (list.some(x => x.red_games >= 2) ? 2 : 1);
  const redPool = list.filter(x => x.red_games >= redMin);
  const best_red = [...redPool].filter(x => x.red_wr >= 50).sort((a, b) => (b.red_wr - a.red_wr) || (b.red_wins - a.red_wins) || (b.red_games - a.red_games)).slice(0, 3);
  const worst_red = [...redPool].filter(x => x.red_wr < 50).sort((a, b) => (a.red_wr - b.red_wr) || (b.red_games - a.red_games)).slice(0, 3);

  const togMin = list.some(x => x.together_games >= 4) ? 4 : 2;
  const togPool = list.filter(x => x.together_games >= togMin);
  const best_overall = [...togPool].sort((a, b) => (b.together_wr - a.together_wr) || (b.together_wins - a.together_wins)).slice(0, 3);
  const worst_overall = [...togPool].sort((a, b) => (a.together_wr - b.together_wr) || (b.together_games - a.together_games)).slice(0, 3);

  const oppMin = list.some(x => x.opp_games >= 4) ? 4 : 2;
  const nemesis = list.filter(x => x.opp_games >= oppMin).sort((a, b) => (a.opp_wr - b.opp_wr) || (b.opp_games - a.opp_games)).slice(0, 2);

  return { best_black, worst_black, best_red, worst_red, best_overall, worst_overall, nemesis };
}

async function hydrateAndFilterSnapshotPayload(rawPayload, tournamentId, finalistsOnly) {
  const payload = JSON.parse(JSON.stringify(rawPayload || {}));
  const [dbPlayersRes, dbAliasesRes, tpRes] = await Promise.all([
    pool.query('SELECT id, nickname, photo_url FROM players'),
    pool.query('SELECT player_id, alias, alias_norm FROM player_aliases'),
    tournamentId ? pool.query('SELECT player_id FROM tournament_players WHERE tournament_id = $1', [tournamentId]) : Promise.resolve({ rows: [] })
  ]);

  const finalistDbIds = new Set((tpRes.rows || []).map(r => r.player_id));
  const playerMetaByKey = new Map();

  if (Array.isArray(payload.players)) {
    if (dbPlayersRes.rows.length) {
      const matched = matchImportedPlayers(
        payload.players.map(p => ({ external_key: p.key, nickname: p.shiffer_nickname || p.nickname })),
        dbPlayersRes.rows,
        dbAliasesRes.rows
      );
      const mapByKey = new Map(matched.filter(m => m.matched_player).map(m => [m.external_key, m.matched_player]));
      for (const p of payload.players) {
        const mp = mapByKey.get(p.key);
        if (mp) {
          p.local_player_id = mp.id;
          p.nickname = mp.nickname;
          if (mp.photo_url) p.photo_url = mp.photo_url;
        }
        p.is_finalist = Boolean(p.local_player_id && finalistDbIds.has(p.local_player_id));
        playerMetaByKey.set(p.key, { nickname: p.nickname, photo_url: p.photo_url });
      }
    }

    if (finalistsOnly && finalistDbIds.size > 0) {
      const finalistKeys = new Set(payload.players.filter(p => p.is_finalist).map(p => p.key));
      payload.all_series_players_count = payload.players.length;
      payload.players = payload.players.filter(p => finalistKeys.has(p.key));
      payload.players.forEach((p, idx) => {
        p.series_rank = p.rank;
        p.rank = idx + 1;
        if (Array.isArray(p.raw_partners)) {
          p.pairs = buildPairsForAllowedSet(p.raw_partners, finalistKeys, playerMetaByKey);
        } else if (p.pairs) {
          const flt = arr => (Array.isArray(arr) ? arr.filter(x => finalistKeys.has(x.key)).map(x => ({ ...x, ...(playerMetaByKey.get(x.key) || {}) })) : []);
          p.pairs = {
            best_black: flt(p.pairs.best_black), worst_black: flt(p.pairs.worst_black),
            best_red: flt(p.pairs.best_red), worst_red: flt(p.pairs.worst_red),
            best_overall: flt(p.pairs.best_overall), worst_overall: flt(p.pairs.worst_overall),
            nemesis: flt(p.pairs.nemesis)
          };
        }
        delete p.raw_partners;
      });
      if (payload.summary) payload.summary.finalists_count = payload.players.length;
    } else {
      payload.players.forEach(p => {
        if (Array.isArray(p.raw_partners)) {
          p.pairs = buildPairsForAllowedSet(p.raw_partners, null, playerMetaByKey);
          delete p.raw_partners;
        }
      });
    }
  }
  return payload;
}

// Получить конкретный слепок (с фильтрацией по игрокам финала!)
router.get('/snapshot', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const key = String(req.query.key || '').trim();
    const tournamentId = String(req.query.tournamentId || '').trim();
    const finalistsOnly = req.query.finalistsOnly !== '0';
    const r = key
      ? await pool.query('SELECT * FROM series_analytics_snapshots WHERE series_key = $1 LIMIT 1', [key])
      : await pool.query('SELECT * FROM series_analytics_snapshots ORDER BY updated_at DESC LIMIT 1');
    if (!r.rows.length) return res.json(null);
    const row = r.rows[0];
    const hydrated = await hydrateAndFilterSnapshotPayload(row.payload, tournamentId, finalistsOnly);
    res.json({
      series_key: row.series_key,
      title: row.title,
      source_url: row.source_url,
      updated_at: row.updated_at,
      ...hydrated
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Спарсить серию или турнир с Shiffer.info и сохранить полный слепок
router.post('/sync', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const parsed = parseShifferInput(req.body?.url || 'https://app.shiffer.info/#/turnirlist?type=20');
    const [allTurnirsRaw, seriesListRaw, shifferPlayersRaw, dbPlayersRes, dbAliasesRes] = await Promise.all([
      fetchJsonWithTimeout('https://shiffer.info/api/club?type=0', 22000).catch(() => []),
      fetchJsonWithTimeout('https://shiffer.info/api/turnirseries', 15000).catch(() => []),
      fetchJsonWithTimeout('https://shiffer.info/api/player?type=false&club=null', 22000).catch(() => []),
      pool.query('SELECT id, nickname, photo_url FROM players ORDER BY nickname ASC'),
      pool.query('SELECT player_id, alias, alias_norm FROM player_aliases')
    ]);

    const clubsById = new Map();
    for (const c of (Array.isArray(allTurnirsRaw) ? allTurnirsRaw : [])) {
      if (c && c.id) clubsById.set(Number(c.id), c);
    }
    const shifferPlayersById = new Map();
    for (const sp of (Array.isArray(shifferPlayersRaw) ? shifferPlayersRaw : [])) {
      if (sp && sp.id) shifferPlayersById.set(Number(sp.id), sp);
    }

    let gamesList = [];
    let seriesTitle = '';
    let seriesKey = '';

    if (parsed.kind === 'series') {
      const sid = Number(parsed.id);
      const sMeta = (Array.isArray(seriesListRaw) ? seriesListRaw : []).find(x => Number(x.id) === sid);
      seriesTitle = sMeta?.name || ('Серия Shiffer #' + sid);
      seriesKey = 'shiffer_series_' + sid;

      // Находим любой клуб этой серии как якорный (или фоллбэк club=19) для агрегирующего запроса Shiffer tstata
      const seriesClubs = Array.from(clubsById.values()).filter(c => Number(c.turnirseries_id) === sid);
      const anchorClubId = seriesClubs.length ? seriesClubs[0].id : 19;
      const rawData = await fetchJsonWithTimeout(
        `https://shiffer.info/api/club/tstata?club=${encodeURIComponent(anchorClubId)}&type=0&series=${encodeURIComponent(sid)}`,
        30000
      );
      gamesList = Array.isArray(rawData) ? rawData : [];
      for (const sc of seriesClubs) clubsById.set(Number(sc.id), sc);
    } else {
      const cid = Number(parsed.id);
      const [meta, rawData] = await Promise.all([
        fetchJsonWithTimeout(`https://shiffer.info/api/club/${encodeURIComponent(cid)}/show`, 15000),
        fetchJsonWithTimeout(`https://shiffer.info/api/club/tstata?club=${encodeURIComponent(cid)}&type=0&series=0`, 25000)
      ]);
      if (meta && meta.id) clubsById.set(Number(meta.id), meta);
      seriesTitle = meta?.name ? ((meta.TurnirseriesName ? meta.TurnirseriesName + ' · ' : '') + meta.name) : ('Турнир Shiffer #' + cid);
      seriesKey = 'shiffer_club_' + cid;
      gamesList = Array.isArray(rawData) ? rawData : [];
    }

    if (!gamesList.length) {
      return res.status(400).json({ error: 'В выбранной серии/турнире Shiffer не найдено сыгранных партий' });
    }

    // Собираем уникальных игроков для умного сопоставления с локальной базой (фото + точные ники)
    const uniqueExtMap = new Map();
    for (const g of gamesList) {
      for (const gp of (g.gameplayer || [])) {
        const rawNick = stripEmojiAndNoise(gp.PlayerName || '');
        if (!rawNick) continue;
        const extKey = gp.player_id ? ('shiffer_' + gp.player_id) : ('nick_' + normalizeExact(rawNick));
        if (!uniqueExtMap.has(extKey)) uniqueExtMap.set(extKey, { external_key: extKey, nickname: rawNick });
      }
    }
    const matchedEntries = matchImportedPlayers(Array.from(uniqueExtMap.values()), dbPlayersRes.rows, dbAliasesRes.rows);
    const dbMatchByExtKey = new Map();
    for (const m of matchedEntries) {
      if (m.matched_player) dbMatchByExtKey.set(m.external_key, m.matched_player);
    }

    const computed = computeComprehensiveStats(gamesList, clubsById, shifferPlayersById, dbMatchByExtKey, seriesTitle);

    await pool.query(
      `INSERT INTO series_analytics_snapshots (series_key, title, source_url, payload, updated_at)
       VALUES ($1, $2, $3, $4::jsonb, CURRENT_TIMESTAMP)
       ON CONFLICT (series_key) DO UPDATE
         SET title = EXCLUDED.title, source_url = EXCLUDED.source_url, payload = EXCLUDED.payload, updated_at = CURRENT_TIMESTAMP`,
      [seriesKey, seriesTitle, parsed.url, JSON.stringify(computed)]
    );

    const reqTid = String(req.body?.tournamentId || '').trim();
    const reqFinalistsOnly = req.body?.finalistsOnly !== false;
    const hydrated = await hydrateAndFilterSnapshotPayload(computed, reqTid, reqFinalistsOnly);
    res.json({
      series_key: seriesKey,
      title: seriesTitle,
      source_url: parsed.url,
      updated_at: new Date().toISOString(),
      ...hydrated
    });
  } catch (err) {
    console.error('Series sync error:', err);
    res.status(400).json({ error: err.message || 'Ошибка парсинга серии Shiffer' });
  }
});

// Получить активное эфирное досье для сцены Студия (если сцену обновили в OBS во время показа)
router.get('/active-dossier/:tournamentId', (req, res) => {
  res.json(cachedActiveDossierByTournament.get(req.params.tournamentId) || { active: false });
});

// Вывести или скрыть персональное досье игрока в сцене Студия
router.post('/broadcast-dossier', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const { tournamentId, active, targetSlot, player, seriesTitle } = req.body || {};
    if (!tournamentId) return res.status(400).json({ error: 'Выберите целевой турнир эфира' });
    if (!(await hasTournamentAccess(req.user, tournamentId))) {
      return res.status(403).json({ error: 'Нет прав на управление эфиром этого турнира' });
    }
    const packet = active && player
      ? { tournamentId, active: true, targetSlot: targetSlot || 'comm_cam', seriesTitle: seriesTitle || '', player, ts: Date.now() }
      : { tournamentId, active: false, ts: Date.now() };

    cachedActiveDossierByTournament.set(tournamentId, packet);
    const io = req.app.get('io');
    if (io) {
      io.to('scene_t_' + tournamentId).emit('studio_player_dossier', packet);
    }
    res.json({ success: true, active: Boolean(packet.active) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
