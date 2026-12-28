// c:\mafia-overlay\backend\routes\games.js
const express = require('express');
const router = express.Router();
const pool = require('../config/database');
const { v4: uuidv4 } = require('uuid');
const Game = require('../models/Game');
const { requireAuth, requireActiveSubscription, requireGameTournamentAccess, resolveTournamentRole } = require('../middleware/auth');
async function requireGameJudgeOrManager(req, res, next) {
  if (req.user?.role === 'superadmin') return next();
  const gid = req.params.id;
  const tid = req.body?.tournament_id;
  let targetTid = tid;
  if (!targetTid && gid) {
    const gr = await pool.query('SELECT tournament_id FROM games WHERE id = $1', [gid]);
    if (!gr.rows.length) return res.status(404).json({ error: 'Игра не найдена' });
    targetTid = gr.rows[0].tournament_id;
  }
  if (!targetTid) return next();
  const info = await resolveTournamentRole(req.user, targetTid);
  if (!info.exists) return res.status(404).json({ error: 'Турнир не найден' });
  if (!info.role || !info.subscriptionValid || !['owner', 'manager', 'judge'].includes(info.role)) {
    return res.status(403).json({ error: 'Нет судейских прав для изменения протокола игры' });
  }
  next();
}
const requireGameWrite = [requireAuth, requireActiveSubscription, requireGameJudgeOrManager];

// Хелпер: достаём io из app в момент вызова, а не при загрузке модуля
function getIO(req) {
  return req.app.get('io');
}
// ============================================================
// РАСЧЁТ АВТО-ШТРАФА ЗА КАРТОЧКИ / УДАЛЕНИЕ
// ============================================================

// Считает авто-штраф (card_penalty) для одного игрока в конкретной игре.
// Логика:
//   - красная карточка ИЛИ удаление -> -0.5 (некритика) / -1 (критика)
//   - жёлтая карточка -> -0.15 * (порядковый номер жёлтой по турниру)
//   - красная и удаление не суммируются (взаимоисключающие)
// dbClient — pool или client (для работы внутри транзакции)
async function getTournamentScoringSystem(dbClient, tournamentId) {
  const res = await dbClient.query('SELECT scoring_system FROM tournaments WHERE id = $1', [tournamentId]);
  return res.rows[0]?.scoring_system === 'msl' ? 'msl' : 'bmf';
}

function calcMslCi(totalGames, killOrderIndex) {
  if (killOrderIndex <= 0) return 0;
  const freeKills = totalGames >= 25 ? 2 : (totalGames > 12 ? 1 : 0);
  const eff = killOrderIndex - freeKills;
  return eff <= 0 ? 0 : Math.min(2.0, eff * 0.5);
}

async function calcCardPenaltyForPlayer(dbClient, tournamentId, gameNumber, seat, scoringSystemOpt = null) {
  const scoringSystem = scoringSystemOpt || await getTournamentScoringSystem(dbClient, tournamentId);
  let penalty = 0;

  if (scoringSystem === 'bmf') {
    const isRemovedOrRed = seat.card === 'red' || (seat.is_eliminated && seat.elimination_reason === 'removed');
    if (isRemovedOrRed) penalty += seat.is_critical ? -1 : -0.5;
  }

  if (seat.card === 'yellow') {
    // Прогрессия жёлтых по турниру: считаем, какая это по счёту жёлтая
    // среди игр турнира с номером <= текущего (включительно) у этого игрока.
    const yellowRes = await dbClient.query(
      `SELECT COUNT(*) AS cnt
       FROM game_seating gs
       INNER JOIN games g ON g.id = gs.game_id
       WHERE g.tournament_id = $1
         AND g.game_number <= $2
         AND gs.player_id = $3
         AND gs.card = 'yellow'`,
      [tournamentId, gameNumber, seat.player_id]
    );
    const yellowIndex = parseInt(yellowRes.rows[0].cnt, 10) || 1;
    penalty += (scoringSystem === 'msl' ? -0.5 : -0.15) * yellowIndex;
  }

  // Округляем до 2 знаков, чтобы не копить погрешность float
  return Math.round(penalty * 100) / 100;
}

// ============================================================
// КАСКАДНЫЙ ПЕРЕСЧЁТ ШТРАФОВ ПО ТУРНИРУ
// ============================================================

// Коэффициент игры: если включён отсев после игры N и номер игры > N -> final_multiplier
function getEffectiveGameMultiplier(gameNumber, cutoffAfterGame, finalMultiplier) {
  const cutoff = parseInt(cutoffAfterGame, 10) || 0;
  const mult = Number(finalMultiplier) || 1;
  if (cutoff > 0 && Number(gameNumber) > cutoff && mult > 0) {
    return mult;
  }
  return 1;
}

// Пересчитывает card_penalty и total_score во ВСЕХ подтверждённых играх
// турнира для указанного игрока. Вызывается при изменении карточки,
// удаления или критичности в любой игре.
async function recalcTournamentPenaltiesForPlayer(dbClient, tournamentId, playerId) {
  const tMetaRes = await dbClient.query(
    'SELECT scoring_system, cutoff_after_game, final_multiplier FROM tournaments WHERE id = $1',
    [tournamentId]
  );
  const scoringSystem = tMetaRes.rows[0]?.scoring_system === 'msl' ? 'msl' : 'bmf';
  const cutoffAfterGame = parseInt(tMetaRes.rows[0]?.cutoff_after_game, 10) || 0;
  const finalMultiplier = Number(tMetaRes.rows[0]?.final_multiplier) || 1;

  const gamesRes = await dbClient.query(
    `SELECT g.id AS game_id, g.game_number
     FROM games g
     INNER JOIN game_results gr ON gr.game_id = g.id AND gr.confirmed = TRUE
     INNER JOIN game_player_scores gps ON gps.game_id = g.id AND gps.player_id = $2
     WHERE g.tournament_id = $1
     ORDER BY g.game_number ASC, COALESCE(g.table_number, 1) ASC`,
    [tournamentId, playerId]
  );

  for (const gameRow of gamesRes.rows) {
    const seatRes = await dbClient.query(
      `SELECT player_id, card, is_eliminated, elimination_reason, is_critical
       FROM game_seating
       WHERE game_id = $1 AND player_id = $2`,
      [gameRow.game_id, playerId]
    );
    if (seatRes.rows.length === 0) continue;
    const seat = seatRes.rows[0];

    const newCardPenalty = await calcCardPenaltyForPlayer(
      dbClient, tournamentId, gameRow.game_number, seat, scoringSystem
    );
    const mult = getEffectiveGameMultiplier(gameRow.game_number, cutoffAfterGame, finalMultiplier);

    await dbClient.query(
      `UPDATE game_player_scores
       SET card_penalty = $1,
           total_score = ROUND(((win_score + judge_bonus + penalty_score + $1 + lh_score + ci_score) * $4)::numeric, 2)
       WHERE game_id = $2 AND player_id = $3`,
      [newCardPenalty, gameRow.game_id, playerId, mult]
    );
  }
}

// Хелпер: получить tournament_id по game_id
async function getTournamentIdByGame(dbClient, gameId) {
  const res = await dbClient.query(
    'SELECT tournament_id FROM games WHERE id = $1',
    [gameId]
  );
  return res.rows[0]?.tournament_id || null;
}
// Хелпер: проверить, подтверждён ли результат конкретной игры
async function isGameConfirmed(dbClient, gameId) {
  const res = await dbClient.query(
    'SELECT confirmed FROM game_results WHERE game_id = $1',
    [gameId]
  );
  return res.rows[0]?.confirmed === true;
}

