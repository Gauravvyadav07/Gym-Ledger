// lib/email.js
// Sends transactional email via Resend (https://resend.com). Uses plain fetch
// against their REST API rather than pulling in their SDK as a dependency.
const RESEND_API_URL = 'https://api.resend.com/emails';

async function sendEmail({ to, subject, html }) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY env var is not set.');
  const from = process.env.RESEND_FROM_EMAIL || 'Gym Ledger <onboarding@resend.dev>';

  const res = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject, html }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Resend API error (status ${res.status})`);
  }
  return data;
}

module.exports = { sendEmail };
