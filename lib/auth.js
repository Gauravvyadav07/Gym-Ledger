// lib/auth.js
// All password handling and session verification happens here, server-side only.
const bcrypt = require('bcryptjs');
const { SignJWT, jwtVerify } = require('jose');
const { sql } = require('./db');

const SESSION_COOKIE = 'gym_session';
const SESSION_TTL_SECONDS = 30 * 60;       // 30 min sliding session
const INACTIVITY_TTL_SECONDS = 30 * 60;    // re-auth required after this idle time
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

function getJwtSecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error('AUTH_SECRET env var must be set to a random string of at least 32 characters.');
  }
  return new TextEncoder().encode(secret);
}

const PASSWORD_RULE = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{10,}$/;
function validatePasswordStrength(pw) {
  return typeof pw === 'string' && PASSWORD_RULE.test(pw);
}

async function hashPassword(plain) {
  return bcrypt.hash(plain, 12);
}
async function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

async function attemptLogin(username, password) {
  const rows = await sql`SELECT * FROM admin_accounts WHERE username = ${username} LIMIT 1`;
  const account = rows[0];
  // Always compare against something to keep timing roughly constant whether or not the username exists.
  const dummyHash = '$2a$12$C6UzMDM.H6dfI/f/IKcEeOgOb5f2h6JgW6b6b6b6b6b6b6b6b6b6b';
  if (!account) {
    await bcrypt.compare(password, dummyHash);
    return { ok: false, reason: 'invalid' };
  }
  if (account.locked_until && new Date(account.locked_until) > new Date()) {
    return { ok: false, reason: 'locked', lockedUntil: account.locked_until };
  }
  const valid = await verifyPassword(password, account.password_hash);
  if (!valid) {
    const attempts = account.failed_attempts + 1;
    const lock = attempts >= MAX_FAILED_ATTEMPTS;
    if (lock) {
      const lockedUntil = new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString();
      await sql`UPDATE admin_accounts SET failed_attempts = ${attempts}, locked_until = ${lockedUntil} WHERE id = ${account.id}`;
    } else {
      await sql`UPDATE admin_accounts SET failed_attempts = ${attempts} WHERE id = ${account.id}`;
    }
    return { ok: false, reason: lock ? 'locked' : 'invalid' };
  }
  await sql`UPDATE admin_accounts SET failed_attempts = 0, locked_until = NULL WHERE id = ${account.id}`;
  return { ok: true, account };
}

async function createSessionCookie(accountId) {
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({ sub: String(accountId), iat: now })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt(now)
    .setExpirationTime(now + SESSION_TTL_SECONDS)
    .sign(getJwtSecret());
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

function clearSessionCookie() {
  return `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Strict; Max-Age=0`;
}

function parseCookies(header) {
  const out = {};
  (header || '').split(';').forEach((part) => {
    const [k, ...v] = part.trim().split('=');
    if (k) out[k] = decodeURIComponent(v.join('='));
  });
  return out;
}

/** Verifies the session cookie on an incoming request. Returns the account id or null. */
async function requireSession(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE];
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getJwtSecret());
    const idleSeconds = Math.floor(Date.now() / 1000) - payload.iat;
    if (idleSeconds > INACTIVITY_TTL_SECONDS) return null;
    return Number(payload.sub);
  } catch {
    return null;
  }
}

/** Wrap an API handler so it 401s unauthenticated requests before any DB access. */
function withAuth(handler) {
  return async (req, res) => {
    const adminId = await requireSession(req);
    if (!adminId) {
      res.status(401).json({ error: 'Not authenticated.' });
      return;
    }
    req.adminId = adminId;
    return handler(req, res);
  };
}

module.exports = {
  hashPassword,
  verifyPassword,
  validatePasswordStrength,
  attemptLogin,
  createSessionCookie,
  clearSessionCookie,
  requireSession,
  withAuth,
};
