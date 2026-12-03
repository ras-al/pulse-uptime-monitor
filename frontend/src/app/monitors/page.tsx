"use client";

import { useState } from "react";
import useSWR from "swr";
import { Plus, RefreshCw } from "lucide-react";
import { AddWebsiteModal } from "@/components/AddWebsiteModal";
import { ExplanationDrawer } from "@/components/ExplanationDrawer";
import { PageHeader, PeriodSelect, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/PageHeader";
import { WebsitesTable } from "@/components/WebsitesTable";
import { swrFetcher } from "@/lib/api-client";
import type { Summary, UptimePeriod, WebsiteListItem } from "@/lib/types";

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
      <PageHeader
        title="Monitors"
        meta={
          summary
            ? [
                <><span className="font-medium">{summary.total}</span> <span className="text-[var(--text-muted)]">total</span></>,
                <><span className="font-medium text-[var(--status-up)]">{summary.up}</span> <span className="text-[var(--text-muted)]">up</span></>,
                <><span className="font-medium text-[var(--status-slow)]">{summary.slow}</span> <span className="text-[var(--text-muted)]">slow</span></>,
                <><span className="font-medium text-[var(--status-down)]">{summary.down}</span> <span className="text-[var(--text-muted)]">down</span></>,
                <><span className="font-medium">{summary.paused + summary.pending}</span> <span className="text-[var(--text-muted)]">paused or pending</span></>,
              ]
            : ["Loading monitors"]
        }
        actions={
          <>
            <PeriodSelect value={period} onChange={setPeriod} />
            <button type="button" onClick={() => void mutate()} disabled={isValidating} className={SECONDARY_BUTTON}>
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

      {error && (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-down-border)] bg-[var(--status-down-bg)] px-4 py-3 text-sm text-[var(--status-down)]"
        >
          Failed to load monitors. Verify database connectivity and refresh.
        </div>
      )}

      <section className="pulse-card space-y-4 p-4">
        <div>
          <h2 className="text-lg leading-6 font-medium text-[var(--text-primary)]">All monitors</h2>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            HTTP/HTTPS endpoints checked by the worker. Pause, resume, remove, or open one for its latency history.
          </p>
        </div>
        <WebsitesTable
          websites={websites}
          period={period}
          loading={isLoading}
          onChanged={() => void mutate()}
          onExplain={(site) => setExplainTarget(site)}
          onAddClick={() => setAddOpen(true)}
          embedded
        />
      </section>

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

