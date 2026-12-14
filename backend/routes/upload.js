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

const storage = useCloudinary
    ? multer.memoryStorage()
    : multer.diskStorage({
        destination: (_req, _file, cb) => {
            if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });
            cb(null, UPLOAD_DIR);
        },
        filename: (_req, file, cb) => {
            const prefix = file.fieldname === 'logo' ? 'logo-' : '';
            const uniqueName = prefix + Date.now() + '-' + Math.round(Math.random() * 1E9);
            let ext = path.extname(file.originalname || '');
            if (!ext) {
                if (file.mimetype === 'image/webp') ext = '.webp';
                else if (file.mimetype === 'image/png') ext = '.png';
                else if (file.mimetype === 'image/jpeg') ext = '.jpg';
            }
            cb(null, uniqueName + ext);
        }
    });

const fileFilter = (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Допустимы только изображения (JPEG, PNG, GIF, WebP)'), false);
};

const upload = multer({
    storage,
    fileFilter,
    limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE, 10) || 5242880 }
});

router.post('/player-photo', requireAuth, requireActiveSubscription, upload.single('photo'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'Файл не загружен' });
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
        return res.json({ photo_url: '/uploads/' + req.file.filename });
    } catch (error) {
        console.error('Upload error:', error);
        res.status(500).json({ error: 'Ошибка загрузки файла' });
    }
});

const logoFilter = (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml'];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error('Допустимы изображения PNG, SVG, WebP, JPEG, GIF'), false);
};

const uploadLogo = multer({
    storage,
    fileFilter: logoFilter,
    limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE, 10) || 5242880 }
});

let logoHistoryReady = null;
function ensureLogoHistoryTable() {
    if (!logoHistoryReady) {
        logoHistoryReady = pool.query(
            'CREATE TABLE IF NOT EXISTS uploaded_logos (' +
            '  id SERIAL PRIMARY KEY,' +
            '  logo_url TEXT NOT NULL UNIQUE,' +
            '  label VARCHAR(200),' +
            '  uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL,' +
            '  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP' +
            ')'
        ).catch(() => { logoHistoryReady = null; });
    }
    return logoHistoryReady;
}

router.post('/tournament-logo', requireAuth, requireActiveSubscription, uploadLogo.single('logo'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: 'Файл не загружен' });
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
                stream.end(req.file.buffer);
            });
            logo_url = result.secure_url;
            public_id = result.public_id;
        } else {
            logo_url = '/uploads/' + req.file.filename;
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

// Получить галерею всех ранее использованных логотипов турниров для повторного выбора в 1 клик
router.get('/logos', requireAuth, async (req, res) => {
    try {
        await ensureLogoHistoryTable();
        const urls = new Map();

        // 1. Из таблицы uploaded_logos
        const hist = await pool.query(
            'SELECT logo_url, label, created_at FROM uploaded_logos WHERE uploaded_by = $1 OR $2 = true ORDER BY created_at DESC LIMIT 40',
            [req.user.id, req.user.role === 'superadmin']
        );
        for (const r of hist.rows) {
            if (r.logo_url && !urls.has(r.logo_url)) {
                urls.set(r.logo_url, { logo_url: r.logo_url, label: r.label || 'Логотип' });
            }
        }

        // 2. Из уже созданных турниров этого пользователя (чтобы старые лого тоже сразу появились!)
        const tourRes = await pool.query(
            "SELECT name, overlay_settings->>'logo_url' AS logo_url FROM tournaments WHERE (owner_id = $1 OR $2 = true) AND overlay_settings->>'logo_url' IS NOT NULL AND overlay_settings->>'logo_url' <> '' ORDER BY created_at DESC LIMIT 40",
            [req.user.id, req.user.role === 'superadmin']
        );
        for (const r of tourRes.rows) {
            const u = String(r.logo_url || '').trim();
            if (u && !urls.has(u)) {
                urls.set(u, { logo_url: u, label: r.name || 'Турнир' });
            }
        }

        // 3. Локальные файлы logo-* в папке /uploads
        if (fs.existsSync(UPLOAD_DIR)) {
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

module.exports = router;
