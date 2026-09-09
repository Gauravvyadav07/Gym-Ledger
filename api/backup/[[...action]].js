// Server-side full data export endpoint.
// The live database remains the source of truth; exports are downloaded locally.
const { sql } = require('../../lib/db');
const { withAuth } = require('../../lib/auth');

async function buildSnapshot() {
  const [members, payments, settings] = await Promise.all([
    sql`SELECT * FROM members ORDER BY id`,
    sql`SELECT p.*, m.member_id AS member_code FROM payments p JOIN members m ON m.id = p.member_id ORDER BY p.id`,
    sql`SELECT gym_name, gym_address, gym_mobile, default_fee, default_plan, receipt_prefix, currency_symbol,
        payment_modes, father_name_required, expiring_soon_days, member_seq, receipt_seq FROM app_settings WHERE id = true`,
  ]);
  return { schema_version: 4, created_at: new Date().toISOString(), members, payments, settings: settings[0] };
}

const handleExport = withAuth(async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const snapshot = await buildSnapshot();
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    return res.status(200).json({ ...snapshot, export_type: 'full-server-export' });
  } catch (e) {
    console.error('full export failed:', e);
    return res.status(500).json({ error: 'Could not build the full server-side export. Your database was not changed.' });
  }
});

module.exports = async (req, res) => {
  const action = Array.isArray(req.query?.action) ? req.query.action[0] : req.query?.action;
  if (action === 'export') return handleExport(req, res);
  return res.status(404).json({ error: 'Not found.' });
};
