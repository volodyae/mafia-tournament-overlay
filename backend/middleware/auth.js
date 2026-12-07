const jwt = require('jsonwebtoken');
const crypto = require('crypto');

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('❌ FATAL: JWT_SECRET environment variable is required in production!');
    process.exit(1);
  }
  JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('⚠️ JWT_SECRET not set in .env — generated temporary random secret for local session');
}

const TOKEN_EXPIRY = '24h';

// Генерация токена
function generateToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: TOKEN_EXPIRY }
  );
}

// Проверка JWT строки и активной подписки пользователя в БД (для Socket.IO и др.)
async function verifyActiveUserToken(token) {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const pool = require('../config/database');
    const result = await pool.query(
      'SELECT id, username, role, subscription_until, is_active FROM users WHERE id = $1',
      [decoded.id]
    );
    if (result.rows.length === 0) return null;
    const user = result.rows[0];
    if (!user.is_active) return null;
    if (user.role !== 'superadmin' && user.subscription_until && new Date(user.subscription_until) < new Date()) {
      return null;
    }
    return { id: user.id, username: user.username, role: user.role };
  } catch {
    return null;
  }
}

// Проверка доступа пользователя к конкретному турниру
async function hasTournamentAccess(user, tournamentId) {
  if (!user || !tournamentId) return false;
  if (user.role === 'superadmin') return true;

  const pool = require('../config/database');
  const result = await pool.query(
    'SELECT owner_id FROM tournaments WHERE id = $1',
    [tournamentId]
  );
  if (result.rows.length === 0) return null; // турнир не найден
  if (result.rows[0].owner_id === user.id) return true;

  const access = await pool.query(
    'SELECT 1 FROM tournament_access WHERE tournament_id = $1 AND user_id = $2',
    [tournamentId, user.id]
  );
  return access.rows.length > 0;
}

// Проверка доступа пользователя к конкретной игре
async function hasGameAccess(user, gameId) {
  if (!user || !gameId) return false;
  if (user.role === 'superadmin') return true;

  const pool = require('../config/database');
  const gameRes = await pool.query(
    'SELECT tournament_id FROM games WHERE id = $1',
    [gameId]
  );
  if (gameRes.rows.length === 0) return null; // игра не найдена
  return hasTournamentAccess(user, gameRes.rows[0].tournament_id);
}

// Middleware: проверка авторизации
function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : null;

  if (!token) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Недействительный токен' });
  }
}

// Middleware: только суперадмин
function requireSuperadmin(req, res, next) {
  if (!req.user || req.user.role !== 'superadmin') {
    return res.status(403).json({ error: 'Доступ запрещён' });
  }
  next();
}

// Middleware: проверка активной подписки
async function requireActiveSubscription(req, res, next) {
  if (req.user.role === 'superadmin') {
    return next();
  }

  const pool = require('../config/database');
  try {
    const result = await pool.query(
      'SELECT subscription_until, is_active FROM users WHERE id = $1',
      [req.user.id]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Пользователь не найден' });
    }

    const user = result.rows[0];

    if (!user.is_active) {
      return res.status(403).json({ error: 'Аккаунт деактивирован' });
    }

    if (user.subscription_until && new Date(user.subscription_until) < new Date()) {
      return res.status(403).json({ error: 'Подписка истекла' });
    }

    next();
  } catch (error) {
    console.error('Subscription check error:', error);
    res.status(500).json({ error: 'Ошибка проверки подписки' });
  }
}

// Middleware: проверка доступа к турниру (владелец, выданный доступ или суперадмин)
async function requireTournamentOwner(req, res, next) {
  if (req.user.role === 'superadmin') {
    return next();
  }

  const tournamentId = req.params.id || req.params.tournamentId || req.body?.tournament_id;
  if (!tournamentId) {
    return next();
  }

  try {
    const allowed = await hasTournamentAccess(req.user, tournamentId);
    if (allowed === null) {
      return res.status(404).json({ error: 'Турнир не найден' });
    }
    if (!allowed) {
      return res.status(403).json({ error: 'Нет доступа к этому турниру' });
    }
    next();
  } catch (error) {
    console.error('Tournament access check error:', error);
    res.status(500).json({ error: 'Ошибка проверки доступа' });
  }
}

// Middleware: проверка доступа к игре через её турнир
async function requireGameTournamentAccess(req, res, next) {
  if (req.user.role === 'superadmin') {
    return next();
  }

  try {
    if (req.params.id) {
      const allowed = await hasGameAccess(req.user, req.params.id);
      if (allowed === null) {
        return res.status(404).json({ error: 'Игра не найдена' });
      }
      if (!allowed) {
        return res.status(403).json({ error: 'Нет доступа к этой игре' });
      }
      return next();
    }

    if (req.body?.tournament_id) {
      const allowed = await hasTournamentAccess(req.user, req.body.tournament_id);
      if (allowed === null) {
        return res.status(404).json({ error: 'Турнир не найден' });
      }
      if (!allowed) {
        return res.status(403).json({ error: 'Нет доступа к этому турниру' });
      }
    }

    next();
  } catch (error) {
    console.error('Game access check error:', error);
    res.status(500).json({ error: 'Ошибка проверки доступа к игре' });
  }
}

module.exports = {
  JWT_SECRET,
  generateToken,
  verifyActiveUserToken,
  hasTournamentAccess,
  hasGameAccess,
  requireAuth,
  requireSuperadmin,
  requireActiveSubscription,
  requireTournamentOwner,
  requireGameTournamentAccess
};
