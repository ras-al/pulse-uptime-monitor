"use client";

import { useEffect, useState } from "react";
import { Bot, ListChecks, RefreshCw, Sparkles, X } from "lucide-react";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { formatExactTimestamp } from "@/lib/format";
import type { Explanation } from "@/lib/types";

interface ExplanationDrawerProps {
  open: boolean;
  websiteId: string | null;
  websiteName: string;
  incidentId?: string | null;
  onClose: () => void;
}

export function ExplanationDrawer({
  open,
  websiteId,
  websiteName,
  incidentId,
  onClose,
}: ExplanationDrawerProps) {
  if (!open || !websiteId) return null;
  return (
    <ExplanationDrawerInner
      key={`${websiteId}-${incidentId ?? ""}`}
      websiteId={websiteId}
      websiteName={websiteName}
      incidentId={incidentId}
      onClose={onClose}
    />
  );
}

function ExplanationDrawerInner({
  websiteId,
  websiteName,
  incidentId,
  onClose,
}: {
  websiteId: string;
  websiteName: string;
  incidentId?: string | null;
  onClose: () => void;
}) {
  const [explanation, setExplanation] = useState<Explanation | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function requestExplanation(refresh: boolean) {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ explanation: Explanation }>(
        `/api/websites/${websiteId}/explain`,
        {
          method: "POST",
          body: JSON.stringify({
            ...(incidentId ? { incidentId } : {}),
            refresh,
          }),
        },
      );
      setExplanation(res.explanation);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to generate explanation.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    apiFetch<{ explanation: Explanation }>(`/api/websites/${websiteId}/explain`, {
      method: "POST",
      body: JSON.stringify({
        ...(incidentId ? { incidentId } : {}),
        refresh: false,
      }),
    })
      .then((res) => {
        if (active) setExplanation(res.explanation);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiClientError ? err.message : "Failed to generate explanation.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [websiteId, incidentId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/30"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Diagnostic explanation for ${websiteName}`}
        className="flex h-full w-full max-w-xl flex-col border-l border-[var(--border)] bg-[var(--bg-surface)] shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              What is happening?
            </p>
            <h2 className="truncate text-base font-semibold text-[var(--text-primary)]">
              {websiteName}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={loading}
              onClick={() => void requestExplanation(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom px-2.5 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close diagnostic panel"
              className="rounded p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {loading && !explanation && (
            <div className="space-y-3" aria-live="polite">
              <p className="flex items-center gap-2 text-sm text-[var(--text-secondary)]">
                <Sparkles className="h-4 w-4 animate-pulse" />
                Analysing recent checks...
              </p>
              <div className="h-4 w-3/4 rounded bg-[var(--bg-subtle)]" />
              <div className="h-20 w-full rounded bg-[var(--bg-subtle)]" />
              <div className="h-24 w-full rounded bg-[var(--bg-subtle)]" />
            </div>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-md border border-[var(--status-down-border)] bg-[var(--status-down-bg)] p-3.5 text-sm text-[var(--status-down)]"
            >
              {error}
            </div>
          )}

          {explanation && <ExplanationView explanation={explanation} />}
        </div>
      </aside>
    </div>
  );
}

export function ExplanationView({ explanation }: { explanation: Explanation }) {
  const confidenceStyle =
    explanation.content.confidence === "high"
      ? "text-[var(--status-up)] bg-[var(--status-up-bg)] border-[var(--status-up-border)]"
      : explanation.content.confidence === "medium"
        ? "text-[var(--status-slow)] bg-[var(--status-slow-bg)] border-[var(--status-slow-border)]"
        : "text-[var(--status-neutral)] bg-[var(--status-neutral-bg)] border-[var(--status-neutral-border)]";

  return (
    <div className="space-y-5">
      {explanation.notice && (
        <div className="rounded border border-[var(--status-slow-border)] bg-[var(--status-slow-bg)] px-3.5 py-2 text-xs text-[var(--status-slow)]">
          {explanation.notice}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3 text-xs text-[var(--text-secondary)]">
        <div className="flex items-center gap-2">
          <span
            className="inline-flex items-center gap-1 font-mono uppercase tracking-wide text-[11px] rounded border border-[var(--border)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[var(--text-primary)]"
            title={
              explanation.source === "ai"
                ? "Written by an AI model from the verified facts below"
                : "Written by PULSE's built-in rules (no AI key configured, or AI unavailable)"
            }
          >
            {explanation.source === "ai" ? (
              <Bot className="h-3 w-3" />
            ) : (
              <ListChecks className="h-3 w-3" />
            )}
            {explanation.source === "ai"
              ? `AI · ${explanation.model ?? "Groq"}`
              : "Rule-based"}
          </span>
          <span
            className={`font-mono uppercase tracking-wide text-[11px] rounded border px-2 py-0.5 ${confidenceStyle}`}
          >
            Confidence: {explanation.content.confidence}
          </span>
        </div>
        <span className="font-mono text-[11px] text-[var(--text-muted)]">
          {explanation.cached ? "Cached · " : ""}
          {formatExactTimestamp(explanation.createdAt)}
        </span>
      </div>

      <section className="rounded-md border border-[var(--border-strong)] bg-[var(--bg-subtle)] p-4">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          <Sparkles className="h-3.5 w-3.5" />
          In simple words
        </h3>
        <p className="mt-1.5 text-[15px] font-medium leading-relaxed text-[var(--text-primary)]">
          {explanation.content.summary}
        </p>
      </section>

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Most Likely Cause
        </h3>
        <p className="mt-1.5 text-sm leading-relaxed text-[var(--text-primary)]">
          {explanation.content.likelyCause}
        </p>
      </section>

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Supporting Evidence
        </h3>
        <ul className="mt-1.5 space-y-1.5 text-sm text-[var(--text-primary)]">
          {explanation.content.evidence.map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-[var(--text-muted)]" />
              <span className="leading-relaxed">{item}</span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          What to do next
        </h3>
        <ol className="mt-1.5 space-y-1.5 text-sm text-[var(--text-primary)]">
          {explanation.content.recommendedActions.map((action, idx) => (
            <li key={idx} className="flex items-start gap-2.5">
              <span className="font-mono text-xs text-[var(--text-muted)] mt-0.5">
                {String(idx + 1).padStart(2, "0")}
              </span>
              <span className="leading-relaxed">{action}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] p-3.5">
        <h3 className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
          Observed facts (from the monitoring database, not AI)
        </h3>
        <ul className="mt-2 space-y-1 font-mono text-xs text-[var(--text-secondary)]">
          {explanation.observedFacts.map((fact, idx) => (
            <li key={idx} className="break-words">
              {fact}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
