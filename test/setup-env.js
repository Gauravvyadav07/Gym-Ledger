// Runs before tests. Provides safe dummy values for local test imports.
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://test:test@localhost:5432/testdb';
process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'test-only-secret-that-is-at-least-32-chars-long';
