-- Gym Ledger — Neon Postgres schema
-- Run this once against your Neon database (Neon console → SQL editor, or `psql $DATABASE_URL -f db/schema.sql`)

CREATE TABLE IF NOT EXISTS admin_accounts (
  id              BIGSERIAL PRIMARY KEY,
  username        TEXT NOT NULL UNIQUE,
  password_hash   TEXT NOT NULL,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS members (
  id                       BIGSERIAL PRIMARY KEY,
  member_id                TEXT NOT NULL UNIQUE,          -- e.g. GYM-0001
  full_name                TEXT NOT NULL,
  father_name              TEXT,
  mother_name              TEXT,
  mobile                   TEXT NOT NULL,
  email                    TEXT,
  photo_url                TEXT,
  last_expiry_reminder_sent  DATE,
  last_payment_reminder_sent DATE,
  address                  TEXT,
  occupation               TEXT,
  registration_date        DATE,
  membership_start_date    DATE,
  membership_end_date      DATE,
  membership_plan          TEXT,
  manual_status            TEXT,        -- '', 'Suspended', 'Cancelled' — mirrors existing app logic
  archived                 BOOLEAN NOT NULL DEFAULT false,
  notes                    TEXT,
  created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at               TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_members_mobile ON members (mobile);
CREATE INDEX IF NOT EXISTS idx_members_archived ON members (archived);

CREATE TABLE IF NOT EXISTS payments (
  id               BIGSERIAL PRIMARY KEY,
  payment_id       TEXT NOT NULL UNIQUE,
  receipt_number   TEXT NOT NULL UNIQUE,
  member_id        BIGINT NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  payment_date     DATE NOT NULL,
  payment_month    SMALLINT NOT NULL CHECK (payment_month BETWEEN 1 AND 12),
  payment_year     SMALLINT NOT NULL,
  membership_plan  TEXT,
  fee_amount       NUMERIC(10,2) NOT NULL CHECK (fee_amount >= 0),
  amount_paid      NUMERIC(10,2) NOT NULL CHECK (amount_paid >= 0),
  balance          NUMERIC(10,2) NOT NULL,
  payment_mode     TEXT NOT NULL,
  payment_status   TEXT NOT NULL,       -- 'Paid' | 'Partially Paid' | 'Pending'
  voided           BOOLEAN NOT NULL DEFAULT false,
  edit_history     JSONB NOT NULL DEFAULT '[]',
  notes            TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payments_member ON payments (member_id);
CREATE INDEX IF NOT EXISTS idx_payments_month_year ON payments (payment_year, payment_month);

CREATE TABLE IF NOT EXISTS app_settings (
  id                   BOOLEAN PRIMARY KEY DEFAULT true CHECK (id),  -- singleton row
  gym_name             TEXT NOT NULL DEFAULT 'Vigor Fitness Studio',
  gym_address          TEXT NOT NULL DEFAULT '',
  gym_mobile           TEXT NOT NULL DEFAULT '',
  default_fee          NUMERIC(10,2) NOT NULL DEFAULT 1000,
  default_plan         TEXT NOT NULL DEFAULT 'Monthly',
  receipt_prefix       TEXT NOT NULL DEFAULT 'RCPT-',
  currency_symbol      TEXT NOT NULL DEFAULT '₹',
  payment_modes        JSONB NOT NULL DEFAULT '["Cash","UPI","Card","Bank Transfer","Other"]',
  father_name_required BOOLEAN NOT NULL DEFAULT false,
  expiring_soon_days   INTEGER NOT NULL DEFAULT 7,
  member_seq           INTEGER NOT NULL DEFAULT 0,
  receipt_seq          INTEGER NOT NULL DEFAULT 0,
  auto_backup_enabled  BOOLEAN NOT NULL DEFAULT false,
  auto_backup_freq     TEXT NOT NULL DEFAULT 'daily',       -- daily | weekly | monthly
  auto_backup_retain   INTEGER NOT NULL DEFAULT 30,
  google_refresh_token TEXT,      -- encrypted (AES-256-GCM) at rest by the app, never returned to the client
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
INSERT INTO app_settings (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGSERIAL PRIMARY KEY,
  admin_id    BIGINT REFERENCES admin_accounts(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  record_type TEXT,
  record_id   TEXT,
  metadata    JSONB NOT NULL DEFAULT '{}',
  ip_address  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_log (created_at DESC);

CREATE TABLE IF NOT EXISTS backups (
  id           BIGSERIAL PRIMARY KEY,
  drive_file_id TEXT,
  type         TEXT NOT NULL,   -- 'manual' | 'automatic' | 'pre-restore-safety'
  size_bytes   BIGINT,
  status       TEXT NOT NULL,   -- 'success' | 'failed'
  error        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attendance (
  id              BIGSERIAL PRIMARY KEY,
  member_id       BIGINT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  check_in        TIMESTAMPTZ,
  check_out       TIMESTAMPTZ,
  status          TEXT NOT NULL DEFAULT 'present',
  method          TEXT NOT NULL DEFAULT 'manual',
  notes           TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT uq_attendance_member_day UNIQUE(member_id, attendance_date)
);
CREATE INDEX IF NOT EXISTS idx_attendance_date ON attendance(attendance_date DESC);
CREATE INDEX IF NOT EXISTS idx_attendance_member_date ON attendance(member_id, attendance_date DESC);
