const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const os = require('os');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { requireAuth, requireActiveSubscription } = require('../middleware/auth');
const { cleanDirtyTrackMetadata, probeAudioFile, transcodeToMp3128 } = require('../utils/audioProcessor');

const AUDIO_DIR = path.join(__dirname, '../../frontend/audio');

function ensureAudioDir() {
  if (!fs.existsSync(AUDIO_DIR)) {
    fs.mkdirSync(AUDIO_DIR, { recursive: true });
  }
}

const uploadTmp = multer({
  storage: multer.diskStorage({
    destination: (req, file, cb) => cb(null, os.tmpdir()),
    filename: (req, file, cb) => cb(null, `ml-raw-audio-${Date.now()}-${Math.round(Math.random() * 1e6)}${path.extname(file.originalname || '')}`)
  }),
  limits: { fileSize: 60 * 1024 * 1024 }, // до 60 МБ на исходник (FLAC / WAV / M4A / MP3)
  fileFilter: (req, file, cb) => {
    const okExt = /\.(mp3|m4a|wav|flac|ogg|aac|opus|wma|webm|mp4)$/i.test(file.originalname || '');
    const okMime = /^(audio|video)\//i.test(file.mimetype || '') || file.mimetype === 'application/octet-stream';
    if (okExt || okMime) cb(null, true);
    else cb(new Error('Поддерживаются аудиофайлы MP3, M4A, WAV, FLAC, OGG, AAC, OPUS'));
  }
});

/**
 * Синхронизирует физические файлы в frontend/audio с таблицей audio_tracks
 * (при первом старте регистрирует существующие треки с авто-очисткой названий)
 */
async function syncDiskTracksWithDb() {
  ensureAudioDir();
  const diskFiles = fs.readdirSync(AUDIO_DIR).filter(f => /\.(mp3|ogg|wav|m4a|aac|flac)$/i.test(f));
  const diskSet = new Set(diskFiles);

  const dbRes = await pool.query('SELECT * FROM audio_tracks ORDER BY display_name ASC');
  const byFile = new Map(dbRes.rows.map(r => [r.filename, r]));

  // Удаляем из БД записи о файлах, которых больше нет на диске
  for (const row of dbRes.rows) {
    if (!diskSet.has(row.filename)) {
      await pool.query('DELETE FROM audio_tracks WHERE id = $1', [row.id]);
      byFile.delete(row.filename);
    }
  }

  // Регистрируем файлы с диска, которых ещё нет в БД, сразу назначая чистое название
  for (const f of diskFiles) {
    if (byFile.has(f)) continue;
    const fullPath = path.join(AUDIO_DIR, f);
    const stat = fs.statSync(fullPath);
    const probe = await probeAudioFile(fullPath);
    const meta = cleanDirtyTrackMetadata(f, probe.tags);
    const id = uuidv4();
    const ins = await pool.query(
      `INSERT INTO audio_tracks (id, filename, display_name, artist, title, duration_sec, size_bytes, bitrate_kbps)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (filename) DO NOTHING
       RETURNING *`,
      [id, f, meta.display_name, meta.artist || null, meta.title || meta.display_name, probe.durationSec, stat.size, probe.bitrateKbps || 128]
    );
    if (ins.rows[0]) byFile.set(f, ins.rows[0]);
  }

  const finalRes = await pool.query('SELECT * FROM audio_tracks ORDER BY display_name ASC');
  return finalRes.rows.map(r => ({
    id: r.id,
    filename: r.filename,
    name: r.display_name,
    artist: r.artist,
    title: r.title,
    duration_sec: r.duration_sec,
    size_bytes: r.size_bytes,
    bitrate_kbps: r.bitrate_kbps,
    url: `/audio/${encodeURIComponent(r.filename)}`
  }));
}

// GET /api/audio — список треков для плеера судьи и менеджера фонотеки
router.get('/', async (req, res) => {
  try {
    const tracks = await syncDiskTracksWithDb();
    res.json(tracks);
  } catch (error) {
    console.error('Error loading audio tracks:', error);
    res.status(500).json({ error: 'Ошибка чтения фонотеки' });
  }
});

