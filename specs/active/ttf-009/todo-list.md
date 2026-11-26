# ttf-009 Todo

## Implementation

- [x] **T1** Native `frontmost_app` (macOS CGWindowList skipping Tickr, Windows foreground process, Linux `None`)
- [x] **T2** `app_usage_json` column: desktop SQLite, drizzle SQLite/Postgres, D1 + Postgres migrations, worker-store allowlist
- [x] **T3** Pure helpers + watcher (denylist, seen apps, idle/pause skip, persist)
- [x] **T4** Settings: opt-in toggle, seen-app allow/deny
- [x] **T5** Show breakdown on Today, Time Log, live timer, CSV
- [x] **T6** Unit tests for merge/parse/denylist; typecheck
- [x] **T7** Rust `AppUsageTracker` 1Hz loop + `take_app_usage` (JS interval is frozen in the tray)

## DoD

Timer-attached allowlist tracking works on macOS and Windows; Linux stays a no-op; window titles are never captured.
