// lib/audit.js
const { sql } = require('./db');

async function logAction(adminId, action, recordType, recordId, metadata, req) {
  const ip = (req && (req.headers['x-forwarded-for'] || req.socket?.remoteAddress)) || null;
  await sql`
    INSERT INTO audit_log (admin_id, action, record_type, record_id, metadata, ip_address)
    VALUES (${adminId}, ${action}, ${recordType || null}, ${recordId ? String(recordId) : null}, ${JSON.stringify(metadata || {})}, ${ip})
  `;
}

module.exports = { logAction };
