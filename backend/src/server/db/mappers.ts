import type { CheckRecord, CheckStatus, ErrorCode, Incident, Website } from "@/lib/types";

export function iso(value: Date | string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export function isoRequired(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export interface WebsiteRow {
  id: string;
  name: string;
  url: string;
  is_active: boolean;
  current_status: CheckStatus | null;
  last_checked_at: Date | null;
  last_response_time_ms: number | null;
  last_status_code: number | null;
  last_error_code: string | null;
  last_error_message: string | null;
  created_at: Date;
}

export const WEBSITE_COLUMNS = `
  w.id, w.name, w.url, w.is_active, w.current_status, w.last_checked_at,
  w.last_response_time_ms, w.last_status_code, w.last_error_code,
  w.last_error_message, w.created_at`;

/** Same columns without the table alias, for INSERT/UPDATE ... RETURNING. */
export const WEBSITE_RETURNING = WEBSITE_COLUMNS.replace(/\bw\./g, "");

export function mapWebsite(row: WebsiteRow): Website {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    isActive: row.is_active,
    currentStatus: row.current_status,
    lastCheckedAt: iso(row.last_checked_at),
    lastResponseTimeMs: row.last_response_time_ms,
    lastStatusCode: row.last_status_code,
    lastErrorCode: row.last_error_code as ErrorCode | null,
    lastErrorMessage: row.last_error_message,
    createdAt: isoRequired(row.created_at),
  };
}

export interface CheckRow {
  id: string;
  checked_at: Date;
  status: CheckStatus;
  response_time_ms: number | null;
  status_code: number | null;
  error_code: string | null;
  error_message: string | null;
  method: string | null;
  redirect_count: number;
  attempts: number;
}

export function mapCheck(row: CheckRow): CheckRecord {
  return {
    id: String(row.id),
    checkedAt: isoRequired(row.checked_at),
    status: row.status,
    responseTimeMs: row.response_time_ms,
    statusCode: row.status_code,
    errorCode: row.error_code as ErrorCode | null,
    errorMessage: row.error_message,
    method: row.method,
    redirectCount: row.redirect_count,
    attempts: row.attempts,
  };
}

export interface IncidentRow {
  id: string;
  website_id: string;
  website_name: string;
  website_url: string;
  status: "ONGOING" | "RESOLVED";
  started_at: Date;
  resolved_at: Date | null;
  duration_seconds: number;
  error_code: string | null;
  error_message: string | null;
  status_code: number | null;
  last_error_code: string | null;
  last_error_message: string | null;
  failed_checks: number;
}

export const INCIDENT_SELECT = `
  SELECT i.id, i.website_id, w.name AS website_name, w.url AS website_url,
         i.status, i.started_at, i.resolved_at,
         EXTRACT(EPOCH FROM (COALESCE(i.resolved_at, now()) - i.started_at))::int AS duration_seconds,
         i.error_code, i.error_message, i.status_code,
         i.last_error_code, i.last_error_message, i.failed_checks
  FROM incidents i
  JOIN websites w ON w.id = i.website_id`;

export function mapIncident(row: IncidentRow): Incident {
  return {
    id: row.id,
    websiteId: row.website_id,
    websiteName: row.website_name,
    websiteUrl: row.website_url,
    status: row.status,
    startedAt: isoRequired(row.started_at),
    resolvedAt: iso(row.resolved_at),
    durationSeconds: Math.max(0, row.duration_seconds),
    errorCode: row.error_code as ErrorCode | null,
    errorMessage: row.error_message,
    statusCode: row.status_code,
    lastErrorCode: row.last_error_code as ErrorCode | null,
    lastErrorMessage: row.last_error_message,
    failedChecks: row.failed_checks,
  };
}
