const { exchangeCodeAndStore } = require('../../lib/googleDrive');
const { logAction } = require('../../lib/audit');

module.exports = async (req, res) => {
  const { code, error, state } = req.query;
  if (error) {
    res.writeHead(302, { Location: '/?drive=denied' });
    return res.end();
  }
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
};
