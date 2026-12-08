const express = require('express');
const router = express.Router();
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { requireAuth, requireActiveSubscription } = require('../middleware/auth');

// Проверяем, настроен ли Cloudinary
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
    console.log('☁️  Cloudinary configured for file uploads');
}

// Multer — временное хранение в памяти (для Cloudinary) или на диске (локально)
const storage = useCloudinary
    ? multer.memoryStorage()
    : multer.diskStorage({
        destination: (req, file, cb) => {
            const uploadDir = path.join(__dirname, '../../frontend/uploads');
            if (!fs.existsSync(uploadDir)) {
                fs.mkdirSync(uploadDir, { recursive: true });
            }
            cb(null, uploadDir);
        },
        filename: (req, file, cb) => {
            const uniqueName = Date.now() + '-' + Math.round(Math.random() * 1E9);
            cb(null, uniqueName + path.extname(file.originalname));
        }
    });

const fileFilter = (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'];
    if (allowed.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error('Допустимы только изображения (JPEG, PNG, GIF, WebP)'), false);
    }
};

const upload = multer({
    storage,
    fileFilter,
    limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE) || 5242880 }
});

router.post('/player-photo', requireAuth, requireActiveSubscription, upload.single('photo'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'Файл не загружен' });
        }

        if (useCloudinary) {
            // Загрузка в Cloudinary из буфера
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
                    (error, result) => {
                        if (error) reject(error);
                        else resolve(result);
                    }
                );
                stream.end(req.file.buffer);
            });

            return res.json({
                photo_url: result.secure_url,
                public_id: result.public_id
            });
        } else {
            // Локальное хранение
            const photo_url = `/uploads/${req.file.filename}`;
            return res.json({ photo_url });
        }
    } catch (error) {
        console.error('Upload error:', error);
        res.status(500).json({ error: 'Ошибка загрузки файла' });
    }
});


const logoFilter = (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml'];
    if (allowed.includes(file.mimetype)) {
        cb(null, true);
    } else {
        cb(new Error('Допустимы изображения PNG, SVG, WebP, JPEG, GIF'), false);
    }
};

const uploadLogo = multer({
    storage,
    fileFilter: logoFilter,
    limits: { fileSize: parseInt(process.env.MAX_FILE_SIZE) || 5242880 }
});

router.post('/tournament-logo', requireAuth, requireActiveSubscription, uploadLogo.single('logo'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ error: 'Файл не загружен' });
        }

        if (useCloudinary) {
            const result = await new Promise((resolve, reject) => {
                const stream = cloudinary.uploader.upload_stream(
                    {
                        folder: 'mafia-overlay-logos',
                        resource_type: 'image',
                        transformation: [
                            { width: 600, height: 300, crop: 'limit' }
                        ]
                    },
                    (error, result) => {
                        if (error) reject(error);
                        else resolve(result);
                    }
                );
                stream.end(req.file.buffer);
            });

            return res.json({
                logo_url: result.secure_url,
                public_id: result.public_id
            });
        } else {
            const logo_url = `/uploads/${req.file.filename}`;
            return res.json({ logo_url });
        }
    } catch (error) {
        console.error('Logo upload error:', error);
        res.status(500).json({ error: 'Ошибка загрузки логотипа' });
    }
});

module.exports = router;
