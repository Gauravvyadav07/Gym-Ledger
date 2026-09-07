// test/setup-env.js
// Runs before any test file. Provides safe dummy values so importing lib/db.js,
// lib/auth.js, and lib/crypto.js doesn't fail just because real secrets aren't
// present in this environment — tests never touch a real database or use real keys.
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@localhost:5432/testdb';
process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'test-only-secret-that-is-at-least-32-chars-long';
process.env.ENCRYPTION_KEY = process.env.ENCRYPTION_KEY || require('crypto').randomBytes(32).toString('base64');
