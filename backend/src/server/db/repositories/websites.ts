import { PERIOD_SECONDS } from "@/lib/periods";
import type { UptimeBucket, UptimePeriod, UptimeStats, Website, WebsiteListItem } from "@/lib/types";
import { mapWebsite, WEBSITE_COLUMNS, WEBSITE_RETURNING, type WebsiteRow } from "../mappers";
import { query, queryOne, transaction } from "../pool";
import { insertEvent } from "./events";

export class DuplicateWebsiteError extends Error {
  constructor(readonly existingId: string) {
    super("This website is already being monitored.");
  }
}

export function buildUptime(period: UptimePeriod, total: number, successful: number): UptimeStats {
  return {
    period,
    totalChecks: total,
    successfulChecks: successful,
    // Never-checked websites have no uptime rather than 100%.
    uptimePercent: total === 0 ? null : Math.round((successful / total) * 10_000) / 100,
  };
}

interface ListRow extends WebsiteRow {
  total_checks: number;
  successful_checks: number;
  avg_response_ms: number | null;
  has_open_incident: boolean;
}

const HOURLY_BUCKETS = 24;

export async function listWebsites(period: UptimePeriod): Promise<WebsiteListItem[]> {
  const seconds = PERIOD_SECONDS[period];
  const rows = await query<ListRow>(
    `SELECT ${WEBSITE_COLUMNS},
            COALESCE(s.total, 0)      AS total_checks,
            COALESCE(s.successful, 0) AS successful_checks,
            s.avg_ms                  AS avg_response_ms,
            EXISTS (SELECT 1 FROM incidents i WHERE i.website_id = w.id AND i.status = 'ONGOING') AS has_open_incident
     FROM websites w
     LEFT JOIN LATERAL (
       SELECT count(*)::int AS total,
              count(*) FILTER (WHERE c.status <> 'DOWN')::int AS successful,
              round(avg(c.response_time_ms) FILTER (WHERE c.status <> 'DOWN'))::int AS avg_ms
       FROM checks c
       WHERE c.website_id = w.id
         AND c.checked_at >= now() - make_interval(secs => $1)
     ) s ON TRUE
     ORDER BY w.created_at DESC`,
    [seconds],
  );

  const buckets = await hourlyBuckets();

  return rows.map((row) => ({
    ...mapWebsite(row),
    uptime: buildUptime(period, row.total_checks, row.successful_checks),
    avgResponseTimeMs: row.avg_response_ms,
    hasOpenIncident: row.has_open_incident,
    buckets: buckets.get(row.id) ?? emptyBuckets(),
  }));
}

function bucketStarts(): Date[] {
  const now = new Date();
  now.setUTCMinutes(0, 0, 0);
  return Array.from(
    { length: HOURLY_BUCKETS },
    (_, i) => new Date(now.getTime() - (HOURLY_BUCKETS - 1 - i) * 3_600_000),
  );
}

function emptyBuckets(): UptimeBucket[] {
  return bucketStarts().map((d) => ({ start: d.toISOString(), total: 0, down: 0, slow: 0 }));
}

/** Last 24 hourly buckets for every website, in one query. */
async function hourlyBuckets(): Promise<Map<string, UptimeBucket[]>> {
  const starts = bucketStarts();
  const rows = await query<{ website_id: string; bucket: Date; total: number; down: number; slow: number }>(
    `SELECT website_id,
            date_bin('1 hour', checked_at, TIMESTAMPTZ '2000-01-01 00:00:00+00') AS bucket,
            count(*)::int AS total,
            count(*) FILTER (WHERE status = 'DOWN')::int AS down,
            count(*) FILTER (WHERE status = 'SLOW')::int AS slow
     FROM checks
     WHERE checked_at >= $1
     GROUP BY website_id, bucket`,
    [starts[0]],
  );

  const byWebsite = new Map<string, Map<number, UptimeBucket>>();
  for (const r of rows) {
    const map = byWebsite.get(r.website_id) ?? new Map();
    const t = new Date(r.bucket).getTime();
    map.set(t, { start: new Date(t).toISOString(), total: r.total, down: r.down, slow: r.slow });
    byWebsite.set(r.website_id, map);
  }

  const result = new Map<string, UptimeBucket[]>();
  for (const [websiteId, map] of byWebsite) {
    result.set(
      websiteId,
      starts.map(
        (d) => map.get(d.getTime()) ?? { start: d.toISOString(), total: 0, down: 0, slow: 0 },
      ),
    );
  }
  return result;
}

