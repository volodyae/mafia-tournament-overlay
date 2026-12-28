'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const gamesRoute = require('../routes/games');
const uploadRoute = require('../routes/upload');
const { stripOverlaySecrets, sanitizePublicTournamentRow, sanitizeAdminTournamentRow } = require('../middleware/auth');
const { smartMatchScore } = require('../utils/nickMatcher');
const { detectSource } = require('../utils/externalImporters');
const { generateMultiTableStageSeating } = require('../utils/seatingGenerator');
const { computeHmacSignature, verifyWebhookSignature } = require('../services/billingCore');

test('Unit 1 — MSL Ci compensation formula across tournament distances (<=12, 13..24, >=25)', () => {
  const { calcMslCi } = gamesRoute._internal;
  assert.equal(calcMslCi(10, 0), 0);
  assert.equal(calcMslCi(10, 1), 0.5);
  assert.equal(calcMslCi(10, 2), 1.0);
  assert.equal(calcMslCi(10, 4), 2.0);
  assert.equal(calcMslCi(15, 1), 0);
  assert.equal(calcMslCi(15, 2), 0.5);
  assert.equal(calcMslCi(25, 2), 0);
  assert.equal(calcMslCi(25, 3), 0.5);
});

test('Unit 2 — Final stage multiplier activation around cutoff_after_game', () => {
  const { getEffectiveGameMultiplier } = gamesRoute._internal;
  assert.equal(getEffectiveGameMultiplier(1, 10, 1.5), 1);
  assert.equal(getEffectiveGameMultiplier(10, 10, 1.5), 1);
  assert.equal(getEffectiveGameMultiplier(11, 10, 1.5), 1.5);
  assert.equal(getEffectiveGameMultiplier(11, 0, 2.0), 1);
});

test('Unit 3 — Public and Admin DTO sanitizers never leak da_token or owner_id to public', () => {
  const raw = {
    id: 'trn-1',
    owner_id: 'secret-owner-uuid',
    name: 'MafLegend Cup',
    overlay_settings: { overlay_template: 'apex', da_token: 'abcdef1234567890secret', da_enabled: true }
  };
  const pub = sanitizePublicTournamentRow(raw);
  assert.equal(pub.owner_id, undefined);
  assert.equal(pub.overlay_settings.da_token, undefined);
  assert.equal(pub.overlay_settings.overlay_template, 'apex');

  const adm = sanitizeAdminTournamentRow(raw);
  assert.equal(adm.overlay_settings.da_token, undefined);
  assert.equal(adm.overlay_settings.has_da_token, true);

  const stripped = stripOverlaySecrets(raw.overlay_settings, false);
  assert.equal(stripped.da_token, undefined);
});

