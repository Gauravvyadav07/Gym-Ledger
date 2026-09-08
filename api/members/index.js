const { sql } = require('../../lib/db');
const { withAuth } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');
const { isValidMobile, normalizeMobile, isValidEmail } = require('../../lib/validators');

module.exports = withAuth(async (req, res) => {
  if (req.method === 'GET') {
    const rows = await sql`SELECT * FROM members ORDER BY full_name ASC`;
    return res.status(200).json(rows);
  }

  if (req.method === 'POST') {
    const d = req.body || {};
    if (!d.full_name || !d.full_name.trim()) return res.status(400).json({ error: 'Full name is required.' });
    if (!isValidMobile(d.mobile)) return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
    if (!isValidEmail(d.email)) return res.status(400).json({ error: 'Enter a valid email address, or leave it blank.' });
    if (d.membership_start_date && d.membership_end_date && d.membership_end_date < d.membership_start_date) {
      return res.status(400).json({ error: 'End date cannot be before start date.' });
    }

    // member_id is generated from the shared counter in app_settings, inside one transaction
    // so two simultaneous registrations can't collide on the same GYM-#### id.
    const seqRows = await sql`UPDATE app_settings SET member_seq = member_seq + 1 WHERE id = true RETURNING member_seq`;
    const memberIdStr = 'GYM-' + String(seqRows[0].member_seq).padStart(4, '0');

    const mobile = normalizeMobile(d.mobile);
    const inserted = await sql`
      INSERT INTO members (member_id, full_name, father_name, mother_name, mobile, email, photo_url, address, occupation,
        registration_date, membership_start_date, membership_end_date, membership_plan, manual_status, notes)
      VALUES (${memberIdStr}, ${d.full_name.trim()}, ${d.father_name || ''}, ${d.mother_name || ''}, ${mobile},
        ${(d.email || '').trim() || null}, ${d.photo_url || null}, ${d.address || ''}, ${d.occupation || 'Other'}, ${d.registration_date || null},
        ${d.membership_start_date || null}, ${d.membership_end_date || null}, ${d.membership_plan || 'Monthly'},
        '', ${d.notes || ''})
      RETURNING *`;

    await logAction(req.adminId, 'member_created', 'member', memberIdStr, { full_name: d.full_name }, req);
    return res.status(201).json(inserted[0]);
  }

  res.status(405).json({ error: 'Method not allowed' });
});
