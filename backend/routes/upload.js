const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const pool = require('../config/database');
const { requireAuth, requireActiveSubscription } = require('../middleware/auth');

const useCloudinary = !!(
    process.env.CLOUDINARY_CLOUD_NAME &&
    process.env.CLOUDINARY_API_KEY &&
    process.env.CLOUDINARY_API_SECRET
);

let cloudinary = null;
if (useCloudinary) {
    cloudinary = require('cloudinary').v2;
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET
    });
}

const UPLOAD_DIR = path.join(__dirname, '../../frontend/uploads');
if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// Определение реального формата изображения по сигнатуре байтов (Magic Bytes)
function detectImageSignature(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4E && buf[3] === 0x47) {
        return { mime: 'image/png', ext: '.png' };
    }
    // JPEG: FF D8 FF
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) {
        return { mime: 'image/jpeg', ext: '.jpg' };
    }
    // GIF: GIF87a / GIF89a
    if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
        return { mime: 'image/gif', ext: '.gif' };
    }
    // WebP: RIFF....WEBP
    if (
        buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
        buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
    ) {
        return { mime: 'image/webp', ext: '.webp' };
    }
    // SVG (текстовый XML с корневым <svg)
    const head = buf.slice(0, Math.min(buf.length, 2048)).toString('utf8').trim();
    if (/^(?:<\?xml[^>]*>\s*)?(?:<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(head)) {
        return { mime: 'image/svg+xml', ext: '.svg' };
    }
    return null;
}

// Строгая серверная очистка SVG от исполняемого кода и внешних скриптов
function sanitizeSvgBuffer(buf) {
    const raw = buf.toString('utf8');
    if (raw.includes('\u0000')) {
        throw new Error('Некорректный SVG-файл');
    }
    if (/<(?:script|foreignObject|iframe|object|embed|applet|meta|link)\b/i.test(raw)) {
        throw new Error('SVG содержит запрещённые активные элементы (<script>/<foreignObject>)');
    }
    if (/\bon[a-z]+\s*=/i.test(raw)) {
        throw new Error('SVG содержит запрещённые обработчики событий (onload/onerror)');
    }
    if (/(?:javascript|vbscript|data\s*:\s*text\/html)\s*:/i.test(raw)) {
        throw new Error('SVG содержит небезопасные URI-схемы');
    }
    if (!/<svg[\s>]/i.test(raw) || !/<\/svg\s*>/i.test(raw)) {
        throw new Error('Повреждённая структура SVG');
    }
    return Buffer.from(raw, 'utf8');
}

function saveVerifiedBufferToDisk(buf, ext, prefix = '') {
    if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const filename = prefix + Date.now() + '-' + Math.round(Math.random() * 1E9) + ext;
    const fullPath = path.join(UPLOAD_DIR, filename);
    fs.writeFileSync(fullPath, buf);
    return filename;
}

const memStorage = multer.memoryStorage();

const rasterFilter = (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Допустимы только изображения (JPEG, PNG, GIF, WebP)'), false);
};

const logoFilter = (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Допустимы изображения PNG, SVG, WebP, JPEG, GIF'), false);
};

const upload = multer({
    storage: memStorage,
    fileFilter: rasterFilter,
    limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE, 10) || 5242880 }
});

const uploadLogo = multer({
    storage: memStorage,
    fileFilter: logoFilter,
    limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE, 10) || 5242880 }
});

router.post('/player-photo', requireAuth, requireActiveSubscription, upload.single('photo'), async (req, res) => {
    try {
        if (!req.file || !req.file.buffer) return res.status(400).json({ error: 'Файл не загружен' });
        const sig = detectImageSignature(req.file.buffer);
        if (!sig || sig.mime === 'image/svg+xml') {
            return res.status(400).json({ error: 'Неподдерживаемый или повреждённый формат изображения (нужен JPEG, PNG, GIF или WebP)' });
        }
        if (useCloudinary) {
            const result = await new Promise((resolve, reject) => {
                const stream = cloudinary.uploader.upload_stream(
                    {
                        folder: 'mafia-overlay',
                        resource_type: 'image',
                        transformation: [
                            { width: 800, height: 800, crop: 'limit' },
                            { quality: 'auto', fetch_format: 'auto' }
                        ]
                    },
                    (error, resCloud) => error ? reject(error) : resolve(resCloud)
                );
                stream.end(req.file.buffer);
            });
            return res.json({ photo_url: result.secure_url, public_id: result.public_id });
        }
        const savedName = saveVerifiedBufferToDisk(req.file.buffer, sig.ext, '');
        return res.json({ photo_url: '/uploads/' + savedName });
    } catch (error) {
        console.error('Upload error:', error);
        res.status(500).json({ error: 'Ошибка загрузки файла' });
    }
});

