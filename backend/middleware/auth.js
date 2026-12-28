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

async function hasDelegatedActiveAssignment(userId) {
  const pool = require('../config/database');
  const r = await pool.query(
    `SELECT 1
     FROM tournament_access ta
     INNER JOIN tournaments t ON t.id = ta.tournament_id
     LEFT JOIN organizations o ON o.id = t.organization_id
     LEFT JOIN users uo ON uo.id = t.owner_id
     WHERE ta.user_id = $1
       AND (COALESCE(t.total_tables, 1) >= 2 OR o.plan_tier IN ('club', 'federation'))
       AND (uo.role = 'superadmin' OR uo.subscription_until IS NULL OR uo.subscription_until >= NOW() OR (o.subscription_until IS NOT NULL AND o.subscription_until >= NOW()))
     LIMIT 1`,
    [userId]
  );
  if (r.rows.length > 0) return true;
  const om = await pool.query(
    `SELECT 1 FROM organization_members om
     INNER JOIN organizations o ON o.id = om.organization_id
     WHERE om.user_id = $1 AND o.plan_tier IN ('club', 'federation')
       AND (o.subscription_until IS NULL OR o.subscription_until >= NOW())
     LIMIT 1`,
    [userId]
  );
  return om.rows.length > 0;
}

async function verifyActiveUserToken(token) {
  if (!token) return null;
  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await fetchFreshUserById(decoded.id);
    if (!user || !user.is_active) return null;
    if (isSubscriptionExpired(user) && !(await hasDelegatedActiveAssignment(user.id))) return null;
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

// Вычисляет эффективную роль пользователя на турнире ('owner' | 'manager' | 'judge' | 'caster' | null)
// и проверяет тарифное правило командного доступа (Клубная подписка ИЛИ турнир на 2+ стола).
async function resolveTournamentRole(user, tournamentId) {
  if (!user || !tournamentId) return { exists: false, role: null, subscriptionValid: false };
  const pool = require('../config/database');
  const tRes = await pool.query(
    `SELECT t.id, t.owner_id, COALESCE(t.total_tables, 1)::int AS total_tables,
            t.organization_id, o.plan_tier, o.subscription_until AS org_sub_until,
            uo.subscription_until AS owner_sub_until, uo.role AS owner_sys_role
     FROM tournaments t
     LEFT JOIN organizations o ON o.id = t.organization_id
     LEFT JOIN users uo ON uo.id = t.owner_id
     WHERE t.id = $1`,
    [tournamentId]
  );
  if (tRes.rows.length === 0) return { exists: false, role: null, subscriptionValid: false };
  const row = tRes.rows[0];
  if (user.role === 'superadmin') return { exists: true, role: 'owner', subscriptionValid: true, tournament: row };

  const now = new Date();
  const ownerActive = row.owner_sys_role === 'superadmin'
    || (!row.owner_sub_until || new Date(row.owner_sub_until) >= now)
    || (row.org_sub_until && new Date(row.org_sub_until) >= now);

  if (row.owner_id === user.id) {
    const selfOk = !isSubscriptionExpired(user) || (row.org_sub_until && new Date(row.org_sub_until) >= now);
    return { exists: true, role: 'owner', subscriptionValid: Boolean(selfOk), tournament: row };
  }

  let staffRole = null;
  let assignedTables = null;
  if (row.organization_id) {
    const om = await pool.query(
      'SELECT role FROM organization_members WHERE organization_id = $1 AND user_id = $2',
      [row.organization_id, user.id]
    );
    if (om.rows.length > 0) {
      const r = om.rows[0].role;
      staffRole = r === 'owner' ? 'owner' : (r === 'admin' ? 'manager' : r);
    }
  }
  const ta = await pool.query(
    'SELECT COALESCE(access_role, $3) AS access_role, assigned_tables FROM tournament_access WHERE tournament_id = $1 AND user_id = $2',
    [tournamentId, user.id, 'manager']
  );
  if (ta.rows.length > 0) {
    const rank = { owner: 4, manager: 3, judge: 2, caster: 1 };
    const tr = ta.rows[0].access_role || 'manager';
    if (!staffRole || (rank[tr] || 0) > (rank[staffRole] || 0)) staffRole = tr;
    assignedTables = ta.rows[0].assigned_tables || null;
  }

  if (!staffRole) return { exists: true, role: null, subscriptionValid: false, tournament: row };
  if (staffRole === 'owner') return { exists: true, role: 'owner', subscriptionValid: ownerActive, tournament: row };

  // Коммерческое правило п.6: бесплатные приглашённые судьи/кастеры работают, если у организации Клубный/Федеративный тариф
  // ИЛИ турнир многостоловый (2+ стола) при активной подписке организатора (либо у самого судьи есть своя активная подписка).
  const teamPlanAllowed = (row.plan_tier === 'club' || row.plan_tier === 'federation' || row.total_tables >= 2);
  const staffSubOk = ownerActive && (teamPlanAllowed || !isSubscriptionExpired(user));
  return { exists: true, role: staffRole, assignedTables, subscriptionValid: Boolean(staffSubOk), tournament: row };
}

async function hasTournamentAccess(user, tournamentId, allowedRoles = null) {
  if (!user || !tournamentId) return false;
  const info = await resolveTournamentRole(user, tournamentId);
  if (!info.exists) return null;
  if (!info.role || !info.subscriptionValid) return false;
  if (Array.isArray(allowedRoles) && allowedRoles.length > 0) {
    return allowedRoles.includes(info.role);
  }
  return true;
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
      // Если запрос идёт в конкретный турнир или игру, проверяем командный доступ по тарифу организации / 2+ столам
      const tid = req.params?.tournamentId || (req.baseUrl?.includes('/tournaments') ? req.params?.id : null) || req.body?.tournament_id || req.body?.tournamentId;
      const gid = req.baseUrl?.includes('/games') ? req.params?.id : null;
      let delegatedOk = false;
      if (tid) {
        const info = await resolveTournamentRole(user, tid);
        delegatedOk = Boolean(info.role && info.subscriptionValid);
      } else if (gid) {
        const pool = require('../config/database');
        const gr = await pool.query('SELECT tournament_id FROM games WHERE id = $1', [gid]);
        if (gr.rows[0]?.tournament_id) {
          const info = await resolveTournamentRole(user, gr.rows[0].tournament_id);
          delegatedOk = Boolean(info.role && info.subscriptionValid);
        }
      } else if (req.method === 'GET' && req.baseUrl?.includes('/tournaments')) {
        delegatedOk = await hasDelegatedActiveAssignment(user.id);
      }
      if (!delegatedOk) {
        return res.status(403).json({ error: 'Подписка истекла' });
      }
    }
    next();
  } catch (error) {
    console.error('Subscription check error:', error);
    res.status(500).json({ error: 'Ошибка проверки подписки' });
  }
}

