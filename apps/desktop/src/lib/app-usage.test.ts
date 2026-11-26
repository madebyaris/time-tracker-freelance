import { describe, expect, it } from 'vitest';
import {
  addUsageSeconds,
  formatAppUsage,
  formatAppUsageCsv,
  isAllowed,
  isSelfApp,
  parseAppUsage,
  parseSeenApps,
  parseTrackedApps,
  rememberSeenApp,
  serializeAppUsage,
  upsertDenied,
} from './app-usage';

describe('parseAppUsage', () => {
  it('returns [] for empty or invalid JSON', () => {
    expect(parseAppUsage(null)).toEqual([]);
    expect(parseAppUsage('')).toEqual([]);
    expect(parseAppUsage('{')).toEqual([]);
    expect(parseAppUsage('{}')).toEqual([]);
  });

  it('keeps well-formed slices', () => {
    expect(
      parseAppUsage(
        JSON.stringify([
          { id: 'com.todesktop.cursor', name: 'Cursor', seconds: 12.9 },
          { id: '', name: 'Nope', seconds: 3 },
          { name: 'Missing id', seconds: 4 },
        ]),
      ),
    ).toEqual([{ id: 'com.todesktop.cursor', name: 'Cursor', seconds: 12 }]);
  });
});

describe('addUsageSeconds', () => {
  it('merges by id and ignores non-positive additions', () => {
    const first = addUsageSeconds([], 'a', 'Cursor', 10);
    const second = addUsageSeconds(first, 'a', 'Cursor', 5);
    const third = addUsageSeconds(second, 'b', 'Safari', 0);
    expect(second).toEqual([{ id: 'a', name: 'Cursor', seconds: 15 }]);
    expect(third).toEqual(second);
  });
});

describe('serializeAppUsage', () => {
  it('drops zero-second slices', () => {
    expect(serializeAppUsage([{ id: 'a', name: 'A', seconds: 0 }])).toBeNull();
    expect(serializeAppUsage([{ id: 'a', name: 'A', seconds: 4 }])).toBe(
      JSON.stringify([{ id: 'a', name: 'A', seconds: 4 }]),
    );
  });
});

describe('denylist', () => {
  it('records every app until one is denied, and ignores Tickr', () => {
    const parsed = parseTrackedApps(
      JSON.stringify([
        { id: 'com.apple.Safari', name: 'Safari' },
        { id: 'com.apple.Safari', name: 'Safari 2' },
      ]),
    );
    expect(parsed).toEqual([{ id: 'com.apple.Safari', name: 'Safari' }]);
    expect(isAllowed([], 'com.apple.Safari')).toBe(true);
    expect(isAllowed(parsed, 'com.apple.Safari')).toBe(false);
    expect(isAllowed(parsed, 'com.todesktop.cursor')).toBe(true);
    expect(isSelfApp({ id: 'app.tickr.desktop', name: 'Tickr' })).toBe(true);
    expect(upsertDenied([], { id: 'app.tickr.desktop', name: 'Tickr' }, false)).toEqual([]);
    expect(upsertDenied(parsed, { id: 'com.apple.Safari', name: 'Safari' }, true)).toEqual([]);
  });
});

describe('seen apps', () => {
  it('promotes the latest sighting and skips Tickr', () => {
    let seen = rememberSeenApp([], { id: 'a', name: 'A' }, 10);
    seen = rememberSeenApp(seen, { id: 'b', name: 'B' }, 20);
    seen = rememberSeenApp(seen, { id: 'app.tickr.desktop', name: 'Tickr' }, 30);
    expect(seen.map((s) => s.id)).toEqual(['b', 'a']);
    expect(parseSeenApps(JSON.stringify(seen))[0]?.name).toBe('B');
  });
});

describe('formatAppUsage', () => {
  it('sorts by duration', () => {
    const raw = JSON.stringify([
      { id: 'a', name: 'Cursor', seconds: 60 },
      { id: 'b', name: 'Safari', seconds: 3600 },
    ]);
    expect(formatAppUsage(raw)).toBe('Safari 1h 00m · Cursor 1m');
    expect(formatAppUsageCsv(raw)).toBe('Safari 1:00:00; Cursor 0:01:00');
  });

  it('shows seconds for short slices so they are not 0h 00m', () => {
    expect(formatAppUsage(JSON.stringify([{ id: 'a', name: 'Cursor', seconds: 16 }]))).toBe(
      'Cursor 16s',
    );
  });
});
