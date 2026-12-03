"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowUpDown,
  ExternalLink,
  Pause,
  Play,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import {
  displayStatusOf,
  formatExactTimestamp,
  formatMs,
  formatRelativeTime,
  formatUptime,
  friendlyReason,
} from "@/lib/format";
import { PERIOD_LABELS } from "@/lib/periods";
import type { DisplayStatus, UptimePeriod, WebsiteListItem } from "@/lib/types";
import { ConfirmDialog } from "./ConfirmDialog";
import { StatusBadge } from "./StatusBadge";
import { useToast } from "./ToastProvider";
import { UptimeStrip } from "./UptimeStrip";

type SortKey = "created" | "uptime" | "responseTime" | "lastChecked" | "name";
type SortDir = "asc" | "desc";

interface WebsitesTableProps {
  websites: WebsiteListItem[];
  period: UptimePeriod;
  loading?: boolean;
  onChanged: () => void;
  onExplain: (website: WebsiteListItem) => void;
  onAddClick: () => void;
}

const STATUS_FILTERS: Array<{ value: "ALL" | DisplayStatus; label: string }> = [
  { value: "ALL", label: "All" },
  { value: "UP", label: "Up" },
  { value: "SLOW", label: "Slow" },
  { value: "DOWN", label: "Down" },
  { value: "PAUSED", label: "Paused" },
  { value: "PENDING", label: "Pending" },
];

