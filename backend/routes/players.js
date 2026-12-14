const express = require('express');
const router = express.Router();
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const Player = require('../models/Player');
const { requireAuth, requireActiveSubscription } = require('../middleware/auth');

// GET /api/players - Получить всех игроков
router.get('/', async (req, res) => {
  try {
    const players = await Player.getAll();
    res.json(players);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/players/search?q=nickname - Поиск
router.get('/search', async (req, res) => {
  try {
    const { q } = req.query;
    const players = await Player.search(q || '');
    res.json(players);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/players/:id/photos - Получить все портреты игрока из медиатеки
router.get('/:id/photos', async (req, res) => {
  try {
    const pRes = await pool.query('SELECT id, nickname, photo_url FROM players WHERE id = $1', [req.params.id]);
    if (!pRes.rows.length) return res.status(404).json({ error: 'Игрок не найден' });
    const player = pRes.rows[0];

    let { rows } = await pool.query(
      'SELECT * FROM player_photos WHERE player_id = $1 ORDER BY is_primary DESC, created_at DESC',
      [req.params.id]
    );

    // Если у игрока было старое photo_url, но таблица ещё пуста — синхронизируем на лету
    if (!rows.length && player.photo_url) {
      const ins = await pool.query(
        'INSERT INTO player_photos (id, player_id, photo_url, label, is_primary) VALUES ($1, $2, $3, $4, TRUE) RETURNING *',
        [uuidv4(), player.id, player.photo_url, 'Основной']
      );
      rows = ins.rows;
    }
    res.json({ player, photos: rows });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/players/:id/photos - Добавить новый портрет в медиатеку игрока
router.post('/:id/photos', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const photoUrl = String(req.body?.photo_url || '').trim();
    if (!photoUrl) return res.status(400).json({ error: 'Укажите photo_url портрета' });
    const label = String(req.body?.label || 'Образ').trim().slice(0, 100) || 'Образ';
    const makePrimary = req.body?.is_primary !== false;

    const pChk = await client.query('SELECT id, photo_url FROM players WHERE id = $1', [req.params.id]);
    if (!pChk.rows.length) return res.status(404).json({ error: 'Игрок не найден' });

    await client.query('BEGIN');
    const cntRes = await client.query('SELECT COUNT(*)::int AS cnt FROM player_photos WHERE player_id = $1', [req.params.id]);
    const shouldBePrimary = makePrimary || cntRes.rows[0].cnt === 0 || !pChk.rows[0].photo_url;

    if (shouldBePrimary) {
      await client.query('UPDATE player_photos SET is_primary = FALSE WHERE player_id = $1', [req.params.id]);
      await client.query('UPDATE players SET photo_url = $1 WHERE id = $2', [photoUrl, req.params.id]);
    }

    const ins = await client.query(
      `INSERT INTO player_photos (id, player_id, photo_url, label, is_primary)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [uuidv4(), req.params.id, photoUrl, label, shouldBePrimary]
    );
    await client.query('COMMIT');
    res.status(201).json(ins.rows[0]);
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// PUT /api/players/:id/photos/:photoId/primary - Сделать выбранный портрет основным
router.put('/:id/photos/:photoId/primary', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const phRes = await client.query('SELECT * FROM player_photos WHERE id = $1 AND player_id = $2', [req.params.photoId, req.params.id]);
    if (!phRes.rows.length) return res.status(404).json({ error: 'Портрет не найден' });
    const targetUrl = phRes.rows[0].photo_url;

    await client.query('BEGIN');
    await client.query('UPDATE player_photos SET is_primary = FALSE WHERE player_id = $1', [req.params.id]);
    await client.query('UPDATE player_photos SET is_primary = TRUE WHERE id = $1', [req.params.photoId]);
    await client.query('UPDATE players SET photo_url = $1 WHERE id = $2', [targetUrl, req.params.id]);
    await client.query('COMMIT');

    res.json({ success: true, photo_url: targetUrl });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// PUT /api/players/:id/photos/:photoId - Переименовать подпись портрета
router.put('/:id/photos/:photoId', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const label = String(req.body?.label || '').trim().slice(0, 100);
    if (!label) return res.status(400).json({ error: 'Укажите название образа' });
    const upd = await pool.query(
      'UPDATE player_photos SET label = $1 WHERE id = $2 AND player_id = $3 RETURNING *',
      [label, req.params.photoId, req.params.id]
    );
    if (!upd.rows.length) return res.status(404).json({ error: 'Портрет не найден' });
    res.json(upd.rows[0]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/players/:id/photos/:photoId - Удалить портрет из медиатеки
router.delete('/:id/photos/:photoId', requireAuth, requireActiveSubscription, async (req, res) => {
  const client = await pool.connect();
  try {
    const phRes = await client.query('SELECT * FROM player_photos WHERE id = $1 AND player_id = $2', [req.params.photoId, req.params.id]);
    if (!phRes.rows.length) return res.status(404).json({ error: 'Портрет не найден' });
    const wasPrimary = phRes.rows[0].is_primary;
    const deletedUrl = phRes.rows[0].photo_url;

    await client.query('BEGIN');
    await client.query('DELETE FROM player_photos WHERE id = $1', [req.params.photoId]);
    // Очищаем турнирные переопределения, если они ссылались на удалённый портрет
    await client.query('UPDATE tournament_players SET custom_photo_url = NULL WHERE player_id = $1 AND custom_photo_url = $2', [req.params.id, deletedUrl]);

    let nextPrimaryUrl = null;
    if (wasPrimary) {
      const rem = await client.query('SELECT * FROM player_photos WHERE player_id = $1 ORDER BY created_at DESC LIMIT 1', [req.params.id]);
      if (rem.rows.length) {
        nextPrimaryUrl = rem.rows[0].photo_url;
        await client.query('UPDATE player_photos SET is_primary = TRUE WHERE id = $1', [rem.rows[0].id]);
      }
      await client.query('UPDATE players SET photo_url = $1 WHERE id = $2', [nextPrimaryUrl, req.params.id]);
    }
    await client.query('COMMIT');
    res.json({ deleted: true, next_primary_url: nextPrimaryUrl });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// GET /api/players/:id - Получить игрока по ID
router.get('/:id', async (req, res) => {
  try {
    const player = await Player.getById(req.params.id);
    if (!player) {
      return res.status(404).json({ error: 'Player not found' });
    }
    res.json(player);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/players - Создать игрока
router.post('/', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const player = await Player.create(req.body);
    res.status(201).json(player);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// PUT /api/players/:id - Обновить игрока
router.put('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const player = await Player.update(req.params.id, req.body);
    if (!player) {
      return res.status(404).json({ error: 'Player not found' });
    }
    res.json(player);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/players/:id - Удалить игрока
router.delete('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const player = await Player.delete(req.params.id);
    if (!player) {
      return res.status(404).json({ error: 'Игрок не найден' });
    }
    res.json({ message: 'Player deleted', player });
  } catch (error) {
    if (error && error.code === '23503') {
      return res.status(400).json({
        error: 'Нельзя удалить игрока из базы: он уже участвует в рассадке или результатах игр'
      });
    }
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
