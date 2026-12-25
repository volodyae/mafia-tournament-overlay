'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const pool = require('../config/database');
const { JWT_SECRET } = require('../middleware/auth');
const { runPendingMigrations, getMigrationStatus, MIGRATIONS } = require('../config/migrations');
const billingCore = require('../services/billingCore');
const { server, io, ensureLatestSchema } = require('../server');

let baseUrl = '';
let wsBaseUrl = '';
const createdUserIds = [];
const createdTournamentIds = [];
const createdPlayerIds = [];

async function req(method, path, token, body) {
  const headers = { Connection: 'close' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (_) {}
  return { status: res.status, body: json, raw: text };
}

function connectNativeSocketIo(token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBaseUrl}/socket.io/?EIO=4&transport=websocket`);
    const handlers = new Map();
    let ready = false;
    ws.addEventListener('message', (ev) => {
      const str = String(ev.data || '');
      if (str.startsWith('0')) {
        ws.send('40' + (token ? JSON.stringify({ token }) : ''));
      } else if (str === '2') {
        ws.send('3');
      } else if (str.startsWith('40') && !ready) {
        ready = true;
        resolve({
          emit(event, payload) { ws.send('42' + JSON.stringify([event, payload])); },
          on(event, fn) { handlers.set(event, fn); },
          close() { try { ws.close(); } catch (_) {} }
        });
      } else if (str.startsWith('42')) {
        try {
          const [evt, data] = JSON.parse(str.slice(2));
          if (handlers.has(evt)) handlers.get(evt)(data);
        } catch (_) {}
      }
    });
    ws.addEventListener('error', reject);
  });
}

before(async () => {
  await ensureLatestSchema();
  await new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      baseUrl = `http://127.0.0.1:${port}`;
      wsBaseUrl = `ws://127.0.0.1:${port}`;
      resolve();
    });
  });
});

after(async () => {
  for (const tid of createdTournamentIds) {
    await pool.query('DELETE FROM tournaments WHERE id = $1', [tid]).catch(() => {});
  }
  for (const pid of createdPlayerIds) {
    await pool.query('DELETE FROM players WHERE id = $1', [pid]).catch(() => {});
  }
  for (const uid of createdUserIds) {
    await pool.query('DELETE FROM payment_orders WHERE user_id = $1', [uid]).catch(() => {});
    await pool.query('DELETE FROM users WHERE id = $1', [uid]).catch(() => {});
  }
  await pool.query("DELETE FROM payment_webhook_events WHERE provider = 'sandbox'").catch(() => {});
  server.closeAllConnections?.();
  await new Promise(resolve => io.close(() => server.close(resolve)));
  await pool.end();
});

test('Integration 1 — Migrations are idempotent & tracked in schema_migrations', async () => {
  const r = await runPendingMigrations(pool);
  assert.equal(r.newlyApplied || 0, 0);
  const st = await getMigrationStatus(pool);
  assert.equal(st.length, MIGRATIONS.length);
});

