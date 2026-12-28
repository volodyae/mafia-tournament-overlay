'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcrypt');
const pool = require('../config/database');
const { JWT_SECRET } = require('../middleware/auth');
const { app, ensureLatestSchema } = require('../server');

let srv = null;
let baseUrl = '';
const createdUserIds = [];
const createdTournamentIds = [];

async function apiReq(method, path, token, body) {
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

before(async () => {
  await ensureLatestSchema();
  await new Promise(resolve => {
    srv = app.listen(0, '127.0.0.1', () => {
      baseUrl = `http://127.0.0.1:${srv.address().port}`;
      resolve();
    });
  });
});

after(async () => {
  for (const tid of createdTournamentIds) {
    await pool.query('DELETE FROM tournaments WHERE id = $1', [tid]).catch(() => {});
  }
  for (const uid of createdUserIds) {
    await pool.query('DELETE FROM users WHERE id = $1', [uid]).catch(() => {});
  }
  if (srv) {
    srv.closeAllConnections?.();
    await new Promise(resolve => srv.close(resolve));
  }
  await pool.end();
});

test('Security 1 — Missing, malformed, expired, deactivated, expired-subscription, role-spoofed & OBS-dock tokens are rejected', async () => {
  const hash = await bcrypt.hash('TestPass123!', 4);
  const uActive = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() + INTERVAL '30 days') RETURNING id`,
    [crypto.randomUUID(), 'qa_sec_active_' + Date.now(), hash]
  );
  const activeId = uActive.rows[0].id;
  createdUserIds.push(activeId);

  const uExpiredSub = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() - INTERVAL '2 days') RETURNING id`,
    [crypto.randomUUID(), 'qa_sec_expsub_' + Date.now(), hash]
  );
  const expSubId = uExpiredSub.rows[0].id;
  createdUserIds.push(expSubId);

  assert.equal((await apiReq('GET', '/api/tournaments')).status, 401);
  assert.equal((await apiReq('GET', '/api/tournaments', 'not-a-jwt')).status, 401);

  const expJwt = jwt.sign({ id: activeId, username: 'x', role: 'user' }, JWT_SECRET, { expiresIn: -10 });
  assert.equal((await apiReq('GET', '/api/tournaments', expJwt)).status, 401);

  const dockJwt = jwt.sign({ id: activeId, username: 'x', role: 'user', scope: 'obs_dock' }, JWT_SECRET, { expiresIn: '30d' });
  const dockStatus = (await apiReq('POST', '/api/tournaments', dockJwt, { name: 'Hack', total_games: 1, total_tables: 1 })).status;
  assert.ok(dockStatus === 401 || dockStatus === 403, `OBS dock token must be rejected on REST write (got ${dockStatus})`);

  const spoofSuperJwt = jwt.sign({ id: activeId, username: 'x', role: 'superadmin' }, JWT_SECRET, { expiresIn: '1h' });
  assert.equal((await apiReq('GET', '/api/auth/users', spoofSuperJwt)).status, 403);

  const expSubJwt = jwt.sign({ id: expSubId, username: 'exp', role: 'user' }, JWT_SECRET, { expiresIn: '1h' });
  assert.equal((await apiReq('GET', '/api/auth/obs-dock-token', expSubJwt)).status, 403);
  assert.equal((await apiReq('POST', '/api/tournaments', expSubJwt, { name: 'Blocked', total_games: 1, total_tables: 1 })).status, 403);
});

test('Security 2 — Multi-tenant isolation, immediate access revocation & zero secret leakage in public endpoints', async () => {
  const hash = await bcrypt.hash('TestPass123!', 4);
  const uA = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() + INTERVAL '30 days') RETURNING id, username`,
    [crypto.randomUUID(), 'qa_cluba_' + Date.now(), hash]
  );
  const uB = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() + INTERVAL '30 days') RETURNING id, username`,
    [crypto.randomUUID(), 'qa_clubb_' + Date.now(), hash]
  );
  createdUserIds.push(uA.rows[0].id, uB.rows[0].id);
  const tokA = jwt.sign({ id: uA.rows[0].id, username: uA.rows[0].username, role: 'user' }, JWT_SECRET, { expiresIn: '1h' });
  const tokB = jwt.sign({ id: uB.rows[0].id, username: uB.rows[0].username, role: 'user' }, JWT_SECRET, { expiresIn: '1h' });

  const createRes = await apiReq('POST', '/api/tournaments', tokA, {
    name: 'QA Cup Secret Test',
    total_games: 2,
    total_tables: 1,
    scoring_system: 'bmf'
  });
  assert.equal(createRes.status, 201);
  const tid = createRes.body.id;
  createdTournamentIds.push(tid);

  await apiReq('PUT', `/api/tournaments/${tid}`, tokA, {
    overlay_settings: { overlay_template: 'apex', da_token: 'SUPER_SECRET_DA_TOKEN_999999', da_enabled: true }
  });

  const pubT = await apiReq('GET', `/api/tournaments/${tid}`);
  assert.equal(pubT.status, 200);
  assert.equal(pubT.body.owner_id, undefined);
  assert.equal(pubT.body.overlay_settings?.da_token, undefined);
  assert.ok(!pubT.raw.includes('SUPER_SECRET_DA_TOKEN_999999'));

  const otherT = await apiReq('GET', `/api/tournaments/${tid}`, tokB);
  assert.ok(!otherT.raw.includes('SUPER_SECRET_DA_TOKEN_999999'));

  const ownT = await apiReq('GET', `/api/tournaments/${tid}`, tokA);
  assert.equal(ownT.body.overlay_settings?.has_da_token, true);
  assert.equal(ownT.body.overlay_settings?.da_token, undefined);
  assert.ok(!ownT.raw.includes('SUPER_SECRET_DA_TOKEN_999999'));

  assert.equal((await apiReq('PUT', `/api/tournaments/${tid}`, tokB, { name: 'Hijacked' })).status, 403);
  assert.equal((await apiReq('DELETE', `/api/tournaments/${tid}`, tokB)).status, 403);

  await pool.query('UPDATE users SET is_active = FALSE WHERE id = $1', [uA.rows[0].id]);
  const revStatus = (await apiReq('GET', '/api/tournaments', tokA)).status;
  assert.ok(revStatus === 401 || revStatus === 403);
});

