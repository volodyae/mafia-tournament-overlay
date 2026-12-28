'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { generateMultiTableStageSeating, buildFairnessReport } = require('../utils/seatingGenerator');
const { computeTournamentAwards } = require('../utils/awardsEngine');

function makePrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

test('Property Fuzz 1 — 25 randomized tournament simulations preserve Bayesian Awards & MVP invariants (BMF & MSL)', () => {
  const rand = makePrng(20261228);
  for (let run = 1; run <= 25; run++) {
    const isMsl = run % 2 === 0;
    const numPlayers = 10 + (run % 3) * 10; // 10, 20, 30
    const numGames = 4 + (run % 9);          // 4..12 rounds
    const players = Array.from({ length: numPlayers }, (_, i) => ({
      id: `p_${run}_${i + 1}`,
      nickname: `Player_${i + 1}`,
      photo_url: `/uploads/p${i + 1}.webp`
    }));

    const rows = [];
    const totals = new Map(players.map(p => [p.id, { games: 0, wins: 0, score: 0 }]));

    for (let g = 1; g <= numGames; g++) {
      const shuffled = [...players].sort(() => rand() - 0.5).slice(0, 10);
      const roles = ['don', 'mafia', 'mafia', 'sheriff', 'civilian', 'civilian', 'civilian', 'civilian', 'civilian', 'civilian']
        .sort(() => rand() - 0.5);
      const redWon = rand() > 0.45;
      const mult = g > 8 ? 1.5 : 1.0;

      shuffled.forEach((pl, idx) => {
        const role = roles[idx];
        const team = (role === 'mafia' || role === 'don') ? 'black' : 'red';
        const won = (team === 'red' && redWon) || (team === 'black' && !redWon);
        const winScore = won ? (isMsl ? 2.5 : 1.0) : 0;
        const bonus = isMsl
          ? Math.round((2.5 + (rand() * 0.6 - 0.05)) * 100) / 100
          : Math.round((rand() * 0.6 - 0.05) * 100) / 100;
        const lh = idx === 0 && team === 'red' && rand() > 0.6 ? (isMsl ? 0.5 : 0.3) : 0;
        const total = Math.round((winScore + bonus + lh) * mult * 100) / 100;

        rows.push({
          player_id: pl.id,
          nickname: pl.nickname,
          photo_url: pl.photo_url,
          game_id: `g_${run}_${g}`,
          game_number: g,
          role,
          team,
          win_score: winScore,
          judge_bonus: bonus,
          penalty_score: 0,
          card_penalty: 0,
          lh_score: lh,
          ci_score: 0,
          total_score: total,
          is_cut: false
        });
        const st = totals.get(pl.id);
        st.games += 1;
        if (won) st.wins += 1;
        st.score = Math.round((st.score + total) * 100) / 100;
      });
    }

    const standings = players
      .map(p => ({
        player_id: p.id,
        nickname: p.nickname,
        photo_url: p.photo_url,
        games_played: totals.get(p.id).games,
        wins: totals.get(p.id).wins,
        total_score: totals.get(p.id).score
      }))
      .sort((a, b) => b.total_score - a.total_score);

    const awards = computeTournamentAwards({ rows, standings, overrides: {}, scoringSystem: isMsl ? 'msl' : 'bmf' });
    assert.ok(awards.mvp && awards.mvp.winner, `Run ${run}: MVP must always be resolved`);
    assert.ok(awards.mvp.winner.standings_total > 0, `Run ${run}: MVP standings_total must be > 0`);

    for (const rKey of ['best_civilian', 'best_sheriff', 'best_mafia', 'best_don']) {
      const cat = awards[rKey];
      assert.ok(cat, `Run ${run}: category ${rKey} must exist`);
      if (cat.winner) {
        assert.ok(cat.winner.wins >= 1, `Run ${run}: ${rKey} winner must have >= 1 win on role`);
        assert.ok(cat.winner.games >= 1, `Run ${run}: ${rKey} winner must have >= 1 game on role`);
        assert.ok(Number.isFinite(cat.winner.win_rate), `Run ${run}: ${rKey} win_rate must be finite`);
      }
    }

    // Judge override & explicit __none__ suppression invariants
    const forced = players[players.length - 1];
    const overridden = computeTournamentAwards({ rows, standings, overrides: { best_don: forced.id, best_sheriff: '__none__' } });
    assert.equal(overridden.best_don.winner.player_id, forced.id);
    assert.equal(overridden.best_sheriff.winner, null);
    assert.equal(overridden.best_sheriff.unassigned, true);
  }
});