function requireTournamentRole(allowedRoles) {
  return async function tournamentRoleMiddleware(req, res, next) {
    if (req.user.role === 'superadmin') {
      req.tournamentRole = 'owner';
      return next();
    }
    const tournamentId = req.params.id || req.params.tournamentId || req.body?.tournament_id;
    if (!tournamentId) return next();
    try {
      const info = await resolveTournamentRole(req.user, tournamentId);
      if (!info.exists) return res.status(404).json({ error: 'Турнир не найден' });
      if (!info.role || !info.subscriptionValid || (Array.isArray(allowedRoles) && !allowedRoles.includes(info.role))) {
        return res.status(403).json({ error: 'Недостаточно прав для этого действия на турнире' });
      }
      req.tournamentRole = info.role;
      next();
    } catch (error) {
      console.error('Tournament role check error:', error);
      res.status(500).json({ error: 'Ошибка проверки доступа' });
    }
  };
}

const requireTournamentOwner = requireTournamentRole(['owner', 'manager']);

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
  resolveTournamentRole,
  hasDelegatedActiveAssignment,
  hasTournamentAccess,
  hasGameAccess,
  requireAuth,
  requireSuperadmin,
  requireActiveSubscription,
  requireTournamentRole,
  requireTournamentOwner,
  requireGameTournamentAccess,
  stripOverlaySecrets,
  sanitizePublicTournamentRow,
  sanitizeAdminTournamentRow,
  createRateLimiter
};
