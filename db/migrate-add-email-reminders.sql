-- Run this once against your EXISTING Neon database (the one you already ran
-- schema.sql against) to add email reminder support without losing any data.
-- Safe to run even if some of these columns already exist (IF NOT EXISTS guards it).

ALTER TABLE members ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE members ADD COLUMN IF NOT EXISTS last_expiry_reminder_sent DATE;
ALTER TABLE members ADD COLUMN IF NOT EXISTS last_payment_reminder_sent DATE;
