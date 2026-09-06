const { sql } = require('../../lib/db');
const { withAuth } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');

function isValidMobile(m) {
  return /^[6-9]\d{9}$/.test(String(m || '').replace(/\D/g, '').slice(-10));
}

module.exports = withAuth(async (req, res) => {
  const memberId = req.query.id; // this is the human member_id, e.g. GYM-0004
  const rows = await sql`SELECT * FROM members WHERE member_id = ${memberId} LIMIT 1`;
  const member = rows[0];
  if (!member) return res.status(404).json({ error: 'Member not found.' });

  if (req.method === 'GET') {
    return res.status(200).json(member);
  }

  if (req.method === 'PUT') {
    const d = req.body || {};
    if (!d.full_name || !d.full_name.trim()) return res.status(400).json({ error: 'Full name is required.' });
    if (!isValidMobile(d.mobile)) return res.status(400).json({ error: 'Enter a valid 10-digit Indian mobile number.' });
    if (d.membership_start_date && d.membership_end_date && d.membership_end_date < d.membership_start_date) {
      return res.status(400).json({ error: 'End date cannot be before start date.' });
    }
    const mobile = String(d.mobile).replace(/\D/g, '').slice(-10);
    const updated = await sql`
      UPDATE members SET
        full_name = ${d.full_name.trim()}, father_name = ${d.father_name || ''}, mother_name = ${d.mother_name || ''},
        mobile = ${mobile}, address = ${d.address || ''}, occupation = ${d.occupation || ''},
        registration_date = ${d.registration_date || null}, membership_plan = ${d.membership_plan || ''},
        manual_status = ${d.manual_status || ''}, membership_start_date = ${d.membership_start_date || null},
        membership_end_date = ${d.membership_end_date || null}, notes = ${d.notes || ''}, updated_at = now()
      WHERE member_id = ${memberId}
      RETURNING *`;
    await logAction(req.adminId, 'member_edited', 'member', memberId, {}, req);
    return res.status(200).json(updated[0]);
  }

  if (req.method === 'PATCH') {
    // Used for archive/restore only — a narrow, explicit operation rather than a generic partial update.
    const { archived } = req.body || {};
    if (typeof archived !== 'boolean') return res.status(400).json({ error: '"archived" boolean is required.' });
    const updated = await sql`UPDATE members SET archived = ${archived}, updated_at = now() WHERE member_id = ${memberId} RETURNING *`;
    await logAction(req.adminId, archived ? 'member_archived' : 'member_restored', 'member', memberId, {}, req);
    return res.status(200).json(updated[0]);
  }

  res.status(405).json({ error: 'Method not allowed' });
});
