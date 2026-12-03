"use client";

import {
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatExactTimestamp, formatShortTime } from "@/lib/format";
import { CHART_RANGE_LABELS } from "@/lib/periods";
import type { ChartData, ChartPoint, ChartRange } from "@/lib/types";

interface ResponseTimeChartProps {
  data: ChartData | undefined;
  range: ChartRange;
  loading?: boolean;
  onRangeChange: (range: ChartRange) => void;
}

interface PlottedPoint extends ChartPoint {
  tsLabel: string;
  failureMarkerY: number | null;
}

const RANGES: ChartRange[] = ["1h", "24h", "7d"];

/** Rounds an axis maximum up to a readable value (e.g. 473 -> 500, 1840 -> 2000). */
function niceCeil(value: number): number {
  if (value <= 0) return 500;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const step = magnitude / 2;
  return Math.ceil(value / step) * step;
}

function formatAxisTick(iso: string, range: ChartRange): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (range === "7d") {
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  }
  return formatShortTime(iso);
}

function CustomTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: PlottedPoint }>;
}) {
  if (!active || !payload || payload.length === 0) return null;
  const pt = payload[0].payload;

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] p-3 text-xs shadow-sm">
      <p className="font-mono text-[11px] text-[var(--text-secondary)]">
        {formatExactTimestamp(pt.t)}
      </p>
      <div className="mt-1.5 space-y-0.5 font-mono tabular-nums">
        {pt.total === 0 ? (
          <p className="text-[var(--text-muted)]">No checks recorded</p>
        ) : (
          <>
            <p className="text-[var(--text-primary)]">
              Avg latency:{" "}
              <span className="font-semibold">
                {pt.avgMs !== null ? `${pt.avgMs} ms` : "-"}
              </span>
            </p>
            {pt.maxMs !== null && pt.maxMs !== pt.avgMs && (
              <p className="text-[var(--text-secondary)]">Max latency: {pt.maxMs} ms</p>
            )}
            <p className="text-[var(--text-secondary)]">Checks: {pt.total}</p>
            {pt.slow > 0 && (
              <p className="text-[var(--status-slow)]">Slow checks: {pt.slow}</p>
            )}
            {pt.down > 0 && (
              <p className="font-medium text-[var(--status-down)]">
                Failed checks: {pt.down}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function ResponseTimeChart({
  data,
  range,
  loading = false,
  onRangeChange,
}: ResponseTimeChartProps) {
  const points: PlottedPoint[] = (data?.points ?? []).map((p) => ({
    ...p,
    tsLabel: formatAxisTick(p.t, range),
    failureMarkerY: p.down > 0 ? 0 : null,
  }));

  const hasAnyData = points.some((p) => p.total > 0);
  const maxMeasured = points.reduce((m, p) => Math.max(m, p.avgMs ?? 0, p.maxMs ?? 0), 0);
  const yMax = niceCeil(
    Math.max(
      maxMeasured > 0 ? maxMeasured * 1.15 : 500,
      data ? Math.min(data.slowThresholdMs, maxMeasured * 1.25 || 500) : 500,
    ),
  );
  // With few data points (new monitor, or gaps between checks) a line segment
  // needs two neighbours to be visible, so draw a dot for every point instead.
  const pointsWithData = points.filter((p) => p.avgMs !== null).length;
  const showDots = range === "1h" || pointsWithData <= 60;

  return (
    <section className="pulse-card p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-medium leading-6 text-[var(--text-primary)]">Response time</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            {CHART_RANGE_LABELS[range]}
            {data && data.bucketSeconds > 0
              ? ` · ${Math.round(data.bucketSeconds / 60)}m averages`
              : " · Individual checks"}
          </p>
        </div>

        <div
          role="group"
          aria-label="Chart time range"
          className="inline-flex self-start rounded-lg bg-[var(--bg-subtle)] p-1"
        >
          {RANGES.map((r) => {
            const active = range === r;
            return (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                aria-pressed={active}
                className={`rounded-md px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                  active
                    ? "nav-item-active"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {r}
              </button>
            );
          })}
        </div>
      </div>

      <div className="dot-grid mt-4 h-72 w-full overflow-hidden rounded-md">
        {loading && !data ? (
          <div className="h-full w-full rounded bg-[var(--bg-subtle)]" />
        ) : !hasAnyData ? (
          <div className="flex h-full items-center justify-center rounded border border-dashed border-[var(--border)] text-sm text-[var(--text-muted)]">
            No completed checks in the selected {CHART_RANGE_LABELS[range].toLowerCase()} window.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={points} margin={{ top: 10, right: 12, left: -10, bottom: 4 }}>
              <XAxis
                dataKey="t"
                tickFormatter={(v) => formatAxisTick(String(v), range)}
                minTickGap={36}
                tick={{ fontSize: 11, fill: "var(--text-muted)", fontFamily: "var(--font-plex-mono)" }}
                axisLine={{ stroke: "var(--border)" }}
                tickLine={false}
              />
              <YAxis
                domain={[0, yMax]}
                tickFormatter={(v) => `${v}`}
                unit=" ms"
                width={66}
                tick={{ fontSize: 11, fill: "var(--text-muted)", fontFamily: "var(--font-plex-mono)" }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip content={<CustomTooltip />} cursor={{ stroke: "var(--border-strong)", strokeDasharray: "3 3" }} />
              {data && data.slowThresholdMs <= yMax && (
                <ReferenceLine
                  y={data.slowThresholdMs}
                  stroke="var(--status-slow)"
                  strokeDasharray="4 4"
                  strokeWidth={1}
                />
              )}
              <Line
                type="monotone"
                dataKey="avgMs"
                name="Response time (ms)"
                stroke="var(--chart-1)"
                strokeWidth={2}
                dot={showDots ? { r: 2.5, fill: "var(--chart-1)", strokeWidth: 0 } : false}
                activeDot={{ r: 4, fill: "var(--chart-1)", stroke: "var(--bg-surface)", strokeWidth: 2 }}
                connectNulls={false}
                isAnimationActive={false}
              />
              <Scatter
                dataKey="failureMarkerY"
                name="Failed check"
                fill="var(--status-down)"
                isAnimationActive={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-end gap-4 text-sm text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-[3px] bg-[var(--chart-1)]" aria-hidden="true" />
          Response time (ms)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-0.5 w-3.5 border-t border-dashed border-[var(--status-slow)]"
            aria-hidden="true"
          />
          Slow threshold ({data?.slowThresholdMs ?? 2000} ms)
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="size-3 rounded-full bg-[var(--status-down)]" aria-hidden="true" />
          Failed check (shown at 0 ms)
        </span>
      </div>
    </section>
  );
}

