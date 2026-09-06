const { sql } = require('../../lib/db');
const { withAuth } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');

function paymentStatusFor(fee, paid) {
  fee = Number(fee) || 0; paid = Number(paid) || 0;
  if (paid <= 0) return 'Pending';
  if (paid < fee) return 'Partially Paid';
  return 'Paid';
}

module.exports = withAuth(async (req, res) => {
  if (req.method === 'GET') {
    const { member_id, year, month } = req.query;
    // Column list repeated per branch (rather than composed as a fragment) because the
    // neon() http driver's tagged-template function does not reliably support nesting
    // one sql`` fragment inside another.
    let rows;
    if (member_id) {
      rows = await sql`
        SELECT p.payment_id, p.receipt_number, m.member_id AS member_id, p.payment_date,
          p.payment_month AS month, p.payment_year AS year, p.membership_plan, p.fee_amount, p.amount_paid,
          p.balance, p.payment_mode, p.payment_status, p.voided, p.edit_history, p.notes, p.created_at, p.updated_at
        FROM payments p JOIN members m ON m.id = p.member_id
        WHERE m.member_id = ${member_id} ORDER BY p.payment_date DESC`;
    } else if (year && month) {
      rows = await sql`
        SELECT p.payment_id, p.receipt_number, m.member_id AS member_id, p.payment_date,
          p.payment_month AS month, p.payment_year AS year, p.membership_plan, p.fee_amount, p.amount_paid,
          p.balance, p.payment_mode, p.payment_status, p.voided, p.edit_history, p.notes, p.created_at, p.updated_at
        FROM payments p JOIN members m ON m.id = p.member_id
        WHERE p.payment_year = ${Number(year)} AND p.payment_month = ${Number(month)} ORDER BY p.payment_date ASC`;
    } else {
      rows = await sql`
        SELECT p.payment_id, p.receipt_number, m.member_id AS member_id, p.payment_date,
          p.payment_month AS month, p.payment_year AS year, p.membership_plan, p.fee_amount, p.amount_paid,
          p.balance, p.payment_mode, p.payment_status, p.voided, p.edit_history, p.notes, p.created_at, p.updated_at
        FROM payments p JOIN members m ON m.id = p.member_id
        ORDER BY p.created_at DESC LIMIT 500`;
    }
    return res.status(200).json(rows);
  }

  if (req.method === 'POST') {
    const d = req.body || {};
    const fee = Number(d.fee_amount) || 0;
    const paid = Number(d.amount_paid) || 0;
    if (fee < 0 || paid < 0) return res.status(400).json({ error: 'Amounts cannot be negative.' });
    if (paid > fee) return res.status(400).json({ error: 'Amount paid should not exceed the fee amount.' });
    if (!d.payment_date) return res.status(400).json({ error: 'Payment date is required.' });
    if (!d.member_id) return res.status(400).json({ error: 'member_id is required.' });

    const memberRows = await sql`SELECT * FROM members WHERE member_id = ${d.member_id} LIMIT 1`;
    const member = memberRows[0];
    if (!member) return res.status(404).json({ error: 'Member not found.' });

    const seqRows = await sql`UPDATE app_settings SET receipt_seq = receipt_seq + 1 WHERE id = true RETURNING receipt_seq, receipt_prefix`;
    const receiptNumber = seqRows[0].receipt_prefix + String(seqRows[0].receipt_seq).padStart(6, '0');
    const paymentIdStr = 'PAY-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);

    const inserted = await sql`
      INSERT INTO payments (payment_id, receipt_number, member_id, payment_date, payment_month, payment_year,
        membership_plan, fee_amount, amount_paid, balance, payment_mode, payment_status, notes)
      VALUES (${paymentIdStr}, ${receiptNumber}, ${member.id}, ${d.payment_date}, ${Number(d.payment_month)}, ${Number(d.payment_year)},
        ${d.membership_plan || ''}, ${fee}, ${paid}, ${fee - paid}, ${d.payment_mode || 'Cash'},
        ${paymentStatusFor(fee, paid)}, ${d.notes || ''})
      RETURNING *`;

    if (d.extend_membership) {
      const months = { Monthly: 1, '3 Months': 3, '6 Months': 6, '1 Year': 12 }[d.membership_plan] || null;
      if (months) {
        const base = member.membership_end_date && member.membership_end_date > d.payment_date ? member.membership_end_date : d.payment_date;
        await sql`
          UPDATE members SET membership_plan = ${d.membership_plan}, membership_start_date = ${d.payment_date},
            membership_end_date = (${base}::date + (${months}::text || ' months')::interval)::date, updated_at = now()
          WHERE id = ${member.id}`;
      }
    }

    await logAction(req.adminId, 'payment_created', 'payment', paymentIdStr, { member_id: d.member_id, amount_paid: paid }, req);
    return res.status(201).json(inserted[0]);
  }

  res.status(405).json({ error: 'Method not allowed' });
});