// Хелпер: безопасно распарсить voted_out_players из строки/JSONB в массив
function parseVotedOutPlayers(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim() !== '') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

// Хелпер: определить сквозную дистанцию игр конкретного игрока (с поддержкой отбора 12+ игроков и отсева в финал 10)
async function getPlayerDistanceGames(dbClient, tournamentId, playerId, totalGames, totalPlayersCount, cutoffAfterGame = 0) {
  const tTablesRes = await dbClient.query('SELECT COALESCE(total_tables, 1)::int AS total_tables FROM tournaments WHERE id = $1', [tournamentId]);
  const totalTablesCount = Math.max(1, tTablesRes.rows[0]?.total_tables || 1);
  const totalTableGames = totalGames * totalTablesCount;

  const seatedRes = await dbClient.query(
    `SELECT
       COUNT(*) FILTER (WHERE gs.player_id = $2)::int AS player_seated_games,
       COUNT(*) FILTER (WHERE gs.player_id = $2 AND ($3 <= 0 OR g.game_number <= $3))::int AS player_qual_seated,
       COUNT(DISTINCT g.id)::int AS games_with_seating,
       COUNT(DISTINCT g.id) FILTER (WHERE $3 > 0 AND g.game_number <= $3)::int AS qual_games_with_seating
     FROM games g
     INNER JOIN game_seating gs ON gs.game_id = g.id
     WHERE g.tournament_id = $1`,
    [tournamentId, playerId, cutoffAfterGame]
  );

  const playerSeatedGames = seatedRes.rows[0]?.player_seated_games || 0;
  const playerQualSeated = seatedRes.rows[0]?.player_qual_seated || 0;
  const gamesWithSeating = seatedRes.rows[0]?.games_with_seating || 0;
  const qualGamesWithSeating = seatedRes.rows[0]?.qual_games_with_seating || 0;

  // Если рассадка уже сформирована на ВЕСЬ турнир (все 20 игр) — известна точная фактическая дистанция
  if (totalTableGames > 0 && gamesWithSeating >= totalTableGames && playerSeatedGames > 0) {
    return playerSeatedGames;
  }

  // Сценарий турнира с отсевом (например, 20 игр, 12 игроков, отсев после 12-й игры до Топ-10)
  if (cutoffAfterGame > 0 && cutoffAfterGame < totalGames && totalPlayersCount > 10) {
    const tpRes = await dbClient.query(
      `SELECT
         BOOL_OR(is_eliminated_after_cutoff) FILTER (WHERE player_id = $2) AS is_player_cut,
         COUNT(*) FILTER (WHERE is_eliminated_after_cutoff = TRUE)::int AS cut_count
       FROM tournament_players
       WHERE tournament_id = $1`,
      [tournamentId, playerId]
    );
    const isPlayerCut = Boolean(tpRes.rows[0]?.is_player_cut);
    const cutCount = tpRes.rows[0]?.cut_count || 0;

    // Ожидаемая дистанция игрока за отборочный этап (при 12 играх и 12 игроках = round(12*10/12) = 10 игр)
    const qualDistance = (qualGamesWithSeating >= cutoffAfterGame && playerQualSeated > 0)
      ? playerQualSeated
      : Math.max(playerQualSeated, Math.min(cutoffAfterGame, Math.round((cutoffAfterGame * totalTablesCount * 10) / totalPlayersCount)));

    // Если игрок отсеян после отбора — его турнирная дистанция навсегда равна его играм в отборе (напр. 10)
    if (isPlayerCut) {
      return Math.max(playerSeatedGames, qualDistance);
    }

    // Если отсев уже проведён (cutCount > 0) или игрок уже посажен в финальную игру (> cutoffAfterGame),
    // значит этот игрок — финалист: его сквозная дистанция = игры отбора + оставшиеся игры финала
    const playedInFinals = playerSeatedGames > playerQualSeated;
    if (cutCount > 0 || playedInFinals) {
      const remainingFinalists = Math.max(10, totalPlayersCount - cutCount);
      const finalsGamesCount = totalGames - cutoffAfterGame;
      const expectedFinalsForPlayer = remainingFinalists > 10
        ? Math.round((finalsGamesCount * 10) / remainingFinalists)
        : finalsGamesCount;
      return Math.max(playerSeatedGames, qualDistance + expectedFinalsForPlayer);
    }

    // Пока идёт сам отборочный этап и отсев ещё не зафиксирован — все 12 участников в равных условиях по дистанции отбора (10 игр)
    return Math.max(playerSeatedGames, qualDistance);
  }

  // Обычная ротация > 10 игроков без отсева
  if (totalPlayersCount > 10 && totalGames > 0) {
    const estimated = Math.min(totalGames, Math.round((totalGames * totalTablesCount * 10) / totalPlayersCount));
    return Math.max(playerSeatedGames, estimated);
  }

  // Стандартный турнир на 10 игроков
  return Math.max(playerSeatedGames, totalGames);
}

