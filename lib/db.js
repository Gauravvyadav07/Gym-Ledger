// lib/db.js
// Single place that talks to Postgres. DATABASE_URL is a Vercel environment
// variable (server-only — never exposed to the browser bundle because this
// file is only ever imported from files under /api).
const { neon } = require('@neondatabase/serverless');

if (!process.env.DATABASE_URL) {
  // Fail loudly at import time rather than silently returning empty data.
  console.error('DATABASE_URL is not set. Add it in Vercel → Project → Settings → Environment Variables.');
}

const sql = neon(process.env.DATABASE_URL);

module.exports = { sql };
