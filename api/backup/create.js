const { sql } = require('../../lib/db');
const { withAuth } = require('../../lib/auth');
const { encryptJson } = require('../../lib/crypto');
const { uploadBackup, deleteBackupFile } = require('../../lib/googleDrive');
const { logAction } = require('../../lib/audit');

async function buildSnapshot() {
  const [members, payments, settings] = await Promise.all([
    sql`SELECT * FROM members ORDER BY id`,
    // member_code is the human "GYM-0004" style id — payments are matched back to members
    // by this value on restore, since the internal numeric id is regenerated.
    sql`SELECT p.*, m.member_id AS member_code FROM payments p JOIN members m ON m.id = p.member_id ORDER BY p.id`,
    sql`SELECT gym_name, gym_address, gym_mobile, default_fee, default_plan, receipt_prefix, currency_symbol,
        payment_modes, father_name_required, expiring_soon_days, member_seq, receipt_seq FROM app_settings WHERE id = true`,
  ]);
  return {
    schema_version: 1,
    created_at: new Date().toISOString(),
    members,
    payments,
    settings: settings[0],
  };
}

async function pruneOldBackups(retain) {
  const old = await sql`SELECT id, drive_file_id FROM backups WHERE status = 'success' ORDER BY created_at DESC OFFSET ${retain}`;
  for (const b of old) {
    if (b.drive_file_id) await deleteBackupFile(b.drive_file_id);
    await sql`DELETE FROM backups WHERE id = ${b.id}`;
  }
}

module.exports = withAuth(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const type = (req.body && req.body.type) || 'manual';

  let snapshot;
  try {
    snapshot = await buildSnapshot();
  } catch (e) {
    // Reading failed before anything was uploaded — the live database is untouched.
    return res.status(500).json({ error: 'Could not read data to back up. Your cloud database data has not been affected.' });
  }

  let uploadResult;
  try {
    const encrypted = encryptJson(snapshot);
    const filename = `Backup_${new Date().toISOString().slice(0, 10)}_${Date.now()}.enc`;
    uploadResult = await uploadBackup(filename, encrypted);
  } catch (e) {
    await sql`INSERT INTO backups (type, status, error) VALUES (${type}, 'failed', ${String(e.message || e)})`;
    return res.status(502).json({ error: 'Backup failed. Your cloud database data has not been affected. ' + (e.message || '') });
  }

  await sql`INSERT INTO backups (drive_file_id, type, size_bytes, status) VALUES (${uploadResult.fileId}, ${type}, ${uploadResult.size}, 'success')`;
  const rows = await sql`SELECT auto_backup_retain FROM app_settings WHERE id = true`;
  await pruneOldBackups(rows[0].auto_backup_retain || 30);

  await logAction(req.adminId, 'backup_created', 'backup', uploadResult.fileId, { type, members: snapshot.members.length, payments: snapshot.payments.length }, req);
  res.status(200).json({ ok: true, message: `Backup completed successfully — ${new Date().toLocaleDateString()}` });
});
