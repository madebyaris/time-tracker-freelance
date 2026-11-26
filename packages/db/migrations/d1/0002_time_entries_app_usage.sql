-- ttf-009: per-entry allowlisted frontmost-app usage (JSON array)
-- D1 lacks ADD COLUMN IF NOT EXISTS; this migration is safe to run once.
ALTER TABLE time_entries ADD COLUMN app_usage_json TEXT;
