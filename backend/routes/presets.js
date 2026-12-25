const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { requireAuth, requireActiveSubscription, hasTournamentAccess } = require('../middleware/auth');
const { updateTournamentYoutubeWatch } = require('../utils/liveChatPoller');

function sanitizeOverlaySettings(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const hexRe = /^#[0-9A-Fa-f]{6}$/;
  const pick = (val, list, def) => (list.includes(val) ? val : def);
  const out = {};

  if (typeof raw.red_color === 'string' && hexRe.test(raw.red_color.trim())) {
    out.red_color = raw.red_color.trim();
  }
  if (typeof raw.sheriff_color === 'string' && hexRe.test(raw.sheriff_color.trim())) {
    out.sheriff_color = raw.sheriff_color.trim();
  }
  out.don_variant = pick(raw.don_variant, ['same', 'platinum', 'onyx'], 'same');
  out.role_display = pick(raw.role_display, ['letters', 'icons'], 'letters');
  out.font_family = pick(raw.font_family, ['oswald', 'bebas', 'fira', 'alumni', 'tektur'], 'oswald');
  out.icon_pack = pick(raw.icon_pack, ['classic', 'sharp', 'solid'], 'classic');
  out.card_style = pick(raw.card_style, ['classic', 'angled', 'pill'], 'classic');
  out.portrait_frame = Boolean(raw.portrait_frame);
  out.portrait_bg_opacity = Math.max(0, Math.min(85, Math.round(Number(raw.portrait_bg_opacity) || 0)));
  out.rounds_grid_style = pick(raw.rounds_grid_style, ['clean', 'lines', 'cells'], 'clean');
  out.header_style = pick(raw.header_style, ['clean', 'accent_bar', 'capsule'], 'clean');
  out.results_backdrop = pick(raw.results_backdrop, ['glass_arena', 'blackout'], 'glass_arena');
  out.results_watermark = raw.results_watermark !== false;
  out.hide_vignette = Boolean(raw.hide_vignette);
  out.holiday_mode = Boolean(raw.holiday_mode);
  out.broadcast_lang = pick(raw.broadcast_lang, ['ru', 'en'], 'ru');
  out.overlay_template = pick(raw.overlay_template, ['classic', 'apex', 'monolith', 'console'], 'classic');
  out.decor_pack = pick(raw.decor_pack, ['none', 'holiday', 'gold_finale', 'noir_amber'], out.holiday_mode ? 'holiday' : 'none');
  if (out.decor_pack === 'holiday') out.holiday_mode = true;
  out.da_enabled = raw.da_enabled !== false;
  out.da_duration_sec = Math.max(4, Math.min(20, Math.round(Number(raw.da_duration_sec) || 8)));
  if (typeof raw.logo_url === 'string') {
    out.logo_url = raw.logo_url.trim().slice(0, 500);
  }
  return out;
}

function sanitizeSceneLayouts(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  try {
    return JSON.parse(JSON.stringify(raw));
  } catch (_) {
    return {};
  }
}

