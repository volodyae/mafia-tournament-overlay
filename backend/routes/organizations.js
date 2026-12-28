'use strict';
const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { requireAuth, requireActiveSubscription, requireSuperadmin } = require('../middleware/auth');

// Публичный справочник федераций
router.get('/federations', async (_req, res) => {
  try {
    const r = await pool.query('SELECT * FROM federations ORDER BY code ASC');
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Публичный справочник клубов (с фильтрами по стране и городу)
router.get('/clubs', async (req, res) => {
  try {
    const params = [];
    const conds = [];
    if (req.query.country_code) { params.push(String(req.query.country_code).trim().toUpperCase()); conds.push(`c.country_code = $${params.length}`); }
    if (req.query.city) { params.push(String(req.query.city).trim().toLowerCase()); conds.push(`LOWER(c.city) = $${params.length}`); }
    const whereSql = conds.length ? ('WHERE ' + conds.join(' AND ')) : '';
    const r = await pool.query(
      `SELECT c.*, COALESCE(ARRAY_AGG(f.short_name) FILTER (WHERE f.id IS NOT NULL), '{}') AS federations
       FROM clubs c
       LEFT JOIN club_federations cf ON cf.club_id = c.id
       LEFT JOIN federations f ON f.id = cf.federation_id
       ${whereSql}
       GROUP BY c.id
       ORDER BY c.name ASC`,
      params
    );
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Мои рабочие пространства (организации)
router.get('/', requireAuth, async (req, res) => {
  try {
    let r;
    if (req.user.role === 'superadmin') {
      r = await pool.query(
        `SELECT o.*, 'owner' AS my_role, u.username AS owner_username,
                (SELECT COUNT(*)::int FROM organization_members om WHERE om.organization_id = o.id) AS members_count,
                (SELECT COUNT(*)::int FROM tournaments t WHERE t.organization_id = o.id) AS tournaments_count
         FROM organizations o
         LEFT JOIN users u ON u.id = o.owner_user_id
         ORDER BY o.is_personal ASC, o.created_at DESC`
      );
    } else {
      r = await pool.query(
        `SELECT o.*, om.role AS my_role,
                (SELECT COUNT(*)::int FROM organization_members om2 WHERE om2.organization_id = o.id) AS members_count,
                (SELECT COUNT(*)::int FROM tournaments t WHERE t.organization_id = o.id) AS tournaments_count
         FROM organizations o
         INNER JOIN organization_members om ON om.organization_id = o.id AND om.user_id = $1
         ORDER BY (om.role = 'owner') DESC, o.is_personal ASC, o.created_at DESC`,
        [req.user.id]
      );
    }
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Создать новую организацию / клубное рабочее пространство
router.post('/', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const name = String(req.body?.name || '').trim().slice(0, 150);
    if (!name) return res.status(400).json({ error: 'Укажите название организации или клуба' });
    const country = req.body?.country_code ? String(req.body.country_code).trim().toUpperCase().slice(0, 8) : null;
    const city = req.body?.city ? String(req.body.city).trim().slice(0, 110) : null;
    await client.query('BEGIN');
    const id = uuidv4();
    const ins = await client.query(
      `INSERT INTO organizations (id, name, is_personal, owner_user_id, country_code, city, plan_tier, subscription_until)
       VALUES ($1, $2, FALSE, $3, $4, $5, 'solo', $6) RETURNING *`,
      [id, name, req.user.id, country, city, req.user.subscription_until || null]
    );
    await client.query(
      `INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, 'owner')`,
      [id, req.user.id]
    );
    let club = null;
    if (req.body?.create_club) {
      const cIns = await client.query(
        `INSERT INTO clubs (id, organization_id, name, country_code, city) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [uuidv4(), id, name, country, city]
      );
      club = cIns.rows[0];
    }
    await client.query('COMMIT');
    res.status(201).json({ organization: ins.rows[0], club });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// Обновить тариф организации (superadmin)
router.put('/:id/plan', requireAuth, requireSuperadmin, async (req, res) => {
  try {
    const tier = ['free', 'solo', 'club', 'federation'].includes(req.body?.plan_tier) ? req.body.plan_tier : 'solo';
    const days = parseInt(req.body?.subscription_days, 10) || 0;
    let subSql = '';
    const params = [tier, req.params.id];
    if (days > 0) {
      params.push(days);
      subSql = `, subscription_until = GREATEST(COALESCE(subscription_until, NOW()), NOW()) + ($3 || ' days')::interval`;
    }
    const r = await pool.query(
      `UPDATE organizations SET plan_tier = $1${subSql}, updated_at = NOW() WHERE id = $2 RETURNING *`,
      params
    );
    if (!r.rows.length) return res.status(404).json({ error: 'Организация не найдена' });
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Управление командой организации (owner / admin / superadmin)
router.get('/:id/members', requireAuth, async (req, res) => {
  try {
    const chk = await pool.query(
      `SELECT role FROM organization_members WHERE organization_id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
    );
    if (req.user.role !== 'superadmin' && !chk.rows.length) return res.status(403).json({ error: 'Нет доступа' });
    const r = await pool.query(
      `SELECT u.id, u.username, om.role, om.created_at
       FROM organization_members om
       INNER JOIN users u ON u.id = om.user_id
       WHERE om.organization_id = $1
       ORDER BY (om.role = 'owner') DESC, u.username ASC`,
      [req.params.id]
    );
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/:id/members', requireAuth, async (req, res) => {
  try {
    const chk = await pool.query(
      `SELECT role FROM organization_members WHERE organization_id = $1 AND user_id = $2`,
      [req.params.id, req.user.id]
    );
    if (req.user.role !== 'superadmin' && !['owner', 'admin'].includes(chk.rows[0]?.role)) {
      return res.status(403).json({ error: 'Только владелец или администратор организации может управлять командой' });
    }
    const role = ['admin', 'judge', 'caster'].includes(req.body?.role) ? req.body.role : 'judge';
    let targetUid = req.body?.user_id || '';
    if (!targetUid && req.body?.username) {
      const uRes = await pool.query('SELECT id FROM users WHERE LOWER(username) = LOWER($1)', [String(req.body.username).trim()]);
      targetUid = uRes.rows[0]?.id || '';
    }
    if (!targetUid) return res.status(404).json({ error: 'Пользователь с таким логином не найден' });
    await pool.query(
      `INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, $3)
       ON CONFLICT (organization_id, user_id) DO UPDATE SET role = CASE WHEN organization_members.role = 'owner' THEN 'owner' ELSE EXCLUDED.role END`,
      [req.params.id, targetUid, role]
    );
    res.status(201).json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Сезоны внутри серии
router.get('/series/:seriesId/seasons', requireAuth, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT ss.*,
              (SELECT COUNT(*)::int FROM tournaments t WHERE t.season_id = ss.id) AS stages_count
       FROM series_seasons ss
       WHERE ss.series_id = $1
       ORDER BY ss.sort_order DESC, ss.created_at DESC`,
      [req.params.seriesId]
    );
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/series/:seriesId/seasons', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const sRes = await pool.query('SELECT * FROM tournament_series WHERE id = $1', [req.params.seriesId]);
    if (!sRes.rows.length) return res.status(404).json({ error: 'Серия не найдена' });
    if (req.user.role !== 'superadmin' && sRes.rows[0].owner_id !== req.user.id) {
      return res.status(403).json({ error: 'Нет прав на эту серию' });
    }
    const name = String(req.body?.name || ('Сезон ' + new Date().getFullYear())).trim().slice(0, 140);
    const topN = Math.max(2, Math.min(60, parseInt(req.body?.qualify_top_n, 10) || sRes.rows[0].qualify_top_n || 10));
    const ordRes = await pool.query('SELECT COALESCE(MAX(sort_order), 0)::int + 1 AS next_ord FROM series_seasons WHERE series_id = $1', [req.params.seriesId]);
    const ins = await pool.query(
      `INSERT INTO series_seasons (id, series_id, name, start_date, end_date, status, qualify_top_n, sort_order)
       VALUES ($1, $2, $3, $4, $5, 'active', $6, $7) RETURNING *`,
      [uuidv4(), req.params.seriesId, name, req.body?.start_date || null, req.body?.end_date || null, topN, ordRes.rows[0].next_ord]
    );
    res.status(201).json(ins.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
