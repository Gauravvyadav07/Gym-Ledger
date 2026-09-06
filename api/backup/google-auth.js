const { requireSession, createSessionCookie } = require('../../lib/auth');
const { getAuthUrl } = require('../../lib/googleDrive');

module.exports = async (req, res) => {
  const adminId = await requireSession(req);
  if (!adminId) return res.status(401).json({ error: 'Not authenticated.' });
  // Encode the admin id in `state` and verify it on callback, since OAuth redirects
  // are a plain browser navigation and won't carry our session cookie's SameSite=Strict.
  const state = Buffer.from(JSON.stringify({ adminId })).toString('base64url');
  res.writeHead(302, { Location: getAuthUrl(state) });
  res.end();
};
