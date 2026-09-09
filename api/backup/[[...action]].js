// api/backup/[[...action]].js
// Combines create, list, restore, cron, and the two Google OAuth endpoints into one
// function. Google's OAuth redirect URI still points at the literal URL
// /api/backup/google-callback — that URL is unchanged, only the file behind it moved.
const { Readable } = require('stream');
const { sql } = require('../../lib/db');
const { withAuth, requireSession, verifyPassword } = require('../../lib/auth');
const { encryptJson, decryptJson } = require('../../lib/crypto');
const { uploadBackup, downloadBackup, deleteBackupFile, getAuthUrl, exchangeCodeAndStore } = require('../../lib/googleDrive');
const { logAction } = require('../../lib/audit');

async function buildSnapshot() {
  const [members, payments, attendance, settings] = await Promise.all([
    sql`SELECT * FROM members ORDER BY id`,
    sql`SELECT p.*, m.member_id AS member_code FROM payments p JOIN members m ON m.id = p.member_id ORDER BY p.id`,
    sql`SELECT a.*, m.member_id AS member_code FROM attendance a JOIN members m ON m.id=a.member_id ORDER BY a.id`,
    sql`SELECT gym_name, gym_address, gym_mobile, default_fee, default_plan, receipt_prefix, currency_symbol,
        payment_modes, father_name_required, expiring_soon_days, member_seq, receipt_seq FROM app_settings WHERE id = true`,
  ]);
  return { schema_version: 2, created_at: new Date().toISOString(), members, payments, attendance, settings: settings[0] };
}
async function pruneOldBackups(retain) {
  const old = await sql`SELECT id, drive_file_id FROM backups WHERE status = 'success' AND type IN ('manual','automatic') ORDER BY created_at DESC OFFSET ${retain}`;
  for (const b of old) {
    if (b.drive_file_id) await deleteBackupFile(b.drive_file_id);
    await sql`DELETE FROM backups WHERE id = ${b.id}`;
  }
}

const handleCreate = withAuth(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const type = (req.body && req.body.type) || 'manual';
  let snapshot;
  try { snapshot = await buildSnapshot(); }
  catch (e) { return res.status(500).json({ error: 'Could not read data to back up. Your cloud database data has not been affected.' }); }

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

const handleExport = withAuth(async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const snapshot = await buildSnapshot();
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Content-Type','application/json; charset=utf-8');
    return res.status(200).json({ ...snapshot, export_type:'full-server-export' });
  } catch (e) {
    console.error('full export failed:', e);
    return res.status(500).json({ error: 'Could not build the full server-side export. Your database was not changed.' });
  }
});

const handleList = withAuth(async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const rows = await sql`SELECT id, type, size_bytes, status, error, created_at FROM backups ORDER BY created_at DESC LIMIT 100`;
  res.status(200).json(rows);
});

const handleRestore = withAuth(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { backupId, currentPassword } = req.body || {};
  if (!backupId || !currentPassword) return res.status(400).json({ error: 'backupId and currentPassword are required.' });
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

  const currentSnapshot = {
    schema_version: 2, created_at: new Date().toISOString(),
    members: await sql`SELECT * FROM members ORDER BY id`,
    payments: await sql`SELECT p.*, m.member_id AS member_code FROM payments p JOIN members m ON m.id = p.member_id ORDER BY p.id`,
    attendance: await sql`SELECT a.*, m.member_id AS member_code FROM attendance a JOIN members m ON m.id=a.member_id ORDER BY a.id`,
    settings: (await sql`SELECT * FROM app_settings WHERE id = true`)[0],
  };
  try {
    const encrypted = encryptJson(currentSnapshot);
    const upload = await uploadBackup(`Backup_pre-restore-safety_${Date.now()}.enc`, encrypted);
    await sql`INSERT INTO backups (drive_file_id, type, size_bytes, status) VALUES (${upload.fileId}, 'pre-restore-safety', ${upload.size}, 'success')`;
  } catch (e) {
    return res.status(502).json({ error: 'Could not create a safety backup before restoring, so the restore was cancelled. Your live database was not touched.' });
  }

  try {
    await sql.transaction([sql`DELETE FROM payments`, sql`DELETE FROM members`]);
    for (const m of snapshot.members) {
      await sql`INSERT INTO members (member_id, full_name, father_name, mother_name, mobile, email, photo_url,
          last_expiry_reminder_sent, last_payment_reminder_sent, address, occupation, registration_date, membership_start_date,
          membership_end_date, membership_plan, manual_status, archived, notes, created_at, updated_at)
        VALUES (${m.member_id}, ${m.full_name}, ${m.father_name}, ${m.mother_name}, ${m.mobile}, ${m.email || null}, ${m.photo_url || null},
          ${m.last_expiry_reminder_sent || null}, ${m.last_payment_reminder_sent || null}, ${m.address}, ${m.occupation}, ${m.registration_date},
          ${m.membership_start_date}, ${m.membership_end_date}, ${m.membership_plan}, ${m.manual_status}, ${m.archived}, ${m.notes}, ${m.created_at}, ${m.updated_at})`;
    }
    for (const p of snapshot.payments) {
      const memberRow = (await sql`SELECT id FROM members WHERE member_id = ${p.member_code}`)[0];
      if (!memberRow) continue;
      await sql`INSERT INTO payments (payment_id, receipt_number, member_id, payment_date, payment_month, payment_year,
          membership_plan, fee_amount, amount_paid, balance, payment_mode, payment_status, voided, edit_history, notes, created_at, updated_at)
        VALUES (${p.payment_id}, ${p.receipt_number}, ${memberRow.id}, ${p.payment_date}, ${p.payment_month}, ${p.payment_year},
          ${p.membership_plan}, ${p.fee_amount}, ${p.amount_paid}, ${p.balance}, ${p.payment_mode}, ${p.payment_status},
          ${p.voided}, ${JSON.stringify(p.edit_history || [])}, ${p.notes}, ${p.created_at}, ${p.updated_at})`;
    }
    for (const a of (snapshot.attendance || [])) {
      const memberRow = (await sql`SELECT id FROM members WHERE member_id = ${a.member_code}`)[0];
      if (!memberRow) continue;
      await sql`INSERT INTO attendance (member_id, attendance_date, check_in, check_out, status, method, notes, created_at, updated_at)
        VALUES (${memberRow.id}, ${a.attendance_date}, ${a.check_in || null}, ${a.check_out || null}, ${a.status || 'present'}, ${a.method || 'manual'}, ${a.notes || ''}, ${a.created_at || new Date()}, ${a.updated_at || new Date()})
        ON CONFLICT (member_id, attendance_date) DO UPDATE SET check_in=EXCLUDED.check_in, check_out=EXCLUDED.check_out,
          status=EXCLUDED.status, method=EXCLUDED.method, notes=EXCLUDED.notes, updated_at=EXCLUDED.updated_at`;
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
    return res.status(500).json({ error: 'Restore failed partway through. A safety backup of your pre-restore data was already saved to Google Drive — contact support before making further changes.' });
  }
  await logAction(req.adminId, 'backup_restored', 'backup', backupId, { members: snapshot.members.length, payments: snapshot.payments.length }, req);
  res.status(200).json({ ok: true, restored: { members: snapshot.members.length, payments: snapshot.payments.length } });
});