test('Unit 4 — File upload Magic Bytes detection & SVG XSS sanitizer', () => {
  const { detectImageSignature, sanitizeSvgBuffer } = uploadRoute._internal;
  assert.equal(detectImageSignature(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0]))?.ext, '.png');
  assert.equal(detectImageSignature(Buffer.from([0xFF, 0xD8, 0xFF, 0xE0, 0, 0, 0, 0, 0, 0, 0, 0]))?.ext, '.jpg');
  assert.equal(detectImageSignature(Buffer.from('<html><script>alert(1)</script></html>', 'utf8')), null);

  assert.throws(() => sanitizeSvgBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')));
  assert.throws(() => sanitizeSvgBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"></svg>')));
  assert.throws(() => sanitizeSvgBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><image href="javascript:alert(1)"/></svg>')));

  const cleanSvg = sanitizeSvgBuffer(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#C41E3A"/></svg>'));
  assert.ok((typeof cleanSvg === 'string' || Buffer.isBuffer(cleanSvg)) && cleanSvg.length > 40);
});

test('Unit 5 — Bidirectional keyboard layout & phonetic nickname matcher (ещчшс <-> Toxic, Бендер <-> Bender)', () => {
  assert.ok(smartMatchScore('ещчшс', 'Toxic') > 0);
  assert.ok(smartMatchScore('Бендер', 'Bender') > 0);
  assert.equal(smartMatchScore('zzzzzz', 'Maverick'), 0);
});

test('Unit 6 — External importer strict URL hostname validation blocks spoofed hosts', () => {
  assert.equal(detectSource('https://shiffer.info/#/Turnir/123')?.type, 'shiffer');
  assert.equal(detectSource('https://mafiauniverse.org/Tournament/123')?.type, 'mafiauniverse');
  assert.notEqual(detectSource('https://evil.example.com/?x=https://shiffer.info/#/Turnir/123')?.type, 'shiffer');
});

test('Unit 7 — 3D Multi-table seating generator separates teammates and prevents duplicate seats', () => {
  const players = Array.from({ length: 20 }, (_, i) => `p_${i + 1}`);
  const teamByPlayerId = {};
  for (let i = 0; i < 10; i++) {
    teamByPlayerId[`p_${i * 2 + 1}`] = `Team_${i + 1}`;
    teamByPlayerId[`p_${i * 2 + 2}`] = `Team_${i + 1}`;
  }
  const plan = generateMultiTableStageSeating({
    activePlayerIds: players,
    totalTables: 2,
    targetRoundTables: { 1: [1, 2], 2: [1, 2], 3: [1, 2] },
    lockedGames: [],
    teamByPlayerId,
    separateTeammates: true
  });
  assert.equal(plan.length, 6);
  for (let g = 1; g <= 3; g++) {
    const roundTables = plan.filter(x => x.game_number === g);
    assert.equal(roundTables.length, 2);
    const seenInRound = new Set();
    for (const tbl of roundTables) {
      assert.equal(tbl.seating.length, 10);
      const teamsOnTable = new Set();
      for (const s of tbl.seating) {
        assert.ok(!seenInRound.has(s.player_id));
        seenInRound.add(s.player_id);
        const tm = teamByPlayerId[s.player_id];
        assert.ok(!teamsOnTable.has(tm));
        teamsOnTable.add(tm);
      }
    }
  }
});

test('Unit 8 — Billing webhook HMAC-SHA256 timing-safe verification', () => {
  const secret = crypto.randomBytes(24).toString('hex');
  const payload = JSON.stringify({ event_id: 'evt_1', tracking_id: 'ml_sub_1', event_type: 'payment.succeeded' });
  const sig = computeHmacSignature(payload, secret);
  assert.equal(verifyWebhookSignature(payload, sig, secret), true);
  assert.equal(verifyWebhookSignature(payload + ' ', sig, secret), false);
  assert.equal(verifyWebhookSignature(payload, '00'.repeat(32), secret), false);
});

test('Unit 9 — Fair Tournament Awards engine protects against 1-game fluke & honors manual override', () => {
  const { computeTournamentAwards } = require('../utils/awardsEngine');
  // 10-game distance: Player B wins 3/3 Sheriff games solidly (1.35 avg), Player A wins 1/1 Sheriff game (1.45).
  // Bayesian shrinkage MUST reward 3/3 consistent Sheriff (Player B) over 1-game sample (Player A)!
  const rows = [
    { player_id: 'pA', nickname: 'FlukeOne', role: 'sheriff', team: 'red', win_score: 1, judge_bonus: 0.45, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 1.45 },
    ...Array.from({ length: 9 }, () => ({ player_id: 'pA', nickname: 'FlukeOne', role: 'civilian', team: 'red', win_score: 0, judge_bonus: 0, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 0 })),
    { player_id: 'pB', nickname: 'TrueSheriff', role: 'sheriff', team: 'red', win_score: 1, judge_bonus: 0.35, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 1.35 },
    { player_id: 'pB', nickname: 'TrueSheriff', role: 'sheriff', team: 'red', win_score: 1, judge_bonus: 0.35, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 1.35 },
    { player_id: 'pB', nickname: 'TrueSheriff', role: 'sheriff', team: 'red', win_score: 1, judge_bonus: 0.35, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 1.35 },
    ...Array.from({ length: 7 }, () => ({ player_id: 'pB', nickname: 'TrueSheriff', role: 'mafia', team: 'black', win_score: 1, judge_bonus: 0.2, penalty_score: 0, card_penalty: 0, lh_score: 0, ci_score: 0, total_score: 1.2 }))
  ];
  const standings = [
    { player_id: 'pB', nickname: 'TrueSheriff', games_played: 10, wins: 10, total_score: 12.45 },
    { player_id: 'pA', nickname: 'FlukeOne', games_played: 10, wins: 1, total_score: 1.45 }
  ];
  const aw = computeTournamentAwards({ rows, standings });
  assert.equal(aw.best_sheriff.winner.player_id, 'pB');
  assert.equal(aw.mvp.winner.player_id, 'pB');

  const overridden = computeTournamentAwards({ rows, standings, overrides: { best_sheriff: 'pA' } });
  assert.equal(overridden.best_sheriff.winner.player_id, 'pA');
  assert.equal(overridden.best_sheriff.is_manual_override, true);
});
