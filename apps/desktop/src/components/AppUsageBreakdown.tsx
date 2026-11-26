import { Field, FieldHint, FieldLabel } from '@ttf/ui';
import { formatAppUsageDuration, parseAppUsage } from '../lib/app-usage';

export function AppUsageBreakdown({
  raw,
}: {
  raw: string | null | undefined;
}) {
  const slices = parseAppUsage(raw)
    .filter((slice) => slice.seconds > 0)
    .sort((a, b) => b.seconds - a.seconds);

  return (
    <Field className="md:col-span-2">
      <FieldLabel>Apps</FieldLabel>
      {slices.length === 0 ? (
        <FieldHint>
          Nothing recorded. Tickr skips itself — leave it in the background and work in Cursor,
          Safari, or another app while the timer runs.
        </FieldHint>
      ) : (
        <ul className="divide-y divide-zinc-200 overflow-hidden rounded-md border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
          {slices.map((slice) => (
            <li
              key={slice.id}
              className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
            >
              <span className="min-w-0 truncate font-medium">{slice.name}</span>
              <span className="shrink-0 font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
                {formatAppUsageDuration(slice.seconds)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Field>
  );
}
