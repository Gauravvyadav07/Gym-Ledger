// api/auth/[[...action]].js
// Combines login, logout, session-check, and bootstrap into a single serverless
// function. Vercel's Hobby plan caps a deployment at 12 serverless functions, and
// this app originally had 17 one-per-route files, so related routes are grouped
// here. The URLs the frontend calls are unchanged: /api/auth/login still works
// exactly as before — Vercel routes it into this file with action = ['login'].
const { sql } = require('../../lib/db');
const { attemptLogin, createSessionCookie, clearSessionCookie, requireSession, hashPassword, validatePasswordStrength } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');

async function handleLogin(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Username and password are required.' });

  const result = await attemptLogin(String(username).trim(), String(password));
  if (!result.ok) {
    await logAction(null, 'login_failed', 'admin_account', null, { username }, req);
    if (result.reason === 'locked') return res.status(423).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }
  res.setHeader('Set-Cookie', await createSessionCookie(result.account.id));
  await logAction(result.account.id, 'login_success', 'admin_account', result.account.id, {}, req);
  res.status(200).json({ ok: true });
}

async function handleLogout(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const adminId = await requireSession(req);
  res.setHeader('Set-Cookie', clearSessionCookie());
  if (adminId) await logAction(adminId, 'logout', 'admin_account', adminId, {}, req);
  res.status(200).json({ ok: true });
}

async function handleSession(req, res) {
  const adminId = await requireSession(req);
  res.status(200).json({ loggedIn: !!adminId });
}

async function handleBootstrap(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { setupSecret, username, password } = req.body || {};
  if (!process.env.SETUP_SECRET) return res.status(403).json({ error: 'Setup is disabled (SETUP_SECRET not configured).' });
  if (setupSecret !== process.env.SETUP_SECRET) return res.status(403).json({ error: 'Invalid setup secret.' });
  const existing = await sql`SELECT id FROM admin_accounts LIMIT 1`;
  if (existing.length > 0) return res.status(409).json({ error: 'An admin account already exists. Use the login screen instead.' });
  if (!username || String(username).trim().length < 3) return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  if (!validatePasswordStrength(password)) return res.status(400).json({ error: 'Password must be 10+ characters with upper, lower, number, and symbol.' });
  const hash = await hashPassword(password);
  await sql`INSERT INTO admin_accounts (username, password_hash) VALUES (${String(username).trim()}, ${hash})`;
  res.status(201).json({ ok: true });
}

function getAction(req) {
  // Parse the path ourselves rather than relying on req.query.action, since that
  // wasn't reliably populated for this optional-catch-all route in testing.
  const path = (req.url || '').split('?')[0];
  const segments = path.split('/').filter(Boolean); // ['api','auth','login']
  return segments[2]; // after 'api' and 'auth'
}

module.exports = async (req, res) => {
  const action = getAction(req);
  switch (action) {
    case 'login': return handleLogin(req, res);
    case 'logout': return handleLogout(req, res);
    case 'session': return handleSession(req, res);
    case 'bootstrap': return handleBootstrap(req, res);
    default: return res.status(404).json({ error: 'Not found.' });
  }
};
