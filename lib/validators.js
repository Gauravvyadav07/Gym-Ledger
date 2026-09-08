// lib/validators.js
// Pure functions with no I/O, so they're trivial to unit test directly.

function isValidMobile(m) {
  return /^[6-9]\d{9}$/.test(String(m || '').replace(/\D/g, '').slice(-10));
}

function normalizeMobile(m) {
  return String(m || '').replace(/\D/g, '').slice(-10);
}

function paymentStatusFor(fee, paid) {
  fee = Number(fee) || 0;
  paid = Number(paid) || 0;
  if (paid <= 0) return 'Pending';
  if (paid < fee) return 'Partially Paid';
  return 'Paid';
}

const EMAIL_RULE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
function isValidEmail(e) {
  if (!e) return true; // email is optional — empty/undefined is fine, just not malformed
  return EMAIL_RULE.test(String(e).trim());
}

module.exports = { isValidMobile, normalizeMobile, paymentStatusFor, isValidEmail };
