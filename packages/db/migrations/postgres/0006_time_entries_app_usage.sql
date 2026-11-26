-- ttf-009: per-entry allowlisted frontmost-app usage (JSON array)
ALTER TABLE time_entries ADD COLUMN IF NOT EXISTS app_usage_json text;
