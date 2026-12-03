"use client";

import { useMemo, type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, AlertTriangle, Gauge, Globe } from "lucide-react";
import { formatMs, formatShortTime, formatUptime } from "@/lib/format";
import { PERIOD_LABELS } from "@/lib/periods";
import type { Summary, UptimePeriod, WebsiteListItem } from "@/lib/types";

/*
 * KPI cards in the style of the Capitalio template's summary row:
 * title + dark icon tile, a large value with a short qualifier, and a small
 * chart of the last 24 hours built from the per-website hourly buckets.
 */

interface HourPoint {
  start: string;
  total: number;
  down: number;
  slow: number;
  uptime: number | null;
}

function aggregateHours(websites: WebsiteListItem[]): HourPoint[] {
  const first = websites.find((w) => w.buckets.length > 0);
  if (!first) return [];
  const points: HourPoint[] = first.buckets.map((b) => ({
    start: b.start,
    total: 0,
    down: 0,
    slow: 0,
    uptime: null,
  }));
  for (const site of websites) {
    site.buckets.forEach((b, i) => {
      const p = points[i];
      if (!p) return;
      p.total += b.total;
      p.down += b.down;
      p.slow += b.slow;
    });
  }
  for (const p of points) {
    p.uptime = p.total > 0 ? Math.round(((p.total - p.down) / p.total) * 10_000) / 100 : null;
  }
  return points;
}

function Card({
  title,
  icon,
  value,
  qualifier,
  children,
}: {
  title: string;
  icon: ReactNode;
  value: ReactNode;
  qualifier: ReactNode;
  children: ReactNode;
}) {
  return (
    <article className="pulse-card flex min-h-48 flex-col gap-5 p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="truncate text-base leading-6 text-[var(--text-primary)]">{title}</h2>
        <span className="icon-tile size-8" aria-hidden="true">
          {icon}
        </span>
      </div>
      <div className="flex min-w-0 flex-wrap items-end gap-x-2 gap-y-1.5">
        <div className="text-3xl leading-none font-bold tabular-nums text-[var(--text-primary)]">
          {value}
        </div>
        <div className="pb-0.5 text-xs leading-tight whitespace-nowrap text-[var(--text-muted)]">
          {qualifier}
        </div>
      </div>
      <div className="mt-auto">{children}</div>
    </article>
  );
}

function AxisLabels() {
  return (
    <div className="mt-2 grid grid-cols-3 text-xs leading-none text-[var(--text-muted)]">
      <span>24h ago</span>
      <span className="text-center">12h ago</span>
      <span className="text-right">Now</span>
    </div>
  );
}

function MiniTooltip({
  active,
  payload,
  format,
}: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: HourPoint }>;
  format: (p: HourPoint) => string;
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const end = new Date(Date.parse(point.start) + 3_600_000).toISOString();
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-2.5 text-xs shadow-sm">
      <div className="mb-1.5 font-mono text-[11px] text-[var(--text-muted)]">
        {formatShortTime(point.start)} – {formatShortTime(end)}
      </div>
      <div className="font-medium text-[var(--text-primary)]">{format(point)}</div>
    </div>
  );
}

function ChartSkeleton({ height }: { height: string }) {
  return <div className={`${height} w-full rounded-md bg-[var(--bg-subtle)]`} />;
}

