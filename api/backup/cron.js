// Triggered on a schedule by Vercel Cron (configured in vercel.json).
// Vercel signs cron requests with a bearer token you set as CRON_SECRET —
// this is what stands in for "admin session" here, since no human is logged in.
const { sql } = require('../../lib/db');
const { encryptJson } = require('../../lib/crypto');
const { uploadBackup, deleteBackupFile } = require('../../lib/googleDrive');

module.exports = async (req, res) => {
  const auth = req.headers.authorization || '';
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  const settingsRows = await sql`SELECT auto_backup_enabled, auto_backup_retain FROM app_settings WHERE id = true`;
  if (!settingsRows[0]?.auto_backup_enabled) {
    return res.status(200).json({ skipped: true, reason: 'Automatic backups are disabled in Settings.' });
  }

  try {
    const [members, payments, settings] = await Promise.all([
      sql`SELECT * FROM members ORDER BY id`,
      sql`SELECT p.*, m.member_id AS member_code FROM payments p JOIN members m ON m.id = p.member_id ORDER BY p.id`,
      sql`SELECT gym_name, gym_address, gym_mobile, default_fee, default_plan, receipt_prefix, currency_symbol,
          payment_modes, father_name_required, expiring_soon_days, member_seq, receipt_seq FROM app_settings WHERE id = true`,
    ]);
    const snapshot = { schema_version: 1, created_at: new Date().toISOString(), members, payments, settings: settings[0] };
    const encrypted = encryptJson(snapshot);
    const filename = `Backup_auto_${new Date().toISOString().slice(0, 10)}.enc`;
    const uploadResult = await uploadBackup(filename, encrypted);
    await sql`INSERT INTO backups (drive_file_id, type, size_bytes, status) VALUES (${uploadResult.fileId}, 'automatic', ${uploadResult.size}, 'success')`;

    const retain = settingsRows[0].auto_backup_retain || 30;
    const old = await sql`SELECT id, drive_file_id FROM backups WHERE status = 'success' ORDER BY created_at DESC OFFSET ${retain}`;
    for (const b of old) {
      if (b.drive_file_id) await deleteBackupFile(b.drive_file_id);
      await sql`DELETE FROM backups WHERE id = ${b.id}`;
    }
    res.status(200).json({ ok: true });
  } catch (e) {
    await sql`INSERT INTO backups (type, status, error) VALUES ('automatic', 'failed', ${String(e.message || e)})`;
    res.status(500).json({ error: String(e.message || e) });
  }
};
