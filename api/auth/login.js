const { attemptLogin, createSessionCookie } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { username, password } = req.body || {};
  if (!username || !password) return res.status(400).json({ error: 'Username and password are required.' });

  const result = await attemptLogin(String(username).trim(), String(password));
  if (!result.ok) {
    await logAction(null, 'login_failed', 'admin_account', null, { username }, req);
    if (result.reason === 'locked') {
      return res.status(423).json({ error: 'Too many failed attempts. Try again in 15 minutes.' });
    }
    return res.status(401).json({ error: 'Incorrect username or password.' });
  }

  const cookie = await createSessionCookie(result.account.id);
  res.setHeader('Set-Cookie', cookie);
  await logAction(result.account.id, 'login_success', 'admin_account', result.account.id, {}, req);
  res.status(200).json({ ok: true });
};
