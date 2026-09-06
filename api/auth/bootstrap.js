// One-time setup endpoint. Creates the first admin account.
// Protected by SETUP_SECRET (a Vercel env var only you know) so a random visitor
// can't call this and create their own admin account. After you've created your
// account, delete this file (or unset SETUP_SECRET) — it's not needed again.
const { sql } = require('../../lib/db');
const { hashPassword, validatePasswordStrength } = require('../../lib/auth');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { setupSecret, username, password } = req.body || {};

  if (!process.env.SETUP_SECRET) {
    return res.status(403).json({ error: 'Setup is disabled (SETUP_SECRET not configured).' });
  }
  if (setupSecret !== process.env.SETUP_SECRET) {
    return res.status(403).json({ error: 'Invalid setup secret.' });
  }
  const existing = await sql`SELECT id FROM admin_accounts LIMIT 1`;
  if (existing.length > 0) {
    return res.status(409).json({ error: 'An admin account already exists. Use the login screen instead.' });
  }
  if (!username || String(username).trim().length < 3) {
    return res.status(400).json({ error: 'Username must be at least 3 characters.' });
  }
  if (!validatePasswordStrength(password)) {
    return res.status(400).json({ error: 'Password must be 10+ characters with upper, lower, number, and symbol.' });
  }
  const hash = await hashPassword(password);
  await sql`INSERT INTO admin_accounts (username, password_hash) VALUES (${String(username).trim()}, ${hash})`;
  res.status(201).json({ ok: true });
};
