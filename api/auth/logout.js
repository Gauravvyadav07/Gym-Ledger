const { clearSessionCookie, requireSession } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const adminId = await requireSession(req);
  res.setHeader('Set-Cookie', clearSessionCookie());
  if (adminId) await logAction(adminId, 'logout', 'admin_account', adminId, {}, req);
  res.status(200).json({ ok: true });
};