router.get('/', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, owner_id, name, scoring_system, overlay_theme, overlay_settings, scene_layouts, is_default, created_at, updated_at
       FROM account_presets
       WHERE owner_id = $1
       ORDER BY is_default DESC, updated_at DESC`,
      [req.user.id]
    );
    res.json(rows);
  } catch (err) {
    console.error('GET /api/presets error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.post('/', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const rawName = String(req.body?.name || '').trim().slice(0, 120);
    if (!rawName) return res.status(400).json({ error: 'Укажите название пресета' });

    let scoringSystem = req.body?.scoring_system === 'msl' ? 'msl' : 'bmf';
    let overlayTheme = 'obsidian';
    let overlaySettings = sanitizeOverlaySettings(req.body?.overlay_settings);
    let sceneLayouts = sanitizeSceneLayouts(req.body?.scene_layouts);
    const isDefault = Boolean(req.body?.is_default);
    const sourceTid = req.body?.source_tournament_id ? String(req.body.source_tournament_id).trim() : '';

    if (sourceTid) {
      const allowed = await hasTournamentAccess(req.user, sourceTid);
      if (!allowed) return res.status(403).json({ error: 'Нет доступа к исходному турниру' });
      const tRes = await client.query(
        'SELECT scoring_system, overlay_theme, overlay_settings, scene_layouts FROM tournaments WHERE id = $1',
        [sourceTid]
      );
      if (!tRes.rows.length) return res.status(404).json({ error: 'Исходный турнир не найден' });
      const src = tRes.rows[0];
      scoringSystem = src.scoring_system === 'msl' ? 'msl' : 'bmf';
      overlayTheme = src.overlay_theme || 'obsidian';
      overlaySettings = sanitizeOverlaySettings(src.overlay_settings || {});
      sceneLayouts = sanitizeSceneLayouts(src.scene_layouts || {});

      if (req.body?.chat_override && typeof req.body.chat_override === 'object') {
        sceneLayouts.chat = { ...(sceneLayouts.chat || {}), ...req.body.chat_override };
      }
    }

    await client.query('BEGIN');
    if (isDefault) {
      await client.query('UPDATE account_presets SET is_default = FALSE WHERE owner_id = $1', [req.user.id]);
    }
    const presetId = uuidv4();
    const ins = await client.query(
      `INSERT INTO account_presets (id, owner_id, name, scoring_system, overlay_theme, overlay_settings, scene_layouts, is_default)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
       RETURNING *`,
      [
        presetId,
        req.user.id,
        rawName,
        scoringSystem,
        overlayTheme,
        JSON.stringify(overlaySettings),
        JSON.stringify(sceneLayouts),
        isDefault
      ]
    );
    await client.query('COMMIT');
    res.status(201).json(ins.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /api/presets error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

router.put('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const check = await client.query('SELECT * FROM account_presets WHERE id = $1 AND owner_id = $2', [req.params.id, req.user.id]);
    if (!check.rows.length) return res.status(404).json({ error: 'Пресет не найден' });
    const cur = check.rows[0];

    let nextName = req.body?.name !== undefined ? String(req.body.name).trim().slice(0, 120) : cur.name;
    if (!nextName) nextName = cur.name;
    let nextScoring = req.body?.scoring_system ? (req.body.scoring_system === 'msl' ? 'msl' : 'bmf') : cur.scoring_system;
    let nextSettings = req.body?.overlay_settings !== undefined ? sanitizeOverlaySettings(req.body.overlay_settings) : cur.overlay_settings;
    let nextLayouts = req.body?.scene_layouts !== undefined ? sanitizeSceneLayouts(req.body.scene_layouts) : cur.scene_layouts;
    let nextDefault = req.body?.is_default !== undefined ? Boolean(req.body.is_default) : cur.is_default;

    const sourceTid = req.body?.source_tournament_id ? String(req.body.source_tournament_id).trim() : '';
    if (sourceTid) {
      const allowed = await hasTournamentAccess(req.user, sourceTid);
      if (!allowed) return res.status(403).json({ error: 'Нет доступа к исходному турниру' });
      const tRes = await client.query(
        'SELECT scoring_system, overlay_settings, scene_layouts FROM tournaments WHERE id = $1',
        [sourceTid]
      );
      if (!tRes.rows.length) return res.status(404).json({ error: 'Исходный турнир не найден' });
      nextScoring = tRes.rows[0].scoring_system === 'msl' ? 'msl' : 'bmf';
      nextSettings = sanitizeOverlaySettings(tRes.rows[0].overlay_settings || {});
      nextLayouts = sanitizeSceneLayouts(tRes.rows[0].scene_layouts || {});
    }

    if (req.body?.chat_override && typeof req.body.chat_override === 'object') {
      nextLayouts = { ...(nextLayouts || {}), chat: { ...((nextLayouts && nextLayouts.chat) || {}), ...req.body.chat_override } };
    }

    await client.query('BEGIN');
    if (nextDefault) {
      await client.query('UPDATE account_presets SET is_default = FALSE WHERE owner_id = $1 AND id <> $2', [req.user.id, req.params.id]);
    }
    const upd = await client.query(
      `UPDATE account_presets
       SET name = $1, scoring_system = $2, overlay_settings = $3::jsonb, scene_layouts = $4::jsonb, is_default = $5, updated_at = CURRENT_TIMESTAMP
       WHERE id = $6 AND owner_id = $7
       RETURNING *`,
      [nextName, nextScoring, JSON.stringify(nextSettings || {}), JSON.stringify(nextLayouts || {}), nextDefault, req.params.id, req.user.id]
    );
    await client.query('COMMIT');
    res.json(upd.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('PUT /api/presets/:id error:', err);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

router.post('/:id/apply/:tournamentId', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const { id, tournamentId } = req.params;
    const scope = ['all', 'overlay', 'scenes'].includes(req.body?.scope) ? req.body.scope : 'all';

    const allowed = await hasTournamentAccess(req.user, tournamentId);
    if (!allowed) return res.status(403).json({ error: 'Нет прав на изменение этого турнира' });

    const pRes = await pool.query('SELECT * FROM account_presets WHERE id = $1 AND owner_id = $2', [id, req.user.id]);
    if (!pRes.rows.length) return res.status(404).json({ error: 'Пресет не найден' });
    const preset = pRes.rows[0];

    const { stripOverlaySecrets, sanitizeAdminTournamentRow } = require('../middleware/auth');
    const curTrnRes = await pool.query('SELECT overlay_settings FROM tournaments WHERE id = $1', [tournamentId]);
    if (!curTrnRes.rows.length) return res.status(404).json({ error: 'Турнир не найден' });
    const existingDaToken = (curTrnRes.rows[0].overlay_settings && typeof curTrnRes.rows[0].overlay_settings.da_token === 'string')
      ? curTrnRes.rows[0].overlay_settings.da_token.trim()
      : '';
    const nextPresetOverlay = sanitizeOverlaySettings(preset.overlay_settings || {});
    if (existingDaToken) nextPresetOverlay.da_token = existingDaToken;

    let upd;
    if (scope === 'overlay') {
      upd = await pool.query(
        `UPDATE tournaments SET overlay_theme = $1, overlay_settings = $2::jsonb WHERE id = $3 RETURNING *`,
        [preset.overlay_theme || 'obsidian', JSON.stringify(nextPresetOverlay), tournamentId]
      );
    } else if (scope === 'scenes') {
      upd = await pool.query(
        `UPDATE tournaments SET scene_layouts = $1::jsonb WHERE id = $2 RETURNING *`,
        [JSON.stringify(preset.scene_layouts || {}), tournamentId]
      );
    } else {
      upd = await pool.query(
        `UPDATE tournaments SET overlay_theme = $1, overlay_settings = $2::jsonb, scene_layouts = $3::jsonb WHERE id = $4 RETURNING *`,
        [preset.overlay_theme || 'obsidian', JSON.stringify(nextPresetOverlay), JSON.stringify(preset.scene_layouts || {}), tournamentId]
      );
    }
    if (!upd.rows.length) return res.status(404).json({ error: 'Турнир не найден' });
    const updatedTournament = upd.rows[0];

    const io = req.app.get('io');
    if (io) {
      if (scope === 'all' || scope === 'overlay') {
        io.emit('overlay_theme_updated', {
          tournamentId,
          tournament_name: updatedTournament.name,
          tournament_total_games: updatedTournament.total_games,
          overlay_theme: updatedTournament.overlay_theme,
          overlay_settings: stripOverlaySecrets(updatedTournament.overlay_settings, { includeHasFlag: false })
        });
      }
      if (scope === 'all' || scope === 'scenes') {
        io.emit('scene_layouts_updated', {
          tournamentId,
          tournament_name: updatedTournament.name,
          scene_layouts: updatedTournament.scene_layouts
        });
        const ytUrl = updatedTournament.scene_layouts?.chat?.mode === 'builtin'
          ? (updatedTournament.scene_layouts?.chat?.youtube_url || '')
          : '';
        updateTournamentYoutubeWatch(io, tournamentId, ytUrl);
      }
    }

    res.json({ applied: true, scope, preset_name: preset.name, tournament: sanitizeAdminTournamentRow(updatedTournament) });
  } catch (err) {
    console.error('POST /api/presets/:id/apply error:', err);
    res.status(500).json({ error: err.message });
  }
});

router.delete('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const del = await pool.query('DELETE FROM account_presets WHERE id = $1 AND owner_id = $2 RETURNING id', [req.params.id, req.user.id]);
    if (!del.rows.length) return res.status(404).json({ error: 'Пресет не найден' });
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    console.error('DELETE /api/presets/:id error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
