"use client";

import { useState, type FormEvent } from "react";
import useSWR from "swr";
import { PageHeader } from "@/components/PageHeader";
import { ApiClientError, apiFetch, swrFetcher } from "@/lib/api-client";
import { formatExactTimestamp, formatRelativeTime } from "@/lib/format";
import type { Settings, SystemStatus } from "@/lib/types";
import { useToast } from "@/components/ToastProvider";

interface SettingsResponse {
  settings: Settings;
  system: SystemStatus;
}

interface DraftFields {
  checkIntervalSeconds: string;
  slowThresholdMs: string;
  requestTimeoutMs: string;
  failureRetries: string;
  retentionDays: string;
}

const DEFAULTS: DraftFields = {
  checkIntervalSeconds: "60",
  slowThresholdMs: "2000",
  requestTimeoutMs: "10000",
  failureRetries: "1",
  retentionDays: "30",
};

export default function SettingsPage() {
  const { notify } = useToast();
  const { data, error, isLoading, mutate } = useSWR<SettingsResponse>(
    "/api/settings",
    swrFetcher,
  );

  const [draft, setDraft] = useState<Partial<DraftFields>>({});
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const serverValues: DraftFields = data?.settings
    ? {
        checkIntervalSeconds: String(data.settings.checkIntervalSeconds),
        slowThresholdMs: String(data.settings.slowThresholdMs),
        requestTimeoutMs: String(data.settings.requestTimeoutMs),
        failureRetries: String(data.settings.failureRetries),
        retentionDays: String(data.settings.retentionDays),
      }
    : DEFAULTS;

  const values: DraftFields = {
    checkIntervalSeconds: draft.checkIntervalSeconds ?? serverValues.checkIntervalSeconds,
    slowThresholdMs: draft.slowThresholdMs ?? serverValues.slowThresholdMs,
    requestTimeoutMs: draft.requestTimeoutMs ?? serverValues.requestTimeoutMs,
    failureRetries: draft.failureRetries ?? serverValues.failureRetries,
    retentionDays: draft.retentionDays ?? serverValues.retentionDays,
  };

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);

    const payload = {
      checkIntervalSeconds: Number(values.checkIntervalSeconds),
      slowThresholdMs: Number(values.slowThresholdMs),
      requestTimeoutMs: Number(values.requestTimeoutMs),
      failureRetries: Number(values.failureRetries),
      retentionDays: Number(values.retentionDays),
    };

    setSaving(true);
    try {
      const res = await apiFetch<{ settings: Settings }>("/api/settings", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      setDraft({});
      await mutate(
        (prev) => (prev ? { ...prev, settings: res.settings } : prev),
        { revalidate: false },
      );
      notify("Monitoring settings saved", "success");
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fields) setFieldErrors(err.fields);
        setFormError(err.message);
      } else {
        setFormError("Failed to update settings.");
      }
    } finally {
      setSaving(false);
    }
  }

  function resetToDefaults() {
    setDraft(DEFAULTS);
    setFieldErrors({});
    setFormError(null);
  }

  const system = data?.system;

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Settings"
        meta={[
          <span key="d" className="text-[var(--text-muted)]">
            Check interval, latency threshold, retries and data retention
          </span>,
        ]}
      />

      {error && (
        <div
          role="alert"
          className="rounded-md border border-[var(--status-down-border)] bg-[var(--status-down-bg)] px-4 py-3 text-sm text-[var(--status-down)]"
        >
          Unable to load settings from PostgreSQL.
        </div>
      )}

      {/* Monitoring Thresholds Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom"
      >
        <div className="border-b border-[var(--border)] px-5 py-4">
          <h2 className="text-lg font-medium leading-6 text-[var(--text-primary)]">
            Monitoring Thresholds
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Changes apply automatically on the background worker&apos;s next check cycle.
          </p>
        </div>

        <div className="divide-y divide-[var(--border)] px-5">
          {formError && (
            <div className="py-3">
              <p role="alert" className="text-sm text-[var(--status-down)]">
                {formError}
              </p>
            </div>
          )}

          <div className="grid gap-2 py-4 sm:grid-cols-3 sm:items-start">
            <div className="sm:col-span-2">
              <label
                htmlFor="setting-interval"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Monitoring Interval (seconds)
              </label>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                How frequently each active website is checked (30 to 3,600 seconds). Default: 60s.
              </p>
              {fieldErrors.checkIntervalSeconds && (
                <p className="mt-1 text-xs text-[var(--status-down)]">
                  {fieldErrors.checkIntervalSeconds}
                </p>
              )}
            </div>
            <input
              id="setting-interval"
              type="number"
              min={30}
              max={3600}
              disabled={isLoading || saving}
              value={values.checkIntervalSeconds}
              onChange={(e) =>
                setDraft((d) => ({ ...d, checkIntervalSeconds: e.target.value }))
              }
              className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom px-3 py-1.5 font-mono text-sm text-[var(--text-primary)]"
            />
          </div>

          <div className="grid gap-2 py-4 sm:grid-cols-3 sm:items-start">
            <div className="sm:col-span-2">
              <label
                htmlFor="setting-slow"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Slow Response Threshold (ms)
              </label>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                HTTP 200-399 responses at or above this latency are classified as SLOW (100 to 60,000 ms). Default: 2,000 ms.
              </p>
              {fieldErrors.slowThresholdMs && (
                <p className="mt-1 text-xs text-[var(--status-down)]">
                  {fieldErrors.slowThresholdMs}
                </p>
              )}
            </div>
            <input
              id="setting-slow"
              type="number"
              min={100}
              max={60000}
              disabled={isLoading || saving}
              value={values.slowThresholdMs}
              onChange={(e) => setDraft((d) => ({ ...d, slowThresholdMs: e.target.value }))}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom px-3 py-1.5 font-mono text-sm text-[var(--text-primary)]"
            />
          </div>

          <div className="grid gap-2 py-4 sm:grid-cols-3 sm:items-start">
            <div className="sm:col-span-2">
              <label
                htmlFor="setting-timeout"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Request Timeout (ms)
              </label>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Maximum wait across redirects before marking a check as DOWN (1,000 to 30,000 ms). Default: 10,000 ms.
              </p>
              {fieldErrors.requestTimeoutMs && (
                <p className="mt-1 text-xs text-[var(--status-down)]">
                  {fieldErrors.requestTimeoutMs}
                </p>
              )}
            </div>
            <input
              id="setting-timeout"
              type="number"
              min={1000}
              max={30000}
              disabled={isLoading || saving}
              value={values.requestTimeoutMs}
              onChange={(e) => setDraft((d) => ({ ...d, requestTimeoutMs: e.target.value }))}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom px-3 py-1.5 font-mono text-sm text-[var(--text-primary)]"
            />
          </div>

          <div className="grid gap-2 py-4 sm:grid-cols-3 sm:items-start">
            <div className="sm:col-span-2">
              <label
                htmlFor="setting-retries"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Failure Retries
              </label>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Number of immediate retries on failure before confirming DOWN (0 to 3). Default: 1.
              </p>
              {fieldErrors.failureRetries && (
                <p className="mt-1 text-xs text-[var(--status-down)]">
                  {fieldErrors.failureRetries}
                </p>
              )}
            </div>
            <input
              id="setting-retries"
              type="number"
              min={0}
              max={3}
              disabled={isLoading || saving}
              value={values.failureRetries}
              onChange={(e) => setDraft((d) => ({ ...d, failureRetries: e.target.value }))}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom px-3 py-1.5 font-mono text-sm text-[var(--text-primary)]"
            />
          </div>

          <div className="grid gap-2 py-4 sm:grid-cols-3 sm:items-start">
            <div className="sm:col-span-2">
              <label
                htmlFor="setting-retention"
                className="block text-sm font-medium text-[var(--text-primary)]"
              >
                Check Retention (days)
              </label>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Days of raw check history retained before automatic pruning (1 to 365 days). Default: 30.
              </p>
              {fieldErrors.retentionDays && (
                <p className="mt-1 text-xs text-[var(--status-down)]">
                  {fieldErrors.retentionDays}
                </p>
              )}
            </div>
            <input
              id="setting-retention"
              type="number"
              min={1}
              max={365}
              disabled={isLoading || saving}
              value={values.retentionDays}
              onChange={(e) => setDraft((d) => ({ ...d, retentionDays: e.target.value }))}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom px-3 py-1.5 font-mono text-sm text-[var(--text-primary)]"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] bg-[var(--bg-subtle)] px-5 py-3">
          <button
            type="button"
            disabled={isLoading || saving}
            onClick={resetToDefaults}
            className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            Reset to defaults
          </button>

          <button
            type="submit"
            disabled={isLoading || saving}
            className="rounded-md bg-[var(--accent)] px-4 py-1.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </div>
      </form>

      {/* System Runtime Status */}
      <section className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom">
        <div className="border-b border-[var(--border)] px-5 py-4">
          <h2 className="text-lg font-medium leading-6 text-[var(--text-primary)]">
            Runtime Diagnostics
          </h2>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            Read-only status of PostgreSQL, the standalone Render monitoring worker, and AI provider configuration.
          </p>
        </div>

        <dl className="divide-y divide-[var(--border)] px-5 text-sm">
          <div className="flex items-center justify-between py-3.5">
            <dt className="text-[var(--text-secondary)]">Neon PostgreSQL</dt>
            <dd className="font-mono text-xs">
              {system ? (
                <span
                  className={
                    system.database === "ok"
                      ? "text-[var(--status-up)]"
                      : "text-[var(--status-down)]"
                  }
                >
                  {system.database === "ok" ? "Connected" : "Connection Error"}
                </span>
              ) : (
                "-"
              )}
            </dd>
          </div>

          <div className="flex items-center justify-between py-3.5">
            <dt className="text-[var(--text-secondary)]">Background Worker Lease</dt>
            <dd className="text-right font-mono text-xs">
              {system ? (
                <div>
                  <span
                    className={
                      system.worker.status === "running"
                        ? "text-[var(--status-up)]"
                        : system.worker.status === "stale"
                          ? "text-[var(--status-slow)]"
                          : "text-[var(--status-down)]"
                    }
                  >
                    {system.worker.status === "running"
                      ? "Active"
                      : system.worker.status === "stale"
                        ? "Lease Expired (Stale)"
                        : "Not Started"}
                  </span>
                  {system.worker.lastHeartbeatAt && (
                    <div
                      className="text-[11px] text-[var(--text-muted)]"
                      title={formatExactTimestamp(system.worker.lastHeartbeatAt)}
                    >
                      Last heartbeat {formatRelativeTime(system.worker.lastHeartbeatAt)}
                    </div>
                  )}
                </div>
              ) : (
                "-"
              )}
            </dd>
          </div>

          <div className="flex items-center justify-between py-3.5">
            <dt className="text-[var(--text-secondary)]">Incident Explanation Engine</dt>
            <dd className="font-mono text-xs text-[var(--text-primary)]">
              {system
                ? system.ai.provider === "groq"
                  ? `Groq SDK (${system.ai.model})`
                  : "Rule-based fallback (GROQ_API_KEY not set)"
                : "-"}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