async function handleGoogleAuth(req, res) {
  const adminId = await requireSession(req);
  if (!adminId) return res.status(401).json({ error: 'Not authenticated.' });
  const state = Buffer.from(JSON.stringify({ adminId })).toString('base64url');
  res.writeHead(302, { Location: getAuthUrl(state) });
  res.end();
}

async function handleGoogleCallback(req, res) {
  const { code, error, state } = req.query;
  if (error) { res.writeHead(302, { Location: '/?drive=denied' }); return res.end(); }
  let adminId = null;
  try { adminId = JSON.parse(Buffer.from(state, 'base64url').toString()).adminId; } catch {}
  try {
    await exchangeCodeAndStore(code);
    await logAction(adminId, 'google_drive_connected', 'app_settings', null, {}, req);
    res.writeHead(302, { Location: '/?drive=connected' });
  } catch (e) {
    res.writeHead(302, { Location: '/?drive=error' });
  }
  res.end();
}

async function handleCron(req, res) {
  const auth = req.headers.authorization || '';
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) return res.status(401).json({ error: 'Unauthorized.' });
  const settingsRows = await sql`SELECT auto_backup_enabled, auto_backup_retain, auto_backup_freq FROM app_settings WHERE id = true`;
  if (!settingsRows[0]?.auto_backup_enabled) return res.status(200).json({ skipped: true, reason: 'Automatic backups are disabled in Settings.' });
  const freq=settingsRows[0].auto_backup_freq || 'daily';
  const latest=(await sql`SELECT created_at FROM backups WHERE type='automatic' AND status='success' ORDER BY created_at DESC LIMIT 1`)[0];
  if(latest){
    const ageMs=Date.now()-new Date(latest.created_at).getTime();
    const minAgeMs=freq==='monthly'?27*86400000:freq==='weekly'?6*86400000:20*3600000;
    if(ageMs < minAgeMs) return res.status(200).json({skipped:true,reason:`${freq} automatic backup is not due yet.`});
  }
  try {
    const snapshot = await buildSnapshot();
    const encrypted = encryptJson(snapshot);
    const filename = `Backup_auto_${new Date().toISOString().slice(0, 10)}.enc`;
    const uploadResult = await uploadBackup(filename, encrypted);
    await sql`INSERT INTO backups (drive_file_id, type, size_bytes, status) VALUES (${uploadResult.fileId}, 'automatic', ${uploadResult.size}, 'success')`;
    await pruneOldBackups(settingsRows[0].auto_backup_retain || 30);
    res.status(200).json({ ok: true });
  } catch (e) {
    await sql`INSERT INTO backups (type, status, error) VALUES ('automatic', 'failed', ${String(e.message || e)})`;
    res.status(500).json({ error: String(e.message || e) });
  }
}

function getAction(req) {
  const path = (req.url || '').split('?')[0];
  const segments = path.split('/').filter(Boolean); // ['api','backup','create']
  return segments[2];
}

module.exports = async (req, res) => {
  const action = getAction(req);
  switch (action) {
    case 'create': return handleCreate(req, res);
    case 'list': return handleList(req, res);
    case 'export': return handleExport(req, res);
    case 'restore': return handleRestore(req, res);
    case 'google-auth': return handleGoogleAuth(req, res);
    case 'google-callback': return handleGoogleCallback(req, res);
    case 'cron': return handleCron(req, res);
    default: return res.status(404).json({ error: 'Not found.' });
  }
};
