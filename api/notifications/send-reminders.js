const { sql } = require('../../lib/db');
const { sendEmail } = require('../../lib/email');
const { requireSession } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');

// Accepts either the Vercel Cron bearer token (automated daily run) or a normal
// logged-in admin session (manual "Send reminders now" button in the app).
async function checkAuthorized(req) {
  const authHeader = req.headers.authorization || '';
  if (process.env.CRON_SECRET && authHeader === `Bearer ${process.env.CRON_SECRET}`) {
    return { adminId: null };
  }
  const adminId = await requireSession(req);
  if (adminId) return { adminId };
  return null;
}

module.exports = async (req, res) => {
  if (req.method !== 'POST' && req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const authResult = await checkAuthorized(req);
  if (!authResult) return res.status(401).json({ error: 'Not authenticated.' });

  const settingsRows = await sql`SELECT expiring_soon_days FROM app_settings WHERE id = true`;
  const expiringDays = settingsRows[0]?.expiring_soon_days || 7;
  const today = new Date().toISOString().slice(0, 10);

  // --- Expiring-soon memberships ---
  const expiring = await sql`
    SELECT * FROM members
    WHERE archived = false AND email IS NOT NULL AND email != ''
      AND membership_end_date IS NOT NULL
      AND membership_end_date >= ${today}
      AND membership_end_date <= (${today}::date + (${expiringDays}::text || ' days')::interval)::date
      AND (last_expiry_reminder_sent IS NULL OR last_expiry_reminder_sent < (${today}::date - interval '3 days'))
  `;
  let expirySent = 0, expiryFailed = 0;
  for (const m of expiring) {
    try {
      await sendEmail({
        to: m.email,
        subject: 'Your gym membership is expiring soon',
        html: `<p>Hi ${m.full_name},</p><p>Your membership is set to expire on <strong>${m.membership_end_date}</strong>. Please renew soon to avoid any interruption.</p>`,
      });
      await sql`UPDATE members SET last_expiry_reminder_sent = ${today} WHERE id = ${m.id}`;
      expirySent++;
    } catch (e) {
      expiryFailed++;
    }
  }

  // --- Outstanding payment balances ---
  const pending = await sql`
    SELECT m.id, m.full_name, m.email, COALESCE(SUM(GREATEST(p.balance, 0)), 0) AS outstanding
    FROM members m
    JOIN payments p ON p.member_id = m.id AND p.voided = false
    WHERE m.archived = false AND m.email IS NOT NULL AND m.email != ''
      AND (m.last_payment_reminder_sent IS NULL OR m.last_payment_reminder_sent < (${today}::date - interval '3 days'))
    GROUP BY m.id, m.full_name, m.email
    HAVING COALESCE(SUM(GREATEST(p.balance, 0)), 0) > 0
  `;
  let paymentSent = 0, paymentFailed = 0;
  for (const m of pending) {
    try {
      await sendEmail({
        to: m.email,
        subject: 'Outstanding payment reminder',
        html: `<p>Hi ${m.full_name},</p><p>You have an outstanding balance of ₹${m.outstanding}. Please clear this at your earliest convenience.</p>`,
      });
      await sql`UPDATE members SET last_payment_reminder_sent = ${today} WHERE id = ${m.id}`;
      paymentSent++;
    } catch (e) {
      paymentFailed++;
    }
  }

  if (authResult.adminId) {
    await logAction(authResult.adminId, 'reminders_sent', 'notification', null, { expirySent, expiryFailed, paymentSent, paymentFailed }, req);
  }

  res.status(200).json({ ok: true, expirySent, expiryFailed, paymentSent, paymentFailed });
};
