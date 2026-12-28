const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const os = require('os');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const pool = require('../config/database');
const { requireAuth, requireActiveSubscription } = require('../middleware/auth');
const {
  cleanDirtyTrackMetadata,
  isDirtyDisplayName,
  probeAudioFile,
  transcodeToMp3128
} = require('../utils/audioProcessor');

const AUDIO_DIR = path.join(__dirname, '../../frontend/audio');
if (!fs.existsSync(AUDIO_DIR)) {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
}

const upload = multer({
  dest: path.join(os.tmpdir(), 'maflegend-audio-uploads'),
  limits: { fileSize: 65 * 1024 * 1024, files: 25 }
});

const { runPendingMigrations } = require('../config/migrations');
let schemaReadyPromise = null;
function ensureAudioSchema() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = runPendingMigrations(pool).catch((err) => {
      console.error('Audio schema check error:', err.message);
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

function serializeTrack(row) {
  return {
    id: row.id,
    filename: row.filename,
    name: row.display_name,
    display_name: row.display_name,
    artist: row.artist || '',
    title: row.title || '',
    duration_sec: Number(row.duration_sec) || 0,
    size_bytes: Number(row.size_bytes) || 0,
    url: '/audio/' + encodeURIComponent(row.filename)
  };
}

async function syncDiskAndFetchTracks() {
  await ensureAudioSchema();
  const diskFiles = fs.existsSync(AUDIO_DIR)
    ? fs.readdirSync(AUDIO_DIR).filter(f => /\.(mp3|ogg|wav|m4a|aac|flac|opus|webm)$/i.test(f))
    : [];
  const diskSet = new Set(diskFiles);

  const dbRes = await pool.query('SELECT * FROM audio_tracks ORDER BY display_name ASC');
  const dbByFile = new Map();
  for (const row of dbRes.rows) {
    if (!diskSet.has(row.filename)) {
      try { await pool.query('DELETE FROM audio_tracks WHERE id = $1', [row.id]); } catch (_) {}
    } else {
      dbByFile.set(row.filename, row);
    }
  }

  let catalogByFile = new Map();
  const catalogPath = path.join(AUDIO_DIR, 'catalog.json');
  if (fs.existsSync(catalogPath)) {
    try {
      const rawCat = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
      for (const item of (Array.isArray(rawCat) ? rawCat : [])) {
        if (item && item.filename) catalogByFile.set(item.filename, item);
      }
    } catch (_) {}
  }

  for (const filename of diskFiles) {
    const catItem = catalogByFile.get(filename);
    const existing = dbByFile.get(filename);
    // Если в Neon трек был записан как «Аудиотрек #...», а в catalog.json есть настоящее имя — обновляем!
    if (existing && catItem && catItem.display_name && /^Аудиотрек|^track-/i.test(existing.display_name || '')) {
      try {
        const upd = await pool.query(
          'UPDATE audio_tracks SET display_name = $1, artist = COALESCE($2, artist), title = COALESCE($3, title), duration_sec = CASE WHEN duration_sec = 0 THEN $4 ELSE duration_sec END WHERE id = $5 RETURNING *',
          [catItem.display_name, catItem.artist || null, catItem.title || null, Number(catItem.duration_sec) || 0, existing.id]
        );
        if (upd.rows[0]) dbByFile.set(filename, upd.rows[0]);
      } catch (_) {}
    }
    if (!dbByFile.has(filename)) {
      try {
        const fullPath = path.join(AUDIO_DIR, filename);
        let statSize = 0;
        try { statSize = fs.statSync(fullPath).size; } catch (_) {}
        const probe = await probeAudioFile(fullPath);
        const cleaned = cleanDirtyTrackMetadata({ originalFilename: filename, probeTags: probe.tags });
        const safeName = String((catItem && catItem.display_name) || cleaned.displayName || filename).slice(0, 250);
        const safeArtist = (catItem && catItem.artist) ? String(catItem.artist).slice(0, 155) : (cleaned.artist ? String(cleaned.artist).slice(0, 155) : null);
        const safeTitle = (catItem && catItem.title) ? String(catItem.title).slice(0, 195) : (cleaned.title ? String(cleaned.title).slice(0, 195) : null);
        const safeDur = (catItem && Number(catItem.duration_sec)) || probe.durationSec || 0;
        const safeFile = String(filename).slice(0, 250);
        const ins = await pool.query(
          'INSERT INTO audio_tracks (id, filename, display_name, artist, title, duration_sec, size_bytes) ' +
          'VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (filename) DO UPDATE SET size_bytes = EXCLUDED.size_bytes RETURNING *',
          [uuidv4(), safeFile, safeName, safeArtist, safeTitle, safeDur, statSize]
        );
        if (ins.rows[0]) dbByFile.set(filename, ins.rows[0]);
      } catch (fileErr) {
        console.warn('Skip broken audio file sync:', filename, fileErr.message);
      }
    }
  }

  const finalRows = Array.from(dbByFile.values()).sort((a, b) =>
    String(a.display_name || '').localeCompare(String(b.display_name || ''), 'ru')
  );
  return finalRows.map(serializeTrack);
}

let cachedAudioList = null;
let cachedAudioAt = 0;
function invalidateAudioCache() { cachedAudioList = null; cachedAudioAt = 0; }

router.get('/', async (_req, res) => {
  try {
    if (cachedAudioList && (Date.now() - cachedAudioAt) < 60000) {
      return res.json(cachedAudioList);
    }
    const tracks = await syncDiskAndFetchTracks();
    cachedAudioList = tracks;
    cachedAudioAt = Date.now();
    res.json(tracks);
  } catch (error) {
    console.error('GET /api/audio error:', error);
    res.status(500).json({ error: 'Ошибка чтения фонотеки: ' + error.message });
  }
});

router.post('/upload', requireAuth, requireActiveSubscription, upload.array('tracks', 25), async (req, res) => {
  await ensureAudioSchema();
  const files = Array.isArray(req.files) ? req.files : [];
  if (!files.length) return res.status(400).json({ error: 'Файлы не выбраны' });

  const uploaded = [];
  const errors = [];

  for (const file of files) {
    const tmpPath = file.path;
    try {
      let origName = file.originalname || 'track.mp3';
      try {
        const latin1Buf = Buffer.from(origName, 'latin1');
        const utf8Candidate = latin1Buf.toString('utf8');
        if (!utf8Candidate.includes('\uFFFD') && /[А-Яа-яЁё]/.test(utf8Candidate) && !/[А-Яа-яЁё]/.test(origName)) {
          origName = utf8Candidate;
        }
      } catch (_) {}

      const probeBefore = await probeAudioFile(tmpPath);
      const cleaned = cleanDirtyTrackMetadata({ originalFilename: origName, probeTags: probeBefore.tags });
      const outFilename = 'track-' + Date.now() + '-' + Math.floor(1000 + Math.random() * 9000) + '.mp3';
      const outPath = path.join(AUDIO_DIR, outFilename);
      let dbInserted = false;

      try {
        await transcodeToMp3128(tmpPath, outPath, cleaned);
        const probeAfter = await probeAudioFile(outPath);
        const sizeBytes = fs.existsSync(outPath) ? fs.statSync(outPath).size : 0;

        const ins = await pool.query(
          'INSERT INTO audio_tracks (id, filename, display_name, artist, title, duration_sec, size_bytes, uploaded_by) ' +
          'VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *',
          [
            uuidv4(),
            outFilename,
            String(cleaned.displayName || outFilename).slice(0, 250),
            cleaned.artist ? String(cleaned.artist).slice(0, 155) : null,
            cleaned.title ? String(cleaned.title).slice(0, 195) : null,
            probeAfter.durationSec || probeBefore.durationSec || 0,
            sizeBytes,
            req.user?.id || null
          ]
        );
        dbInserted = true;
        uploaded.push(serializeTrack(ins.rows[0]));
      } finally {
        if (!dbInserted) {
          try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch (_) {}
        }
      }
    } catch (err) {
      console.error('Track upload transcode error:', err.message);
      errors.push({ file: file.originalname, error: err.message });
    } finally {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch (_) {}
    }
  }

  const tracks = await syncDiskAndFetchTracks();
  res.json({ uploaded_count: uploaded.length, uploaded, errors, tracks });
});

router.put('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    await ensureAudioSchema();
    const displayName = String(req.body?.display_name || req.body?.name || '').trim();
    if (!displayName) return res.status(400).json({ error: 'Укажите название трека' });
    const upd = await pool.query(
      'UPDATE audio_tracks SET display_name = $1 WHERE id = $2 RETURNING *',
      [displayName.slice(0, 250), req.params.id]
    );
    if (!upd.rows[0]) return res.status(404).json({ error: 'Трек не найден' });
    invalidateAudioCache();
    res.json(serializeTrack(upd.rows[0]));
  } catch (error) {
    console.error('PUT /api/audio/:id error:', error);
    res.status(500).json({ error: 'Не удалось переименовать трек' });
  }
});

