const { sql } = require('../../lib/db');
const { withAuth } = require('../../lib/auth');

module.exports = withAuth(async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  const rows = await sql`SELECT id, type, size_bytes, status, error, created_at FROM backups ORDER BY created_at DESC LIMIT 100`;
  res.status(200).json(rows);
});