// Каскадный пересчёт win_score, lh_score, ci_score и total_score
// во ВСЕХ подтверждённых играх турнира (вызывается при подтверждении игры
// и при правке ролей / 1-го круга / ЛХ в уже подтверждённой игре).
async function recalcTournamentCiAndLh(dbClient, tournamentId) {
  const tournamentRes = await dbClient.query(
    `SELECT
       t.total_games,
       t.scoring_system,
       t.cutoff_after_game,
       t.final_multiplier,
       (SELECT COUNT(*) FROM tournament_players tp WHERE tp.tournament_id = t.id) AS players_count
     FROM tournaments t
     WHERE t.id = $1`,
    [tournamentId]
  );
  if (tournamentRes.rows.length === 0) return;

  const totalGames = parseInt(tournamentRes.rows[0].total_games, 10) || 0;
  const isMsl = tournamentRes.rows[0].scoring_system === 'msl';
  const cutoffAfterGame = parseInt(tournamentRes.rows[0].cutoff_after_game, 10) || 0;
  const finalMultiplier = Number(tournamentRes.rows[0].final_multiplier) || 1;
  const winPoints = isMsl ? 2.5 : 1.0;
  const mslKillOrder = new Map();
  const totalPlayersCount = parseInt(tournamentRes.rows[0].players_count, 10) || 0;

  // Все подтверждённые игры турнира в хронологическом порядке (сквозной подсчёт 1..20)
  const confirmedGamesRes = await dbClient.query(
    `SELECT g.id AS game_id, g.game_number, gr.winner_team
     FROM games g
     INNER JOIN game_results gr ON gr.game_id = g.id AND gr.confirmed = TRUE
     WHERE g.tournament_id = $1
     ORDER BY g.game_number ASC`,
    [tournamentId]
  );
  if (confirmedGamesRes.rows.length === 0) return;

  const confirmedGameIds = confirmedGamesRes.rows.map(r => r.game_id);

  // Рассадка по всем подтверждённым играм
  const seatingRes = await dbClient.query(
    `SELECT game_id, player_id, role, team
     FROM game_seating
     WHERE game_id = ANY($1::uuid[])`,
    [confirmedGameIds]
  );

  // Первые круги всех подтверждённых игр
  const rounds1Res = await dbClient.query(
    `SELECT game_id, mafia_kill_player_id, mafia_miss, voted_out_players
     FROM game_rounds
     WHERE game_id = ANY($1::uuid[]) AND round_number = 1`,
    [confirmedGameIds]
  );

  // Лучшие ходы всех подтверждённых игр
  const bestMovesRes = await dbClient.query(
    `SELECT game_id, first_killed_player_id, suspect_1, suspect_2, suspect_3
     FROM best_move
     WHERE game_id = ANY($1::uuid[])`,
    [confirmedGameIds]
  );

  // Индексируем данные по game_id
  const seatingByGame = new Map();
  for (const s of seatingRes.rows) {
    if (!seatingByGame.has(s.game_id)) seatingByGame.set(s.game_id, new Map());
    seatingByGame.get(s.game_id).set(s.player_id, s);
  }

  const round1ByGame = new Map(rounds1Res.rows.map(r => [r.game_id, r]));
  const bestMoveByGame = new Map(bestMovesRes.rows.map(bm => [bm.game_id, bm]));

  // 1. Считаем i (общее число первых отстрелов за красную команду в подтверждённых играх турнира) для каждого игрока
  const firstKillCounts = new Map();
  for (const gRow of confirmedGamesRes.rows) {
    const r1 = round1ByGame.get(gRow.game_id);
    if (!r1 || r1.mafia_miss || !r1.mafia_kill_player_id) continue;

    const gameMap = seatingByGame.get(gRow.game_id);
    const killedSeat = gameMap ? gameMap.get(r1.mafia_kill_player_id) : null;
    if (killedSeat && killedSeat.team === 'red') {
      firstKillCounts.set(
        killedSeat.player_id,
        (firstKillCounts.get(killedSeat.player_id) || 0) + 1
      );
    }
  }

  // 2. Вычисляем личную дистанцию игрока (важно при ротации 12+ игроков) и базовый Ci для BMF
    const ciBaseByPlayer = new Map();
  const distanceByPlayer = new Map();
  for (const [playerId, i] of firstKillCounts.entries()) {
    const playerDistance = await getPlayerDistanceGames(
      dbClient, tournamentId, playerId, totalGames, totalPlayersCount, cutoffAfterGame
    );
    distanceByPlayer.set(playerId, playerDistance);
    const B = Math.max(4, Math.round(playerDistance * 0.4));
    const ciBase = i <= B ? (i * 0.4) / B : 0.4;
    ciBaseByPlayer.set(playerId, ciBase);
  }

  // 3. Пересчитываем баллы в каждой подтверждённой игре и применяем одним пакетным UPDATE
  const updGameIds = [];
  const updPlayerIds = [];
  const updWins = [];
  const updLhs = [];
  const updCis = [];
  const updMaxBs = [];
  const updMults = [];

  for (const gRow of confirmedGamesRes.rows) {
    const gId = gRow.game_id;
    const winnerTeam = gRow.winner_team;
    const gameSeats = seatingByGame.get(gId) || new Map();
    const r1 = round1ByGame.get(gId) || null;
    const bm = bestMoveByGame.get(gId) || null;

    const firstKilledId = (r1 && !r1.mafia_miss && r1.mafia_kill_player_id)
      ? r1.mafia_kill_player_id
      : null;

    // Пункт 7.7 Правил BMF: если в первый день заголосовали >= 2 игроков, баллы за ЛХ не начисляются
    const votedOutDay1 = r1 ? parseVotedOutPlayers(r1.voted_out_players) : [];
    const lhAllowed = votedOutDay1.length < 2;

    const suspects = bm
      ? [bm.suspect_1, bm.suspect_2, bm.suspect_3].filter(Boolean)
      : [];
    // На всякий случай убираем дубли номеров в ЛХ (п. 7.4 — только уникальные номера)
    const uniqueSuspects = [...new Set(suspects)];

    let blackCountInLH = 0;
    for (const pid of uniqueSuspects) {
      const s = gameSeats.get(pid);
      if (s && (s.role === 'mafia' || s.role === 'don')) {
        blackCountInLH++;
      }
    }
    const hasBlackInLH = blackCountInLH > 0;
    const redWon = winnerTeam === 'red';

    let ciMultiplier = 0;
    if (hasBlackInLH && !redWon) ciMultiplier = 1.0;
    else if (hasBlackInLH && redWon) ciMultiplier = 0.5;
    else if (!hasBlackInLH && !redWon) ciMultiplier = 0.5;
    else if (!hasBlackInLH && redWon) ciMultiplier = 0.25;

    let curMslKill = 0;
    if (isMsl && firstKilledId && gameSeats.get(firstKilledId)?.team === 'red') {
      curMslKill = (mslKillOrder.get(firstKilledId) || 0) + 1;
      mslKillOrder.set(firstKilledId, curMslKill);
    }
    for (const [playerId, seat] of gameSeats.entries()) {
      const winScore = (winnerTeam !== 'draw' && seat.team === winnerTeam) ? winPoints : 0.0;
      let lhScore = 0;
      let ciScore = 0;
      if (firstKilledId && playerId === firstKilledId && seat.team === 'red') {
        if (lhAllowed) {
          if (blackCountInLH >= 3) lhScore = isMsl ? 1.0 : 0.5;
          else if (blackCountInLH >= 2) lhScore = isMsl ? 0.5 : 0.3;
        }
        ciScore = isMsl ? calcMslCi(distanceByPlayer.get(playerId) || totalGames, curMslKill) : (Math.round((ciBaseByPlayer.get(playerId) || 0) * ciMultiplier * 100) / 100);
      }
      const gameMult = getEffectiveGameMultiplier(gRow.game_number, cutoffAfterGame, finalMultiplier);
      updGameIds.push(gId);
      updPlayerIds.push(playerId);
      updWins.push(winScore);
      updLhs.push(lhScore);
      updCis.push(ciScore);
      updMaxBs.push(Math.max(0, 7.5 - winScore));
      updMults.push(gameMult);
    }
  }

  if (updGameIds.length > 0) {
    if (isMsl) {
      await dbClient.query(
        `UPDATE game_player_scores AS gps
         SET win_score = u.win_score,
             judge_bonus = LEAST(gps.judge_bonus, u.max_b),
             lh_score = u.lh_score,
             ci_score = u.ci_score,
             total_score = ROUND(((u.win_score + LEAST(gps.judge_bonus, u.max_b) + gps.penalty_score + gps.card_penalty + u.lh_score + u.ci_score) * u.game_mult)::numeric, 2)
         FROM UNNEST($1::uuid[], $2::uuid[], $3::numeric[], $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[])
           AS u(game_id, player_id, win_score, lh_score, ci_score, max_b, game_mult)
         WHERE gps.game_id = u.game_id AND gps.player_id = u.player_id`,
        [updGameIds, updPlayerIds, updWins, updLhs, updCis, updMaxBs, updMults]
      );
    } else {
      await dbClient.query(
        `UPDATE game_player_scores AS gps
         SET win_score = u.win_score,
             lh_score = u.lh_score,
             ci_score = u.ci_score,
             total_score = ROUND(((u.win_score + gps.judge_bonus + gps.penalty_score + gps.card_penalty + u.lh_score + u.ci_score) * u.game_mult)::numeric, 2)
         FROM UNNEST($1::uuid[], $2::uuid[], $3::numeric[], $4::numeric[], $5::numeric[], $6::numeric[])
           AS u(game_id, player_id, win_score, lh_score, ci_score, game_mult)
         WHERE gps.game_id = u.game_id AND gps.player_id = u.player_id`,
        [updGameIds, updPlayerIds, updWins, updLhs, updCis, updMults]
      );
    }
  }
}