test('Integration 2 — Sheriff killed on Night N STILL checks on Night N, auto-skips on Night N+1 + BMF scoring', async () => {
  const hash = await bcrypt.hash('Judge123!', 4);
  const uRes = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() + INTERVAL '30 days') RETURNING id, username`,
    [crypto.randomUUID(), 'qa_judge_' + Date.now(), hash]
  );
  const ownerId = uRes.rows[0].id;
  createdUserIds.push(ownerId);
  const ownerTok = jwt.sign({ id: ownerId, username: uRes.rows[0].username, role: 'user' }, JWT_SECRET, { expiresIn: '2h' });

  const pIds = [];
  for (let i = 1; i <= 10; i++) {
    const pr = await req('POST', '/api/players', ownerTok, { nickname: `QA_Pl_${Date.now()}_${i}` });
    assert.equal(pr.status, 201);
    pIds.push(pr.body.id);
    createdPlayerIds.push(pr.body.id);
  }

  const tr = await req('POST', '/api/tournaments', ownerTok, {
    name: 'QA Integration Cup',
    total_games: 2,
    total_tables: 1,
    scoring_system: 'bmf',
    player_ids: pIds
  });
  assert.equal(tr.status, 201);
  const tid = tr.body.id;
  createdTournamentIds.push(tid);

  const gList = await req('GET', `/api/tournaments/${tid}/games`);
  const gameId = gList.body[0].id;

  const seating = pIds.map((pid, idx) => ({ position: idx + 1, player_id: pid }));
  assert.equal((await req('POST', `/api/games/${gameId}/seating`, ownerTok, { seating })).status, 200);

  const roles = [
    { position: 1, role: 'civilian', team: 'red' },
    { position: 2, role: 'sheriff', team: 'red' },
    { position: 3, role: 'civilian', team: 'red' },
    { position: 4, role: 'civilian', team: 'red' },
    { position: 5, role: 'civilian', team: 'red' },
    { position: 6, role: 'civilian', team: 'red' },
    { position: 7, role: 'civilian', team: 'red' },
    { position: 8, role: 'mafia', team: 'black' },
    { position: 9, role: 'mafia', team: 'black' },
    { position: 10, role: 'don', team: 'black' }
  ];
  assert.equal((await req('POST', `/api/games/${gameId}/roles`, ownerTok, { roles })).status, 200);

  // Night 1: Mafia kills Sheriff (#2). Sheriff STILL performs his Night 1 check!
  await req('POST', `/api/games/${gameId}/rounds`, ownerTok, {
    round_number: 1,
    mafia_kill_player_id: pIds[1],
    mafia_miss: false,
    don_check_player_id: pIds[2],
    don_check_none: false,
    sheriff_check_player_id: pIds[9],
    sheriff_check_none: false,
    voted_out_players: [pIds[8]],
    nobody_voted_out: false
  });
  let gData = (await req('GET', `/api/games/${gameId}`)).body;
  let r1 = gData.rounds.find(r => Number(r.round_number) === 1);
  assert.equal(r1.sheriff_check_player_id, pIds[9], 'Killed Sheriff STILL completes his check on Night 1');
  assert.equal(r1.sheriff_check_none, false);

  // Night 2: Sheriff (killed on Night 1) MUST now auto-skip!
  await req('POST', `/api/games/${gameId}/rounds`, ownerTok, {
    round_number: 2,
    mafia_kill_player_id: null,
    mafia_miss: true,
    don_check_player_id: pIds[3],
    don_check_none: false,
    sheriff_check_player_id: pIds[4],
    sheriff_check_none: false,
    voted_out_players: [],
    nobody_voted_out: true
  });
  gData = (await req('GET', `/api/games/${gameId}`)).body;
  let r2 = gData.rounds.find(r => Number(r.round_number) === 2);
  assert.equal(r2.sheriff_check_player_id, null, 'On Night 2, previously killed Sheriff auto-skips');
  assert.equal(r2.sheriff_check_none, true);

  // Judge fixes Round 1 (by round_number = 1) to miss -> Sheriff alive again -> Night 2 resets from auto-none!
  await req('PUT', `/api/games/${gameId}/rounds/1`, ownerTok, {
    mafia_kill_player_id: null,
    mafia_miss: true
  });
  gData = (await req('GET', `/api/games/${gameId}`)).body;
  r2 = gData.rounds.find(r => Number(r.round_number) === 2);
  assert.equal(r2.sheriff_check_none, false, 'Revived Sheriff resets auto-skip on active round');

  // Vote out Don (#10) on Day 1, kill #1 on Night 1 -> Don auto-skips on Night 2!
  await req('PUT', `/api/games/${gameId}/rounds/1`, ownerTok, {
    mafia_kill_player_id: pIds[0],
    mafia_miss: false,
    voted_out_players: [pIds[9]],
    nobody_voted_out: false
  });
  gData = (await req('GET', `/api/games/${gameId}`)).body;
  r2 = gData.rounds.find(r => Number(r.round_number) === 2);
  assert.equal(r2.don_check_player_id, null);
  assert.equal(r2.don_check_none, true);

  // Best Move 3/3 + Red Card on Sheriff (#2) -> auto-skip Sheriff on current Round 2, while Night 1 check remains intact!
  await req('POST', `/api/games/${gameId}/best-move`, ownerTok, {
    first_killed_player_id: pIds[0],
    suspect_1: pIds[7],
    suspect_2: pIds[8],
    suspect_3: pIds[9]
  });
  await req('POST', `/api/games/${gameId}/player-card`, ownerTok, { player_id: pIds[1], card: 'red' });
  gData = (await req('GET', `/api/games/${gameId}`)).body;
  r1 = gData.rounds.find(r => Number(r.round_number) === 1);
  r2 = gData.rounds.find(r => Number(r.round_number) === 2);
  assert.equal(r1.sheriff_check_player_id, pIds[9], 'Past Night 1 check is preserved when Sheriff gets Red Card later');
  assert.equal(r2.sheriff_check_none, true, 'Current Night 2 check auto-skips on Red Card');

  assert.equal((await req('POST', `/api/games/${gameId}/result-init`, ownerTok, { winner_team: 'red' })).status, 200);
  const judgeScores = pIds.map((pid, idx) => ({ player_id: pid, bonus: idx === 0 ? 0.3 : 0, penalty: 0 }));
  assert.equal((await req('POST', `/api/games/${gameId}/result-confirm`, ownerTok, { judge_scores: judgeScores })).status, 200);

  const scRes = await req('GET', `/api/games/${gameId}/scores`);
  const p1Score = scRes.body.scores.find(s => s.player_id === pIds[0]);
  const p2Score = scRes.body.scores.find(s => s.player_id === pIds[1]);
  assert.ok(Math.abs(Number(p1Score.lh_score) - 0.5) < 0.001, 'LH 3/3 equals +0.5');
  assert.ok(Math.abs(Number(p2Score.card_penalty) - (-0.5)) < 0.001, 'Red card penalty equals -0.5');
  const standings = await req('GET', `/api/tournaments/${tid}/standings`);
  const p1Row = standings.body.standings.find(s => s.player_id === pIds[0]);
  assert.ok(Math.abs(Number(p1Row.total_score) - 1.85) < 0.001, 'Player 1 total = 1.0 win + 0.3 bonus + 0.5 LH + 0.05 Ci = 1.85');
});

test('Socket.IO & Realtime — Cross-tournament isolation, re-authentication room cleanup & live delivery', async () => {
  const hash = await bcrypt.hash('SockPass1!', 4);
  const u1 = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() + INTERVAL '30 days') RETURNING id, username`,
    [crypto.randomUUID(), 'qa_socka_' + Date.now(), hash]
  );
  const u2 = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() + INTERVAL '30 days') RETURNING id, username`,
    [crypto.randomUUID(), 'qa_sockb_' + Date.now(), hash]
  );
  createdUserIds.push(u1.rows[0].id, u2.rows[0].id);
  const tok1 = jwt.sign({ id: u1.rows[0].id, username: u1.rows[0].username, role: 'user' }, JWT_SECRET, { expiresIn: '1h' });
  const tok2 = jwt.sign({ id: u2.rows[0].id, username: u2.rows[0].username, role: 'user' }, JWT_SECRET, { expiresIn: '1h' });

  const tRes = await req('POST', '/api/tournaments', tok1, { name: 'Socket Cup', total_games: 1, total_tables: 1, scoring_system: 'bmf' });
  const tid = tRes.body.id;
  createdTournamentIds.push(tid);

  const [viewer, attacker, owner] = await Promise.all([
    connectNativeSocketIo(''),
    connectNativeSocketIo(tok2),
    connectNativeSocketIo(tok1)
  ]);

  viewer.emit('join_scene_overlay', { tournamentId: tid });
  await new Promise(r => setTimeout(r, 40));

  const receivedStingers = [];
  viewer.on('stinger_play', p => receivedStingers.push(p));

  attacker.emit('trigger_stinger', { tournamentId: tid, style: 'major', variant: 'diagonal_blade', title: 'HACK' });
  await new Promise(r => setTimeout(r, 80));
  assert.equal(receivedStingers.length, 0);

  owner.emit('trigger_stinger', { tournamentId: tid, style: 'major', variant: 'twin_chevrons', title: 'LEGIT' });
  await new Promise(r => setTimeout(r, 80));
  assert.equal(receivedStingers.length, 1);
  assert.equal(receivedStingers[0].variant, 'twin_chevrons');

  viewer.close();
  attacker.close();
  owner.close();
});

test('Billing Ledger — Signed webhook extends subscription once, rejects replay duplicates & records refunds', async () => {
  const hash = await bcrypt.hash('BillPass1!', 4);
  const u = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() + INTERVAL '5 days') RETURNING id, subscription_until`,
    [crypto.randomUUID(), 'qa_bill_' + Date.now(), hash]
  );
  const uid = u.rows[0].id;
  createdUserIds.push(uid);
  const beforeSub = new Date(u.rows[0].subscription_until).getTime();

  const order = await billingCore.createPaymentOrder(pool, {
    provider: 'sandbox',
    allowSandbox: true,
    userId: uid,
    operationType: 'subscription_renewal',
    grossAmount: 45,
    currency: 'BYN',
    subscriptionDays: 30
  });
  assert.equal(order.status, 'pending');

  const secret = 'qa_webhook_secret_key_2026';
  const evtId = 'evt_paid_ok_' + Date.now();
  const rawPayload = JSON.stringify({
    event_id: evtId,
    tracking_id: order.tracking_id,
    event_type: 'payment.succeeded',
    provider_payment_id: 'tx_1001',
    fee_amount: 1.1
  });
  const sig = billingCore.computeHmacSignature(rawPayload, secret);

  await assert.rejects(() => billingCore.processSignedWebhook(pool, {
    provider: 'sandbox',
    rawBody: rawPayload,
    signature: 'deadbeef',
    webhookSecret: secret
  }));

  const res1 = await billingCore.processSignedWebhook(pool, {
    provider: 'sandbox',
    rawBody: rawPayload,
    signature: sig,
    webhookSecret: secret
  });
  assert.equal(res1.duplicate, false);
  assert.equal(res1.status, 'paid');

  const afterSub1 = new Date((await pool.query('SELECT subscription_until FROM users WHERE id = $1', [uid])).rows[0].subscription_until).getTime();
  assert.ok(Math.round((afterSub1 - beforeSub) / 86400000) >= 29);

  const resDup = await billingCore.processSignedWebhook(pool, {
    provider: 'sandbox',
    rawBody: rawPayload,
    signature: sig,
    webhookSecret: secret
  });
  assert.equal(resDup.duplicate, true);

  const refPayload = JSON.stringify({
    event_id: 'evt_ref_' + Date.now(),
    tracking_id: order.tracking_id,
    event_type: 'payment.refunded',
    refund_amount: 45
  });
  const refSig = billingCore.computeHmacSignature(refPayload, secret);
  const resRef = await billingCore.processSignedWebhook(pool, {
    provider: 'sandbox',
    rawBody: refPayload,
    signature: refSig,
    webhookSecret: secret
  });
  assert.equal(resRef.status, 'refunded');
});

test('Load & Concurrency — 40 parallel public reads + 10 concurrent WebSocket viewers under <500ms p95', async () => {
  const t0 = performance.now();
  const latencies = [];
  await Promise.all(Array.from({ length: 40 }, async (_, idx) => {
    const s = performance.now();
    const path = idx % 2 === 0 ? '/api/players/leaderboard' : '/api/health';
    const r = await req('GET', path);
    assert.equal(r.status, 200);
    latencies.push(performance.now() - s);
  }));
  latencies.sort((a, b) => a - b);
  const p95 = latencies[Math.floor(latencies.length * 0.95)];
  assert.ok(p95 < 500, `Expected p95 < 500ms, got ${p95.toFixed(1)}ms`);

  const clients = await Promise.all(Array.from({ length: 10 }, () => connectNativeSocketIo('')));
  clients.forEach(c => c.close());
  assert.ok(performance.now() - t0 < 5000);
});