export async function getWebsite(id: string): Promise<Website | null> {
  const row = await queryOne<WebsiteRow>(`SELECT ${WEBSITE_COLUMNS} FROM websites w WHERE w.id = $1`, [id]);
  return row ? mapWebsite(row) : null;
}

export async function getUptime(websiteId: string | null, period: UptimePeriod): Promise<UptimeStats> {
  const row = await queryOne<{ total: number; successful: number }>(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE status <> 'DOWN')::int AS successful
     FROM checks
     WHERE ($1::uuid IS NULL OR website_id = $1)
       AND checked_at >= now() - make_interval(secs => $2)`,
    [websiteId, PERIOD_SECONDS[period]],
  );
  return buildUptime(period, row?.total ?? 0, row?.successful ?? 0);
}

export async function createWebsite(input: {
  name: string;
  url: string;
  normalizedUrl: string;
}): Promise<Website> {
  return transaction(async (tx) => {
    const existing = await tx.query<{ id: string }>(
      `SELECT id FROM websites WHERE normalized_url = $1`,
      [input.normalizedUrl],
    );
    if (existing.rows[0]) throw new DuplicateWebsiteError(existing.rows[0].id);

    let row: WebsiteRow;
    try {
      const result = await tx.query<WebsiteRow>(
        `INSERT INTO websites (name, url, normalized_url)
         VALUES ($1, $2, $3)
         RETURNING ${WEBSITE_RETURNING}`,
        [input.name, input.url, input.normalizedUrl],
      );
      row = result.rows[0];
    } catch (err) {
      // A concurrent insert of the same URL lost the race on the unique index.
      if ((err as { code?: string }).code === "23505") throw new DuplicateWebsiteError("");
      throw err;
    }

    await insertEvent(tx, { websiteId: row.id, websiteName: row.name, type: "WEBSITE_ADDED", detail: row.url });
    return mapWebsite(row);
  });
}

export async function updateWebsite(
  id: string,
  patch: { name?: string; isActive?: boolean },
): Promise<Website | null> {
  return transaction(async (tx) => {
    const before = await tx.query<{ is_active: boolean }>(
      `SELECT is_active FROM websites WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!before.rows[0]) return null;
    const wasActive = before.rows[0].is_active;

    const result = await tx.query<WebsiteRow>(
      `UPDATE websites SET
         name = COALESCE($2, name),
         is_active = COALESCE($3, is_active),
         -- Resuming schedules an immediate check.
         next_check_at = CASE WHEN $3::boolean IS TRUE AND NOT is_active THEN now() ELSE next_check_at END,
         updated_at = now()
       WHERE id = $1
       RETURNING ${WEBSITE_RETURNING}`,
      [id, patch.name ?? null, patch.isActive ?? null],
    );
    const row = result.rows[0];

    if (patch.isActive !== undefined && patch.isActive !== wasActive) {
      await insertEvent(tx, {
        websiteId: id,
        websiteName: row.name,
        type: patch.isActive ? "MONITORING_RESUMED" : "MONITORING_PAUSED",
      });
    }
    return mapWebsite(row);
  });
}

/** Schedules an immediate check; the worker picks it up on its next tick. */
export async function requestImmediateCheck(id: string): Promise<boolean> {
  const row = await queryOne<{ id: string }>(
    `UPDATE websites SET next_check_at = now() WHERE id = $1 AND is_active RETURNING id`,
    [id],
  );
  return row !== null;
}

export async function deleteWebsite(id: string): Promise<boolean> {
  return transaction(async (tx) => {
    const result = await tx.query<{ name: string; url: string }>(
      `DELETE FROM websites WHERE id = $1 RETURNING name, url`,
      [id],
    );
    const row = result.rows[0];
    if (!row) return false;
    await insertEvent(tx, { websiteId: null, websiteName: row.name, type: "WEBSITE_REMOVED", detail: row.url });
    return true;
  });
}
