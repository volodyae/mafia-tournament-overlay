const crypto = require('crypto');

function cryptoRandInt(maxExclusive) {
  if (maxExclusive <= 1) return 0;
  return crypto.randomInt(0, maxExclusive);
}

function cryptoRandFloat() {
  return crypto.randomInt(0, 1000000) / 1000000;
}

function shuffleCrypto(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = cryptoRandInt(i + 1);
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

function seatZone(pos) {
  if (pos <= 3) return 0;
  if (pos <= 7) return 1;
  return 2;
}

/**
 * Многостоловый 3D-генератор справедливой рассадки:
 *  - R туров (game_number), в каждом туре до T столов по 10 человек (10*T мест в туре)
 *  - Гарантирует отсутствие одного игрока за двумя столами в одном туре!
 *  - Выравнивает общее количество игр каждого участника
 *  - Выравнивает количество игр каждого участника ЗА КАЖДЫМ СТОЛОМ (Стол 1 .. Стол T)!
 *  - Перемешивает соперников между столами (минимизирует повторные встречи одних и тех же людей)
 *  - Выравнивает распределение каждого игрока по всем слотам №1..№10 (средний слот ≈ 5.50, зоны 30/40/30%, анти-соседство, баланс кто раньше/позже)
 */
function generateMultiTableStageSeating({
  activePlayerIds,
  totalTables,
  targetRoundTables,
  lockedGames,
  teamByPlayerId = null,
  separateTeammates = false
}) {
  const N = activePlayerIds.length;
  const T = Math.max(1, totalTables || 1);
  const pIndex = new Map(activePlayerIds.map((id, idx) => [id, idx]));
  const uTeam = new Array(N).fill('');
  if (separateTeammates && teamByPlayerId) {
    for (let u = 0; u < N; u++) {
      const pid = activePlayerIds[u];
      const rawT = teamByPlayerId instanceof Map ? teamByPlayerId.get(pid) : teamByPlayerId[pid];
      if (rawT && String(rawT).trim()) uTeam[u] = String(rawT).trim().toLowerCase();
    }
  }
  const isSameTeam = (u, v) => Boolean(separateTeammates && uTeam[u] && uTeam[u] === uTeam[v]);

  const rtMap = targetRoundTables instanceof Map
    ? targetRoundTables
    : new Map(Object.entries(targetRoundTables || {}).map(([k, v]) => [Number(k), v]));
  targetRoundTables = rtMap;
  const roundNums = Array.from(targetRoundTables.keys()).sort((a, b) => a - b);

  // Проверяем вместимость каждого тура: если в туре M свободных столов, плюс заблокированные игроки этого тура, нужно >= M*10 свободных игроков
  const lockedInRound = new Map(); // roundNum -> Set<player_id>
  for (const lg of lockedGames) {
    if (!lockedInRound.has(lg.game_number)) lockedInRound.set(lg.game_number, new Set());
    const set = lockedInRound.get(lg.game_number);
    for (const s of lg.seats) set.add(s.player_id);
  }

  for (const rNum of roundNums) {
    const tablesToFill = targetRoundTables.get(rNum) || [];
    const busySet = lockedInRound.get(rNum) || new Set();
    const availableInRound = activePlayerIds.filter(id => !busySet.has(id)).length;
    const seatsNeeded = tablesToFill.length * 10;
    if (availableInRound < seatsNeeded) {
      throw new Error(
        `Для генерации ${tablesToFill.length} столов в туре №${rNum} нужно минимум ${seatsNeeded} участников (сейчас доступно: ${availableInRound}). Добавьте игроков или уменьшите число столов.`
      );
    }
  }

  // Считаем уже сыгранные игры и столы из истории турнира (lockedGames)
  const basePlayed = new Array(N).fill(0);
  const baseTableFreq = Array.from({ length: N }, () => new Array(T).fill(0));
  const pairMeet = Array.from({ length: N }, () => new Array(N).fill(0));

  for (const lg of lockedGames) {
    const tIdx = Math.max(0, Math.min(T - 1, (lg.table_number || 1) - 1));
    const uList = lg.seats.map(s => pIndex.get(s.player_id)).filter(v => v !== undefined);
    for (const u of uList) {
      basePlayed[u]++;
      baseTableFreq[u][tIdx]++;
    }
    for (let a = 0; a < uList.length; a++) {
      for (let b = a + 1; b < uList.length; b++) {
        pairMeet[uList[a]][uList[b]]++;
        pairMeet[uList[b]][uList[a]]++;
      }
    }
  }

  // ===== ФАЗА 1А: Кто играет в каждом туре (если N > 10 * столов_в_туре, т.е. есть отдыхающие) =====
  // Для каждого тура r выбираем ровно (tablesToFill.length * 10) активных игроков с идеально равными квотами
  const roundActiveIdxs = []; // [rIdx] -> array of player indices playing in mutable tables of this round
  const curPlayed = basePlayed.slice();
  const restedLastRound = new Array(N).fill(false);

  for (let ri = 0; ri < roundNums.length; ri++) {
    const rNum = roundNums[ri];
    const tables = targetRoundTables.get(rNum);
    const need = tables.length * 10;
    const busySet = lockedInRound.get(rNum) || new Set();

    const avail = [];
    for (let u = 0; u < N; u++) {
      if (!busySet.has(activePlayerIds[u])) avail.push(u);
    }

    const shuffled = shuffleCrypto(avail);
    shuffled.sort((a, b) => {
      if (curPlayed[a] !== curPlayed[b]) return curPlayed[a] - curPlayed[b];
      if (restedLastRound[a] !== restedLastRound[b]) return restedLastRound[a] ? -1 : 1;
      return 0;
    });

    let chosen;
    if (separateTeammates && tables.length >= 2 && avail.length > need) {
      chosen = [];
      const deferred = [];
      const teamCntInRound = new Map();
      for (const u of shuffled) {
        if (chosen.length >= need) break;
        const tk = uTeam[u];
        if (tk && (teamCntInRound.get(tk) || 0) >= tables.length) { deferred.push(u); continue; }
        chosen.push(u);
        if (tk) teamCntInRound.set(tk, (teamCntInRound.get(tk) || 0) + 1);
      }
      for (const u of deferred) { if (chosen.length >= need) break; chosen.push(u); }
    } else {
      chosen = shuffled.slice(0, need);
    }
    const chosenSet = new Set(chosen);
    for (let u = 0; u < N; u++) {
      if (chosenSet.has(u)) {
        curPlayed[u]++;
        restedLastRound[u] = false;
      } else if (!busySet.has(activePlayerIds[u])) {
        restedLastRound[u] = true;
      }
    }
    roundActiveIdxs.push(chosen);
  }

  // ===== ФАЗА 1Б: Распределение играющих в туре по СТОЛАМ (Стол 1 .. Стол T) =====
  // Цель: у каждого игрока одинаковое число игр за КАЖДЫМ столом (напр. при 16 турах и 6 столах -> по 2-3 игры на каждом столе!),
  // отсутствие сидения за тем же столом два тура подряд и максимальное перемешивание соперников (pairMeet)!
  // roundTables[ri][ti] = массив из 10 индексов игроков за столом tables[ti]
  const roundTables = [];
  const tableFreq = baseTableFreq.map(row => row.slice());
  const lastTableOfPlayer = new Array(N).fill(-1);

  for (let ri = 0; ri < roundNums.length; ri++) {
    const rNum = roundNums[ri];
    const tables = targetRoundTables.get(rNum); // напр. [1, 2, 3, 4, 5, 6]
    const M = tables.length;
    const chosen = shuffleCrypto(roundActiveIdxs[ri]);

    if (M === 1) {
      const tIdx = Math.max(0, Math.min(T - 1, tables[0] - 1));
      for (const u of chosen) {
        tableFreq[u][tIdx]++;
        lastTableOfPlayer[u] = tIdx;
      }
      roundTables.push([chosen]);
      continue;
    }

    // Жадная начальная рассадка по M столам с учётом минимума посещений этого стола у игрока
    const buckets = Array.from({ length: M }, () => []);
    for (const u of chosen) {
      let bestM = -1;
      let bestScore = Infinity;
      for (let m = 0; m < M; m++) {
        if (buckets[m].length >= 10) continue;
        const tIdx = Math.max(0, Math.min(T - 1, tables[m] - 1));
        let sc = tableFreq[u][tIdx] * 25 + (lastTableOfPlayer[u] === tIdx ? 18 : 0);
        for (const mate of buckets[m]) { sc += pairMeet[u][mate] * 4; if (isSameTeam(u, mate)) sc += 250000; }
        if (sc < bestScore) {
          bestScore = sc;
          bestM = m;
        }
      }
      buckets[bestM].push(u);
    }

    for (let m = 0; m < M; m++) {
      const tIdx = Math.max(0, Math.min(T - 1, tables[m] - 1));
      for (const u of buckets[m]) {
        tableFreq[u][tIdx]++;
        lastTableOfPlayer[u] = tIdx;
        for (const v of buckets[m]) {
          if (u < v) { pairMeet[u][v]++; pairMeet[v][u]++; }
        }
      }
    }
    roundTables.push(buckets);
  }

  // Глобальная доводка баланса столов и парных встреч внутри каждого тура (обмены игроков между столами одного тура!)
  const hasMultipleTables = roundNums.some(r => (targetRoundTables.get(r) || []).length > 1);
  if (hasMultipleTables) {
    function tableBalanceCost() {
      let cost = 0;
      for (let u = 0; u < N; u++) {
        const targetPerTable = curPlayed[u] / T;
        for (let t = 0; t < T; t++) {
          const d = tableFreq[u][t] - targetPerTable;
          cost += d * d * 55;
          if (Math.abs(d) > 1.01) cost += (Math.abs(d) - 1) * 180;
        }
      }
      // Перемешивание пар соперников
      const avgMeet = (curPlayed.reduce((s, x) => s + x, 0) * 9) / Math.max(1, N * (N - 1));
      for (let u = 0; u < N; u++) {
        for (let v = u + 1; v < N; v++) {
          const dm = pairMeet[u][v] - avgMeet;
          cost += dm * dm * 14;
        }
      }
      if (separateTeammates) {
        for (let ri = 0; ri < roundNums.length; ri++) {
          const tables = targetRoundTables.get(roundNums[ri]);
          if (tables.length < 2) continue;
          for (let m = 0; m < tables.length; m++) {
            const b = roundTables[ri][m];
            for (let i = 0; i < b.length; i++) {
              for (let j = i + 1; j < b.length; j++) {
                if (isSameTeam(b[i], b[j])) cost += 250000;
              }
            }
          }
        }
      }
      // Штраф за сидение на одном и том же столе 2 тура подряд
      const prevT = new Array(N).fill(-1);
      for (let ri = 0; ri < roundNums.length; ri++) {
        const tables = targetRoundTables.get(roundNums[ri]);
        for (let m = 0; m < tables.length; m++) {
          const tIdx = Math.max(0, Math.min(T - 1, tables[m] - 1));
          for (const u of roundTables[ri][m]) {
            if (prevT[u] === tIdx) cost += 22;
            prevT[u] = tIdx;
          }
        }
      }
      return cost;
    }

    let curTCost = tableBalanceCost();
    const tIters = Math.min(18000, Math.max(5000, roundNums.length * T * 450));
    for (let it = 0; it < tIters; it++) {
      const ri = cryptoRandInt(roundNums.length);
      const tables = targetRoundTables.get(roundNums[ri]);
      const M = tables.length;
      if (M < 2) continue;

      const m1 = cryptoRandInt(M);
      let m2 = cryptoRandInt(M - 1);
      if (m2 >= m1) m2++;

      const b1 = roundTables[ri][m1];
      const b2 = roundTables[ri][m2];
      const i1 = cryptoRandInt(10);
      const i2 = cryptoRandInt(10);
      const u1 = b1[i1];
      const u2 = b2[i2];

      const t1 = Math.max(0, Math.min(T - 1, tables[m1] - 1));
      const t2 = Math.max(0, Math.min(T - 1, tables[m2] - 1));

      // Меняем u1 и u2 столами внутри тура ri
      tableFreq[u1][t1]--; tableFreq[u1][t2]++;
      tableFreq[u2][t2]--; tableFreq[u2][t1]++;
      for (let k = 0; k < 10; k++) {
        if (k !== i1) { const x = b1[k]; pairMeet[u1][x]--; pairMeet[x][u1]--; pairMeet[u2][x]++; pairMeet[x][u2]++; }
        if (k !== i2) { const y = b2[k]; pairMeet[u2][y]--; pairMeet[y][u2]--; pairMeet[u1][y]++; pairMeet[y][u1]++; }
      }
      b1[i1] = u2;
      b2[i2] = u1;

      const nextTCost = tableBalanceCost();
      const temp = 6.0 * (1 - it / tIters);
      if (nextTCost <= curTCost || cryptoRandFloat() < Math.exp((curTCost - nextTCost) / Math.max(0.05, temp))) {
        curTCost = nextTCost;
      } else {
        // Откат
        b1[i1] = u1;
        b2[i2] = u2;
        tableFreq[u1][t1]++; tableFreq[u1][t2]--;
        tableFreq[u2][t2]++; tableFreq[u2][t1]--;
        for (let k = 0; k < 10; k++) {
          if (k !== i1) { const x = b1[k]; pairMeet[u1][x]++; pairMeet[x][u1]++; pairMeet[u2][x]--; pairMeet[x][u2]--; }
          if (k !== i2) { const y = b2[k]; pairMeet[u2][y]++; pairMeet[y][u2]++; pairMeet[u1][y]--; pairMeet[y][u1]--; }
        }
      }
    }
  }

  // ===== ФАЗА 2: Оптимизация СЛОТОВ №1..№10 за всеми столами всех туров (Simulated Annealing) =====
  const allIdSet = new Set(activePlayerIds);
  for (const lg of lockedGames) for (const s of lg.seats) allIdSet.add(s.player_id);
  const allPlayers = Array.from(allIdSet);
  const P = allPlayers.length;
  const gIdx = new Map(allPlayers.map((id, i) => [id, i]));

  const timeline = [];
  for (const lg of lockedGames) {
    const arr = new Array(10).fill(-1);
    for (const s of lg.seats) {
      if (s.position >= 1 && s.position <= 10 && gIdx.has(s.player_id)) {
        arr[s.position - 1] = gIdx.get(s.player_id);
      }
    }
    if (arr.every(x => x >= 0)) {
      timeline.push({
        game_number: lg.game_number,
        table_number: lg.table_number || 1,
        locked: true,
        seats: arr
      });
    }
  }

  const basePerm = shuffleCrypto([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (let ri = 0; ri < roundNums.length; ri++) {
    const rNum = roundNums[ri];
    const tables = targetRoundTables.get(rNum);
    for (let m = 0; m < tables.length; m++) {
      const tNum = tables[m];
      const uGlobal = roundTables[ri][m].map(localIdx => gIdx.get(activePlayerIds[localIdx]));
      const shifted = new Array(10);
      for (let s = 0; s < 10; s++) {
        shifted[basePerm[(s + ri * 3 + m * 7) % 10]] = uGlobal[s];
      }
      timeline.push({
        game_number: rNum,
        table_number: tNum,
        locked: false,
        seats: shifted
      });
    }
  }

  timeline.sort((a, b) => (a.game_number - b.game_number) || (a.table_number - b.table_number));
  const mutableIndices = [];
  timeline.forEach((item, idx) => { if (!item.locked) mutableIndices.push(idx); });

  const playedCount = new Array(P).fill(0);
  for (const t of timeline) for (let s = 0; s < 10; s++) playedCount[t.seats[s]]++;

  function computeSeatCost() {
    const slotFreq = Array.from({ length: P }, () => new Array(10).fill(0));
    const zoneFreq = Array.from({ length: P }, () => [0, 0, 0]);
    const seatSum = new Array(P).fill(0);
    const adjCount = Array.from({ length: P }, () => new Array(P).fill(0));
    const beforeCount = Array.from({ length: P }, () => new Array(P).fill(0));
    const lastSeat = new Array(P).fill(-1);
    const lastZone = new Array(P).fill(-1);

    let streakCost = 0;

    for (let ti = 0; ti < timeline.length; ti++) {
      const seats = timeline[ti].seats;
      for (let s = 0; s < 10; s++) {
        const u = seats[s];
        const pos = s + 1;
        const z = seatZone(pos);
        slotFreq[u][s]++;
        zoneFreq[u][z]++;
        seatSum[u] += pos;

        if (lastSeat[u] === s) streakCost += 85;
        else if (lastSeat[u] !== -1 && Math.abs(lastSeat[u] - s) === 1) streakCost += 10;
        if (lastZone[u] === z && (z === 0 || z === 2)) streakCost += 14;
        lastSeat[u] = s;
        lastZone[u] = z;

        const vAdj = seats[(s + 1) % 10];
        adjCount[u][vAdj]++;
        adjCount[vAdj][u]++;

        for (let s2 = s + 1; s2 < 10; s2++) {
          beforeCount[u][seats[s2]]++;
        }
      }
    }

    let cost = streakCost;

    for (let u = 0; u < P; u++) {
      const gp = playedCount[u];
      if (gp === 0) continue;
      const targetSlot = gp / 10;
      for (let s = 0; s < 10; s++) {
        const diff = slotFreq[u][s] - targetSlot;
        cost += diff * diff * 65;
        if (Math.abs(diff) > 1.01) cost += (Math.abs(diff) - 1) * (Math.abs(diff) - 1) * 180;
      }
      const dEarly = zoneFreq[u][0] - gp * 0.3;
      const dMid = zoneFreq[u][1] - gp * 0.4;
      const dLate = zoneFreq[u][2] - gp * 0.3;
      cost += (dEarly * dEarly + dMid * dMid + dLate * dLate) * 42;

      const meanDiff = (seatSum[u] / gp) - 5.5;
      cost += (meanDiff * meanDiff) * gp * 95;
    }

    for (let u = 0; u < P; u++) {
      for (let v = u + 1; v < P; v++) {
        const together = beforeCount[u][v] + beforeCount[v][u];
        if (together === 0) continue;
        const orderImbalance = beforeCount[u][v] - (together / 2);
        cost += orderImbalance * orderImbalance * 16;

        const adj = adjCount[u][v];
        const expectedAdj = together * (2 / 9);
        if (adj > expectedAdj) {
          const over = adj - expectedAdj;
          cost += over * over * 38;
        }
        if (adj >= 3 && together <= 8) cost += (adj - 2) * 120;
      }
    }

    return cost;
  }

  if (mutableIndices.length > 0) {
    let currentCost = computeSeatCost();
    let bestCost = currentCost;
    const bestSnapshot = mutableIndices.map(ti => timeline[ti].seats.slice());

    // Адаптируем число итераций под масштаб турнира (чтобы даже 6 столов × 16 игр = 96 столов считались за ~0.6-0.9 сек!)
    const iterations = P > 30
      ? Math.min(26000, Math.max(16000, mutableIndices.length * 300))
      : Math.min(32000, Math.max(15000, mutableIndices.length * 1600));
    const tStart = 45.0;
    const tEnd = 0.08;

    for (let it = 0; it < iterations; it++) {
      const ti = mutableIndices[cryptoRandInt(mutableIndices.length)];
      const seats = timeline[ti].seats;
      const s1 = cryptoRandInt(10);
      let s2 = cryptoRandInt(9);
      if (s2 >= s1) s2++;

      const tmp = seats[s1];
      seats[s1] = seats[s2];
      seats[s2] = tmp;

      const nextCost = computeSeatCost();
      const delta = nextCost - currentCost;

      if (delta <= 0) {
        currentCost = nextCost;
        if (nextCost < bestCost) {
          bestCost = nextCost;
          for (let m = 0; m < mutableIndices.length; m++) {
            bestSnapshot[m] = timeline[mutableIndices[m]].seats.slice();
          }
        }
      } else {
        const temp = tStart * Math.pow(tEnd / tStart, it / iterations);
        if (cryptoRandFloat() < Math.exp(-delta / temp)) {
          currentCost = nextCost;
        } else {
          seats[s2] = seats[s1];
          seats[s1] = tmp;
        }
      }
    }

    for (let m = 0; m < mutableIndices.length; m++) {
      timeline[mutableIndices[m]].seats = bestSnapshot[m];
    }
  }

  return mutableIndices.map(ti => {
    const item = timeline[ti];
    return {
      game_number: item.game_number,
      table_number: item.table_number,
      seating: item.seats.map((uIdx, s) => ({
        position: s + 1,
        player_id: allPlayers[uIdx]
      }))
    };
  });
}

/**
 * Полный отчёт справедливости по слотам (№1..№10) И по столам (Стол 1 .. Стол T) + расписание игр
 */
function buildFairnessReport(playersList, gamesSeatingRows, totalTables = 1) {
  const T = Math.max(1, parseInt(totalTables, 10) || 1);
  const byGameKey = new Map(); // "round|table" -> { game_number, table_number, seats: [] }

  for (const row of gamesSeatingRows) {
    const gNum = Number(row.game_number);
    const tNum = Number(row.table_number) || 1;
    const key = gNum + '|' + tNum;
    if (!byGameKey.has(key)) {
      byGameKey.set(key, { game_number: gNum, table_number: tNum, seats: [] });
    }
    byGameKey.get(key).seats.push({
      position: Number(row.position),
      player_id: row.player_id,
      nickname: row.nickname
    });
  }

  const sortedEntries = Array.from(byGameKey.values()).sort(
    (a, b) => (a.game_number - b.game_number) || (a.table_number - b.table_number)
  );

  // Считаем, кто играет в каждом туре суммарно по всем столам (чтобы правильно определить отдыхающих тура!)
  const playingInRound = new Map(); // game_number -> Set<player_id>
  for (const entry of sortedEntries) {
    if (!playingInRound.has(entry.game_number)) playingInRound.set(entry.game_number, new Set());
    const set = playingInRound.get(entry.game_number);
    for (const s of entry.seats) set.add(s.player_id);
  }

  const statsMap = new Map();
  const nickById = new Map(playersList.map(p => [p.id, p.nickname]));
  const teamById = new Map(playersList.map(p => [p.id, p.team_name ? String(p.team_name).trim() : '']));
  let teammateCollisionsCount = 0;

  for (const p of playersList) {
    statsMap.set(p.id, {
      player_id: p.id,
      nickname: p.nickname,
      is_eliminated_after_cutoff: Boolean(p.is_eliminated_after_cutoff),
      games_count: 0,
      slots: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      tables: new Array(T).fill(0),
      early_1_3: 0,
      mid_4_7: 0,
      late_8_10: 0,
      seat_sum: 0,
      avg_seat: 0,
      max_neighbor_times: 0,
      max_neighbor_nick: '',
      route: [] // Персональный маршрут игрока: [{ game_number, table_number, position }]
    });
  }

  const neighborMatrix = new Map();
  const schedule = [];

  for (const entry of sortedEntries) {
    const seats = entry.seats.slice().sort((a, b) => a.position - b.position);
    if (seats.length === 0) continue;

    const roundSet = playingInRound.get(entry.game_number) || new Set();
    const resting = playersList
      .filter(p => !roundSet.has(p.id))
      .map(p => ({ id: p.id, nickname: p.nickname, is_cut: Boolean(p.is_eliminated_after_cutoff) }));

    schedule.push({
      game_number: entry.game_number,
      table_number: entry.table_number,
      seats,
      resting
    });

    const tIdx = Math.max(0, Math.min(T - 1, entry.table_number - 1));

    for (const s of seats) {
      if (!statsMap.has(s.player_id)) {
        nickById.set(s.player_id, s.nickname || 'Игрок');
        statsMap.set(s.player_id, {
          player_id: s.player_id,
          nickname: s.nickname || 'Игрок',
          is_eliminated_after_cutoff: false,
          games_count: 0,
          slots: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
          tables: new Array(T).fill(0),
          early_1_3: 0, mid_4_7: 0, late_8_10: 0,
          seat_sum: 0, avg_seat: 0,
          max_neighbor_times: 0, max_neighbor_nick: '',
          route: []
        });
      }
      const st = statsMap.get(s.player_id);
      st.games_count++;
      st.tables[tIdx] = (st.tables[tIdx] || 0) + 1;
      st.route.push({
        game_number: entry.game_number,
        table_number: entry.table_number,
        position: s.position
      });
      if (s.position >= 1 && s.position <= 10) {
        st.slots[s.position - 1]++;
        st.seat_sum += s.position;
        if (s.position <= 3) st.early_1_3++;
        else if (s.position <= 7) st.mid_4_7++;
        else st.late_8_10++;
      }
    }

    if (seats.length === 10) {
      for (let i = 0; i < 10; i++) {
        const a = seats[i].player_id;
        const b = seats[(i + 1) % 10].player_id;
        const key = a < b ? (a + '|' + b) : (b + '|' + a);
        neighborMatrix.set(key, (neighborMatrix.get(key) || 0) + 1);
        const ta = (teamById.get(a) || '').toLowerCase();
        if (ta && T > 1) {
          for (let j = i + 1; j < 10; j++) {
            const tb = (teamById.get(seats[j].player_id) || '').toLowerCase();
            if (ta === tb) teammateCollisionsCount++;
          }
        }
      }
    }
  }

  for (const [key, cnt] of neighborMatrix.entries()) {
    const [a, b] = key.split('|');
    const stA = statsMap.get(a);
    const stB = statsMap.get(b);
    if (stA && cnt > stA.max_neighbor_times) {
      stA.max_neighbor_times = cnt;
      stA.max_neighbor_nick = nickById.get(b) || '';
    }
    if (stB && cnt > stB.max_neighbor_times) {
      stB.max_neighbor_times = cnt;
      stB.max_neighbor_nick = nickById.get(a) || '';
    }
  }

  const playerStats = Array.from(statsMap.values()).map(st => ({
    ...st,
    avg_seat: st.games_count > 0 ? Number((st.seat_sum / st.games_count).toFixed(2)) : 0
  }));

  return {
    total_tables: T,
    seated_games_count: schedule.length,
    teammate_collisions_count: teammateCollisionsCount,
    player_stats: playerStats,
    schedule
  };
}

module.exports = {
  generateMultiTableStageSeating,
  buildFairnessReport
};
