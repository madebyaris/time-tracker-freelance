import { formatDuration } from '@ttf/shared';

/** One allowlisted app's share of a time entry. */
export interface AppUsageSlice {
  id: string;
  name: string;
  seconds: number;
}

export interface TrackedApp {
  id: string;
  name: string;
}

export interface SeenApp extends TrackedApp {
  last_seen: number;
}

export const APP_TRACKING_ENABLED_KEY = 'app_tracking_enabled';
/** Apps the user turned off. Missing/empty means every other app is recorded. */
export const APP_TRACKING_DENIED_KEY = 'app_tracking_denied';
export const APP_TRACKING_SEEN_KEY = 'app_tracking_seen';

const MAX_SEEN_APPS = 50;

const SELF_IDS = new Set(['app.tickr.desktop', 'tickr.exe', 'tickr']);

export function isSelfApp(app: Pick<TrackedApp, 'id' | 'name'>): boolean {
  const id = app.id.trim().toLowerCase();
  const name = app.name.trim().toLowerCase();
  return SELF_IDS.has(id) || name === 'tickr';
}

export function parseAppUsage(raw: string | null | undefined): AppUsageSlice[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const slices: AppUsageSlice[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
      if (typeof rec.name !== 'string' || !rec.name.trim()) continue;
      const seconds = Number(rec.seconds);
      if (!Number.isFinite(seconds) || seconds < 0) continue;
      slices.push({ id: rec.id, name: rec.name, seconds: Math.floor(seconds) });
    }
    return slices;
  } catch {
    return [];
  }
}

export function serializeAppUsage(slices: AppUsageSlice[]): string | null {
  const cleaned = slices.filter((s) => s.seconds > 0);
  if (cleaned.length === 0) return null;
  return JSON.stringify(cleaned);
}

export function addUsageSeconds(
  slices: AppUsageSlice[],
  id: string,
  name: string,
  seconds: number,
): AppUsageSlice[] {
  const add = Math.floor(seconds);
  if (add <= 0 || !id) return slices;
  const next = slices.map((s) => ({ ...s }));
  const existing = next.find((s) => s.id === id);
  if (existing) {
    existing.seconds += add;
    if (name) existing.name = name;
    return next;
  }
  next.push({ id, name: name || id, seconds: add });
  return next;
}

export function parseTrackedApps(raw: string | null | undefined): TrackedApp[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const apps: TrackedApp[] = [];
    const seen = new Set<string>();
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
      if (seen.has(rec.id)) continue;
      seen.add(rec.id);
      const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name : rec.id;
      apps.push({ id: rec.id, name });
    }
    return apps;
  } catch {
    return [];
  }
}

export function parseSeenApps(raw: string | null | undefined): SeenApp[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const apps: SeenApp[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
      const name = typeof rec.name === 'string' && rec.name.trim() ? rec.name : rec.id;
      const last_seen = Number(rec.last_seen);
      apps.push({
        id: rec.id,
        name,
        last_seen: Number.isFinite(last_seen) ? last_seen : 0,
      });
    }
    return apps;
  } catch {
    return [];
  }
}

export function rememberSeenApp(list: SeenApp[], app: TrackedApp, at: number): SeenApp[] {
  if (!app.id || isSelfApp(app)) return list;
  const next = list.filter((item) => item.id !== app.id);
  next.unshift({ id: app.id, name: app.name, last_seen: at });
  next.sort((a, b) => b.last_seen - a.last_seen);
  return next.slice(0, MAX_SEEN_APPS);
}

export function upsertDenied(list: TrackedApp[], app: TrackedApp, allowed: boolean): TrackedApp[] {
  const without = list.filter((item) => item.id !== app.id);
  if (allowed || isSelfApp(app) || !app.id) return without;
  return [...without, { id: app.id, name: app.name || app.id }];
}

/** Denied list: an empty list means every app (except Tickr) is recorded. */
export function isAllowed(denied: TrackedApp[], id: string): boolean {
  return !denied.some((item) => item.id === id);
}

export function formatAppUsageDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const sec = s % 60;
  if (s < 3600) {
    return sec > 0 ? `${m}m ${String(sec).padStart(2, '0')}s` : `${m}m`;
  }
  return formatDuration(s, 'hm');
}

export function formatAppUsage(raw: string | null | undefined): string {
  const slices = parseAppUsage(raw)
    .filter((s) => s.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds);
  if (slices.length === 0) return '';
  return slices.map((s) => `${s.name} ${formatAppUsageDuration(s.seconds)}`).join(' · ');
}

export function formatAppUsageCsv(raw: string | null | undefined): string {
  const slices = parseAppUsage(raw)
    .filter((s) => s.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds);
  if (slices.length === 0) return '';
  return slices.map((s) => `${s.name} ${formatDuration(s.seconds, 'hms')}`).join('; ');
}
