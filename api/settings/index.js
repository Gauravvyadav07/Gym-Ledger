const { sql } = require('../../lib/db');
const { withAuth } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');

module.exports = withAuth(async (req, res) => {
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
        auto_backup_retain = ${Math.max(1, Math.min(365, Number(d.auto_backup_retain) || 30))},
        auto_backup_freq = ${['daily','weekly','monthly'].includes(d.auto_backup_freq) ? d.auto_backup_freq : 'daily'}, updated_at = now()
      WHERE id = true`;
    await logAction(req.adminId, 'settings_changed', 'app_settings', null, {}, req);
    return res.status(200).json({ ok: true });
  }
  res.status(405).json({ error: 'Method not allowed' });
});