// Получить игру по номеру тура и номеру стола внутри турнира (?table=1..30)
router.get('/by-number/:tournamentId/:gameNumber', async (req, res) => {
  try {
    const { tournamentId, gameNumber } = req.params;
    const tableNumber = Math.max(1, parseInt(req.query.table, 10) || 1);
    const result = await pool.query(
      'SELECT id FROM games WHERE tournament_id = $1 AND game_number = $2 AND COALESCE(table_number, 1) = $3 ORDER BY table_number ASC LIMIT 1',
      [tournamentId, gameNumber, tableNumber]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Game not found' });
    }

    const game = await Game.getFullData(result.rows[0].id);
    if (!game) {
      return res.status(404).json({ error: 'Game not found' });
    }

    res.json(game);
  } catch (error) {
    console.error('Error getting game by number:', error);
    res.status(500).json({ error: error.message });
  }
});

// Получить игру с полными данными
router.get('/:id', async (req, res) => {
  try {
    const game = await Game.getFullData(req.params.id);
    if (!game) {
      return res.status(404).json({ error: 'Game not found' });
    }
    res.json(game);
  } catch (error) {
    console.error('Error getting game:', error);
    res.status(500).json({ error: error.message });
  }
});

// Создать игру
router.post('/', ...requireGameWrite, async (req, res) => {
  try {
    const { tournament_id, game_number, table_number, series_name } = req.body;
    const game = await Game.create({ tournament_id, game_number, table_number, series_name });
    res.status(201).json(game);
  } catch (error) {
    console.error('Error creating game:', error);
    res.status(500).json({ error: error.message });
  }
});

