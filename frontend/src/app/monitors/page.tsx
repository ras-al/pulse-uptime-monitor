"use client";

import { useState } from "react";
import useSWR from "swr";
import { Plus, RefreshCw } from "lucide-react";
import { AddWebsiteModal } from "@/components/AddWebsiteModal";
import { ExplanationDrawer } from "@/components/ExplanationDrawer";
import { WebsitesTable } from "@/components/WebsitesTable";
import { swrFetcher } from "@/lib/api-client";
import type { Summary, UptimePeriod, WebsiteListItem } from "@/lib/types";
import { UPTIME_PERIODS } from "@/lib/types";

interface WebsitesResponse {
  period: UptimePeriod;
  summary: Summary;
  websites: WebsiteListItem[];
}

export default function MonitorsPage() {
  const [period, setPeriod] = useState<UptimePeriod>("24h");
  const [addOpen, setAddOpen] = useState(false);
  const [explainTarget, setExplainTarget] = useState<WebsiteListItem | null>(null);

  const { data, error, isLoading, isValidating, mutate } = useSWR<WebsitesResponse>(
    `/api/websites?period=${period}`,
    swrFetcher,
    { refreshInterval: 15_000, keepPreviousData: true },
  );

  const summary = data?.summary;
  const websites = data?.websites ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 border-b border-[var(--border)] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
            Monitors
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Manage tracked HTTP/HTTPS endpoints, pause or resume checks, and inspect latency trends.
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
            onClick={() => void mutate()}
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

      {summary && (
        <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-[var(--text-secondary)]">
          <span>Total: {summary.total}</span>
          <span className="text-[var(--status-up)]">Up: {summary.up}</span>
          <span className="text-[var(--status-slow)]">Slow: {summary.slow}</span>
          <span className="text-[var(--status-down)]">Down: {summary.down}</span>
          <span>Paused: {summary.paused}</span>
          <span>Pending: {summary.pending}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-down-border)] bg-[var(--status-down-bg)] px-4 py-3 text-sm text-[var(--status-down)]"
        >
          Failed to load monitors. Verify database connectivity and refresh.
        </div>
      )}

      <WebsitesTable
        websites={websites}
        period={period}
        loading={isLoading}
        onChanged={() => void mutate()}
        onExplain={(site) => setExplainTarget(site)}
        onAddClick={() => setAddOpen(true)}
      />

      <AddWebsiteModal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        onCreated={() => void mutate()}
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

