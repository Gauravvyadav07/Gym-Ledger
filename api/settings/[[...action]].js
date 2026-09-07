// api/settings/[[...action]].js
// /api/settings (no further segment) -> app-level settings (gym name, defaults, etc.)
// /api/settings/account -> admin username/password change
const { sql } = require('../../lib/db');
const { withAuth, verifyPassword, hashPassword, validatePasswordStrength } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');

async function handleAppSettings(req, res) {
  if (req.method === 'GET') {
    const rows = await sql`SELECT gym_name, gym_address, gym_mobile, default_fee, default_plan, receipt_prefix,
      currency_symbol, payment_modes, father_name_required, expiring_soon_days, member_seq, receipt_seq,
      auto_backup_enabled, auto_backup_freq, auto_backup_retain, (google_refresh_token IS NOT NULL) AS google_drive_connected
      FROM app_settings WHERE id = true`;
    return res.status(200).json(rows[0]);
  }
  if (req.method === 'PUT') {
    const d = req.body || {};
    await sql`
      UPDATE app_settings SET
        gym_name = ${d.gym_name || ''}, gym_address = ${d.gym_address || ''}, gym_mobile = ${d.gym_mobile || ''},
        default_fee = ${Number(d.default_fee) || 0}, default_plan = ${d.default_plan || 'Monthly'},
        receipt_prefix = ${d.receipt_prefix || 'RCPT-'}, currency_symbol = ${d.currency_symbol || '₹'},
        father_name_required = ${!!d.father_name_required}, expiring_soon_days = ${Number(d.expiring_soon_days) || 7},
        auto_backup_enabled = ${!!d.auto_backup_enabled}, auto_backup_freq = ${d.auto_backup_freq || 'daily'},
        auto_backup_retain = ${Number(d.auto_backup_retain) || 30}, updated_at = now()
      WHERE id = true`;
    await logAction(req.adminId, 'settings_changed', 'app_settings', null, {}, req);
    return res.status(200).json({ ok: true });
  }
  res.status(405).json({ error: 'Method not allowed' });
}

async function handleAccount(req, res) {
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
    if (!validatePasswordStrength(newPassword)) return res.status(400).json({ error: 'Password must be 10+ characters and include upper, lower, number, and symbol.' });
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
}

function getAction(req) {
  const path = (req.url || '').split('?')[0];
  const segments = path.split('/').filter(Boolean); // ['api','settings'] or ['api','settings','account']
  return segments[2]; // undefined for plain /api/settings
}

module.exports = withAuth(async (req, res) => {
  const action = getAction(req);
  if (!action) return handleAppSettings(req, res);
  if (action === 'account') return handleAccount(req, res);
  res.status(404).json({ error: 'Not found.' });
});
