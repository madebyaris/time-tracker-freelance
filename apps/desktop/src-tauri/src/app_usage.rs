//! Timer-attached frontmost-app sampling.
//!
//! WKWebView throttles JS `setInterval` when Tickr is not frontmost (the
//! tray-first case). Sampling therefore lives here, on the same 1Hz tokio
//! loop that drives the menubar timer. JS pulls the accumulated slices on
//! pause/stop via `take_app_usage` and writes them to SQLite.

use std::collections::HashSet;
use std::sync::Mutex;
use std::time::Instant;

use serde::Serialize;
use tauri::async_runtime::JoinHandle;
use tauri::{AppHandle, Emitter, Manager, Runtime};

use crate::frontmost::FrontmostApp;

const IDLE_SKIP_SECS: u64 = 30;
const SAMPLE_EVENT: &str = "app-usage://current";

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct AppUsageSlice {
    pub id: String,
    pub name: String,
    pub seconds: u64,
}

struct OpenSlice {
    id: String,
    name: String,
    started: Instant,
}

struct Inner {
    enabled: bool,
    denied: HashSet<String>,
    slices: Vec<AppUsageSlice>,
    open: Option<OpenSlice>,
}

pub struct AppUsageTracker {
    inner: Mutex<Inner>,
    handle: Mutex<Option<JoinHandle<()>>>,
}

impl Default for AppUsageTracker {
    fn default() -> Self {
        Self {
            inner: Mutex::new(Inner {
                enabled: false,
                denied: HashSet::new(),
                slices: Vec::new(),
                open: None,
            }),
            handle: Mutex::new(None),
        }
    }
}

impl AppUsageTracker {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_enabled(&self, enabled: bool) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.enabled = enabled;
            if !enabled {
                flush_open(&mut inner);
            }
        }
    }

    pub fn set_denied(&self, ids: Vec<String>) {
        if let Ok(mut inner) = self.inner.lock() {
            inner.denied = ids.into_iter().filter(|id| !id.is_empty()).collect();
        }
    }

    /// Begin 1Hz sampling. `clear` wipes leftover slices from a previous entry.
    pub fn start<R: Runtime>(&self, app: &AppHandle<R>, clear: bool) {
        self.abort();
        if clear {
            if let Ok(mut inner) = self.inner.lock() {
                inner.slices.clear();
                inner.open = None;
            }
        }
        self.sample_once(app);
        log::info!(
            "app-usage sampling started (clear={clear}, enabled={})",
            self.inner
                .lock()
                .map(|inner| inner.enabled)
                .unwrap_or(false)
        );

        let app_clone = app.clone();
        let handle = tauri::async_runtime::spawn(async move {
            let mut interval = tokio::time::interval(std::time::Duration::from_secs(1));
            interval.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
            interval.tick().await;
            loop {
                interval.tick().await;
                app_clone.state::<AppUsageTracker>().sample_once(&app_clone);
            }
        });

        if let Ok(mut guard) = self.handle.lock() {
            *guard = Some(handle);
        }
    }

    /// Stop the loop and close the open slice. Accumulated slices stay until
    /// [`take`](Self::take).
    pub fn stop_sampling(&self) {
        self.abort();
        if let Ok(mut inner) = self.inner.lock() {
            flush_open(&mut inner);
        }
    }

    /// Flush the open slice, return everything recorded this session, and reset.
    /// Does not stop the sampler — pause/stop still call `stop_sampling`.
    pub fn take(&self) -> Vec<AppUsageSlice> {
        let Ok(mut inner) = self.inner.lock() else {
            return Vec::new();
        };
        flush_open(&mut inner);
        let slices = std::mem::take(&mut inner.slices);
        log::info!("take_app_usage: {} slice(s)", slices.len());
        slices
    }

    fn abort(&self) {
        if let Ok(mut guard) = self.handle.lock() {
            if let Some(handle) = guard.take() {
                handle.abort();
            }
        }
    }

    fn sample_once<R: Runtime>(&self, app: &AppHandle<R>) {
        let (enabled, denied) = {
            let Ok(inner) = self.inner.lock() else {
                return;
            };
            (inner.enabled, inner.denied.clone())
        };

        if !enabled {
            self.flush_open_only();
            let _ = app.emit(SAMPLE_EVENT, Option::<FrontmostApp>::None);
            log::debug!("app-usage skip: tracking disabled");
            return;
        }

        let idle = crate::idle::system_idle_seconds();
        if idle >= IDLE_SKIP_SECS {
            self.flush_open_only();
            let _ = app.emit(SAMPLE_EVENT, Option::<FrontmostApp>::None);
            log::debug!("app-usage skip: idle {idle}s");
            return;
        }

        let front = crate::frontmost::current();
        let _ = app.emit(SAMPLE_EVENT, &front);
        let Some(front) = front else {
            self.flush_open_only();
            log::debug!("app-usage skip: no frontmost app");
            return;
        };
        if denied.contains(&front.id) {
            self.flush_open_only();
            return;
        }

        if let Ok(mut inner) = self.inner.lock() {
            let same = inner.open.as_ref().is_some_and(|open| open.id == front.id);
            if same {
                if let Some(open) = inner.open.as_mut() {
                    open.name = front.name;
                }
            } else {
                log::info!("app-usage attributing {} ({})", front.name, front.id);
                flush_open(&mut inner);
                inner.open = Some(OpenSlice {
                    id: front.id,
                    name: front.name,
                    started: Instant::now(),
                });
            }
        }
    }

    fn flush_open_only(&self) {
        if let Ok(mut inner) = self.inner.lock() {
            flush_open(&mut inner);
        }
    }
}

