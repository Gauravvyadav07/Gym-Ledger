// lib/crypto.js
// Encrypts backup payloads before they leave the server for Google Drive.
// ENCRYPTION_KEY is a Vercel env var: 32 raw bytes, base64-encoded. Generate with:
//   node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
const crypto = require('crypto');

function getKey() {
  const b64 = process.env.ENCRYPTION_KEY;
  if (!b64) throw new Error('ENCRYPTION_KEY env var is not set.');
  const key = Buffer.from(b64, 'base64');
  if (key.length !== 32) throw new Error('ENCRYPTION_KEY must decode to exactly 32 bytes.');
  return key;
}

function encryptJson(obj) {
  const key = getKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Store iv + authTag alongside ciphertext; the key itself never touches this object.
  return Buffer.concat([iv, authTag, ciphertext]).toString('base64');
}

function decryptJson(b64) {
  const key = getKey();
  const raw = Buffer.from(b64, 'base64');
  const iv = raw.subarray(0, 12);
  const authTag = raw.subarray(12, 28);
  const ciphertext = raw.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8'));
}

// Small helper reused to encrypt the Google refresh token before it's stored in Postgres.
function encryptString(str) {
  return encryptJson({ v: str });
}
function decryptString(b64) {
  return decryptJson(b64).v;
}

module.exports = { encryptJson, decryptJson, encryptString, decryptString };
