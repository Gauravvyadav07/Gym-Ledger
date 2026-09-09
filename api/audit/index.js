const { sql } = require('../../lib/db');
const { withAuth } = require('../../lib/auth');

module.exports = withAuth(async (req, res) => {
  try {
    if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
    const limit = Math.min(Number(req.query.limit) || 200, 1000);
  const rows = await sql`SELECT id, action, record_type, record_id, metadata, created_at FROM audit_log ORDER BY created_at DESC LIMIT ${limit}`;
    res.status(200).json(rows);
  } catch (e) {
    console.error('audit API failed:', e);
    res.status(500).json({ error: 'Could not load the activity log.' });
  }
});
