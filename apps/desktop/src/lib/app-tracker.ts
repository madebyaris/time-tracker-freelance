import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { create } from 'zustand';
import { Settings, TimeEntries } from '../db/repos';
import { TIMER_CHANGED, useTimer } from '../state/timer';
import {
  APP_TRACKING_DENIED_KEY,
  APP_TRACKING_ENABLED_KEY,
  APP_TRACKING_SEEN_KEY,
  addUsageSeconds,
  isAllowed,
  isSelfApp,
  parseAppUsage,
  parseSeenApps,
  parseTrackedApps,
  rememberSeenApp,
  serializeAppUsage,
  type AppUsageSlice,
  type TrackedApp,
} from './app-usage';

export interface FrontmostApp {
  id: string;
  name: string;
}

interface AppTrackerStore {
  enabled: boolean;
  attributing: FrontmostApp | null;
  setAttributing: (app: FrontmostApp | null) => void;
  setEnabled: (enabled: boolean) => void;
}

export const useAppTracker = create<AppTrackerStore>((set) => ({
  enabled: false,
  attributing: null,
  setAttributing: (app) => set({ attributing: app }),
  setEnabled: (enabled) => set({ enabled }),
}));

let started = false;

export async function readFrontmostApp(): Promise<FrontmostApp | null> {
  try {
    return (await invoke<FrontmostApp | null>('frontmost_app')) ?? null;
  } catch (err) {
    console.warn('frontmost_app invoke failed', err);
    return null;
  }
}

/** Push Settings toggles into the Rust sampler so it honors them while JS is frozen. */
export async function syncTrackingConfig(): Promise<void> {
  const enabled = (await Settings.get(APP_TRACKING_ENABLED_KEY)) === '1';
  useAppTracker.getState().setEnabled(enabled);
  const denied = parseTrackedApps(await Settings.get(APP_TRACKING_DENIED_KEY));
  try {
    await invoke('set_app_tracking_enabled', { enabled });
    await invoke('set_app_tracking_denied', { ids: denied.map((app) => app.id) });
  } catch (err) {
    console.warn('syncTrackingConfig failed', err);
  }
}

export async function startRustSampler(clear: boolean): Promise<void> {
  try {
    await invoke('start_app_usage_sampling', { clear });
  } catch (err) {
    console.warn('start_app_usage_sampling failed', err);
  }
}

/**
 * Pull slices the native 1Hz sampler accumulated and merge them onto the
 * running entry. Must run on pause/stop — those already wake the webview.
 */
export async function flushAppTrackerNow(): Promise<void> {
  let slices: AppUsageSlice[] = [];
  try {
    slices = (await invoke<AppUsageSlice[]>('take_app_usage')) ?? [];
  } catch (err) {
    console.warn('take_app_usage failed', err);
    return;
  }

  const running =
    useTimer.getState().running ?? (await TimeEntries.getRunning());
  if (!running || slices.length === 0) return;

  const denied = await loadDenied();
  const entry = (await TimeEntries.get(running.id)) ?? running;
  let merged = parseAppUsage(entry.app_usage_json);
  const now = Date.now();
  let seen = parseSeenApps(await Settings.get(APP_TRACKING_SEEN_KEY));
  let wroteUsage = false;

  for (const slice of slices) {
    if (!slice.id || isSelfApp(slice) || !isAllowed(denied, slice.id)) continue;
    seen = rememberSeenApp(seen, { id: slice.id, name: slice.name }, now);
    if (slice.seconds > 0) {
      merged = addUsageSeconds(merged, slice.id, slice.name, slice.seconds);
      wroteUsage = true;
    }
  }

  await Settings.set(APP_TRACKING_SEEN_KEY, JSON.stringify(seen));

  if (!wroteUsage) return;
  const json = serializeAppUsage(merged);
  await TimeEntries.update(running.id, { app_usage_json: json });
  const current = useTimer.getState().running;
  if (current?.id === running.id) {
    useTimer.getState().setRunning({ ...current, app_usage_json: json });
  }
}

export function startAppTracker() {
  if (started) return;
  started = true;
  void syncTrackingConfig();
  void listen<FrontmostApp | null>('app-usage://current', (event) => {
    useAppTracker.getState().setAttributing(event.payload ?? null);
  });
  void listen(TIMER_CHANGED, () => {
    const running = useTimer.getState().running;
    if (!running || running.paused_at != null) {
      useAppTracker.getState().setAttributing(null);
    }
  });
}

async function loadDenied(): Promise<TrackedApp[]> {
  return parseTrackedApps(await Settings.get(APP_TRACKING_DENIED_KEY));
}