function UptimeSparkline({ points }: { points: HourPoint[] }) {
  return (
    <div role="img" aria-label="Overall uptime per hour over the last 24 hours" className="h-14 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <XAxis dataKey="start" hide />
          <YAxis hide domain={[0, 100]} />
          <Tooltip
            cursor={{ stroke: "var(--border-strong)" }}
            content={
              <MiniTooltip
                format={(p) =>
                  p.uptime === null ? "No checks" : `${formatUptime(p.uptime)} up · ${p.total} checks`
                }
              />
            }
          />
          <Area
            dataKey="uptime"
            type="monotone"
            stroke="var(--chart-1)"
            strokeWidth={2}
            fill="var(--chart-1)"
            fillOpacity={0.12}
            connectNulls={false}
            dot={(props: { cx?: number; cy?: number; index?: number }) => {
              const i = props.index ?? -1;
              const isolated =
                points[i]?.uptime != null &&
                points[i - 1]?.uptime == null &&
                points[i + 1]?.uptime == null;
              return isolated && props.cx != null && props.cy != null ? (
                <circle key={i} cx={props.cx} cy={props.cy} r={3} fill="var(--chart-1)" />
              ) : (
                <g key={i} />
              );
            }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

function HourBars({
  points,
  field,
  color,
  label,
  unit,
}: {
  points: HourPoint[];
  field: "down" | "slow";
  color: string;
  label: string;
  unit: string;
}) {
  const data = points.map((p, i) => ({ ...p, isLast: i === points.length - 1 }));
  const max = Math.max(1, ...points.map((p) => p[field]));
  return (
    <div role="img" aria-label={label} className="h-10 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 0, right: 0, bottom: 0, left: 0 }} barCategoryGap={2}>
          <XAxis dataKey="start" hide />
          <YAxis hide domain={[0, max]} />
          <Tooltip
            cursor={false}
            content={<MiniTooltip format={(p) => `${p[field]} ${unit} of ${p.total} checks`} />}
          />
          <Bar
            dataKey={(p: HourPoint) => (p.total === 0 ? max * 0.05 : Math.max(p[field], max * 0.1))}
            isAnimationActive={false}
            shape={(props: {
              x?: number;
              y?: number;
              width?: number;
              height?: number;
              payload?: HourPoint & { isLast: boolean };
            }) => {
              const p = props.payload;
              const empty = !p || p.total === 0;
              const hasEvents = !!p && p[field] > 0;
              return (
                <rect
                  x={props.x}
                  y={props.y}
                  width={props.width}
                  height={props.height}
                  rx={2}
                  fill={
                    empty
                      ? "var(--border)"
                      : hasEvents
                        ? color
                        : `color-mix(in oklab, ${color} 25%, transparent)`
                  }
                />
              );
            }}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function AllocationBar({ summary }: { summary: Summary }) {
  const other = summary.paused + summary.pending;
  const parts = [
    { label: "Up", value: summary.up, color: "var(--status-up)" },
    { label: "Slow", value: summary.slow, color: "var(--status-slow)" },
    { label: "Down", value: summary.down, color: "var(--status-down)" },
    { label: "Idle", value: other, color: "var(--status-neutral)", hint: "Paused, or not checked yet" },
  ];
  const total = parts.reduce((n, p) => n + p.value, 0);
  return (
    <div className="space-y-3">
      <div
        className="flex h-2.5 w-full gap-[2px] overflow-hidden rounded-sm bg-[var(--bg-subtle)]"
        role="img"
        aria-label={parts.map((p) => `${p.label} ${p.value}`).join(", ")}
      >
        {total > 0 &&
          parts
            .filter((p) => p.value > 0)
            .map((p) => (
              <span
                key={p.label}
                className="progress-grow h-full first:rounded-l-sm last:rounded-r-sm"
                style={{ width: `${(p.value / total) * 100}%`, backgroundColor: p.color }}
              />
            ))}
      </div>
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5">
        {parts.map((p) => (
          <li key={p.label} className="flex items-center gap-2 text-xs" title={"hint" in p ? p.hint : undefined}>
            <span className="size-2.5 shrink-0 rounded-[3px]" style={{ backgroundColor: p.color }} />
            <span className="min-w-0 flex-1 truncate text-[var(--text-secondary)]">{p.label}</span>
            <span className="font-semibold tabular-nums text-[var(--text-primary)]">{p.value}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SummaryCards({
  summary,
  websites,
  period,
  slowThresholdMs,
}: {
  summary: Summary | undefined;
  websites: WebsiteListItem[];
  period: UptimePeriod;
  slowThresholdMs: number;
}) {
  const hours = useMemo(() => aggregateHours(websites), [websites]);
  const hasHours = hours.some((h) => h.total > 0);

  return (
    <section aria-label="Monitoring summary" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card
        title="Overall uptime"
        icon={<Activity className="size-[18px]" strokeWidth={1.75} />}
        value={summary ? formatUptime(summary.uptime.uptimePercent) : "–"}
        qualifier={
          summary ? `${PERIOD_LABELS[period]} · ${summary.uptime.totalChecks} checks` : "Loading"
        }
      >
        {hasHours ? <UptimeSparkline points={hours} /> : <ChartSkeleton height="h-14" />}
        <AxisLabels />
      </Card>

      <Card
        title="Monitored websites"
        icon={<Globe className="size-[18px]" strokeWidth={1.75} />}
        value={summary ? summary.total : "–"}
        qualifier={summary ? `${summary.active} active · ${summary.paused} paused` : "Loading"}
      >
        {summary ? <AllocationBar summary={summary} /> : <ChartSkeleton height="h-16" />}
      </Card>

      <Card
        title="Down"
        icon={<AlertTriangle className="size-[18px]" strokeWidth={1.75} />}
        value={summary ? summary.down : "–"}
        qualifier={
          summary
            ? `${summary.ongoingIncidents} ongoing incident${summary.ongoingIncidents === 1 ? "" : "s"}`
            : "Loading"
        }
      >
        {hasHours ? (
          <HourBars
            points={hours}
            field="down"
            color="var(--status-down)"
            label="Failed checks per hour over the last 24 hours"
            unit="failed"
          />
        ) : (
          <ChartSkeleton height="h-10" />
        )}
        <AxisLabels />
      </Card>

      <Card
        title="Slow"
        icon={<Gauge className="size-[18px]" strokeWidth={1.75} />}
        value={summary ? summary.slow : "–"}
        qualifier={`Threshold ${formatMs(slowThresholdMs)}`}
      >
        {hasHours ? (
          <HourBars
            points={hours}
            field="slow"
            color="var(--status-slow)"
            label="Slow checks per hour over the last 24 hours"
            unit="slow"
          />
        ) : (
          <ChartSkeleton height="h-10" />
        )}
        <AxisLabels />
      </Card>
    </section>
  );
}
