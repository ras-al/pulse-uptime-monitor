"use client";

import { Fragment, useSyncExternalStore, type ReactNode } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { PERIOD_LABELS, PERIOD_SECONDS } from "@/lib/periods";
import { UPTIME_PERIODS, type UptimePeriod } from "@/lib/types";

/**
 * Page header modelled on the Capitalio template's topbar: a compact title,
 * a single meta line of dot-separated facts, and actions on the right.
 */
export function PageHeader({
  title,
  description,
  meta = [],
  actions,
}: {
  title: string;
  description?: string;
  meta?: ReactNode[];
  actions?: ReactNode;
}) {
  const items = meta.filter(Boolean);
  return (
    <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div className="min-w-0 space-y-2">
        <h1 className="truncate text-xl leading-none font-semibold text-[var(--text-primary)]">{title}</h1>
        {description && <p className="text-sm text-[var(--text-secondary)]">{description}</p>}
        {items.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-primary)] md:text-sm">
            {items.map((item, i) => (
              <Fragment key={i}>
                {i > 0 && (
                  <span className="size-1.5 shrink-0 rounded-full bg-[var(--text-muted)] opacity-50" aria-hidden="true" />
                )}
                <span className="whitespace-nowrap">{item}</span>
              </Fragment>
            ))}
          </div>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 md:shrink-0">{actions}</div>}
    </header>
  );
}

/** Current minute on the client; null during server render/prerender. */
function subscribeMinute(callback: () => void): () => void {
  const id = window.setInterval(callback, 30_000);
  return () => window.clearInterval(id);
}
function useClientMinute(): number | null {
  return useSyncExternalStore(
    subscribeMinute,
    () => Math.floor(Date.now() / 60_000),
    () => null,
  );
}

function formatRangeEdge(d: Date, withTime: boolean): string {
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
  });
}

/**
 * The template's joined "date range | period" control. The left half shows
 * the concrete window being measured; the right half is a native select, so
 * it is keyboard and screen-reader accessible without extra code.
 */
export function PeriodSelect({
  value,
  onChange,
  label = "Uptime period",
}: {
  value: UptimePeriod;
  onChange: (p: UptimePeriod) => void;
  label?: string;
}) {
  const minute = useClientMinute();
  const withTime = PERIOD_SECONDS[value] <= 86_400;
  let range: string = PERIOD_LABELS[value];
  if (minute !== null) {
    const end = new Date(minute * 60_000);
    const start = new Date(end.getTime() - PERIOD_SECONDS[value] * 1000);
    range = `${formatRangeEdge(start, withTime)} – ${formatRangeEdge(end, withTime)}`;
  }

  return (
    <div className="flex h-9 min-w-0 items-stretch">
      <div
        className="flex min-w-0 items-center gap-2 rounded-l-md border border-r-0 border-[var(--border)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-muted)]"
      >
        <CalendarDays className="size-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{range}</span>
      </div>
      <label className="relative flex shrink-0 items-center">
        <span className="sr-only">{label}</span>
        <select
          value={value}
          onChange={(e) => onChange(e.target.value as UptimePeriod)}
          className="h-full cursor-pointer appearance-none rounded-r-md border border-[var(--border)] bg-[var(--bg-surface)] pr-8 pl-3 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          {UPTIME_PERIODS.map((p) => (
            <option key={p} value={p}>
              {PERIOD_LABELS[p]}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-2.5 size-3.5 text-[var(--text-muted)]"
          aria-hidden="true"
        />
      </label>
    </div>
  );
}

/** Secondary (outline) button classes, shared so every page matches. */
export const SECONDARY_BUTTON =
  "inline-flex h-9 items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-3 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60";

/** Primary button classes (template's blue). */
export const PRIMARY_BUTTON =
  "inline-flex h-9 items-center gap-1.5 rounded-md bg-[var(--accent)] px-3.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-60";