// Скрыть / показать оверлей
router.post('/:id/overlay-visibility', ...requireGameWrite, async (req, res) => {
  try {
    const gameId = req.params.id;
    const { overlay_hidden } = req.body;

    const result = await pool.query(
      `UPDATE games SET overlay_hidden = $1 WHERE id = $2 RETURNING *`,
      [overlay_hidden === true, gameId]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Game not found' });
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating overlay visibility:', error);
    res.status(500).json({ error: error.message });
  }
});

// Создать или обновить рассадку игры, сохраняя роли
router.post('/:id/seating', ...requireGameWrite, async (req, res) => {
  const client = await pool.connect();

  try {
    const gameId = req.params.id;
    const { seating } = req.body;

    if (!Array.isArray(seating) || seating.length !== 10) {
      return res.status(400).json({ error: 'seating must be an array of 10 items' });
    }

    await client.query('BEGIN');

    // Защита финального этапа: запрещаем сажать отсеянных игроков в игры после cutoff_after_game
    const stageCheck = await client.query(
      `SELECT g.game_number, g.tournament_id, t.cutoff_after_game
       FROM games g
       INNER JOIN tournaments t ON t.id = g.tournament_id
       WHERE g.id = $1`,
      [gameId]
    );
    if (stageCheck.rows.length > 0) {
      const { game_number: gNum, tournament_id: tId, cutoff_after_game: cutAfter } = stageCheck.rows[0];
      if ((parseInt(cutAfter, 10) || 0) > 0 && Number(gNum) > Number(cutAfter)) {
        const seatedIds = seating.map(s => s.player_id).filter(Boolean);
        if (seatedIds.length > 0) {
          const cutCheck = await client.query(
            `SELECT p.nickname
             FROM tournament_players tp
             INNER JOIN players p ON p.id = tp.player_id
             WHERE tp.tournament_id = $1
               AND tp.is_eliminated_after_cutoff = TRUE
               AND tp.player_id = ANY($2::uuid[])`,
            [tId, seatedIds]
          );
          if (cutCheck.rows.length > 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({
              error: `Игрок ${cutCheck.rows[0].nickname} не прошёл в финал после отсева и не может участвовать в игре №${gNum}`
            });
          }
        }
      }
    }

    const currentRes = await client.query(
      'SELECT player_id, role, team, is_eliminated, elimination_reason, card, is_critical, fouls FROM game_seating WHERE game_id = $1',
      [gameId]
    );
    const currentMap = new Map(
      currentRes.rows.map(row => [row.player_id, {
        role: row.role,
        team: row.team,
        is_eliminated: row.is_eliminated,
        elimination_reason: row.elimination_reason,
        card: row.card || 'none',
        is_critical: row.is_critical === true,
        fouls: row.fouls || 0
      }])
    );

    await client.query('DELETE FROM game_seating WHERE game_id = $1', [gameId]);

    const validRoles = ['civilian', 'mafia', 'don', 'sheriff'];
    for (const seat of seating) {
      const explicitRole = validRoles.includes(seat.role) ? seat.role : null;
      const explicitTeam = explicitRole ? ((explicitRole === 'mafia' || explicitRole === 'don') ? 'black' : 'red') : null;
      const prev = currentMap.get(seat.player_id) || {
        role: explicitRole || 'civilian',
        team: explicitTeam || 'red',
        is_eliminated: false,
        elimination_reason: null,
        card: 'none',
        is_critical: false,
        fouls: 0
      };
      if (explicitRole) {
        prev.role = explicitRole;
        prev.team = explicitTeam;
      }

      await client.query(
        `INSERT INTO game_seating (id, game_id, player_id, position, role, team, is_eliminated, elimination_reason, card, is_critical, fouls)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [uuidv4(), gameId, seat.player_id, seat.position, prev.role, prev.team, prev.is_eliminated, prev.elimination_reason, prev.card, prev.is_critical, prev.fouls]
      );
    }

    await client.query(
      "UPDATE games SET status = 'in_progress' WHERE id = $1 AND status = 'not_started'",
      [gameId]
    );
    await syncInactiveRoleChecks(client, gameId);

    const seatingTournamentId = await getTournamentIdByGame(client, gameId);
    if (await isGameConfirmed(client, gameId)) {
      if (seatingTournamentId) await recalcTournamentCiAndLh(client, seatingTournamentId);
    }

    await client.query('COMMIT');
    const io = getIO(req);
    if (io && seatingTournamentId) io.to(`scene_t_${seatingTournamentId}`).emit('tournament_meta_updated', { tournamentId: seatingTournamentId, gameId });
    res.json({ success: true });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error saving seating:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Назначить роли
router.post('/:id/roles', ...requireGameWrite, async (req, res) => {
  const client = await pool.connect();

  try {
    const gameId = req.params.id;
    const { roles } = req.body;

    if (!Array.isArray(roles) || roles.length !== 10) {
      return res.status(400).json({ error: 'roles must be an array of 10 items' });
    }

    await client.query('BEGIN');

    for (const r of roles) {
      await client.query(
        `UPDATE game_seating SET role = $1, team = $2 WHERE game_id = $3 AND position = $4`,
        [r.role, r.team, gameId, r.position]
      );
    }
    await syncInactiveRoleChecks(client, gameId);

    if (await isGameConfirmed(client, gameId)) {
      const tournamentId = await getTournamentIdByGame(client, gameId);
      if (tournamentId) {
        await recalcTournamentCiAndLh(client, tournamentId);
      }
    }

    await client.query('COMMIT');
    res.json({ success: true });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error assigning roles:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Обновить список выставленных на голосование
router.put('/:id/nominees', ...requireGameWrite, async (req, res) => {
  const gameId = req.params.id;
  const { player_ids } = req.body;

  if (!Array.isArray(player_ids)) {
    return res.status(400).json({ error: 'player_ids must be an array' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM voting_nominees WHERE game_id = $1', [gameId]);

    const uniqueIds = [...new Set(player_ids)];
    for (let index = 0; index < uniqueIds.length; index++) {
      await client.query(
        `INSERT INTO voting_nominees (id, game_id, player_id, position) VALUES ($1, $2, $3, $4)`,
        [uuidv4(), gameId, uniqueIds[index], index + 1]
      );
    }
    await client.query('COMMIT');

    const nominees = await pool.query(
      `SELECT vn.*, p.nickname
       FROM voting_nominees vn
       INNER JOIN players p ON vn.player_id = p.id
       WHERE vn.game_id = $1
       ORDER BY vn.position ASC`,
      [gameId]
    );

    res.json(nominees.rows);
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error updating nominees:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Автоматическая простановка «Не проверял» (don_check_none / sheriff_check_none),
// если Дон или Шериф выбыли из игры (заголосованы в круге <= N, убиты ночью <= N,
// удалены/КК или роль отсутствует за столом).
// Завершённые / подтверждённые исторические игры автоматически НЕ изменяются.
async function syncInactiveRoleChecks(dbClient, gameId, preserveManualFlags = {}) {
  const gRes = await dbClient.query(
    `SELECT g.status, COALESCE(gr.confirmed, FALSE) AS confirmed
     FROM games g
     LEFT JOIN game_results gr ON gr.game_id = g.id
     WHERE g.id = $1`,
    [gameId]
  );
  if (gRes.rows.length === 0) return;
  if (gRes.rows[0].status === 'finished' || gRes.rows[0].confirmed === true) return;

  const seatsRes = await dbClient.query(
    'SELECT player_id, role, is_eliminated FROM game_seating WHERE game_id = $1',
    [gameId]
  );
  if (seatsRes.rows.length === 0) return;

  const roundsRes = await dbClient.query(
    'SELECT * FROM game_rounds WHERE game_id = $1 ORDER BY round_number ASC',
    [gameId]
  );
  if (roundsRes.rows.length === 0) return;

  const rounds = roundsRes.rows;
  const maxRoundNum = rounds.reduce((m, r) => Math.max(m, Number(r.round_number) || 0), 0);
  const donSeat = seatsRes.rows.find(s => s.role === 'don') || null;
  const sheriffSeat = seatsRes.rows.find(s => s.role === 'sheriff') || null;

  function isSeatOutForCheckAtRound(seat, roundNum) {
    if (!seat || !seat.player_id) return true;
    for (const r of rounds) {
      const rn = Number(r.round_number) || 0;
      // 1) Отстрел мафии ночью rn: в саму ночь rn жертва ЕЩЁ делает проверку, выбывает со следующей ночи (rn < roundNum)
      if (rn < roundNum && !r.mafia_miss && r.mafia_kill_player_id === seat.player_id) {
        return true;
      }
      // 2) Дневное голосование круга rn проходит ДНЁМ ДО ночной фазы круга rn: заголосованный в день rn выбывает УЖЕ на ночь rn (rn <= roundNum)!
      if (rn <= roundNum && !r.nobody_voted_out) {
        const vo = parseVotedOutPlayers(r.voted_out_players);
        if (vo.includes(seat.player_id)) return true;
      }
    }
    // 3) Удалён фолами/КК/судьёй: автоскип на текущем круге
    if (seat.is_eliminated === true && roundNum >= maxRoundNum) return true;
    return false;
  }

  for (const r of rounds) {
    const rn = Number(r.round_number) || 0;
    const donOut = isSeatOutForCheckAtRound(donSeat, rn);
    const sheriffOut = isSeatOutForCheckAtRound(sheriffSeat, rn);

    let nextDonId = r.don_check_player_id || null;
    let nextDonNone = r.don_check_none === true;
    let nextSheriffId = r.sheriff_check_player_id || null;
    let nextSheriffNone = r.sheriff_check_none === true;

    const keepDonManual = preserveManualFlags.roundNumber === rn && preserveManualFlags.donManual === true;
    const keepSheriffManual = preserveManualFlags.roundNumber === rn && preserveManualFlags.sheriffManual === true;

    if (donOut) {
      nextDonId = null;
      nextDonNone = true;
    } else if (!keepDonManual && preserveManualFlags.allowResetOnRevive && rn === maxRoundNum && nextDonNone && !nextDonId) {
      nextDonNone = false;
    }

    if (sheriffOut) {
      nextSheriffId = null;
      nextSheriffNone = true;
    } else if (!keepSheriffManual && preserveManualFlags.allowResetOnRevive && rn === maxRoundNum && nextSheriffNone && !nextSheriffId) {
      nextSheriffNone = false;
    }

    if (
      nextDonId !== (r.don_check_player_id || null) ||
      nextDonNone !== (r.don_check_none === true) ||
      nextSheriffId !== (r.sheriff_check_player_id || null) ||
      nextSheriffNone !== (r.sheriff_check_none === true)
    ) {
      await dbClient.query(
        `UPDATE game_rounds
         SET don_check_player_id = $1,
             don_check_none = $2,
             sheriff_check_player_id = $3,
             sheriff_check_none = $4
         WHERE id = $5`,
        [nextDonId, nextDonNone, nextSheriffId, nextSheriffNone, r.id]
      );
    }
  }
}

// Синхронизация best_move по первому кругу (логика прежняя, вынесена из маршрутов)
async function syncBestMoveFromRound(gameId, round) {
  if (!round || round.round_number !== 1) return;

  const firstKilledPlayerId =
    !round.mafia_miss && round.mafia_kill_player_id ? round.mafia_kill_player_id : null;

  if (firstKilledPlayerId) {
    await pool.query(
      `INSERT INTO best_move (id, game_id, first_killed_player_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (game_id) DO UPDATE SET first_killed_player_id = EXCLUDED.first_killed_player_id`,
      [uuidv4(), gameId, firstKilledPlayerId]
    );
  } else {
    await pool.query(
      `UPDATE best_move
       SET first_killed_player_id = NULL, suspect_1 = NULL, suspect_2 = NULL, suspect_3 = NULL
       WHERE game_id = $1`,
      [gameId]
    );
  }
}

// Добавить круг
router.post('/:id/rounds', ...requireGameWrite, async (req, res) => {
  try {
    const gameId = req.params.id;
    const {
      round_number, mafia_kill_player_id, mafia_miss,
      don_check_player_id, don_check_none,
      sheriff_check_player_id, sheriff_check_none,
      voted_out_players, nobody_voted_out
    } = req.body;

    const votedOutArray = Array.isArray(voted_out_players) ? voted_out_players : [];

    const result = await pool.query(
      `INSERT INTO game_rounds (
        id, game_id, round_number,
        mafia_kill_player_id, mafia_miss,
        don_check_player_id, don_check_none,
        sheriff_check_player_id, sheriff_check_none,
        voted_out_players, nobody_voted_out
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
      ON CONFLICT (game_id, round_number) DO UPDATE SET
        mafia_kill_player_id = EXCLUDED.mafia_kill_player_id,
        mafia_miss = EXCLUDED.mafia_miss,
        don_check_player_id = EXCLUDED.don_check_player_id,
        don_check_none = EXCLUDED.don_check_none,
        sheriff_check_player_id = EXCLUDED.sheriff_check_player_id,
        sheriff_check_none = EXCLUDED.sheriff_check_none,
        voted_out_players = EXCLUDED.voted_out_players,
        nobody_voted_out = EXCLUDED.nobody_voted_out
      RETURNING *`,
      [
        uuidv4(), gameId, round_number,
        mafia_kill_player_id || null, mafia_miss === true,
        don_check_player_id || null, don_check_none === true,
        sheriff_check_player_id || null, sheriff_check_none === true,
        JSON.stringify(votedOutArray), nobody_voted_out === true
      ]
    );

    let round = result.rows[0];
    await syncBestMoveFromRound(gameId, round);
    await syncInactiveRoleChecks(pool, gameId, {
      roundNumber: Number(round.round_number),
      donManual: typeof req.body?.don_check_none === 'boolean',
      sheriffManual: typeof req.body?.sheriff_check_none === 'boolean',
      allowResetOnRevive: ('mafia_kill_player_id' in (req.body || {})) || ('mafia_miss' in (req.body || {})) || ('voted_out_players' in (req.body || {})) || ('nobody_voted_out' in (req.body || {}))
    });
    const freshRoundRes = await pool.query('SELECT * FROM game_rounds WHERE id = $1', [round.id]);
    if (freshRoundRes.rows[0]) round = freshRoundRes.rows[0];
    if (round.round_number === 1 && await isGameConfirmed(pool, gameId)) {
      const tournamentId = await getTournamentIdByGame(pool, gameId);
      if (tournamentId) await recalcTournamentCiAndLh(pool, tournamentId);
    }
    res.json(round);
  } catch (error) {
    console.error('Error adding round:', error);
    res.status(500).json({ error: error.message });
  }
});

// Обновить круг — обновляются ТОЛЬКО переданные поля
router.put('/:id/rounds/:roundNumber', ...requireGameWrite, async (req, res) => {
  try {
    const gameId = req.params.id;
    const roundNumber = parseInt(req.params.roundNumber, 10);
    const b = req.body || {};

    const sets = [];
    const params = [];
    const add = (col, val) => { params.push(val); sets.push(`${col} = $${params.length}`); };

    if ('mafia_kill_player_id' in b)    add('mafia_kill_player_id', b.mafia_kill_player_id || null);
    if ('mafia_miss' in b)              add('mafia_miss', b.mafia_miss === true);
    if ('don_check_player_id' in b)     add('don_check_player_id', b.don_check_player_id || null);
    if ('don_check_none' in b)          add('don_check_none', b.don_check_none === true);
    if ('sheriff_check_player_id' in b) add('sheriff_check_player_id', b.sheriff_check_player_id || null);
    if ('sheriff_check_none' in b)      add('sheriff_check_none', b.sheriff_check_none === true);
    if ('voted_out_players' in b) {
      add('voted_out_players', JSON.stringify(Array.isArray(b.voted_out_players) ? b.voted_out_players : []));
    }
    if ('nobody_voted_out' in b)        add('nobody_voted_out', b.nobody_voted_out === true);

    let round;
    if (sets.length === 0) {
      const r = await pool.query(
        'SELECT * FROM game_rounds WHERE game_id = $1 AND round_number = $2',
        [gameId, roundNumber]
      );
      round = r.rows[0];
    } else {
      params.push(gameId, roundNumber);
      const r = await pool.query(
        `UPDATE game_rounds SET ${sets.join(', ')}
         WHERE game_id = $${params.length - 1} AND round_number = $${params.length}
         RETURNING *`,
        params
      );
      round = r.rows[0];
    }

    if (!round) return res.status(404).json({ error: 'Круг не найден' });

    // ЛХ трогаем только если менялся отстрел
    if ('mafia_kill_player_id' in b || 'mafia_miss' in b) {
      await syncBestMoveFromRound(gameId, round);
    }

    await syncInactiveRoleChecks(pool, gameId, {
      roundNumber,
      donManual: 'don_check_none' in b,
      sheriffManual: 'sheriff_check_none' in b,
      allowResetOnRevive: ('mafia_kill_player_id' in b) || ('mafia_miss' in b) || ('voted_out_players' in b) || ('nobody_voted_out' in b)
    });
    const freshRoundRes = await pool.query('SELECT * FROM game_rounds WHERE id = $1', [round.id]);
    if (freshRoundRes.rows[0]) round = freshRoundRes.rows[0];

    if (roundNumber === 1 && await isGameConfirmed(pool, gameId)) {
      const tournamentId = await getTournamentIdByGame(pool, gameId);
      if (tournamentId) await recalcTournamentCiAndLh(pool, tournamentId);
    }

    res.json(round);
  } catch (error) {
    console.error('Error updating round:', error);
    res.status(500).json({ error: error.message });
  }
});

// Установить лучший ход
router.post('/:id/best-move', ...requireGameWrite, async (req, res) => {
  try {
    const gameId = req.params.id;
    const { first_killed_player_id, suspect_1, suspect_2, suspect_3 } = req.body;

    const result = await pool.query(
      `INSERT INTO best_move (id, game_id, first_killed_player_id, suspect_1, suspect_2, suspect_3)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (game_id) DO UPDATE SET
         first_killed_player_id = EXCLUDED.first_killed_player_id,
         suspect_1 = EXCLUDED.suspect_1,
         suspect_2 = EXCLUDED.suspect_2,
         suspect_3 = EXCLUDED.suspect_3
       RETURNING *`,
      [uuidv4(), gameId, first_killed_player_id, suspect_1, suspect_2, suspect_3]
    );

    if (await isGameConfirmed(pool, gameId)) {
      const tournamentId = await getTournamentIdByGame(pool, gameId);
      if (tournamentId) await recalcTournamentCiAndLh(pool, tournamentId);
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error setting best move:', error);
    res.status(500).json({ error: error.message });
  }
});

// Дисквалификация / восстановление игрока
router.post('/:id/player-elimination', ...requireGameWrite, async (req, res) => {
  try {
    const gameId = req.params.id;
    const { player_id, eliminated } = req.body;

    if (!player_id) {
      return res.status(400).json({ error: 'player_id is required' });
    }

    const makeRemoved = eliminated === true;

    const result = await pool.query(
      `UPDATE game_seating
       SET is_eliminated = $1,
           elimination_reason = CASE WHEN $1 = TRUE THEN 'removed' ELSE NULL END
       WHERE game_id = $2 AND player_id = $3
       RETURNING *`,
      [makeRemoved, gameId, player_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Seating record not found for this player in game' });
    }

    await syncInactiveRoleChecks(pool, gameId);

    // Каскадный пересчёт штрафов по турниру для этого игрока
    const tournamentId = await getTournamentIdByGame(pool, gameId);
    if (tournamentId) {
      await recalcTournamentPenaltiesForPlayer(pool, tournamentId, player_id);
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating player elimination:', error);
    res.status(500).json({ error: error.message });
  }
});
// Установить/снять критичность круга для игрока (для расчёта штрафа за удаление)
router.post('/:id/player-critical', ...requireGameWrite, async (req, res) => {
  try {
    const gameId = req.params.id;
    const { player_id, is_critical } = req.body;

    if (!player_id) {
      return res.status(400).json({ error: 'player_id is required' });
    }

    const result = await pool.query(
      `UPDATE game_seating SET is_critical = $1 WHERE game_id = $2 AND player_id = $3 RETURNING *`,
      [is_critical === true, gameId, player_id]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Seating record not found for this player in game' });
    }

    // Каскадный пересчёт штрафов по турниру для этого игрока
    const tournamentId = await getTournamentIdByGame(pool, gameId);
    if (tournamentId) {
      await recalcTournamentPenaltiesForPlayer(pool, tournamentId, player_id);
    }

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating player critical:', error);
    res.status(500).json({ error: error.message });
  }
});
// Изменение количества фолов игрока (инкремент/декремент, диапазон 0..4)
router.post('/:id/player-foul', ...requireGameWrite, async (req, res) => {
  try {
    const gameId = req.params.id;
    const { player_id, delta } = req.body;

    if (!player_id || (delta !== 1 && delta !== -1)) {
      return res.status(400).json({ error: 'Некорректные параметры (нужны player_id и delta = +1 или -1)' });
    }

    // Текущее значение
    const cur = await pool.query(
      `SELECT fouls FROM game_seating WHERE game_id = $1 AND player_id = $2`,
      [gameId, player_id]
    );
    if (cur.rows.length === 0) {
      return res.status(404).json({ error: 'Игрок в рассадке не найден' });
    }

    const current = cur.rows[0].fouls || 0;
    const newFouls = Math.max(0, Math.min(4, current + delta));

    const result = await pool.query(
      `UPDATE game_seating SET fouls = $1 WHERE game_id = $2 AND player_id = $3 RETURNING *`,
      [newFouls, gameId, player_id]
    );

    res.json(result.rows[0]);
  } catch (error) {
    console.error('Error updating fouls:', error);
    res.status(500).json({ error: error.message });
  }
});

// Превью авто-штрафа за карточки/удаление для всех игроков игры
// (для предзаполнения модалки результата). Возвращает { player_id: penalty }
router.get('/:id/card-penalties', requireAuth, requireGameTournamentAccess, async (req, res) => {
  try {
    const gameId = req.params.id;

    const gameRes = await pool.query(
      'SELECT tournament_id, game_number FROM games WHERE id = $1',
      [gameId]
    );
    if (gameRes.rows.length === 0) {
      return res.status(404).json({ error: 'Game not found' });
    }
    const { tournament_id, game_number } = gameRes.rows[0];

    const seatingRes = await pool.query(
      `SELECT player_id, card, is_eliminated, elimination_reason, is_critical
       FROM game_seating WHERE game_id = $1`,
      [gameId]
    );

    const penalties = {};
    for (const seat of seatingRes.rows) {
      penalties[seat.player_id] = await calcCardPenaltyForPlayer(
        pool, tournament_id, game_number, seat
      );
    }

    res.json({ penalties });
  } catch (error) {
    console.error('Error getting card penalties preview:', error);
    res.status(500).json({ error: error.message });
  }
});

// Установить карточку игроку
router.post('/:id/player-card', ...requireGameWrite, async (req, res) => {
  try {
    const gameId = req.params.id;
    const { player_id, card } = req.body;

    if (!player_id) {
      return res.status(400).json({ error: 'player_id is required' });
    }

    let finalCard = 'none';
    if (card === 'yellow') finalCard = 'yellow';
    if (card === 'red') finalCard = 'red';

    const prevRes = await pool.query(
      `SELECT card FROM game_seating WHERE game_id = $1 AND player_id = $2`,
      [gameId, player_id]
    );
    if (prevRes.rows.length === 0) {
      return res.status(404).json({ error: 'Seating record not found for this player in game' });
    }
    const prevCard = prevRes.rows[0].card;

    await pool.query(
      `UPDATE game_seating SET card = $1 WHERE game_id = $2 AND player_id = $3`,
      [finalCard, gameId, player_id]
    );

    if (finalCard === 'red') {
      await pool.query(
        `UPDATE game_seating SET is_eliminated = TRUE, elimination_reason = 'removed'
         WHERE game_id = $1 AND player_id = $2`,
        [gameId, player_id]
      );
    } else if (prevCard === 'red') {
      // Снимаем удаление ТОЛЬКО если предыдущая карточка была красной (не трогаем удаление за 4 фола)
      await pool.query(
        `UPDATE game_seating SET is_eliminated = FALSE, elimination_reason = NULL
         WHERE game_id = $1 AND player_id = $2 AND elimination_reason = 'removed'`,
        [gameId, player_id]
      );
    }

    await syncInactiveRoleChecks(pool, gameId);

    // Возвращаем актуальную запись после возможного снятия удаления
    const finalRow = await pool.query(
      `SELECT * FROM game_seating WHERE game_id = $1 AND player_id = $2`,
      [gameId, player_id]
    );

    // Каскадный пересчёт штрафов по турниру для этого игрока
    const tournamentId = await getTournamentIdByGame(pool, gameId);
    if (tournamentId) {
      await recalcTournamentPenaltiesForPlayer(pool, tournamentId, player_id);
    }

    res.json(finalRow.rows[0]);

  } catch (error) {
    console.error('Error updating player card:', error);
    res.status(500).json({ error: error.message });
  }
});

// Инициализировать результат игры
router.post('/:id/result-init', ...requireGameWrite, async (req, res) => {
  const gameId = req.params.id;
  const { winner_team } = req.body;

  if (!['red', 'black', 'draw'].includes(winner_team)) {
    return res.status(400).json({ error: 'Invalid winner_team' });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    await client.query(
      `INSERT INTO game_results (id, game_id, winner_team, confirmed)
       VALUES ($1, $2, $3, FALSE)
       ON CONFLICT (game_id) DO UPDATE
         SET winner_team = EXCLUDED.winner_team, confirmed = FALSE`,
      [uuidv4(), gameId, winner_team]
    );

    const seatingRes = await client.query(
      `SELECT position, player_id FROM game_seating WHERE game_id = $1 ORDER BY position ASC`,
      [gameId]
    );

    await client.query('DELETE FROM game_player_scores WHERE game_id = $1', [gameId]);

    const sysRes = await client.query(
      `SELECT t.scoring_system
       FROM games g
       INNER JOIN tournaments t ON t.id = g.tournament_id
       WHERE g.id = $1`,
      [gameId]
    );
    const defaultJudgeBonus = sysRes.rows[0]?.scoring_system === 'msl' ? 2.5 : 0;

    for (const seat of seatingRes.rows) {
      await client.query(
        `INSERT INTO game_player_scores (id, game_id, player_id, position, judge_bonus)
         VALUES ($1, $2, $3, $4, $5)`,
        [uuidv4(), gameId, seat.player_id, seat.position, defaultJudgeBonus]
      );
    }

    await client.query('COMMIT');
    res.json({ success: true });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error init game result:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Подтвердить результаты игры и посчитать баллы
router.post('/:id/result-confirm', ...requireGameWrite, async (req, res) => {
  const gameId = req.params.id;
  const { judge_scores } = req.body;
  const io = getIO(req);

  if (!Array.isArray(judge_scores) || judge_scores.length === 0) {
    return res.status(400).json({ error: 'judge_scores must be a non-empty array' });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const resultRes = await client.query(
      `SELECT winner_team FROM game_results WHERE game_id = $1`,
      [gameId]
    );
    if (resultRes.rows.length === 0) {
      throw new Error('Game result not initialized');
    }
    const winnerTeam = resultRes.rows[0].winner_team;

    const gameRes = await client.query(
      `SELECT tournament_id, game_number FROM games WHERE id = $1`,
      [gameId]
    );
    if (gameRes.rows.length === 0) {
      throw new Error('Game not found');
    }
    const tournamentId = gameRes.rows[0].tournament_id;
    const gameNumber = gameRes.rows[0].game_number;
    const scoringSystem = await getTournamentScoringSystem(client, tournamentId);
    const isMsl = scoringSystem === 'msl';
    const winPoints = isMsl ? 2.5 : 1.0;

    const seatingRes = await client.query(
      `SELECT position, player_id, role, team, card, is_eliminated, elimination_reason, is_critical
       FROM game_seating WHERE game_id = $1`,
      [gameId]
    );

    const seatingByPlayer = new Map(
      seatingRes.rows.map(s => [s.player_id, s])
    );

    // 1. Сохраняем ручные баллы судьи, штрафы и штрафы за карточки для текущей игры
    for (const js of judge_scores) {
      const seat = seatingByPlayer.get(js.player_id);
      if (!seat) continue;

      const parsedB = (js.bonus === '' || js.bonus === null || js.bonus === undefined) ? 0 : Number(js.bonus);
      const parsedP = (js.penalty === '' || js.penalty === null || js.penalty === undefined) ? 0 : Number(js.penalty);
      if (!Number.isFinite(parsedB) || !Number.isFinite(parsedP)) {
        throw new Error('Некорректное числовое значение балла или штрафа');
      }
      const rawBonus = parsedB;
      const rawPenalty = parsedP === 0 ? 0 : -Math.abs(parsedP);

      if (rawBonus < 0) throw new Error('Доп. балл не может быть отрицательным');
      // Штраф уже приведён к отрицательному значению (-Math.abs)

      if (isMsl) {
        const isQuarter = (v) => Math.abs(Math.round(v * 4) - v * 4) < 1e-6;
        if (!isQuarter(rawBonus) || rawBonus > 5) {
          throw new Error(`В системе МСЛ доп. балл должен быть от 0 до 5 с шагом 0.25 (получено: ${rawBonus})`);
        }
        if (!isQuarter(rawPenalty)) {
          throw new Error(`В системе МСЛ штраф должен быть кратен 0.25 (получено: ${rawPenalty})`);
        }
      }

      let judgeBonus = Math.max(0, rawBonus);
      const penaltyScore = Math.min(0, rawPenalty);
      const winScore = (winnerTeam !== 'draw' && seat.team === winnerTeam) ? winPoints : 0.0;
      if (isMsl) judgeBonus = Math.min(judgeBonus, 5.0, Math.max(0, 7.5 - winScore));

      let cardPenalty;
      if (js.card_penalty !== undefined && js.card_penalty !== null) {
        const _cpVal = Number(js.card_penalty) || 0;
        cardPenalty = _cpVal === 0 ? 0 : -Math.abs(_cpVal);
      } else {
        cardPenalty = await calcCardPenaltyForPlayer(
          client, tournamentId, gameNumber, seat, scoringSystem
        );
      }

      const prelimTotal = Math.round((winScore + judgeBonus + penaltyScore + cardPenalty) * 100) / 100;

      await client.query(
        `UPDATE game_player_scores
         SET judge_bonus = $1, win_score = $2, penalty_score = $3, card_penalty = $4, total_score = $5
         WHERE game_id = $6 AND player_id = $7`,
        [judgeBonus, winScore, penaltyScore, cardPenalty, prelimTotal, gameId, seat.player_id]
      );
    }

    // 2. Помечаем игру подтверждённой ДО каскадного расчёта Ci,
    //    чтобы её первый отстрел вошёл в счётчик i и обновил все подтверждённые игры турнира
    await client.query(
      `UPDATE game_results SET confirmed = TRUE WHERE game_id = $1`,
      [gameId]
    );
    await client.query(
      `UPDATE games SET status = 'finished' WHERE id = $1`,
      [gameId]
    );

    // 3. Каскадно пересчитываем win_score, lh_score, ci_score и total_score по всем подтверждённым играм турнира
    await recalcTournamentCiAndLh(client, tournamentId);

    await client.query('COMMIT');

    // Уведомляем через socket
    if (io) {
      io.to(`game_${gameId}`).emit('game_scores_confirmed', { gameId, tournamentId });
      if (tournamentId) {
        io.to(`scene_t_${tournamentId}`).emit('tournament_meta_updated', { tournamentId, gameId });
      }
    }

    res.json({ success: true });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error confirm game result:', error);
    const isValidation = /МСЛ|балл|Штраф|Некорректное|initialized/i.test(error.message || '');
    res.status(isValidation ? 400 : 500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Получить рассчитанную таблицу по игре
router.get('/:id/scores', async (req, res) => {
  try {
    const gameId = req.params.id;

    const resultRes = await pool.query(
      `SELECT * FROM game_results WHERE game_id = $1`,
      [gameId]
    );
    if (resultRes.rows.length === 0) {
      return res.status(404).json({ error: 'Game results not found' });
    }

    const scoresRes = await pool.query(
      `SELECT gps.*, p.nickname, COALESCE(NULLIF(tp.custom_photo_url, ''), p.photo_url) AS photo_url, gs.role, gs.team
       FROM game_player_scores gps
       INNER JOIN games g ON g.id = gps.game_id
       INNER JOIN players p ON gps.player_id = p.id
       INNER JOIN game_seating gs ON gs.game_id = gps.game_id AND gs.player_id = gps.player_id
       LEFT JOIN tournament_players tp ON tp.tournament_id = g.tournament_id AND tp.player_id = p.id
       WHERE gps.game_id = $1
       ORDER BY gps.total_score DESC,
                (CASE WHEN gs.role IN ('sheriff', 'don') THEN 0 ELSE 1 END) ASC,
                gps.judge_bonus DESC,
                gps.position ASC`,
      [gameId]
    );

    const gMeta = await pool.query(
      `SELECT g.game_number, t.cutoff_after_game, t.final_multiplier
       FROM games g
       INNER JOIN tournaments t ON t.id = g.tournament_id
       WHERE g.id = $1`,
      [gameId]
    );
    const gmRow = gMeta.rows[0] || {};
    const gameMultiplier = getEffectiveGameMultiplier(gmRow.game_number, gmRow.cutoff_after_game, gmRow.final_multiplier);

    res.json({
      result: resultRes.rows[0],
      game_multiplier: gameMultiplier,
      is_final_stage: (parseInt(gmRow.cutoff_after_game, 10) || 0) > 0 && Number(gmRow.game_number) > (parseInt(gmRow.cutoff_after_game, 10) || 0),
      scores: scoresRes.rows
    });
  } catch (error) {
    console.error('Error getting game scores:', error);
    res.status(500).json({ error: error.message });
  }
});

router.recalcTournamentCiAndLh = recalcTournamentCiAndLh;
router._internal = {
  calcMslCi,
  calcCardPenaltyForPlayer,
  getEffectiveGameMultiplier,
  syncInactiveRoleChecks,
  recalcTournamentCiAndLh
};
module.exports = router;
