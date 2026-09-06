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
  const paymentId = req.query.id;
  const rows = await sql`SELECT * FROM payments WHERE payment_id = ${paymentId} LIMIT 1`;
  const payment = rows[0];
  if (!payment) return res.status(404).json({ error: 'Payment not found.' });

  if (req.method === 'PUT') {
    const d = req.body || {};
    const newFee = Number(d.fee_amount) || 0;
    const newPaid = Number(d.amount_paid) || 0;
    if (newPaid > newFee) return res.status(400).json({ error: 'Amount paid should not exceed the fee amount.' });

    const history = Array.isArray(payment.edit_history) ? payment.edit_history : [];
    const now = new Date().toISOString();
    [['payment_date', d.payment_date], ['fee_amount', newFee], ['amount_paid', newPaid],
     ['payment_mode', d.payment_mode], ['notes', d.notes]].forEach(([field, newVal]) => {
      if (String(payment[field]) !== String(newVal)) {
        history.push({ field, old_value: payment[field], new_value: newVal, date: now, admin_id: req.adminId });
      }
    });

    const updated = await sql`
      UPDATE payments SET payment_date = ${d.payment_date}, fee_amount = ${newFee}, amount_paid = ${newPaid},
        balance = ${newFee - newPaid}, payment_mode = ${d.payment_mode}, payment_status = ${paymentStatusFor(newFee, newPaid)},
        notes = ${d.notes || ''}, edit_history = ${JSON.stringify(history)}, updated_at = now()
      WHERE payment_id = ${paymentId} RETURNING *`;
    await logAction(req.adminId, 'payment_edited', 'payment', paymentId, { changes: history.slice(-5) }, req);
    return res.status(200).json(updated[0]);
  }

  if (req.method === 'PATCH') {
    // Void only — payments are never hard-deleted, per financial record protection.
    const { voided } = req.body || {};
    if (voided !== true) return res.status(400).json({ error: 'This endpoint only supports voiding (voided: true).' });
    const updated = await sql`UPDATE payments SET voided = true, updated_at = now() WHERE payment_id = ${paymentId} RETURNING *`;
    await logAction(req.adminId, 'payment_voided', 'payment', paymentId, {}, req);
    return res.status(200).json(updated[0]);
  }

  res.status(405).json({ error: 'Method not allowed' });
});
