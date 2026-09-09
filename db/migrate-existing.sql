-- Gym Ledger — compatibility migration for an EXISTING Neon database.
-- Run this once in the Neon SQL Editor.
-- Safe to run repeatedly.

ALTER TABLE members ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE members ADD COLUMN IF NOT EXISTS photo_url TEXT;
ALTER TABLE members ADD COLUMN IF NOT EXISTS last_expiry_reminder_sent DATE;
ALTER TABLE members ADD COLUMN IF NOT EXISTS last_payment_reminder_sent DATE;

-- The current API also relies on the singleton settings row existing.
INSERT INTO app_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
