const { sql } = require('../../lib/db');
const { withAuth, verifyPassword, hashPassword, validatePasswordStrength } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');

module.exports = withAuth(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { currentPassword, newUsername, newPassword, newPasswordConfirm } = req.body || {};

  const rows = await sql`SELECT * FROM admin_accounts WHERE id = ${req.adminId} LIMIT 1`;
  const account = rows[0];
  if (!account) return res.status(404).json({ error: 'Account not found.' });

  if (!currentPassword || !(await verifyPassword(currentPassword, account.password_hash))) {
    return res.status(401).json({ error: 'Current password is incorrect.' });
  }

  const updates = {};
  if (newUsername && newUsername.trim() !== account.username) {
    const clash = await sql`SELECT id FROM admin_accounts WHERE username = ${newUsername.trim()} AND id != ${account.id}`;
    if (clash.length) return res.status(409).json({ error: 'That username is already in use.' });
    updates.username = newUsername.trim();
  }
  if (newPassword) {
    if (newPassword !== newPasswordConfirm) return res.status(400).json({ error: 'New password and confirmation do not match.' });
    if (!validatePasswordStrength(newPassword)) {
      return res.status(400).json({ error: 'Password must be 10+ characters and include upper, lower, number, and symbol.' });
    }
    updates.password_hash = await hashPassword(newPassword);
  }
  if (!Object.keys(updates).length) return res.status(400).json({ error: 'Nothing to update.' });

  if (updates.username && updates.password_hash) {
    await sql`UPDATE admin_accounts SET username = ${updates.username}, password_hash = ${updates.password_hash}, updated_at = now() WHERE id = ${account.id}`;
  } else if (updates.username) {
    await sql`UPDATE admin_accounts SET username = ${updates.username}, updated_at = now() WHERE id = ${account.id}`;
  } else {
    await sql`UPDATE admin_accounts SET password_hash = ${updates.password_hash}, updated_at = now() WHERE id = ${account.id}`;
  }

  if (updates.username) await logAction(req.adminId, 'username_changed', 'admin_account', account.id, {}, req);
  if (updates.password_hash) await logAction(req.adminId, 'password_changed', 'admin_account', account.id, {}, req);

  res.status(200).json({ ok: true });
});
