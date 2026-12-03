import type { Incident, IncidentStatus } from "@/lib/types";
import { INCIDENT_SELECT, mapIncident, type IncidentRow } from "../mappers";
import { query, queryOne } from "../pool";

export async function listIncidents(opts: {
  status?: IncidentStatus;
  websiteId?: string;
  limit: number;
  /** Cursor: started_at|id of the last item on the previous page. */
  cursor?: string;
}): Promise<{ items: Incident[]; nextCursor: string | null }> {
  let cursorTime: string | null = null;
  let cursorId: string | null = null;
  if (opts.cursor) {
    const [t, id] = opts.cursor.split("|");
    if (t && id && !Number.isNaN(Date.parse(t))) {
      cursorTime = t;
      cursorId = id;
    }
  }

  const rows = await query<IncidentRow>(
    `${INCIDENT_SELECT}
     WHERE ($1::text IS NULL OR i.status = $1)
       AND ($2::uuid IS NULL OR i.website_id = $2)
       AND ($3::timestamptz IS NULL OR (i.started_at, i.id) < ($3::timestamptz, $4::uuid))
     ORDER BY i.started_at DESC, i.id DESC
     LIMIT $5`,
    [opts.status ?? null, opts.websiteId ?? null, cursorTime, cursorId, opts.limit + 1],
  );

  const hasMore = rows.length > opts.limit;
  const items = rows.slice(0, opts.limit).map(mapIncident);
  const last = items[items.length - 1];
  return { items, nextCursor: hasMore && last ? `${last.startedAt}|${last.id}` : null };
}

export async function getIncident(id: string): Promise<Incident | null> {
  const row = await queryOne<IncidentRow>(`${INCIDENT_SELECT} WHERE i.id = $1`, [id]);
  return row ? mapIncident(row) : null;
}

export async function getOpenIncident(websiteId: string): Promise<Incident | null> {
  const row = await queryOne<IncidentRow>(
    `${INCIDENT_SELECT} WHERE i.website_id = $1 AND i.status = 'ONGOING'`,
    [websiteId],
  );
  return row ? mapIncident(row) : null;
}

export async function getLatestIncident(websiteId: string): Promise<Incident | null> {
  const row = await queryOne<IncidentRow>(
    `${INCIDENT_SELECT} WHERE i.website_id = $1 ORDER BY i.started_at DESC LIMIT 1`,
    [websiteId],
  );
  return row ? mapIncident(row) : null;
}

export async function countOngoingIncidents(): Promise<number> {
  const row = await queryOne<{ n: number }>(
    `SELECT count(*)::int AS n FROM incidents WHERE status = 'ONGOING'`,
  );
  return row?.n ?? 0;
}
