-- Gym Ledger project upgrade: analytics and recovery support.
-- Safe to run on an existing Neon database.

ALTER TABLE members ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE members ADD COLUMN IF NOT EXISTS photo_url TEXT;
ALTER TABLE members ADD COLUMN IF NOT EXISTS last_expiry_reminder_sent DATE;
ALTER TABLE members ADD COLUMN IF NOT EXISTS last_payment_reminder_sent DATE;

INSERT INTO app_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

