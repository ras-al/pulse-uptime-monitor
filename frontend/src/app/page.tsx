"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { AlertTriangle, CheckCircle2, Info, Plus, RefreshCw, Sparkles } from "lucide-react";
import { AddWebsiteModal } from "@/components/AddWebsiteModal";
import { ExplanationDrawer } from "@/components/ExplanationDrawer";
import { WebsitesTable } from "@/components/WebsitesTable";
import { swrFetcher } from "@/lib/api-client";
import {
  displayStatusOf,
  formatExactTimestamp,
  formatMs,
  formatRelativeTime,
  formatUptime,
  friendlyReason,
} from "@/lib/format";
import { PERIOD_LABELS } from "@/lib/periods";
import type {
  ActivityEvent,
  EventType,
  Settings,
  Summary,
  UptimePeriod,
  WebsiteListItem,
} from "@/lib/types";
import { UPTIME_PERIODS } from "@/lib/types";

interface WebsitesResponse {
  period: UptimePeriod;
  summary: Summary;
  websites: WebsiteListItem[];
}

interface SettingsResponse {
  settings: Settings;
}

interface EventsResponse {
  events: ActivityEvent[];
}

const EVENT_LABELS: Record<EventType, { label: string; dot: string }> = {
  WEBSITE_ADDED: { label: "Added", dot: "bg-[var(--text-muted)]" },
  WEBSITE_REMOVED: { label: "Removed", dot: "bg-[var(--text-muted)]" },
  MONITORING_PAUSED: { label: "Paused", dot: "bg-[var(--status-neutral)]" },
  MONITORING_RESUMED: { label: "Resumed", dot: "bg-[var(--status-up)]" },
  WENT_DOWN: { label: "Down", dot: "bg-[var(--status-down)]" },
  RECOVERED: { label: "Recovered", dot: "bg-[var(--status-up)]" },
  BECAME_SLOW: { label: "Slow", dot: "bg-[var(--status-slow)]" },
};

