import { CHART_BUCKET_SECONDS, PERIOD_SECONDS } from "@/lib/periods";
import type { ChartData, ChartPoint, ChartRange, CheckRecord, CheckStatus, ErrorCode } from "@/lib/types";
import { planTransition } from "../../monitoring/classify";
import { mapCheck, type CheckRow } from "../mappers";
import { query, transaction } from "../pool";
import { insertEvent } from "./events";

export interface DueWebsite {
  id: string;
  name: string;
  url: string;
}

/**
 * Atomically claims websites whose next check is due and pushes their
 * next_check_at forward. FOR UPDATE SKIP LOCKED makes this safe even if two
 * workers ever run at once: a website can only be claimed by one of them.
 */
export async function claimDueWebsites(limit: number, intervalSeconds: number): Promise<DueWebsite[]> {
  return query<DueWebsite>(
    `UPDATE websites w
     SET next_check_at = now() + make_interval(secs => $2)
     FROM (
       SELECT id FROM websites
       WHERE is_active AND next_check_at <= now()
       ORDER BY next_check_at
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     ) due
     WHERE w.id = due.id
     RETURNING w.id, w.name, w.url`,
    [limit, intervalSeconds],
  );
}

export interface CheckResultInput {
  websiteId: string;
  checkedAt: Date;
  status: CheckStatus;
  responseTimeMs: number | null;
  statusCode: number | null;
  errorCode: ErrorCode | null;
  errorMessage: string | null;
  method: string;
  redirectCount: number;
  attempts: number;
}

export interface RecordOutcome {
  checkId: string;
  previousStatus: CheckStatus | null;
  incidentOpened: boolean;
  incidentResolved: boolean;
}

/**
 * Persists a check and applies its consequences in one transaction:
 * check row, incident open/update/resolve, activity events, website status.
 * The website row is locked so concurrent results for the same website are
 * serialized. Returns null if the website was deleted while being checked.
 */
