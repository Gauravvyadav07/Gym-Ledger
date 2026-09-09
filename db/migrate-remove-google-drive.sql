-- Remove the retired remote-backup integration from an existing Gym Ledger database.
-- Safe to run once; all operations are idempotent.

ALTER TABLE app_settings DROP COLUMN IF EXISTS auto_backup_enabled;
ALTER TABLE app_settings DROP COLUMN IF EXISTS auto_backup_freq;
ALTER TABLE app_settings DROP COLUMN IF EXISTS auto_backup_retain;
ALTER TABLE app_settings DROP COLUMN IF EXISTS google_refresh_token;
DROP TABLE IF EXISTS backups;
