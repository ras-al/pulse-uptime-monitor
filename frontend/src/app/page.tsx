"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { AlertTriangle, ArrowUpRight, CheckCircle2, Info, Plus, RefreshCw, Sparkles } from "lucide-react";
import { AddWebsiteModal } from "@/components/AddWebsiteModal";
import { ExplanationDrawer } from "@/components/ExplanationDrawer";
import { PageHeader, PeriodSelect, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/PageHeader";
import { StatusBadge } from "@/components/StatusBadge";
import { SummaryCards } from "@/components/SummaryCards";
import { WebsitesTable } from "@/components/WebsitesTable";
import { swrFetcher } from "@/lib/api-client";
import {
  displayStatusOf,
  formatExactTimestamp,
  formatMs,
  formatRelativeTime,
  friendlyReason,
} from "@/lib/format";
import { PERIOD_LABELS } from "@/lib/periods";
import { tagStyle } from "@/lib/ui";
import type {
  ActivityEvent,
  EventType,
  Settings,
  Summary,
  UptimePeriod,
  WebsiteListItem,
} from "@/lib/types";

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
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const {
    data: websitesData,
    error: websitesError,
    isLoading: websitesLoading,
    isValidating,
    mutate: mutateWebsites,
  } = useSWR<WebsitesResponse>(`/api/websites?period=${period}`, swrFetcher, {
    refreshInterval: 15_000,
    keepPreviousData: true,
    onSuccess: () => setUpdatedAt(Date.now()),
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
      <PageHeader
        title="Overview"
        meta={[
          <>
            <span className="text-[var(--text-muted)]">Updated </span>
            {updatedAt ? formatRelativeTime(new Date(updatedAt).toISOString()) : "loading"}
          </>,
          <>
            <span className="text-[var(--text-muted)]">Checked every </span>
            <span className="font-medium">{checkIntervalSeconds}s</span>
          </>,
          <>
            <span className="text-[var(--text-muted)]">Slow at </span>
            <span className="font-medium">{formatMs(slowThresholdMs)}</span>
          </>,
        ]}
        actions={
          <>
            <PeriodSelect value={period} onChange={setPeriod} />
            <button type="button" onClick={refreshAll} disabled={isValidating} className={SECONDARY_BUTTON}>
              <RefreshCw className={`h-3.5 w-3.5 ${isValidating ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button type="button" onClick={() => setAddOpen(true)} className={PRIMARY_BUTTON}>
              <Plus className="h-4 w-4" />
              Add website
            </button>
          </>
        }
      />

      {websitesError && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg border border-[var(--status-down-border)] bg-[var(--status-down-bg)] px-4 py-3 text-sm text-[var(--status-down)]"
        >
          <span>Unable to load monitoring data. Check database connectivity and try again.</span>
          <button
            type="button"
            onClick={refreshAll}
            className="rounded-md border border-[var(--status-down-border)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--status-down)]"
          >
            Retry
          </button>
        </div>
      )}

      <SummaryCards
        summary={summary}
        websites={websites}
        period={period}
        slowThresholdMs={slowThresholdMs}
      />

      {/* Needs attention: plain-language answer to "is everything OK?" */}
      {websitesData && websites.length > 0 && (
        problemSites.length > 0 ? (
          <section aria-label="Websites that need attention" className="pulse-card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h2 className="text-lg leading-6 font-medium text-[var(--text-primary)]">Needs attention</h2>
                <span
                  className="pulse-tag"
                  style={tagStyle(anyDown ? "var(--status-down)" : "var(--status-slow)")}
                >
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {problemSites.length === 1 ? "1 website" : `${problemSites.length} websites`}
                </span>
              </div>
            </div>
            <ul className="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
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
                    className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="flex min-w-0 items-center gap-3 text-sm">
                      <StatusBadge status={st} slowThresholdMs={slowThresholdMs} />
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
                      className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-md bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)] sm:self-auto"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      Explain why
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : checkedActiveSites.length > 0 ? (
          <section
            aria-label="All websites healthy"
            className="pulse-card flex items-center gap-3 px-4 py-3 text-sm"
          >
            <span className="pulse-tag" style={tagStyle("var(--status-up)")}>
              <CheckCircle2 className="h-3.5 w-3.5" />
              All clear
            </span>
            <span className="text-[var(--text-secondary)]">All monitored websites are working normally.</span>
          </section>
        ) : null
      )}

      <div className="grid min-w-0 gap-3 2xl:grid-cols-3">
        {/* Monitored websites */}
        <section className="pulse-card min-w-0 space-y-4 p-4 2xl:col-span-2">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg leading-6 font-medium text-[var(--text-primary)]">Monitored websites</h2>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                Uptime over {PERIOD_LABELS[period].toLowerCase()}; bars show the last 24 hours.
              </p>
            </div>
            <Link
              href="/monitors"
              className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              View all
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>

          <WebsitesTable
            websites={websites}
            period={period}
            loading={websitesLoading}
            onChanged={refreshAll}
            onExplain={(site) => setExplainTarget(site)}
            onAddClick={() => setAddOpen(true)}
            embedded
          />

          <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3 text-xs text-[var(--text-secondary)] lg:flex-row lg:flex-wrap lg:items-center lg:gap-x-5">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
              <Info className="h-3.5 w-3.5" />
              How status is decided
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px] bg-[var(--status-up)]" aria-hidden="true" />
              <b className="font-semibold text-[var(--text-primary)]">Up</b> responds in under {formatMs(slowThresholdMs)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px] bg-[var(--status-slow)]" aria-hidden="true" />
              <b className="font-semibold text-[var(--text-primary)]">Slow</b> works, but takes {formatMs(slowThresholdMs)} or more
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-[3px] bg-[var(--status-down)]" aria-hidden="true" />
              <b className="font-semibold text-[var(--text-primary)]">Down</b> error page, timeout, SSL or DNS failure
            </span>
          </div>
        </section>

        {/* Recent activity */}
        <section className="pulse-card flex min-w-0 flex-col gap-3 p-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-lg leading-6 font-medium text-[var(--text-primary)]">Recent activity</h2>
            <Link
              href="/incidents"
              className="inline-flex items-center gap-1 rounded-md bg-[var(--bg-subtle)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
            >
              Incidents
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>

          {eventsError ? (
            <p className="py-6 text-sm text-[var(--status-down)]">Failed to load activity feed.</p>
          ) : events.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text-muted)]">
              No monitoring activity recorded yet.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {events.map((ev) => {
                const meta = EVENT_LABELS[ev.type];
                return (
                  <li key={ev.id} className="flex items-start gap-3 py-3 text-sm">
                    <span
                      className={`mt-1.5 size-2.5 shrink-0 rounded-[3px] ${meta.dot}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="min-w-0 truncate">
                          <span className="font-medium text-[var(--text-secondary)]">{meta.label}</span>{" "}
                          {ev.websiteId ? (
                            <Link
                              href={`/monitors/${ev.websiteId}`}
                              className="font-medium text-[var(--text-primary)] hover:underline"
                            >
                              {ev.websiteName}
                            </Link>
                          ) : (
                            <span className="font-medium text-[var(--text-primary)]">{ev.websiteName}</span>
                          )}
                        </span>
                        <span
                          className="shrink-0 font-mono text-xs text-[var(--text-muted)]"
                          title={formatExactTimestamp(ev.createdAt)}
                        >
                          {formatRelativeTime(ev.createdAt)}
                        </span>
                      </div>
                      {ev.detail && (
                        <p className="mt-0.5 truncate text-xs text-[var(--text-muted)]" title={ev.detail}>
                          {ev.detail}
                        </p>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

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
