-- Run this once against your EXISTING Neon database to add member photo support.
-- Safe to run even if the column already exists.

ALTER TABLE members ADD COLUMN IF NOT EXISTS photo_url TEXT;
