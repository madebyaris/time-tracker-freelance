import { formatAppUsage } from '../lib/app-usage';

export function AppUsageLine({
  raw,
  waiting = false,
}: {
  raw: string | null | undefined;
  waiting?: boolean;
}) {
  const label = formatAppUsage(raw);
  if (label) {
    return (
      <div className="truncate text-xs text-zinc-500 dark:text-zinc-400" title={label}>
        {label}
      </div>
    );
  }
  if (waiting) {
    return (
      <div className="truncate text-xs text-zinc-500 dark:text-zinc-400">
        Switch to another app to record it — Tickr itself is skipped
      </div>
    );
  }
  return null;
}
