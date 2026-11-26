# ttf-009 — Frontmost-app tracking (allowlist)

**Status:** in development
**Depends on:** ttf-001 native stubs, ttf-006 idle watcher pattern
**Date:** 2026-08-29

## Goal

While a timer is running, record which allowed apps were in the foreground, so a session can show “45m Cursor · 12m Figma” instead of only a single description.

## Non-goals

- Always-on tracking with no timer running
- Window titles (would need macOS Accessibility)
- Auto-starting timers from app rules
- Linux (returns no frontmost app; Settings explains this)
- Capturing Tickr itself as a billed app

## Product rules

- **Off by default.** Opt in from Settings.
- **Denylist.** Every app except Tickr is recorded until the user turns Allow off for it. Seen apps appear in Settings after a session so they can be excluded later.
- **Timer-attached.** Sampling runs only while an entry is running and not paused.
- **App identity only.** Display name plus a stable id. No window titles, URLs, or documents.
- Idle time is not attributed to the last app.
- **Native sampler.** Sampling runs in Rust. JS `setInterval` is not used; WKWebView pauses it when Tickr is in the background.

## Architecture

```
timer://changed ──► Rust AppUsageTracker (1Hz tokio, same as tray clock)
        │              frontmost via CGWindowList / GetForegroundWindow
        │
        └─ JS pause/stop ──invoke take_app_usage──► merge into time_entries.app_usage_json
                                                    update Settings seen-apps
```

WKWebView throttles JS `setInterval` when Tickr is not frontmost (the tray-first
workflow). Sampling therefore runs in Rust. JS only drains slices on pause/stop,
which already wake the webview.

- Native command replaces `frontmost_app_stub`.
- Usage JSON rides on `time_entries`, so sync does not need a new table.
- Denylist and seen-apps live in the `settings` key/value table (local, not synced).
  Empty denylist means every app except Tickr is recorded.

## Decisions

- **No Accessibility permission.** Frontmost app name/bundle ID does not need it; window titles do, and those stay out.
- **Ignore Tickr** when it is frontmost so glancing at the timer does not split a slice. macOS reads on-screen windows and records the app underneath Tickr.
- **macOS + Windows first**, same split as idle detection.
- **Sample in Rust.** The tray timer already ticks in a tokio loop while the webview is frozen; app usage must use that same path.

## Changelog

| Version | Date | Change | Reason |
|---------|------|--------|--------|
| 1.0 | 2026-08-29 | Initial brief | Timer-attached app identity tracking |
| 1.1 | 2026-08-29 | Allowlist → denylist (record all except denied) | Empty allowlist stored nothing; users never saw a log |
| 1.2 | 2026-08-29 | JS poller → Rust 1Hz sampler + `take_app_usage` | WKWebView throttles `setInterval` when Tickr is not frontmost |
| 1.3 | 2026-08-29 | Ignore CoreGraphics idle readings over 12h | API returned ~6 days idle from a background thread, so every sample was discarded |
