const { put } = require('@vercel/blob');
const { withAuth } = require('../../lib/auth');
const { logAction } = require('../../lib/audit');

const MAX_BASE64_LENGTH = 6 * 1024 * 1024; // ~4.5MB decoded, generous headroom under the function body limit

module.exports = withAuth(async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const { image, memberId } = req.body || {};
  if (!image || typeof image !== 'string' || !image.startsWith('data:image/')) {
    return res.status(400).json({ error: 'A valid image data URL is required.' });
  }
  if (image.length > MAX_BASE64_LENGTH) {
    return res.status(400).json({ error: 'Image is too large. It should be resized in the browser before upload.' });
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return res.status(500).json({ error: 'Photo storage is not configured yet (missing BLOB_READ_WRITE_TOKEN). Enable Vercel Blob for this project in Storage settings.' });
  }

  const match = image.match(/^data:(image\/\w+);base64,(.+)$/);
  if (!match) return res.status(400).json({ error: 'Malformed image data.' });
  const contentType = match[1];
  const buffer = Buffer.from(match[2], 'base64');
  const ext = contentType.split('/')[1] || 'jpg';
  const filename = `members/${memberId || 'new'}-${Date.now()}.${ext}`;

  try {
    const blob = await put(filename, buffer, { access: 'public', contentType });
    await logAction(req.adminId, 'photo_uploaded', 'member', memberId || null, {}, req);
    res.status(200).json({ url: blob.url });
  } catch (e) {
    res.status(502).json({ error: 'Could not upload photo. ' + (e.message || '') });
  }
});
