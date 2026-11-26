import { useCallback, useEffect, useState } from 'react';
import { Field, FieldHint, FieldLabel } from '@ttf/ui';
import { Settings } from '../db/repos';
import {
  APP_TRACKING_DENIED_KEY,
  APP_TRACKING_ENABLED_KEY,
  APP_TRACKING_SEEN_KEY,
  isAllowed,
  parseSeenApps,
  parseTrackedApps,
  upsertDenied,
  type SeenApp,
  type TrackedApp,
} from '../lib/app-usage';
import { syncTrackingConfig } from '../lib/app-tracker';
import { isAppTrackingSupported } from '../lib/platform';

export function AppTrackingSettings() {
  const supported = isAppTrackingSupported();
  const [enabled, setEnabled] = useState(false);
  const [denied, setDenied] = useState<TrackedApp[]>([]);
  const [seen, setSeen] = useState<SeenApp[]>([]);

  const reload = useCallback(async () => {
    setEnabled((await Settings.get(APP_TRACKING_ENABLED_KEY)) === '1');
    setDenied(parseTrackedApps(await Settings.get(APP_TRACKING_DENIED_KEY)));
    setSeen(parseSeenApps(await Settings.get(APP_TRACKING_SEEN_KEY)));
  }, []);

  useEffect(() => {
    void reload();
    const id = window.setInterval(() => void reload(), 2_000);
    return () => window.clearInterval(id);
  }, [reload]);

  async function persistDenied(next: TrackedApp[]) {
    setDenied(next);
    await Settings.set(APP_TRACKING_DENIED_KEY, JSON.stringify(next));
    await syncTrackingConfig();
  }

  async function toggleEnabled(next: boolean) {
    setEnabled(next);
    await Settings.set(APP_TRACKING_ENABLED_KEY, next ? '1' : '0');
    await syncTrackingConfig();
  }

  async function setAllowed(app: TrackedApp, allowed: boolean) {
    await persistDenied(upsertDenied(denied, app, allowed));
  }

  const rows = [...seen].sort((a, b) => b.last_seen - a.last_seen);

  return (
    <div className="flex flex-col gap-3">
      <Field>
        <FieldLabel>Track apps while a timer is running</FieldLabel>
        <label className="inline-flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-zinc-300 text-blue-600 focus:ring-blue-500 dark:border-zinc-700 dark:bg-zinc-900"
            checked={enabled}
            onChange={(event) => void toggleEnabled(event.target.checked)}
            disabled={!supported}
          />
          <span>
            Records the app in front. Tickr itself is skipped. Window titles are never captured.
          </span>
        </label>
      </Field>

      {!supported && (
        <FieldHint>App tracking is available on macOS and Windows.</FieldHint>
      )}

      {supported && enabled && (
        <>
          {rows.length === 0 ? (
            <FieldHint>
              Start a timer, then switch to Cursor, Safari, or any other app. Apps show up here so
              you can turn recording off for ones you do not want.
            </FieldHint>
          ) : (
            <div className="overflow-hidden rounded-md border border-zinc-200 dark:border-zinc-800">
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {rows.map((app) => {
                  const allowed = isAllowed(denied, app.id);
                  return (
                    <li key={app.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-medium">{app.name}</div>
                        <div className="truncate font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                          {app.id}
                        </div>
                      </div>
                      <label className="flex shrink-0 items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-zinc-300 text-blue-600 focus:ring-blue-500 dark:border-zinc-700 dark:bg-zinc-900"
                          checked={allowed}
                          onChange={(event) => void setAllowed(app, event.target.checked)}
                        />
                        Allow
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </>
      )}
    </div>
  );
}