fn flush_open(inner: &mut Inner) {
    let Some(open) = inner.open.take() else {
        return;
    };
    add_seconds(
        &mut inner.slices,
        &open.id,
        &open.name,
        open.started.elapsed().as_secs(),
    );
}

fn add_seconds(slices: &mut Vec<AppUsageSlice>, id: &str, name: &str, seconds: u64) {
    if seconds == 0 || id.is_empty() {
        return;
    }
    if let Some(existing) = slices.iter_mut().find(|slice| slice.id == id) {
        existing.seconds += seconds;
        if !name.is_empty() {
            existing.name = name.to_string();
        }
        return;
    }
    slices.push(AppUsageSlice {
        id: id.to_string(),
        name: if name.is_empty() {
            id.to_string()
        } else {
            name.to_string()
        },
        seconds,
    });
}

#[cfg(test)]
mod tests {
    use super::{add_seconds, flush_open, AppUsageSlice, Inner, OpenSlice};
    use std::collections::HashSet;
    use std::time::{Duration, Instant};

    #[test]
    fn add_seconds_merges_by_id_and_ignores_zero() {
        let mut slices = Vec::new();
        add_seconds(&mut slices, "a", "Cursor", 10);
        add_seconds(&mut slices, "a", "Cursor", 5);
        add_seconds(&mut slices, "b", "Safari", 0);
        add_seconds(&mut slices, "", "Nope", 4);
        assert_eq!(
            slices,
            vec![AppUsageSlice {
                id: "a".into(),
                name: "Cursor".into(),
                seconds: 15,
            }]
        );
    }

    #[test]
    fn flush_open_floors_elapsed_seconds() {
        let mut inner = Inner {
            enabled: true,
            denied: HashSet::new(),
            slices: Vec::new(),
            open: Some(OpenSlice {
                id: "Cursor".into(),
                name: "Cursor".into(),
                started: Instant::now() - Duration::from_millis(2500),
            }),
        };
        flush_open(&mut inner);
        assert_eq!(inner.slices[0].seconds, 2);
        assert!(inner.open.is_none());
    }
}
