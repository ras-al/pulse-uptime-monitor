import type { Settings } from "@/lib/types";
import { isoRequired } from "../mappers";
import { queryOne } from "../pool";

interface SettingsRow {
  check_interval_seconds: number;
  slow_threshold_ms: number;
  request_timeout_ms: number;
  failure_retries: number;
  retention_days: number;
  updated_at: Date;
}

function map(row: SettingsRow): Settings {
  return {
    checkIntervalSeconds: row.check_interval_seconds,
    slowThresholdMs: row.slow_threshold_ms,
    requestTimeoutMs: row.request_timeout_ms,
    failureRetries: row.failure_retries,
    retentionDays: row.retention_days,
    updatedAt: isoRequired(row.updated_at),
  };
}

export const DEFAULT_SETTINGS: Omit<Settings, "updatedAt"> = {
  checkIntervalSeconds: 60,
  slowThresholdMs: 2000,
  requestTimeoutMs: 10000,
  failureRetries: 1,
  retentionDays: 30,
};

export async function getSettings(): Promise<Settings> {
  const row = await queryOne<SettingsRow>(`SELECT * FROM settings WHERE id`);
  if (!row) return { ...DEFAULT_SETTINGS, updatedAt: new Date(0).toISOString() };
  return map(row);
}

export async function updateSettings(patch: Partial<Omit<Settings, "updatedAt">>): Promise<Settings> {
  // COALESCE keeps the existing value for fields that were not provided.
  const row = await queryOne<SettingsRow>(
    `UPDATE settings SET
       check_interval_seconds = COALESCE($1, check_interval_seconds),
       slow_threshold_ms      = COALESCE($2, slow_threshold_ms),
       request_timeout_ms     = COALESCE($3, request_timeout_ms),
       failure_retries        = COALESCE($4, failure_retries),
       retention_days         = COALESCE($5, retention_days),
       updated_at             = now()
     WHERE id
     RETURNING *`,
    [
      patch.checkIntervalSeconds ?? null,
      patch.slowThresholdMs ?? null,
      patch.requestTimeoutMs ?? null,
      patch.failureRetries ?? null,
      patch.retentionDays ?? null,
    ],
  );
  if (!row) throw new Error("Settings row is missing; run migrations.");
  return map(row);
}
