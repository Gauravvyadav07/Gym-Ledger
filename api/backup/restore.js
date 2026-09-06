const { sql } = require('../../lib/db');
const { withAuth, verifyPassword } = require('../../lib/auth');
const { decryptJson, encryptJson } = require('../../lib/crypto');
const { downloadBackup, uploadBackup } = require('../../lib/googleDrive');
const { logAction } = require('../../lib/audit');

module.exports = withAuth(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { backupId, currentPassword } = req.body || {};
  if (!backupId || !currentPassword) return res.status(400).json({ error: 'backupId and currentPassword are required.' });

  // Re-authentication required for a destructive action, per Part 18.
  const acctRows = await sql`SELECT * FROM admin_accounts WHERE id = ${req.adminId}`;
  if (!acctRows[0] || !(await verifyPassword(currentPassword, acctRows[0].password_hash))) {
    return res.status(401).json({ error: 'Password is incorrect. Restore was not performed.' });
  }

  const backupRows = await sql`SELECT * FROM backups WHERE id = ${backupId} AND status = 'success'`;
  const backupRow = backupRows[0];
  if (!backupRow) return res.status(404).json({ error: 'Backup not found.' });

  let snapshot;
  try {
    const encrypted = await downloadBackup(backupRow.drive_file_id);
    snapshot = decryptJson(encrypted);
  } catch (e) {
    return res.status(502).json({ error: 'Could not download or decrypt that backup. Your live database was not touched.' });
  }
  if (!snapshot || !Array.isArray(snapshot.members) || !Array.isArray(snapshot.payments)) {
    return res.status(400).json({ error: 'That backup file does not look valid. Restore was not performed.' });
  }

  // Step 1: safety backup of current state before touching anything.
  const currentSnapshot = {
    schema_version: 1,
    created_at: new Date().toISOString(),
    members: await sql`SELECT * FROM members ORDER BY id`,
    payments: await sql`SELECT p.*, m.member_id AS member_code FROM payments p JOIN members m ON m.id = p.member_id ORDER BY p.id`,
    settings: (await sql`SELECT * FROM app_settings WHERE id = true`)[0],
  };
  try {
    const encrypted = encryptJson(currentSnapshot);
    const upload = await uploadBackup(`Backup_pre-restore-safety_${Date.now()}.enc`, encrypted);
    await sql`INSERT INTO backups (drive_file_id, type, size_bytes, status) VALUES (${upload.fileId}, 'pre-restore-safety', ${upload.size}, 'success')`;
  } catch (e) {
    return res.status(502).json({ error: 'Could not create a safety backup before restoring, so the restore was cancelled. Your live database was not touched.' });
  }

  // Step 2: replace members and payments transactionally.
  try {
    await sql.transaction([
      sql`DELETE FROM payments`,
      sql`DELETE FROM members`,
    ]);
    for (const m of snapshot.members) {
      await sql`INSERT INTO members (member_id, full_name, father_name, mother_name, mobile, address, occupation,
          registration_date, membership_start_date, membership_end_date, membership_plan, manual_status, archived, notes, created_at, updated_at)
        VALUES (${m.member_id}, ${m.full_name}, ${m.father_name}, ${m.mother_name}, ${m.mobile}, ${m.address}, ${m.occupation},
          ${m.registration_date}, ${m.membership_start_date}, ${m.membership_end_date}, ${m.membership_plan}, ${m.manual_status},
          ${m.archived}, ${m.notes}, ${m.created_at}, ${m.updated_at})`;
    }
    for (const p of snapshot.payments) {
      // Match on the human-readable member_id ("GYM-0004"), since numeric ids are regenerated on restore.
      const memberRow = (await sql`SELECT id FROM members WHERE member_id = ${p.member_code}`)[0];
      if (!memberRow) continue;
      await sql`INSERT INTO payments (payment_id, receipt_number, member_id, payment_date, payment_month, payment_year,
          membership_plan, fee_amount, amount_paid, balance, payment_mode, payment_status, voided, edit_history, notes, created_at, updated_at)
        VALUES (${p.payment_id}, ${p.receipt_number}, ${memberRow.id}, ${p.payment_date}, ${p.payment_month}, ${p.payment_year},
          ${p.membership_plan}, ${p.fee_amount}, ${p.amount_paid}, ${p.balance}, ${p.payment_mode}, ${p.payment_status},
          ${p.voided}, ${JSON.stringify(p.edit_history || [])}, ${p.notes}, ${p.created_at}, ${p.updated_at})`;
    }
    if (snapshot.settings) {
      await sql`UPDATE app_settings SET
        gym_name = ${snapshot.settings.gym_name}, gym_address = ${snapshot.settings.gym_address}, gym_mobile = ${snapshot.settings.gym_mobile},
        default_fee = ${snapshot.settings.default_fee}, default_plan = ${snapshot.settings.default_plan},
        receipt_prefix = ${snapshot.settings.receipt_prefix}, currency_symbol = ${snapshot.settings.currency_symbol},
        father_name_required = ${snapshot.settings.father_name_required}, expiring_soon_days = ${snapshot.settings.expiring_soon_days},
        member_seq = ${snapshot.settings.member_seq}, receipt_seq = ${snapshot.settings.receipt_seq}
        WHERE id = true`;
    }
  } catch (e) {
    return res.status(500).json({
      error: 'Restore failed partway through. A safety backup of your pre-restore data was already saved to Google Drive — contact support before making further changes.',
    });
  }

  await logAction(req.adminId, 'backup_restored', 'backup', backupId, { members: snapshot.members.length, payments: snapshot.payments.length }, req);
  res.status(200).json({ ok: true, restored: { members: snapshot.members.length, payments: snapshot.payments.length } });
});
