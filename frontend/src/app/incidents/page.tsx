"use client";

import { useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import { RefreshCw } from "lucide-react";
import { ExplanationDrawer } from "@/components/ExplanationDrawer";
import { StatusBadge } from "@/components/StatusBadge";
import { ApiClientError, apiFetch, swrFetcher } from "@/lib/api-client";
import {
  formatDurationSeconds,
  formatExactTimestamp,
  formatRelativeTime,
} from "@/lib/format";
import type { Incident, IncidentStatus, WebsiteListItem } from "@/lib/types";
import { useToast } from "@/components/ToastProvider";

interface IncidentsResponse {
  items: Incident[];
  nextCursor: string | null;
  ongoingCount: number;
}

interface WebsitesListResponse {
  websites: WebsiteListItem[];
}

export default function IncidentsPage() {
  const { notify } = useToast();
  const [statusFilter, setStatusFilter] = useState<"ALL" | IncidentStatus>("ALL");
  const [websiteId, setWebsiteId] = useState<string>("");
  const filterKey = `${statusFilter}|${websiteId}`;
  const [extraState, setExtraState] = useState<{
    filterKey: string;
    items: Incident[];
    nextCursor: string | null;
  } | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const [explainIncident, setExplainIncident] = useState<Incident | null>(null);

  const qs = new URLSearchParams({ limit: "30" });
  if (statusFilter !== "ALL") qs.set("status", statusFilter);
  if (websiteId) qs.set("websiteId", websiteId);

  const { data, error, isLoading, isValidating, mutate } = useSWR<IncidentsResponse>(
    `/api/incidents?${qs.toString()}`,
    swrFetcher,
    { refreshInterval: 15_000 },
  );

  const { data: websitesData } = useSWR<WebsitesListResponse>(
    "/api/websites?period=24h",
    swrFetcher,
    { refreshInterval: 60_000 },
  );

  const activeExtra = extraState?.filterKey === filterKey ? extraState : null;
  const nextCursor = activeExtra ? activeExtra.nextCursor : (data?.nextCursor ?? null);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const moreQs = new URLSearchParams({ limit: "30", cursor: nextCursor });
      if (statusFilter !== "ALL") moreQs.set("status", statusFilter);
      if (websiteId) moreQs.set("websiteId", websiteId);
      const res = await apiFetch<IncidentsResponse>(`/api/incidents?${moreQs.toString()}`);
      setExtraState((prev) => ({
        filterKey,
        items: [...(prev?.filterKey === filterKey ? prev.items : []), ...res.items],
        nextCursor: res.nextCursor,
      }));
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : "Failed to load more incidents", "error");
    } finally {
      setLoadingMore(false);
    }
  }

  const incidents = [...(data?.items ?? []), ...(activeExtra?.items ?? [])];
  const websites = websitesData?.websites ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[var(--border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Incidents
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Tracked outage windows from first failed check through confirmed recovery.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {data && (
            <span className="font-mono text-xs text-[var(--text-secondary)] mr-2">
              {data.ongoingCount} ongoing
            </span>
          )}
          <button
            type="button"
            onClick={() => void mutate()}
            disabled={isValidating}
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isValidating ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="group"
          aria-label="Incident status filter"
          className="inline-flex rounded-md border border-[var(--border)] bg-[var(--bg-surface)] p-0.5 self-start"
        >
          {(
            [
              { value: "ALL", label: "All Incidents" },
              { value: "ONGOING", label: "Ongoing" },
              { value: "RESOLVED", label: "Resolved" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setStatusFilter(tab.value)}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors ${
                statusFilter === tab.value
                  ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                  : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <label htmlFor="incident-website-filter" className="text-xs text-[var(--text-secondary)]">
            Website:
          </label>
          <select
            id="incident-website-filter"
            value={websiteId}
            onChange={(e) => setWebsiteId(e.target.value)}
            className="rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)]"
          >
            <option value="">All websites</option>
            {websites.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-down-border)] bg-[var(--status-down-bg)] px-4 py-3 text-sm text-[var(--status-down)]"
        >
          Failed to load incidents. Verify database connectivity and retry.
        </div>
      )}

      {/* Table */}
      <div className="overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg-surface)]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="py-2.5 pl-4 pr-3">Status</th>
                <th className="py-2.5 px-3">Website</th>
                <th className="py-2.5 px-3">Started</th>
                <th className="hidden md:table-cell py-2.5 px-3">Recovered</th>
                <th className="py-2.5 px-3">Duration</th>
                <th className="hidden sm:table-cell py-2.5 px-3">Checks</th>
                <th className="py-2.5 px-3">Error Details</th>
                <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {isLoading && incidents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-sm text-[var(--text-muted)]">
                    Loading incidents...
                  </td>
                </tr>
              ) : incidents.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-sm text-[var(--text-secondary)]">
                    {statusFilter === "ONGOING"
                      ? "No ongoing incidents. All active monitors are currently reachable."
                      : "No incidents match the selected filters."}
                  </td>
                </tr>
              ) : (
                incidents.map((inc) => (
                  <tr key={inc.id} className="hover:bg-[var(--bg-canvas)]">
                    <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                      <StatusBadge status={inc.status} />
                    </td>
                    <td className="py-3 px-3">
                      <Link
                        href={`/monitors/${inc.websiteId}`}
                        className="font-medium text-[var(--text-primary)] hover:underline"
                      >
                        {inc.websiteName}
                      </Link>
                      <p className="font-mono text-[11px] text-[var(--text-muted)] truncate max-w-[200px]">
                        {inc.websiteUrl}
                      </p>
                    </td>
                    <td
                      className="py-3 px-3 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap"
                      title={formatExactTimestamp(inc.startedAt)}
                    >
                      <div>{formatRelativeTime(inc.startedAt)}</div>
                      <div className="text-[11px] text-[var(--text-muted)]">
                        {formatExactTimestamp(inc.startedAt)}
                      </div>
                    </td>
                    <td className="hidden md:table-cell py-3 px-3 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap">
                      {inc.resolvedAt ? formatExactTimestamp(inc.resolvedAt) : "Ongoing"}
                    </td>
                    <td className="py-3 px-3 font-mono text-xs tabular-nums text-[var(--text-primary)] whitespace-nowrap">
                      {formatDurationSeconds(inc.durationSeconds)}
                    </td>
                    <td className="hidden sm:table-cell py-3 px-3 font-mono text-xs tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                      {inc.failedChecks} failed
                    </td>
                    <td className="py-3 px-3 font-mono text-xs text-[var(--status-down)] max-w-xs break-words">
                      {inc.lastErrorMessage ?? inc.errorMessage ?? inc.errorCode ?? "-"}
                    </td>
                    <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setExplainIncident(inc)}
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

        {nextCursor && (
          <div className="border-t border-[var(--border)] px-4 py-2.5 text-center">
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => void loadMore()}
              className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              {loadingMore ? "Loading..." : "Load older incidents"}
            </button>
          </div>
        )}
      </div>

      <ExplanationDrawer
        open={explainIncident !== null}
        websiteId={explainIncident?.websiteId ?? null}
        websiteName={explainIncident?.websiteName ?? ""}
        incidentId={explainIncident?.id ?? null}
        onClose={() => setExplainIncident(null)}
      />
    </div>
  );
}