test('Security 3 — Malicious SVG & spoofed MIME uploads are rejected over HTTP', async () => {
  const hash = await bcrypt.hash('TestPass123!', 4);
  const u = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() + INTERVAL '30 days') RETURNING id, username`,
    [crypto.randomUUID(), 'qa_upload_' + Date.now(), hash]
  );
  createdUserIds.push(u.rows[0].id);
  const tok = jwt.sign({ id: u.rows[0].id, username: u.rows[0].username, role: 'user' }, JWT_SECRET, { expiresIn: '1h' });

  const fd1 = new FormData();
  fd1.append('logo', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }), 'evil.svg');
  const r1 = await fetch(`${baseUrl}/api/upload/tournament-logo`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Connection: 'close' }, body: fd1 });
  assert.equal(r1.status, 400);

  const fd2 = new FormData();
  fd2.append('photo', new Blob(['<!DOCTYPE html><html></html>'], { type: 'image/png' }), 'fake.png');
  const r2 = await fetch(`${baseUrl}/api/upload/player-photo`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, Connection: 'close' }, body: fd2 });
  assert.equal(r2.status, 400);
});

test('Security 4 — Migration 018 Organizations, public default visibility, multi-table RBAC & caster protocol isolation', async () => {
  const hash = await bcrypt.hash('TestPass123!', 4);
  const uOrg = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() + INTERVAL '30 days') RETURNING id, username`,
    [crypto.randomUUID(), 'qa_org2_' + Date.now(), hash]
  );
  const uCaster = await pool.query(
    `INSERT INTO users (id, username, password_hash, role, is_active, subscription_until)
     VALUES ($1, $2, $3, 'user', TRUE, NOW() - INTERVAL '5 days') RETURNING id, username`,
    [crypto.randomUUID(), 'qa_caster_' + Date.now(), hash]
  );
  createdUserIds.push(uOrg.rows[0].id, uCaster.rows[0].id);
  const orgTok = jwt.sign({ id: uOrg.rows[0].id, username: uOrg.rows[0].username, role: 'user' }, JWT_SECRET, { expiresIn: '1h' });
  const casterTok = jwt.sign({ id: uCaster.rows[0].id, username: uCaster.rows[0].username, role: 'user' }, JWT_SECRET, { expiresIn: '1h' });

  // 1-table tournament on solo plan blocks free staff delegation (rule #6)
  const t1 = await apiReq('POST', '/api/tournaments', orgTok, { name: 'Solo 1-Table Cup', total_games: 2, total_tables: 1 });
  assert.equal(t1.status, 201);
  assert.equal(t1.body.visibility, 'public');
  createdTournamentIds.push(t1.body.id);
  const blockedStaff = await apiReq('POST', `/api/tournaments/${t1.body.id}/access`, orgTok, { user_id: uCaster.rows[0].id, access_role: 'caster' });
  assert.equal(blockedStaff.status, 403);

  // 2-table tournament allows free caster/judge delegation even if caster's personal sub is expired
  const t2 = await apiReq('POST', '/api/tournaments', orgTok, { name: 'Multi-Table Cup', total_games: 2, total_tables: 2 });
  assert.equal(t2.status, 201);
  createdTournamentIds.push(t2.body.id);
  const okStaff = await apiReq('POST', `/api/tournaments/${t2.body.id}/access`, orgTok, { user_id: uCaster.rows[0].id, access_role: 'caster' });
  assert.equal(okStaff.status, 201);

  // Caster CAN save scene-layouts, CANNOT delete tournament or mutate game protocol
  assert.equal((await apiReq('PUT', `/api/tournaments/${t2.body.id}/scene-layouts`, casterTok, { scene_layouts: { profile: 'stream_commentators' } })).status, 200);
  assert.equal((await apiReq('DELETE', `/api/tournaments/${t2.body.id}`, casterTok)).status, 403);
  const gList = await apiReq('GET', `/api/tournaments/${t2.body.id}/games`);
  assert.equal((await apiReq('POST', `/api/games/${gList.body[0].id}/result-init`, casterTok, { winner_team: 'red' })).status, 403);
});
