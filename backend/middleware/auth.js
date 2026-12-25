const jwt = require('jsonwebtoken');
const crypto = require('crypto');

let JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('FATAL: JWT_SECRET environment variable is required in production!');
    process.exit(1);
  }
  JWT_SECRET = crypto.randomBytes(32).toString('hex');
  console.warn('JWT_SECRET not set in .env — generated temporary random secret for local session');
}

const TOKEN_EXPIRY = '24h';
const OBS_DOCK_TOKEN_EXPIRY = '365d';

function generateToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role },
    JWT_SECRET,
    { expiresIn: TOKEN_EXPIRY }
  );
}

function generateObsDockToken(user) {
  return jwt.sign(
    { id: user.id, username: user.username, role: user.role, scope: 'obs_dock' },
    JWT_SECRET,
    { expiresIn: OBS_DOCK_TOKEN_EXPIRY }
  );
}

async function fetchFreshUserById(userId) {
  if (!userId) return null;
  const pool = require('../config/database');
  const result = await pool.query(
    'SELECT id, username, role, subscription_until, is_active FROM users WHERE id = $1',
    [userId]
  );
  if (result.rows.length === 0) return null;
  return result.rows[0];
}

function isSubscriptionExpired(user) {
  if (!user || user.role === 'superadmin') return false;
  if (!user.subscription_until) return false;
  return new Date(user.subscription_until) < new Date();
}

async function verifyActiveUserToken(token) {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await fetchFreshUserById(decoded.id);
    if (!user || !user.is_active) return null;
    if (isSubscriptionExpired(user)) return null;
    return {
      id: user.id,
      username: user.username,
      role: user.role,
      subscription_until: user.subscription_until,
      is_active: user.is_active,
      scope: decoded.scope || 'full'
    };
  } catch {
    return null;
  }
}

async function resolveOptionalUserFromRequest(req) {
  const authHeader = req.headers && req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    if (decoded.scope === 'obs_dock') return null;
    const user = await fetchFreshUserById(decoded.id);
    if (!user || !user.is_active) return null;
    return user;
  } catch {
    return null;
  }
}

async function hasTournamentAccess(user, tournamentId) {
  if (!user || !tournamentId) return false;
  if (user.role === 'superadmin') return true;

  const pool = require('../config/database');
  const result = await pool.query(
    'SELECT owner_id FROM tournaments WHERE id = $1',
    [tournamentId]
  );
  if (result.rows.length === 0) return null;
  if (result.rows[0].owner_id === user.id) return true;

  const access = await pool.query(
    'SELECT 1 FROM tournament_access WHERE tournament_id = $1 AND user_id = $2',
    [tournamentId, user.id]
  );
  return access.rows.length > 0;
}

async function hasGameAccess(user, gameId) {
  if (!user || !gameId) return false;
  if (user.role === 'superadmin') return true;

  const pool = require('../config/database');
  const gameRes = await pool.query(
    'SELECT tournament_id FROM games WHERE id = $1',
    [gameId]
  );
  if (gameRes.rows.length === 0) return null;
  return hasTournamentAccess(user, gameRes.rows[0].tournament_id);
}

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ')
    ? authHeader.slice(7)
    : null;

  if (!token) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Недействительный токен' });
  }

  if (decoded.scope === 'obs_dock') {
    return res.status(403).json({ error: 'Токен предназначен только для OBS Dock' });
  }

  try {
    const freshUser = await fetchFreshUserById(decoded.id);
    if (!freshUser) {
      return res.status(401).json({ error: 'Пользователь не найден' });
    }
    if (!freshUser.is_active) {
      return res.status(403).json({ error: 'Аккаунт деактивирован' });
    }
    req.user = {
      id: freshUser.id,
      username: freshUser.username,
      role: freshUser.role,
      subscription_until: freshUser.subscription_until,
      is_active: freshUser.is_active,
      scope: 'full'
    };
    next();
  } catch (error) {
    console.error('Auth DB verification error:', error);
    return res.status(500).json({ error: 'Ошибка проверки учётной записи' });
  }
}

