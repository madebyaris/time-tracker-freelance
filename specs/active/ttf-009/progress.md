# ttf-009 Progress

| Date | Note |
|------|------|
| 2026-08-29 | Briefed. Timer-attached, allowlist, app identity only. |
| 2026-08-29 | Implemented native `frontmost_app`, `app_usage_json`, Settings denylist, Today/Time Log/CSV display. |
| 2026-08-29 | Discovery: JS `setInterval` does not run while Tickr is backgrounded. Moved sampling to Rust (`AppUsageTracker` + `take_app_usage`). |
| 2026-08-29 | Discovery: macOS idle API returned ~6 days; cap at 12h so tracking is not skipped. Verified Cursor recorded for a 16s background session. |