export default function OverviewPage() {
  const [period, setPeriod] = useState<UptimePeriod>("24h");
  const [addOpen, setAddOpen] = useState(false);
  const [explainTarget, setExplainTarget] = useState<WebsiteListItem | null>(null);

  const {
    data: websitesData,
    error: websitesError,
    isLoading: websitesLoading,
    isValidating,
    mutate: mutateWebsites,
  } = useSWR<WebsitesResponse>(`/api/websites?period=${period}`, swrFetcher, {
    refreshInterval: 15_000,
    keepPreviousData: true,
  });

  const {
    data: eventsData,
    error: eventsError,
    mutate: mutateEvents,
  } = useSWR<EventsResponse>("/api/events?limit=15", swrFetcher, {
    refreshInterval: 15_000,
  });

  const { data: settingsData } = useSWR<SettingsResponse>("/api/settings", swrFetcher, {
    refreshInterval: 60_000,
  });
  const slowThresholdMs = settingsData?.settings.slowThresholdMs ?? 2000;
  const checkIntervalSeconds = settingsData?.settings.checkIntervalSeconds ?? 60;

  function refreshAll() {
    void mutateWebsites();
    void mutateEvents();
  }

  const summary = websitesData?.summary;
  const websites = websitesData?.websites ?? [];
  const events = eventsData?.events ?? [];
  const problemSites = websites.filter((w) => {
    const st = displayStatusOf(w);
    return st === "DOWN" || st === "SLOW";
  });
  const anyDown = problemSites.some((w) => displayStatusOf(w) === "DOWN");
  const checkedActiveSites = websites.filter((w) => w.isActive && w.currentStatus !== null);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Overview
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Is every website up? Status, uptime and response time for everything you monitor.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Uptime calculation period"
            className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-0.5"
          >
            {UPTIME_PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`rounded px-2.5 py-1 font-mono text-xs font-medium transition-colors ${
                  period === p
                    ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                {p}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={refreshAll}
            disabled={isValidating}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isValidating ? "animate-spin" : ""}`} />
            Refresh
          </button>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3.5 py-1.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
          >
            <Plus className="h-4 w-4" />
            Add Website
          </button>
        </div>
      </div>

      {websitesError && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-md border border-[var(--status-down-border)] bg-[var(--status-down-bg)] px-4 py-3 text-sm text-[var(--status-down)]"
        >
          <span>Unable to load monitoring data. Check database connectivity and try again.</span>
          <button
            type="button"
            onClick={refreshAll}
            className="rounded border border-[var(--status-down-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--status-down)]"
          >
            Retry
          </button>
        </div>
      )}

      {/* Health banner: plain-language answer to "is everything OK?" */}
      {websitesData && websites.length > 0 && (
        problemSites.length > 0 ? (
          <section
            aria-label="Websites that need attention"
            className={`rounded-md border ${
              anyDown
                ? "border-[var(--status-down-border)] bg-[var(--status-down-bg)]"
                : "border-[var(--status-slow-border)] bg-[var(--status-slow-bg)]"
            }`}
          >
            <div
              className={`flex items-center gap-2 px-4 pt-3.5 pb-2 text-sm font-semibold ${
                anyDown ? "text-[var(--status-down)]" : "text-[var(--status-slow)]"
              }`}
            >
              <AlertTriangle className="h-4 w-4" />
              {problemSites.length === 1
                ? "1 website needs attention"
                : `${problemSites.length} websites need attention`}
            </div>
            <ul
              className={`divide-y border-t ${
                anyDown
                  ? "divide-[var(--status-down-border)] border-[var(--status-down-border)]"
                  : "divide-[var(--status-slow-border)] border-[var(--status-slow-border)]"
              }`}
            >
              {problemSites.map((site) => {
                const st = displayStatusOf(site);
                const reason =
                  st === "SLOW"
                    ? `Responding slowly (${formatMs(site.lastResponseTimeMs)}, limit ${formatMs(slowThresholdMs)})`
                    : (friendlyReason(site.lastErrorCode, site.lastStatusCode, site.lastErrorMessage) ??
                      "Check failed");
                return (
                  <li
                    key={site.id}
                    className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-2.5 text-sm">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          st === "DOWN" ? "bg-[var(--status-down)]" : "bg-[var(--status-slow)]"
                        }`}
                        aria-hidden="true"
                      />
                      <Link
                        href={`/monitors/${site.id}`}
                        className="shrink-0 font-medium text-[var(--text-primary)] hover:underline"
                      >
                        {site.name}
                      </Link>
                      <span className="truncate text-[var(--text-secondary)]">{reason}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setExplainTarget(site)}
                      className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md bg-[var(--accent)] px-3 py-1 text-xs font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] sm:self-auto"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Explain why
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : checkedActiveSites.length > 0 ? (
          <section
            aria-label="All websites healthy"
            className="flex items-center gap-2.5 rounded-md border border-[var(--status-up-border)] bg-[var(--status-up-bg)] px-4 py-3 text-sm text-[var(--status-up)]"
          >
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span className="font-medium">All monitored websites are working normally.</span>
          </section>
        ) : null
      )}

      {/* Summary Strip */}
      <section aria-label="Monitoring summary">
        <div className="grid grid-cols-2 divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--bg-surface)] sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          <div className="p-4">
            <p className="text-xs font-medium text-[var(--text-secondary)]">Total Websites</p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {summary ? summary.total : "-"}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
              {summary ? `${summary.active} active · ${summary.paused} paused` : "Loading"}
            </p>
          </div>

          <div className="p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              <span className="h-2 w-2 rounded-full bg-[var(--status-up)]" aria-hidden="true" />
              Up
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {summary ? summary.up : "-"}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
              Healthy HTTP 2xx-3xx
            </p>
          </div>

          <div className="p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              <span className="h-2 w-2 rounded-full bg-[var(--status-slow)]" aria-hidden="true" />
              Slow
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {summary ? summary.slow : "-"}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
              Above latency threshold
            </p>
          </div>

          <div className="p-4">
            <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
              <span className="h-2 w-2 rounded-full bg-[var(--status-down)]" aria-hidden="true" />
              Down
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {summary ? summary.down : "-"}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
              {summary ? `${summary.ongoingIncidents} ongoing incident(s)` : "-"}
            </p>
          </div>

          <div className="col-span-2 p-4 sm:col-span-1">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              Overall Uptime
            </p>
            <p className="mt-1.5 font-mono text-2xl font-semibold tabular-nums text-[var(--text-primary)]">
              {summary ? formatUptime(summary.uptime.uptimePercent) : "-"}
            </p>
            <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
              {PERIOD_LABELS[period]}
              {summary ? ` · ${summary.uptime.totalChecks} checks` : ""}
            </p>
          </div>
        </div>
      </section>

      {/* Status legend: what UP / SLOW / DOWN mean */}
      <section
        aria-label="How statuses are decided"
        className="flex flex-col gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-4 py-3 text-xs text-[var(--text-secondary)] lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-5 lg:gap-y-1.5"
      >
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
          <Info className="h-3.5 w-3.5" />
          Checked every {checkIntervalSeconds}s
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--status-up)]" aria-hidden="true" />
          <b className="font-semibold text-[var(--text-primary)]">UP</b> responds in under {formatMs(slowThresholdMs)}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--status-slow)]" aria-hidden="true" />
          <b className="font-semibold text-[var(--text-primary)]">SLOW</b> works, but takes {formatMs(slowThresholdMs)} or more
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-full bg-[var(--status-down)]" aria-hidden="true" />
          <b className="font-semibold text-[var(--text-primary)]">DOWN</b> error page, timeout, SSL or DNS failure
        </span>
        <span className="inline-flex items-center gap-1.5" title="Hover a bar to see that hour's checks">
          <span className="inline-flex items-center gap-[2px]" aria-hidden="true">
            <span className="h-3 w-[3px] rounded-[1px] bg-[var(--border-strong)] opacity-45" />
            <span className="h-3 w-[3px] rounded-[1px] bg-[var(--status-up)]" />
            <span className="h-3 w-[3px] rounded-[1px] bg-[var(--status-down)]" />
          </span>
          Bars = last 24 hours, 1 bar per hour (grey = no checks)
        </span>
      </section>

      {/* Monitored Websites */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Monitored Websites
          </h2>
          <Link
            href="/monitors"
            className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            View all monitors →
          </Link>
        </div>

        <WebsitesTable
          websites={websites}
          period={period}
          loading={websitesLoading}
          onChanged={refreshAll}
          onExplain={(site) => setExplainTarget(site)}
          onAddClick={() => setAddOpen(true)}
        />
      </section>

      {/* Recent Activity */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Recent Activity
          </h2>
          <Link
            href="/incidents"
            className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            View incidents →
          </Link>
        </div>

        <div className="rounded-md border border-[var(--border)] bg-[var(--bg-surface)]">
          {eventsError ? (
            <p className="px-4 py-6 text-sm text-[var(--status-down)]">
              Failed to load activity feed.
            </p>
          ) : events.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
              No monitoring activity recorded yet.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {events.map((ev) => {
                const meta = EVENT_LABELS[ev.type];
                return (
                  <li
                    key={ev.id}
                    className="flex flex-col gap-1 px-4 py-3 text-sm sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                      <span
                        className={`mt-1.5 sm:mt-0 h-2 w-2 shrink-0 rounded-full ${meta.dot}`}
                        aria-hidden="true"
                      />
                      <span className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-secondary)] shrink-0 w-20">
                        {meta.label}
                      </span>
                      {ev.websiteId ? (
                        <Link
                          href={`/monitors/${ev.websiteId}`}
                          className="font-medium text-[var(--text-primary)] hover:underline truncate"
                        >
                          {ev.websiteName}
                        </Link>
                      ) : (
                        <span className="font-medium text-[var(--text-secondary)] truncate">
                          {ev.websiteName}
                        </span>
                      )}
                      {ev.detail && (
                        <span className="hidden md:inline truncate text-xs text-[var(--text-secondary)]">
                          - {ev.detail}
                        </span>
                      )}
                    </div>

                    <div className="flex items-center justify-between sm:justify-end gap-3 pl-4 sm:pl-0">
                      {ev.detail && (
                        <span className="md:hidden truncate text-xs text-[var(--text-secondary)]">
                          {ev.detail}
                        </span>
                      )}
                      <span
                        className="font-mono text-xs text-[var(--text-muted)] whitespace-nowrap"
                        title={formatExactTimestamp(ev.createdAt)}
                      >
                        {formatRelativeTime(ev.createdAt)}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>

      <AddWebsiteModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={() => refreshAll()}
      />

      <ExplanationDrawer
        open={explainTarget !== null}
        websiteId={explainTarget?.id ?? null}
        websiteName={explainTarget?.name ?? ""}
        onClose={() => setExplainTarget(null)}
      />
    </div>
  );
}