router.delete('/:id', requireAuth, requireActiveSubscription, async (req, res) => {
  try {
    await ensureAudioSchema();
    const sel = await pool.query('SELECT * FROM audio_tracks WHERE id = $1', [req.params.id]);
    if (!sel.rows[0]) return res.status(404).json({ error: 'Трек не найден' });
    const row = sel.rows[0];
    const safeBase = path.basename(String(row.filename || ''));
    const fullPath = path.join(AUDIO_DIR, safeBase);
    if (safeBase && fs.existsSync(fullPath)) {
      fs.unlinkSync(fullPath);
    }
    await pool.query('DELETE FROM audio_tracks WHERE id = $1', [row.id]);
    invalidateAudioCache();
    res.json({ success: true });
  } catch (error) {
    console.error('DELETE /api/audio/:id error:', error);
    res.status(500).json({ error: 'Не удалось удалить трек' });
  }
});

router.post('/optimize-existing', requireAuth, requireActiveSubscription, async (_req, res) => {
  try {
    await syncDiskAndFetchTracks();
    const dbRes = await pool.query('SELECT * FROM audio_tracks ORDER BY created_at ASC');
    let optimizedCount = 0;
    let renamedCount = 0;
    let savedBytes = 0;

    for (const row of dbRes.rows) {
      const srcPath = path.join(AUDIO_DIR, row.filename);
      if (!fs.existsSync(srcPath)) continue;

      const beforeSize = fs.statSync(srcPath).size;
      const probe = await probeAudioFile(srcPath);
      const cleanedFromCurrent = cleanDirtyTrackMetadata({ originalFilename: row.display_name || row.filename, probeTags: probe.tags });
      const cleanedFromFile = cleanDirtyTrackMetadata({ originalFilename: row.filename, probeTags: probe.tags });
      const bestClean = (cleanedFromCurrent.displayName && !/^Аудиотрек/i.test(cleanedFromCurrent.displayName)) ? cleanedFromCurrent : cleanedFromFile;

      let nextDisplayName = row.display_name;
      if (isDirtyDisplayName(row.display_name, row.filename) && bestClean.displayName && bestClean.displayName !== row.display_name) {
        nextDisplayName = bestClean.displayName;
        renamedCount++;
      }

      const ext = path.extname(row.filename).toLowerCase();
      const needsReencode = ext !== '.mp3' || (probe.bitrate && probe.bitrate > 155000);
      let finalFilename = row.filename;
      let afterSize = beforeSize;

      if (needsReencode) {
        const tmpOut = path.join(os.tmpdir(), 'opt-' + Date.now() + '-' + Math.floor(Math.random() * 9999) + '.mp3');
        await transcodeToMp3128(srcPath, tmpOut, bestClean);
        const targetFilename = ext === '.mp3' ? row.filename : (path.basename(row.filename, ext) + '.mp3');
        const targetPath = path.join(AUDIO_DIR, targetFilename);
        fs.copyFileSync(tmpOut, targetPath);
        try { fs.unlinkSync(tmpOut); } catch (_) {}
        if (targetPath !== srcPath && fs.existsSync(srcPath)) {
          try { fs.unlinkSync(srcPath); } catch (_) {}
        }
        finalFilename = targetFilename;
        afterSize = fs.statSync(targetPath).size;
        if (beforeSize > afterSize) savedBytes += (beforeSize - afterSize);
        optimizedCount++;
      }

      await pool.query(
        'UPDATE audio_tracks SET filename = $1, display_name = $2, artist = $3, title = $4, size_bytes = $5 WHERE id = $6',
        [finalFilename, String(nextDisplayName).slice(0, 250), bestClean.artist || row.artist, bestClean.title || row.title, afterSize, row.id]
      );
    }

    const tracks = await syncDiskAndFetchTracks();
    res.json({ optimized_count: optimizedCount, renamed_count: renamedCount, saved_bytes: savedBytes, tracks });
  } catch (error) {
    console.error('POST /api/audio/optimize-existing error:', error);
    res.status(500).json({ error: 'Ошибка оптимизации: ' + error.message });
  }
});

// Авто-синхронизация треков frontend/audio в БД при старте сервера
setTimeout(() => {
  syncDiskAndFetchTracks()
    .then(list => console.log('🎵 Audio library synced:', list.length, 'tracks'))
    .catch(err => console.warn('Audio boot sync warning:', err.message));
}, 1800);

module.exports = router;