function requireSuperadmin(req, res, next) {
  if (!req.user || req.user.role !== 'superadmin') {
    return res.status(403).json({ error: 'Доступ запрещён' });
  }
  next();
}

async function requireActiveSubscription(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Требуется авторизация' });
  }
  if (req.user.role === 'superadmin') {
    return next();
  }

  try {
    // Если requireAuth уже загрузил свежие поля из БД в рамках этого запроса — используем их, иначе проверяем БД
    let user = req.user;
    if (user.is_active === undefined || user.subscription_until === undefined) {
      user = await fetchFreshUserById(req.user.id);
      if (!user) return res.status(401).json({ error: 'Пользователь не найден' });
    }
    if (!user.is_active) {
      return res.status(403).json({ error: 'Аккаунт деактивирован' });
    }
    if (isSubscriptionExpired(user)) {
      return res.status(403).json({ error: 'Подписка истекла' });
    }
    next();
  } catch (error) {
    console.error('Subscription check error:', error);
    res.status(500).json({ error: 'Ошибка проверки подписки' });
  }
}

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

// Удаляет секретные токены внешних сервисов из overlay_settings перед отдачей в HTTP/WebSocket
function stripOverlaySecrets(overlaySettings, { includeHasFlag = false } = {}) {
  if (!overlaySettings || typeof overlaySettings !== 'object' || Array.isArray(overlaySettings)) {
    return includeHasFlag ? { has_da_token: false } : {};
  }
  const copy = { ...overlaySettings };
  const hasDaToken = Boolean(typeof copy.da_token === 'string' && copy.da_token.trim().length > 0);
  delete copy.da_token;
  if (includeHasFlag) {
    copy.has_da_token = hasDaToken;
  }
  return copy;
}

function sanitizePublicTournamentRow(row) {
  if (!row || typeof row !== 'object') return row;
  const safe = { ...row };
  delete safe.owner_id;
  delete safe.owner_username;
  safe.overlay_settings = stripOverlaySecrets(row.overlay_settings, { includeHasFlag: false });
  return safe;
}

function sanitizeAdminTournamentRow(row) {
  if (!row || typeof row !== 'object') return row;
  const safe = { ...row };
  safe.overlay_settings = stripOverlaySecrets(row.overlay_settings, { includeHasFlag: true });
  return safe;
}

// Встроенный лёгкий in-memory rate limiter с автоочисткой окна
function createRateLimiter({ windowMs = 60000, max = 15, keyFn = null, errorMessage = 'Слишком много запросов. Повторите позже.' } = {}) {
  const hits = new Map();
  const cleanupInterval = Math.max(30000, windowMs);
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of hits.entries()) {
      if (now >= entry.resetAt) hits.delete(k);
    }
  }, cleanupInterval);
  if (timer && typeof timer.unref === 'function') timer.unref();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const rawKey = typeof keyFn === 'function'
      ? keyFn(req)
      : String(req.ip || req.socket?.remoteAddress || 'unknown');
    const key = String(rawKey || 'unknown').slice(0, 180);
    let entry = hits.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;
    if (entry.count > max) {
      const retrySec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      return res.status(429).json({ error: errorMessage });
    }
    next();
  };
}

module.exports = {
  JWT_SECRET,
  generateToken,
  generateObsDockToken,
  verifyActiveUserToken,
  resolveOptionalUserFromRequest,
  hasTournamentAccess,
  hasGameAccess,
  requireAuth,
  requireSuperadmin,
  requireActiveSubscription,
  requireTournamentOwner,
  requireGameTournamentAccess,
  stripOverlaySecrets,
  sanitizePublicTournamentRow,
  sanitizeAdminTournamentRow,
  createRateLimiter
};