export async function recordCheckResult(input: CheckResultInput): Promise<RecordOutcome | null> {
  return transaction(async (tx) => {
    const site = await tx.query<{ name: string; current_status: CheckStatus | null }>(
      `SELECT name, current_status FROM websites WHERE id = $1 FOR UPDATE`,
      [input.websiteId],
    );
    if (!site.rows[0]) return null;
    const { name, current_status: previousStatus } = site.rows[0];

    const open = await tx.query<{ id: string }>(
      `SELECT id FROM incidents WHERE website_id = $1 AND status = 'ONGOING'`,
      [input.websiteId],
    );
    const openIncidentId = open.rows[0]?.id ?? null;

    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO checks (website_id, checked_at, status, response_time_ms, status_code,
                           error_code, error_message, method, redirect_count, attempts)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id`,
      [
        input.websiteId,
        input.checkedAt,
        input.status,
        input.responseTimeMs,
        input.statusCode,
        input.errorCode,
        input.errorMessage,
        input.method,
        input.redirectCount,
        input.attempts,
      ],
    );
    const checkId = inserted.rows[0].id;

    const plan = planTransition(previousStatus, openIncidentId !== null, input.status);
    let incidentOpened = false;

    if (plan.openIncident) {
      // The partial unique index guarantees one open incident per website;
      // ON CONFLICT turns a would-be duplicate into a no-op.
      const created = await tx.query(
        `INSERT INTO incidents (website_id, started_at, error_code, error_message, status_code,
                                last_error_code, last_error_message, start_check_id)
         VALUES ($1, $2, $3, $4, $5, $3, $4, $6)
         ON CONFLICT (website_id) WHERE status = 'ONGOING' DO NOTHING`,
        [input.websiteId, input.checkedAt, input.errorCode, input.errorMessage, input.statusCode, checkId],
      );
      incidentOpened = (created.rowCount ?? 0) > 0;
    }

    if (plan.updateOpenIncident && openIncidentId) {
      await tx.query(
        `UPDATE incidents
         SET failed_checks = failed_checks + 1,
             last_error_code = $2,
             last_error_message = $3
         WHERE id = $1`,
        [openIncidentId, input.errorCode, input.errorMessage],
      );
    }

    if (plan.resolveIncident && openIncidentId) {
      await tx.query(
        `UPDATE incidents
         SET status = 'RESOLVED',
             resolved_at = GREATEST($2::timestamptz, started_at),
             resolve_check_id = $3
         WHERE id = $1`,
        [openIncidentId, input.checkedAt, checkId],
      );
    }

    for (const type of plan.events) {
      if (type === "WENT_DOWN" && !incidentOpened) continue;
      await insertEvent(tx, {
        websiteId: input.websiteId,
        websiteName: name,
        type,
        detail: eventDetail(type, input),
        at: input.checkedAt,
      });
    }

    await tx.query(
      `UPDATE websites SET
         current_status = $2,
         last_checked_at = $3,
         last_response_time_ms = $4,
         last_status_code = $5,
         last_error_code = $6,
         last_error_message = $7,
         updated_at = now()
       WHERE id = $1`,
      [
        input.websiteId,
        input.status,
        input.checkedAt,
        input.responseTimeMs,
        input.statusCode,
        input.errorCode,
        input.errorMessage,
      ],
    );

    return {
      checkId,
      previousStatus,
      incidentOpened,
      incidentResolved: plan.resolveIncident && openIncidentId !== null,
    };
  });
}

function eventDetail(type: string, input: CheckResultInput): string | null {
  switch (type) {
    case "WENT_DOWN":
      return input.errorMessage;
    case "BECAME_SLOW":
      return `Responded in ${input.responseTimeMs} ms`;
    case "RECOVERED":
      return input.status === "SLOW"
        ? `Responding again, but slowly (${input.responseTimeMs} ms)`
        : `Responding normally (${input.responseTimeMs} ms)`;
    default:
      return null;
  }
}

export async function listChecks(
  websiteId: string,
  opts: { limit: number; beforeId?: string; status?: CheckStatus },
): Promise<{ items: CheckRecord[]; nextCursor: string | null }> {
  const rows = await query<CheckRow>(
    `SELECT id, checked_at, status, response_time_ms, status_code, error_code, error_message,
            method, redirect_count, attempts
     FROM checks
     WHERE website_id = $1
       AND ($2::bigint IS NULL OR id < $2)
       AND ($3::text IS NULL OR status = $3)
     ORDER BY id DESC
     LIMIT $4`,
    [websiteId, opts.beforeId ?? null, opts.status ?? null, opts.limit + 1],
  );
  const hasMore = rows.length > opts.limit;
  const items = rows.slice(0, opts.limit).map(mapCheck);
  return { items, nextCursor: hasMore ? items[items.length - 1].id : null };
}

export async function getRecentChecks(websiteId: string, limit: number): Promise<CheckRecord[]> {
  return (await listChecks(websiteId, { limit })).items;
}

export async function getLastSuccessfulCheck(websiteId: string): Promise<CheckRecord | null> {
  const rows = await query<CheckRow>(
    `SELECT id, checked_at, status, response_time_ms, status_code, error_code, error_message,
            method, redirect_count, attempts
     FROM checks
     WHERE website_id = $1 AND status <> 'DOWN'
     ORDER BY checked_at DESC
     LIMIT 1`,
    [websiteId],
  );
  return rows[0] ? mapCheck(rows[0]) : null;
}

/**
 * Response-time series. The last hour is returned as raw checks; longer ranges
 * are aggregated into fixed buckets, and empty buckets are filled in so that
 * monitoring gaps show as gaps instead of being interpolated over.
 */
export async function getChartData(
  websiteId: string,
  range: ChartRange,
  intervalSeconds: number,
  slowThresholdMs: number,
): Promise<ChartData> {
  const rangeSeconds = PERIOD_SECONDS[range];

  if (CHART_BUCKET_SECONDS[range] === 0) {
    const rows = await query<CheckRow>(
      `SELECT id, checked_at, status, response_time_ms, status_code, error_code, error_message,
              method, redirect_count, attempts
       FROM checks
       WHERE website_id = $1 AND checked_at >= now() - make_interval(secs => $2)
       ORDER BY checked_at`,
      [websiteId, rangeSeconds],
    );
    const points: ChartPoint[] = rows.map((r) => ({
      t: new Date(r.checked_at).toISOString(),
      avgMs: r.status === "DOWN" ? null : r.response_time_ms,
      maxMs: r.status === "DOWN" ? null : r.response_time_ms,
      total: 1,
      down: r.status === "DOWN" ? 1 : 0,
      slow: r.status === "SLOW" ? 1 : 0,
    }));
    return { range, bucketSeconds: 0, slowThresholdMs, points };
  }

  // Buckets must hold at least ~2 checks, or a longer check interval would
  // render as a dotted line of gaps.
  const bucketSeconds = Math.max(CHART_BUCKET_SECONDS[range], intervalSeconds * 2);
  const rows = await query<{
    t: Date;
    avg_ms: number | null;
    max_ms: number | null;
    total: number;
    down: number;
    slow: number;
  }>(
    `SELECT date_bin(make_interval(secs => $2), checked_at, TIMESTAMPTZ '2000-01-01 00:00:00+00') AS t,
            round(avg(response_time_ms) FILTER (WHERE status <> 'DOWN'))::int AS avg_ms,
            max(response_time_ms) FILTER (WHERE status <> 'DOWN') AS max_ms,
            count(*)::int AS total,
            count(*) FILTER (WHERE status = 'DOWN')::int AS down,
            count(*) FILTER (WHERE status = 'SLOW')::int AS slow
     FROM checks
     WHERE website_id = $1 AND checked_at >= now() - make_interval(secs => $3)
     GROUP BY 1
     ORDER BY 1`,
    [websiteId, bucketSeconds, rangeSeconds],
  );

  const byTime = new Map(rows.map((r) => [new Date(r.t).getTime(), r]));
  const bucketMs = bucketSeconds * 1000;
  const end = Math.floor(Date.now() / bucketMs) * bucketMs;
  const start = end - Math.floor((rangeSeconds * 1000) / bucketMs) * bucketMs;
  const points: ChartPoint[] = [];
  for (let t = start; t <= end; t += bucketMs) {
    const r = byTime.get(t);
    points.push({
      t: new Date(t).toISOString(),
      avgMs: r?.avg_ms ?? null,
      maxMs: r?.max_ms ?? null,
      total: r?.total ?? 0,
      down: r?.down ?? 0,
      slow: r?.slow ?? 0,
    });
  }
  return { range, bucketSeconds, slowThresholdMs, points };
}

/** Deletes old checks in batches to avoid long-running locks. Returns rows deleted. */
export async function pruneChecks(retentionDays: number, batchSize = 5_000): Promise<number> {
  let total = 0;
  for (;;) {
    const rows = await query<{ n: number }>(
      `WITH doomed AS (
         SELECT id FROM checks
         WHERE checked_at < now() - make_interval(days => $1)
         LIMIT $2
       ), deleted AS (
         DELETE FROM checks WHERE id IN (SELECT id FROM doomed) RETURNING 1
       )
       SELECT count(*)::int AS n FROM deleted`,
      [retentionDays, batchSize],
    );
    const n = rows[0]?.n ?? 0;
    total += n;
    if (n < batchSize) return total;
  }
}
