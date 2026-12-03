"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import {
  ArrowLeft,
  ExternalLink,
  Pause,
  Play,
  RefreshCw,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ApiClientError, apiFetch, swrFetcher } from "@/lib/api-client";
import {
  displayStatusOf,
  formatDurationSeconds,
  formatExactTimestamp,
  formatMs,
  formatRelativeTime,
  formatUptime,
  friendlyReason,
  statusMeaning,
} from "@/lib/format";
import type {
  ChartData,
  ChartRange,
  CheckRecord,
  CheckStatus,
  Explanation,
  Incident,
  WebsiteDetail,
} from "@/lib/types";
import { UPTIME_PERIODS } from "@/lib/types";
import { ConfirmDialog } from "./ConfirmDialog";
import { ExplanationDrawer, ExplanationView } from "./ExplanationDrawer";
import { ResponseTimeChart } from "./ResponseTimeChart";
import { StatusBadge } from "./StatusBadge";
import { useToast } from "./ToastProvider";

interface DetailResponse {
  website: WebsiteDetail;
}

interface ChecksResponse {
  items: CheckRecord[];
  nextCursor: string | null;
}

interface IncidentsResponse {
  items: Incident[];
  nextCursor: string | null;
}

export function MonitorDetailClient({ id }: { id: string }) {
  const router = useRouter();
  const { notify } = useToast();

  // null = the user has not picked a range yet; we then choose a sensible one.
  const [pickedChartRange, setChartRange] = useState<ChartRange | null>(null);
  const [checkStatusFilter, setCheckStatusFilter] = useState<"ALL" | CheckStatus>("ALL");
  const [extraChecksState, setExtraChecksState] = useState<{
    filterKey: string;
    items: CheckRecord[];
    nextCursor: string | null;
  } | null>(null);
  const [loadingMoreChecks, setLoadingMoreChecks] = useState(false);

  const [explanation, setExplanation] = useState<Explanation | null>(null);
  const [explainLoading, setExplainLoading] = useState(false);
  const [explainError, setExplainError] = useState<string | null>(null);

  const [drawerIncidentId, setDrawerIncidentId] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [busyAction, setBusyAction] = useState<"check" | "toggle" | "delete" | null>(null);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  const {
    data: detailData,
    error: detailError,
    isLoading: detailLoading,
    mutate: mutateDetail,
  } = useSWR<DetailResponse>(`/api/websites/${id}`, swrFetcher, {
    refreshInterval: 15_000,
  });

  // A monitor added in the last 2 hours has almost nothing to show on a
  // 24-hour axis, so start it on the 1-hour view.
  const createdAt = detailData?.website.createdAt;
  const lastCheckedAt = detailData?.website.lastCheckedAt;
  const isNewMonitor =
    createdAt && lastCheckedAt
      ? Date.parse(lastCheckedAt) - Date.parse(createdAt) < 2 * 3_600_000
      : false;
  const chartRange: ChartRange = pickedChartRange ?? (isNewMonitor ? "1h" : "24h");

  const {
    data: chartData,
    isLoading: chartLoading,
    mutate: mutateChart,
  } = useSWR<ChartData>(detailData ? `/api/websites/${id}/chart?range=${chartRange}` : null, swrFetcher, {
    refreshInterval: 15_000,
    keepPreviousData: true,
  });

  const checksKey =
    checkStatusFilter === "ALL"
      ? `/api/websites/${id}/checks?limit=20`
      : `/api/websites/${id}/checks?limit=20&status=${checkStatusFilter}`;

  const {
    data: checksData,
    isLoading: checksLoading,
    mutate: mutateChecks,
  } = useSWR<ChecksResponse>(checksKey, swrFetcher, {
    refreshInterval: 15_000,
  });

  const {
    data: incidentsData,
    isLoading: incidentsLoading,
    mutate: mutateIncidents,
  } = useSWR<IncidentsResponse>(`/api/websites/${id}/incidents?limit=15`, swrFetcher, {
    refreshInterval: 20_000,
  });

  useEffect(() => {
    let active = true;
    apiFetch<{ explanation: Explanation | null }>(`/api/websites/${id}/explain`)
      .then((res) => {
        if (active && res.explanation) setExplanation(res.explanation);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [id]);

  const handleGenerateExplanation = useCallback(
    async (refresh: boolean) => {
      setExplainLoading(true);
      setExplainError(null);
      try {
        const res = await apiFetch<{ explanation: Explanation }>(
          `/api/websites/${id}/explain`,
          {
            method: "POST",
            body: JSON.stringify({ refresh }),
          },
        );
        setExplanation(res.explanation);
      } catch (err) {
        setExplainError(
          err instanceof ApiClientError ? err.message : "Failed to generate diagnostic.",
        );
      } finally {
        setExplainLoading(false);
      }
    },
    [id],
  );

  function refreshAll() {
    void mutateDetail();
    void mutateChart();
    void mutateChecks();
    void mutateIncidents();
  }

  async function handleCheckNow() {
    setBusyAction("check");
    try {
      await apiFetch(`/api/websites/${id}/check`, { method: "POST" });
      notify("Immediate check queued for the next worker cycle", "success");
      setTimeout(() => refreshAll(), 3000);
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : "Failed to queue check", "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleToggleActive(isActive: boolean) {
    setBusyAction("toggle");
    try {
      await apiFetch(`/api/websites/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !isActive }),
      });
      notify(isActive ? "Monitoring paused" : "Monitoring resumed", "success");
      refreshAll();
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : "Failed to update monitor", "error");
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDelete() {
    setBusyAction("delete");
    try {
      await apiFetch(`/api/websites/${id}`, { method: "DELETE" });
      notify("Website monitor removed", "success");
      router.push("/monitors");
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : "Failed to remove monitor", "error");
      setBusyAction(null);
    }
  }

  const activeExtra =
    extraChecksState?.filterKey === checkStatusFilter ? extraChecksState : null;
  const nextCheckCursor = activeExtra
    ? activeExtra.nextCursor
    : (checksData?.nextCursor ?? null);

  async function loadMoreChecks() {
    if (!nextCheckCursor || loadingMoreChecks) return;
    setLoadingMoreChecks(true);
    try {
      const qs = new URLSearchParams({ limit: "20", beforeId: nextCheckCursor });
      if (checkStatusFilter !== "ALL") qs.set("status", checkStatusFilter);
      const res = await apiFetch<ChecksResponse>(`/api/websites/${id}/checks?${qs.toString()}`);
      setExtraChecksState((prev) => ({
        filterKey: checkStatusFilter,
        items: [
          ...(prev?.filterKey === checkStatusFilter ? prev.items : []),
          ...res.items,
        ],
        nextCursor: res.nextCursor,
      }));
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : "Failed to load more checks", "error");
    } finally {
      setLoadingMoreChecks(false);
    }
  }

  if (detailError) {
    const isNotFound = detailError instanceof ApiClientError && detailError.status === 404;
    return (
      <div className="space-y-4">
        <Link
          href="/monitors"
          className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Monitors
        </Link>
        <div className="rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-6">
          <h1 className="text-base font-semibold text-[var(--text-primary)]">
            {isNotFound ? "Website monitor not found" : "Unable to load monitor"}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {isNotFound
              ? "This monitor may have been removed."
              : detailError.message}
          </p>
        </div>
      </div>
    );
  }

  if (detailLoading || !detailData) {
    return (
      <div className="space-y-6">
        <div className="h-5 w-32 rounded bg-[var(--bg-subtle)]" />
        <div className="h-24 w-full rounded bg-[var(--bg-subtle)]" />
        <div className="h-64 w-full rounded bg-[var(--bg-subtle)]" />
      </div>
    );
  }

  const site = detailData.website;
  const status = displayStatusOf(site);
  const allChecks = [...(checksData?.items ?? []), ...(activeExtra?.items ?? [])];
  const incidents = incidentsData?.items ?? [];

  return (
    <div className="space-y-6">
      {/* Breadcrumb */}
      <div>
        <Link
          href="/monitors"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Monitors
        </Link>
      </div>

      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-[var(--border)] pb-5 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
              {site.name}
            </h1>
            <StatusBadge status={status} />
          </div>
          <p
            className={`text-sm ${
              status === "DOWN"
                ? "font-medium text-[var(--status-down)]"
                : status === "SLOW"
                  ? "font-medium text-[var(--status-slow)]"
                  : "text-[var(--text-secondary)]"
            }`}
          >
            {status === "DOWN"
              ? (friendlyReason(site.lastErrorCode, site.lastStatusCode, site.lastErrorMessage) ??
                "The last check failed.")
              : statusMeaning(status, chartData?.slowThresholdMs)}
          </p>
          <a
            href={site.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-mono text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] break-all"
          >
            {site.url}
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!site.isActive || busyAction !== null}
            onClick={() => void handleCheckNow()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${busyAction === "check" ? "animate-spin" : ""}`} />
            Check Now
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => void handleToggleActive(site.isActive)}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
          >
            {site.isActive ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                Pause
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                Resume
              </>
            )}
          </button>

          <button
            type="button"
            disabled={explainLoading}
            onClick={() => void handleGenerateExplanation(false)}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent)] px-3 py-1.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {explainLoading ? "Analyzing..." : "Explain Issue"}
          </button>

          <button
            type="button"
            disabled={busyAction !== null}
            onClick={() => setDeleteConfirmOpen(true)}
            aria-label="Remove website monitor"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-sm text-[var(--text-secondary)] hover:border-[var(--status-down-border)] hover:bg-[var(--status-down-bg)] hover:text-[var(--status-down)] disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Active error notice */}
      {site.currentStatus === "DOWN" && site.lastErrorMessage && (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-down-border)] bg-[var(--status-down-bg)] px-4 py-3 text-sm text-[var(--status-down)]"
        >
          <span className="font-mono text-xs font-semibold uppercase mr-2">
            {site.lastErrorCode ?? "ERROR"}
          </span>
          {site.lastErrorMessage}
        </div>
      )}

      {/* Key metrics strip */}
      <section className="grid grid-cols-2 divide-y divide-[var(--border)] rounded-md border border-[var(--border)] bg-[var(--bg-surface)] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Current Response Time</p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)]">
            {formatMs(site.lastResponseTimeMs)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
            {site.lastStatusCode !== null ? `HTTP ${site.lastStatusCode}` : "No HTTP code"}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Uptime (24h)</p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-[var(--text-primary)]">
            {formatUptime(site.uptime["24h"].uptimePercent)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)]">
            {site.uptime["24h"].totalChecks} completed check(s)
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Last Checked</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[var(--text-primary)]">
            {formatRelativeTime(site.lastCheckedAt)}
          </p>
          <p className="mt-1 font-mono text-[11px] text-[var(--text-muted)] truncate">
            {formatExactTimestamp(site.lastCheckedAt)}
          </p>
        </div>

        <div className="p-4">
          <p className="text-xs font-medium text-[var(--text-secondary)]">Uptime Windows</p>
          <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-xs tabular-nums">
            {UPTIME_PERIODS.map((p) => (
              <div key={p} className="flex items-center justify-between">
                <span className="text-[var(--text-muted)]">{p}</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {formatUptime(site.uptime[p].uptimePercent)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Response-time Chart */}
      <ResponseTimeChart
        data={chartData}
        range={chartRange}
        loading={chartLoading}
        onRangeChange={setChartRange}
      />

      {/* AI Diagnostic Panel */}
      <section className="rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-[var(--border)] pb-3">
          <div>
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              What is happening? (AI explanation)
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              A plain-language summary, the most likely cause, and what to do next.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={explainLoading}
              onClick={() => void handleGenerateExplanation(explanation !== null)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${explainLoading ? "animate-spin" : ""}`} />
              {explanation ? "Refresh Explanation" : "Generate Explanation"}
            </button>
          </div>
        </div>

        {explainError && (
          <div
            role="alert"
            className="rounded border border-[var(--status-down-border)] bg-[var(--status-down-bg)] px-3.5 py-2.5 text-sm text-[var(--status-down)]"
          >
            {explainError}
          </div>
        )}

        {explainLoading && !explanation ? (
          <div className="space-y-2.5 py-2">
            <div className="h-4 w-2/3 rounded bg-[var(--bg-subtle)]" />
            <div className="h-16 w-full rounded bg-[var(--bg-subtle)]" />
          </div>
        ) : explanation ? (
          <ExplanationView explanation={explanation} />
        ) : (
          <p className="text-sm text-[var(--text-secondary)] py-2">
            Click <span className="font-medium text-[var(--text-primary)]">Generate Explanation</span>{" "}
            to analyze the latest check metrics, error codes, and recent incident history.
          </p>
        )}
      </section>

      {/* Monitoring History */}
      <section className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">
            Monitoring History
          </h2>
          <div className="flex items-center gap-1.5">
            {(["ALL", "UP", "SLOW", "DOWN"] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setCheckStatusFilter(st)}
                className={`rounded-md border px-2.5 py-1 font-mono text-xs transition-colors ${
                  checkStatusFilter === st
                    ? "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg-surface)]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <th className="py-2.5 pl-4 pr-3">Timestamp</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Response</th>
                  <th className="py-2.5 px-3">HTTP</th>
                  <th className="py-2.5 px-3">Probe</th>
                  <th className="py-2.5 pl-3 pr-4">Error Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {checksLoading && allChecks.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
                      Loading checks...
                    </td>
                  </tr>
                ) : allChecks.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
                      No monitoring checks recorded yet.
                    </td>
                  </tr>
                ) : (
                  allChecks.map((chk) => (
                    <tr key={chk.id} className="hover:bg-[var(--bg-canvas)]">
                      <td
                        className="py-2.5 pl-4 pr-3 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap"
                        title={formatExactTimestamp(chk.checkedAt)}
                      >
                        {formatExactTimestamp(chk.checkedAt)}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <StatusBadge status={chk.status} />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs tabular-nums text-[var(--text-primary)] whitespace-nowrap">
                        {formatMs(chk.responseTimeMs)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                        {chk.statusCode ?? "-"}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-[var(--text-muted)] whitespace-nowrap">
                        {chk.method ?? "-"}
                        {chk.redirectCount > 0 ? ` · ${chk.redirectCount}r` : ""}
                        {chk.attempts > 1 ? ` · ${chk.attempts} tries` : ""}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-xs text-[var(--text-secondary)] max-w-md">
                        {chk.errorMessage ? (
                          <span className="font-mono text-[var(--status-down)] break-words">
                            {chk.errorCode ? `[${chk.errorCode}] ` : ""}
                            {chk.errorMessage}
                          </span>
                        ) : (
                          <span className="text-[var(--text-muted)]">-</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {nextCheckCursor && (
            <div className="border-t border-[var(--border)] px-4 py-2.5 text-center">
              <button
                type="button"
                disabled={loadingMoreChecks}
                onClick={() => void loadMoreChecks()}
                className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                {loadingMoreChecks ? "Loading..." : "Load older checks"}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Incident History */}
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--text-primary)]">Incident History</h2>

        <div className="overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg-surface)]">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <th className="py-2.5 pl-4 pr-3">Status</th>
                  <th className="py-2.5 px-3">Started</th>
                  <th className="py-2.5 px-3">Recovered</th>
                  <th className="py-2.5 px-3">Duration</th>
                  <th className="py-2.5 px-3">Error Details</th>
                  <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {incidentsLoading && incidents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
                      Loading incidents...
                    </td>
                  </tr>
                ) : incidents.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
                      No incidents recorded for this website.
                    </td>
                  </tr>
                ) : (
                  incidents.map((inc) => (
                    <tr key={inc.id} className="hover:bg-[var(--bg-canvas)]">
                      <td className="py-2.5 pl-4 pr-3 whitespace-nowrap">
                        <StatusBadge status={inc.status} />
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap">
                        {formatExactTimestamp(inc.startedAt)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap">
                        {inc.resolvedAt ? formatExactTimestamp(inc.resolvedAt) : "Ongoing"}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs tabular-nums text-[var(--text-primary)] whitespace-nowrap">
                        {formatDurationSeconds(inc.durationSeconds)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-xs text-[var(--status-down)] max-w-md break-words">
                        {inc.lastErrorMessage ?? inc.errorMessage ?? inc.errorCode ?? "-"}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setDrawerIncidentId(inc.id);
                            setDrawerOpen(true);
                          }}
                          className="rounded border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                        >
                          Explain
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <ConfirmDialog
        open={deleteConfirmOpen}
        title="Remove website monitor"
        description={`Remove "${site.name}" (${site.url})? All monitoring checks and incident history for this website will be deleted.`}
        confirmLabel="Remove Monitor"
        destructive
        loading={busyAction === "delete"}
        onConfirm={() => void handleDelete()}
        onCancel={() => setDeleteConfirmOpen(false)}
      />

      <ExplanationDrawer
        open={drawerOpen}
        websiteId={site.id}
        websiteName={site.name}
        incidentId={drawerIncidentId}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
}