// POST /api/audio/upload — пакетная загрузка в любом формате -> авто-конвертация в MP3 128 kbps -> удаление исходника
router.post('/upload', requireAuth, requireActiveSubscription, uploadTmp.array('tracks', 25), async (req, res) => {
  ensureAudioDir();
  const files = req.files || [];
  if (files.length === 0) {
    return res.status(400).json({ error: 'Файлы не выбраны' });
  }

  const created = [];
  const errors = [];

  for (const f of files) {
    // Multer в заголовках latin1 может искажать кириллицу — восстанавливаем UTF-8 имя исходника
    let origName = f.originalname || 'track';
    try {
      const decoded = Buffer.from(origName, 'latin1').toString('utf8');
      if (/[а-яА-ЯёЁ]/.test(decoded) && !/\uFFFD/.test(decoded)) origName = decoded;
    } catch (_) {}

    try {
      const converted = await transcodeToMp3128({
        inputPath: f.path,
        outputDir: AUDIO_DIR,
        originalName: origName
      });
      const ins = await pool.query(
        `INSERT INTO audio_tracks (id, filename, display_name, artist, title, duration_sec, size_bytes, bitrate_kbps, owner_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
        [
          uuidv4(),
          converted.filename,
          converted.display_name,
          converted.artist,
          converted.title,
          converted.duration_sec,
          converted.size_bytes,
          128,
          req.user.id
        ]
      );
      const r = ins.rows[0];
      created.push({
        id: r.id,
        filename: r.filename,
        name: r.display_name,
        duration_sec: r.duration_sec,
        size_bytes: r.size_bytes,
        bitrate_kbps: r.bitrate_kbps,
        url: `/audio/${encodeURIComponent(r.filename)}`
      });
    } catch (err) {
      console.error('Audio transcode error for', origName, err);
      if (fs.existsSync(f.path)) {
        try { fs.unlinkSync(f.path); } catch (_) {}
      }
      errors.push(`${origName}: ошибка конвертации`);
    }
  }

  res.json({ created, errors });
});

// PUT /api/audio/:id — быстрое переименование трека судьёй или оператором
router.put('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const displayName = String(req.body.name || '').trim().slice(0, 220);
    if (!displayName) return res.status(400).json({ error: 'Название трека не может быть пустым' });

    const parts = displayName.split(/\s+[—–-]\s+/);
    const artist = parts.length >= 2 ? parts[0].trim().slice(0, 140) : null;
    const title = parts.length >= 2 ? parts.slice(1).join(' — ').trim().slice(0, 180) : displayName.slice(0, 180);

    const upd = await pool.query(
      `UPDATE audio_tracks SET display_name = $1, artist = $2, title = $3 WHERE id = $4 RETURNING *`,
      [displayName, artist, title, req.params.id]
    );
    if (upd.rows.length === 0) return res.status(404).json({ error: 'Трек не найден' });
    res.json({ success: true, track: upd.rows[0] });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// DELETE /api/audio/:id — удаление трека из БД и с диска
router.delete('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    const del = await pool.query('DELETE FROM audio_tracks WHERE id = $1 RETURNING *', [req.params.id]);
    if (del.rows.length === 0) return res.status(404).json({ error: 'Трек не найден' });
    const fullPath = path.join(AUDIO_DIR, del.rows[0].filename);
    if (fs.existsSync(fullPath)) {
      try { fs.unlinkSync(fullPath); } catch (_) {}
    }
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /api/audio/optimize-existing — пережать все старые тяжёлые треки (>145 kbps или не-track-*.mp3) в 128 kbps и очистить названия
router.post('/optimize-existing', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    await syncDiskTracksWithDb();
    const dbRes = await pool.query('SELECT * FROM audio_tracks ORDER BY created_at ASC');
    let transcodedCount = 0;
    let savedBytes = 0;

    for (const row of dbRes.rows) {
      const oldPath = path.join(AUDIO_DIR, row.filename);
      if (!fs.existsSync(oldPath)) continue;

      const probe = await probeAudioFile(oldPath);
      const cleaned = cleanDirtyTrackMetadata(row.filename, probe.tags);
      const needsTranscode = !/^track-\d+-\d+\.mp3$/.test(row.filename) || (probe.bitrateKbps > 145);

      if (needsTranscode) {
        const oldSize = fs.statSync(oldPath).size;
        const converted = await transcodeToMp3128({
          inputPath: oldPath,
          outputDir: AUDIO_DIR,
          originalName: row.filename
        });
        savedBytes += Math.max(0, oldSize - converted.size_bytes);
        transcodedCount++;
        await pool.query(
          `UPDATE audio_tracks
             SET filename = $1, display_name = $2, artist = $3, title = $4,
                 duration_sec = $5, size_bytes = $6, bitrate_kbps = 128
           WHERE id = $7`,
          [
            converted.filename,
            converted.display_name,
            converted.artist,
            converted.title,
            converted.duration_sec,
            converted.size_bytes,
            row.id
          ]
        );
      } else {
        await pool.query(
          `UPDATE audio_tracks SET display_name = $1, artist = $2, title = $3 WHERE id = $4`,
          [cleaned.display_name, cleaned.artist || null, cleaned.title, row.id]
        );
      }
    }

    const tracks = await syncDiskTracksWithDb();
    res.json({ success: true, transcoded_count: transcodedCount, saved_mb: Number((savedBytes / (1024 * 1024)).toFixed(2)), tracks });
  } catch (error) {
    console.error('Optimize audio library error:', error);
    res.status(500).json({ error: error.message || 'Ошибка оптимизации фонотеки' });
  }
});

module.exports = router;
