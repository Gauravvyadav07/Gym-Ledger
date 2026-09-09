// db/import-backup.js
// Usage: DATABASE_URL=postgres://... node db/import-backup.js ./ledger-backup-2026-09-06.json
//
// This imports a JSON backup exported by the OLD app's "Backup & Export → Download full
// backup (JSON)" button. It does not delete or modify anything until it has read and
// validated the whole file. Run `db/schema.sql` against your Neon database first.
const fs = require('fs');
const { neon } = require('@neondatabase/serverless');

async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    console.error('Usage: node db/import-backup.js <path-to-backup.json>');
    process.exit(1);
  }
  if (!process.env.DATABASE_URL) {
    console.error('Set DATABASE_URL first.');
    process.exit(1);
  }
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  if (!Array.isArray(raw.members) || !Array.isArray(raw.payments)) {
    console.error('This does not look like a valid backup file (missing members/payments arrays).');
    process.exit(1);
  }

  const sql = neon(process.env.DATABASE_URL);

  console.log(`Found ${raw.members.length} members and ${raw.payments.length} payments in the backup file.`);
  console.log('Importing members...');

  const memberIdMap = {}; // old member_id string -> new numeric id
  for (const m of raw.members) {
    const rows = await sql`
      INSERT INTO members (member_id, full_name, father_name, mother_name, mobile, email, photo_url, last_expiry_reminder_sent, last_payment_reminder_sent, address, occupation,
        registration_date, membership_start_date, membership_end_date, membership_plan, manual_status, archived, notes, created_at, updated_at)
      VALUES (${m.member_id}, ${m.full_name}, ${m.father_name || ''}, ${m.mother_name || ''}, ${m.mobile}, ${m.email || null}, ${m.photo_url || null}, ${m.last_expiry_reminder_sent || null}, ${m.last_payment_reminder_sent || null}, ${m.address || ''},
        ${m.occupation || ''}, ${m.registration_date || null}, ${m.membership_start_date || null}, ${m.membership_end_date || null},
        ${m.membership_plan || 'Monthly'}, ${m.manual_status || ''}, ${!!m.archived}, ${m.notes || ''},
        ${m.created_at || new Date().toISOString()}, ${m.updated_at || new Date().toISOString()})
      ON CONFLICT (member_id) DO NOTHING
      RETURNING id, member_id`;
    if (rows[0]) memberIdMap[m.member_id] = rows[0].id;
  }

  console.log('Importing payments...');
  let imported = 0, skipped = 0;
  for (const p of raw.payments) {
    const memberDbId = memberIdMap[p.member_id];
    if (!memberDbId) { skipped++; continue; }
    await sql`
      INSERT INTO payments (payment_id, receipt_number, member_id, payment_date, payment_month, payment_year,
        membership_plan, fee_amount, amount_paid, balance, payment_mode, payment_status, voided, edit_history, notes, created_at, updated_at)
      VALUES (${p.payment_id}, ${p.receipt_number}, ${memberDbId}, ${p.payment_date}, ${p.month}, ${p.year},
        ${p.membership_plan || ''}, ${p.fee_amount || 0}, ${p.amount_paid || 0}, ${p.balance || 0}, ${p.payment_mode || 'Cash'},
        ${p.payment_status || 'Pending'}, ${!!p.voided}, ${JSON.stringify(p.edit_history || [])}, ${p.notes || ''},
        ${p.created_at || new Date().toISOString()}, ${p.updated_at || new Date().toISOString()})
      ON CONFLICT (payment_id) DO NOTHING`;
    imported++;
  }

  if (Array.isArray(raw.attendance)) {
    console.log('Importing attendance...');
    for (const a of raw.attendance) {
      const memberDbId = memberIdMap[a.member_code || a.member_id];
      if (!memberDbId) continue;
      await sql`INSERT INTO attendance (member_id, attendance_date, check_in, check_out, status, method, notes, created_at, updated_at)
        VALUES (${memberDbId}, ${a.attendance_date}, ${a.check_in || null}, ${a.check_out || null}, ${a.status || 'present'}, ${a.method || 'manual'}, ${a.notes || ''}, ${a.created_at || new Date().toISOString()}, ${a.updated_at || new Date().toISOString()})
        ON CONFLICT (member_id, attendance_date) DO NOTHING`;
    }
  }

  if (raw.counters) {
    await sql`UPDATE app_settings SET member_seq = ${raw.counters.memberSeq || 0}, receipt_seq = ${raw.counters.receiptSeq || 0} WHERE id = true`;
  }
  if (raw.settings) {
    const s = raw.settings;
    await sql`UPDATE app_settings SET gym_name = ${s.gym_name || ''}, gym_address = ${s.gym_address || ''},
      gym_mobile = ${s.gym_mobile || ''}, default_fee = ${s.default_fee || 0}, default_plan = ${s.default_plan || 'Monthly'},
      receipt_prefix = ${s.receipt_prefix || 'RCPT-'}, currency_symbol = ${s.currency_symbol || '₹'},
      father_name_required = ${!!s.father_name_required}, expiring_soon_days = ${s.expiring_soon_days || 7}
      WHERE id = true`;
  }

  const dbMemberCount = (await sql`SELECT COUNT(*)::int AS n FROM members`)[0].n;
  const dbPaymentCount = (await sql`SELECT COUNT(*)::int AS n FROM payments`)[0].n;

  console.log('--- Verification ---');
  console.log(`Backup file:  ${raw.members.length} members, ${raw.payments.length} payments`);
  console.log(`Database now: ${dbMemberCount} members, ${dbPaymentCount} payments`);
  console.log(`Payments skipped (member not found): ${skipped}`);
  if (dbMemberCount < raw.members.length || dbPaymentCount < raw.payments.length - skipped) {
    console.warn('WARNING: counts do not match expectations. Do not discard the original backup file or the old app until you have investigated this.');
  } else {
    console.log('Counts match. The original JSON backup file is still safe to keep as a cold copy — do not delete it.');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