const { runPendingMigrations } = require('../config/migrations');
let logoHistoryReady = null;
function ensureLogoHistoryTable() {
    if (!logoHistoryReady) {
        logoHistoryReady = runPendingMigrations(pool).catch((err) => {
            logoHistoryReady = null;
            throw err;
        });
    }
    return logoHistoryReady;
}

router.post('/tournament-logo', requireAuth, requireActiveSubscription, uploadLogo.single('logo'), async (req, res) => {
    try {
        if (!req.file || !req.file.buffer) return res.status(400).json({ error: 'Файл не загружен' });
        const sig = detectImageSignature(req.file.buffer);
        if (!sig) {
            return res.status(400).json({ error: 'Файл не является корректным изображением PNG, SVG, WebP, JPEG или GIF' });
        }
        let finalBuf = req.file.buffer;
        if (sig.mime === 'image/svg+xml') {
            try {
                finalBuf = sanitizeSvgBuffer(req.file.buffer);
            } catch (svgErr) {
                return res.status(400).json({ error: svgErr.message });
            }
        }

        await ensureLogoHistoryTable();
        let logo_url = '';
        let public_id = null;

        if (useCloudinary) {
            const result = await new Promise((resolve, reject) => {
                const stream = cloudinary.uploader.upload_stream(
                    {
                        folder: 'mafia-overlay-logos',
                        resource_type: 'image',
                        transformation: [{ width: 900, height: 450, crop: 'limit' }]
                    },
                    (error, resCloud) => error ? reject(error) : resolve(resCloud)
                );
                stream.end(finalBuf);
            });
            logo_url = result.secure_url;
            public_id = result.public_id;
        } else {
            const savedName = saveVerifiedBufferToDisk(finalBuf, sig.ext, 'logo-');
            logo_url = '/uploads/' + savedName;
        }

        const origLabel = path.basename(req.file.originalname || 'logo', path.extname(req.file.originalname || '')).slice(0, 180);
        try {
            await pool.query(
                'INSERT INTO uploaded_logos (logo_url, label, uploaded_by) VALUES ($1, $2, $3) ON CONFLICT (logo_url) DO NOTHING',
                [logo_url, origLabel, req.user?.id || null]
            );
        } catch (_) {}

        return res.json({ logo_url, public_id });
    } catch (error) {
        console.error('Logo upload error:', error);
        res.status(500).json({ error: 'Ошибка загрузки логотипа' });
    }
});

// Получить галерею ранее использованных логотипов текущего пользователя (без раскрытия чужих локальных файлов)
router.get('/logos', requireAuth, requireActiveSubscription, async (req, res) => {
    try {
        await ensureLogoHistoryTable();
        const urls = new Map();
        const isSuper = req.user.role === 'superadmin';

        const hist = await pool.query(
            'SELECT logo_url, label, created_at FROM uploaded_logos WHERE uploaded_by = $1 OR $2 = true ORDER BY created_at DESC LIMIT 40',
            [req.user.id, isSuper]
        );
        for (const r of hist.rows) {
            if (r.logo_url && !urls.has(r.logo_url)) {
                urls.set(r.logo_url, { logo_url: r.logo_url, label: r.label || 'Логотип' });
            }
        }

        const tourRes = await pool.query(
            "SELECT name, overlay_settings->>'logo_url' AS logo_url FROM tournaments WHERE (owner_id = $1 OR $2 = true) AND overlay_settings->>'logo_url' IS NOT NULL AND overlay_settings->>'logo_url' <> '' ORDER BY created_at DESC LIMIT 40",
            [req.user.id, isSuper]
        );
        for (const r of tourRes.rows) {
            const u = String(r.logo_url || '').trim();
            if (u && !urls.has(u)) {
                urls.set(u, { logo_url: u, label: r.name || 'Турнир' });
            }
        }

        if (isSuper && fs.existsSync(UPLOAD_DIR)) {
            const files = fs.readdirSync(UPLOAD_DIR)
                .filter(f => /^logo-/i.test(f) && /\.(png|svg|webp|jpe?g|gif)$/i.test(f))
                .slice(-30)
                .reverse();
            for (const f of files) {
                const u = '/uploads/' + f;
                if (!urls.has(u)) urls.set(u, { logo_url: u, label: f });
            }
        }

        res.json({
            storage_mode: useCloudinary ? 'cloudinary' : 'server_disk (/var/www/maflegend/frontend/uploads)',
            logos: Array.from(urls.values())
        });
    } catch (error) {
        console.error('GET /api/upload/logos error:', error);
        res.status(500).json({ error: 'Не удалось загрузить историю логотипов' });
    }
});

router._internal = { detectImageSignature, sanitizeSvgBuffer };
module.exports = router;