test('Property Fuzz 2 — Multi-table 3D Seating Generator invariants across 10, 20, 30 players & team separation', () => {
  for (const tablesCount of [1, 2, 3]) {
    const n = tablesCount * 10;
    const activePlayerIds = Array.from({ length: n }, (_, i) => `pl_${i + 1}`);
    const teamByPlayerId = {};
    activePlayerIds.forEach((id, idx) => { teamByPlayerId[id] = `Team_${Math.floor(idx / 2) + 1}`; });

    const targetRoundTables = {};
    for (let r = 1; r <= 6; r++) {
      targetRoundTables[r] = Array.from({ length: tablesCount }, (_, t) => t + 1);
    }

    const generatedList = generateMultiTableStageSeating({
      activePlayerIds,
      totalTables: tablesCount,
      targetRoundTables,
      lockedGames: [],
      teamByPlayerId,
      separateTeammates: tablesCount > 1
    });
    assert.equal(generatedList.length, 6 * tablesCount);

    const byRoundTable = new Map(generatedList.map(g => [`${g.game_number}|${g.table_number}`, g.seating]));
    for (let r = 1; r <= 6; r++) {
      const seenInRound = new Set();
      for (let t = 1; t <= tablesCount; t++) {
        const seats = byRoundTable.get(`${r}|${t}`);
        assert.equal(seats.length, 10, `Round ${r} Table ${t} must have 10 seats`);
        const posSet = new Set(seats.map(s => s.position));
        assert.equal(posSet.size, 10, 'Positions 1..10 must be unique');
        for (const s of seats) {
          assert.equal(seenInRound.has(s.player_id), false, 'Player cannot sit at two tables in same round');
          seenInRound.add(s.player_id);
        }
      }
      assert.equal(seenInRound.size, n);
    }

    if (tablesCount >= 2) {
      const playersList = activePlayerIds.map(id => ({ id, nickname: id, team_name: teamByPlayerId[id], is_eliminated_after_cutoff: false }));
      const flatRows = generatedList.flatMap(g => g.seating.map(s => ({ game_number: g.game_number, table_number: g.table_number, position: s.position, player_id: s.player_id, nickname: s.player_id })));
      const report = buildFairnessReport(playersList, flatRows, tablesCount);
      assert.equal(report.teammate_collisions_count, 0, `Zero teammate collisions expected for ${tablesCount} tables`);
    }
  }
});

test('Property Fuzz 3 — Volume distance tie-break & MSL baseline normalization protect multi-win workhorses over 1-game flukes', () => {
  const rows = [
    // Workhorse Mafia: 4 games, 3 wins, strong judge bonuses
    { player_id: 'workhorse', nickname: 'Workhorse', photo_url: '', game_id: 'g1', game_number: 1, role: 'mafia', team: 'black', win_score: 2.5, judge_bonus: 2.8, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 5.3, is_cut: false },
    { player_id: 'workhorse', nickname: 'Workhorse', photo_url: '', game_id: 'g2', game_number: 2, role: 'mafia', team: 'black', win_score: 2.5, judge_bonus: 2.8, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 5.3, is_cut: false },
    { player_id: 'workhorse', nickname: 'Workhorse', photo_url: '', game_id: 'g3', game_number: 3, role: 'mafia', team: 'black', win_score: 2.5, judge_bonus: 2.9, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 5.4, is_cut: false },
    { player_id: 'workhorse', nickname: 'Workhorse', photo_url: '', game_id: 'g4', game_number: 4, role: 'mafia', team: 'black', win_score: 0,   judge_bonus: 2.6, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 2.6, is_cut: false },
    // One-game fluke Mafia: 1 game, 1 win
    { player_id: 'fluke', nickname: 'Fluke', photo_url: '', game_id: 'g5', game_number: 5, role: 'mafia', team: 'black', win_score: 2.5, judge_bonus: 3.0, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 5.5, is_cut: false },
    // Danilo MVP
    { player_id: 'danilo', nickname: 'Danilo', photo_url: '', game_id: 'g1', game_number: 1, role: 'civilian', team: 'red', win_score: 2.5, judge_bonus: 2.9, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 39, is_cut: false }
  ];
  const standings = [
    { player_id: 'danilo', nickname: 'Danilo', photo_url: '', games_played: 10, wins: 7, total_score: 39 },
    { player_id: 'workhorse', nickname: 'Workhorse', photo_url: '', games_played: 10, wins: 6, total_score: 34 },
    { player_id: 'fluke', nickname: 'Fluke', photo_url: '', games_played: 10, wins: 4, total_score: 25 }
  ];
  // Workhorse accumulated +1.10 pure judge extra (+0.3 +0.3 +0.4 +0.1) across 4 games vs Danilo +0.40 -> Workhorse wins MVP by pure extra points!
  const awards = computeTournamentAwards({ rows, standings, overrides: {}, scoringSystem: 'msl' });
  assert.equal(awards.mvp.winner.nickname, 'Workhorse');
  assert.equal(awards.mvp.winner.extra_points, 1.1);
  assert.equal(awards.best_mafia.winner.nickname, 'Workhorse');
});