export function WebsitesTable({
  websites,
  period,
  loading = false,
  onChanged,
  onExplain,
  onAddClick,
}: WebsitesTableProps) {
  const { notify } = useToast();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | DisplayStatus>("ALL");
  const [sortKey, setSortKey] = useState<SortKey>("created");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WebsiteListItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  function toggleSort(nextKey: SortKey) {
    if (sortKey === nextKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(nextKey);
      setSortDir(nextKey === "name" ? "asc" : "desc");
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return websites
      .filter((w) => {
        if (statusFilter !== "ALL" && displayStatusOf(w) !== statusFilter) return false;
        if (!q) return true;
        return w.name.toLowerCase().includes(q) || w.url.toLowerCase().includes(q);
      })
      .sort((a, b) => {
        const factor = sortDir === "asc" ? 1 : -1;
        switch (sortKey) {
          case "name":
            return a.name.localeCompare(b.name) * factor;
          case "uptime": {
            const av = a.uptime.uptimePercent ?? -1;
            const bv = b.uptime.uptimePercent ?? -1;
            return (av - bv) * factor;
          }
          case "responseTime": {
            const av = a.lastResponseTimeMs ?? Number.MAX_SAFE_INTEGER;
            const bv = b.lastResponseTimeMs ?? Number.MAX_SAFE_INTEGER;
            return (av - bv) * factor;
          }
          case "lastChecked": {
            const av = a.lastCheckedAt ? Date.parse(a.lastCheckedAt) : 0;
            const bv = b.lastCheckedAt ? Date.parse(b.lastCheckedAt) : 0;
            return (av - bv) * factor;
          }
          case "created":
          default:
            return (Date.parse(a.createdAt) - Date.parse(b.createdAt)) * factor;
        }
      });
  }, [websites, search, statusFilter, sortKey, sortDir]);

  async function handleToggleActive(site: WebsiteListItem) {
    setBusyId(site.id);
    try {
      await apiFetch(`/api/websites/${site.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !site.isActive }),
      });
      notify(
        site.isActive ? `Paused monitoring for ${site.name}` : `Resumed monitoring for ${site.name}`,
        "success",
      );
      onChanged();
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : "Failed to update monitor", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/api/websites/${deleteTarget.id}`, { method: "DELETE" });
      notify(`Removed ${deleteTarget.name}`, "success");
      setDeleteTarget(null);
      onChanged();
    } catch (err) {
      notify(err instanceof ApiClientError ? err.message : "Failed to remove monitor", "error");
    } finally {
      setDeleting(false);
    }
  }

  if (!loading && websites.length === 0) {
    return (
      <div className="rounded-md border border-[var(--border)] bg-[var(--bg-surface)] px-6 py-12 text-center">
        <p className="text-sm font-medium text-[var(--text-primary)]">No websites monitored yet</p>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">
          Add a website and PULSE will check it every minute, track its uptime and response time,
          and explain any problem in simple words.
        </p>
        <p className="mt-2 font-mono text-xs text-[var(--text-muted)]">
          Try: https://example.com · https://expired.badssl.com · https://httpbin.org/status/503
        </p>
        <button
          type="button"
          onClick={onAddClick}
          className="mt-4 rounded-md bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
        >
          Add Website
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name or URL..."
            aria-label="Search websites"
            className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {STATUS_FILTERS.map((f) => {
            const active = statusFilter === f.value;
            return (
              <button
                key={f.value}
                type="button"
                onClick={() => setStatusFilter(f.value)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    : "border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-md border border-[var(--border)] bg-[var(--bg-surface)]">
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border)] bg-[var(--bg-subtle)] text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="py-2.5 pl-4 pr-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("name")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                  >
                    Website
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="hidden 2xl:table-cell py-2.5 px-3">URL</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("uptime")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                    title={`Uptime calculated over ${PERIOD_LABELS[period].toLowerCase()}`}
                  >
                    Uptime ({period})
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("responseTime")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                  >
                    Response
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="hidden sm:table-cell py-2.5 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort("lastChecked")}
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)]"
                  >
                    Last Checked
                    <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="py-2.5 pl-3 pr-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {loading && websites.length === 0 ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={7} className="px-4 py-3.5">
                      <div className="h-4 w-full rounded bg-[var(--bg-subtle)]" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-[var(--text-secondary)]">
                    No websites match the current search or status filter.
                  </td>
                </tr>
              ) : (
                filtered.map((site) => {
                  const status = displayStatusOf(site);
                  const isBusy = busyId === site.id;
                  return (
                    <tr
                      key={site.id}
                      className="hover:bg-[var(--bg-canvas)] transition-colors"
                    >
                      <td className="py-3 pl-4 pr-3">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center gap-2.5">
                            <Link
                              href={`/monitors/${site.id}`}
                              className="font-medium text-[var(--text-primary)] hover:underline"
                            >
                              {site.name}
                            </Link>
                            <div className="hidden xl:block">
                              <UptimeStrip buckets={site.buckets} />
                            </div>
                          </div>
                          <span className="2xl:hidden font-mono text-xs text-[var(--text-muted)] truncate max-w-[260px]" title={site.url}>
                            {site.url}
                          </span>
                        </div>
                      </td>

                      <td className="hidden 2xl:table-cell py-3 px-3 max-w-[240px]">
                        <a
                          href={site.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-mono text-xs text-[var(--text-secondary)] hover:text-[var(--text-primary)] max-w-full"
                          title={site.url}
                        >
                          <span className="truncate">{site.url}</span>
                          <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                        </a>
                      </td>

                      <td className="py-3 px-3">
                        <div className="flex flex-col items-start gap-1">
                          <StatusBadge status={status} />
                          {status === "DOWN" && (
                            <span
                              className="max-w-[160px] text-xs leading-snug text-[var(--status-down)]"
                              title={site.lastErrorMessage ?? undefined}
                            >
                              {friendlyReason(
                                site.lastErrorCode,
                                site.lastStatusCode,
                                site.lastErrorMessage,
                              ) ?? "Check failed"}
                            </span>
                          )}
                          {status === "SLOW" && (
                            <span className="text-xs leading-snug text-[var(--status-slow)]">
                              Responding slowly
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-3 font-mono text-xs tabular-nums whitespace-nowrap">
                        <span className="text-[var(--text-primary)] font-medium">
                          {formatUptime(site.uptime.uptimePercent)}
                        </span>
                        <span className="ml-1.5 text-[var(--text-muted)]">
                          ({site.uptime.totalChecks})
                        </span>
                      </td>

                      <td className="py-3 px-3 font-mono text-xs tabular-nums text-[var(--text-primary)] whitespace-nowrap">
                        {formatMs(site.lastResponseTimeMs)}
                      </td>

                      <td
                        className="hidden sm:table-cell py-3 px-3 font-mono text-xs text-[var(--text-secondary)] whitespace-nowrap"
                        title={formatExactTimestamp(site.lastCheckedAt)}
                      >
                        {formatRelativeTime(site.lastCheckedAt)}
                      </td>

                      <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Link
                            href={`/monitors/${site.id}`}
                            className="rounded border border-[var(--border)] bg-[var(--bg-surface)] px-2 py-1 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                          >
                            Details
                          </Link>
                          <button
                            type="button"
                            onClick={() => onExplain(site)}
                            title="Explain in simple words what is happening"
                            aria-label={`Explain issue for ${site.name}`}
                            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-xs font-medium ${
                              status === "DOWN" || status === "SLOW"
                                ? "border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)] hover:bg-[var(--accent-hover)]"
                                : "border-[var(--border)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            <Sparkles className="h-3 w-3" />
                            <span className="hidden lg:inline">
                              {status === "DOWN" || status === "SLOW" ? "Why?" : "Explain"}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleActive(site)}
                            title={site.isActive ? "Pause monitoring" : "Resume monitoring"}
                            aria-label={
                              site.isActive
                                ? `Pause monitoring for ${site.name}`
                                : `Resume monitoring for ${site.name}`
                            }
                            className="rounded border border-[var(--border)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] disabled:opacity-50"
                          >
                            {site.isActive ? (
                              <Pause className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setDeleteTarget(site)}
                            title="Remove website"
                            aria-label={`Remove ${site.name}`}
                            className="rounded border border-[var(--border)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-secondary)] hover:border-[var(--status-down-border)] hover:bg-[var(--status-down-bg)] hover:text-[var(--status-down)] disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Remove website monitor"
        description={
          deleteTarget
            ? `Remove "${deleteTarget.name}" (${deleteTarget.url})? All check history and incident records for this monitor will be deleted.`
            : ""
        }
        confirmLabel="Remove Monitor"
        destructive
        loading={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

