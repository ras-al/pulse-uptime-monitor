import type { ActivityEvent, EventType } from "@/lib/types";
import { isoRequired } from "../mappers";
import { query, type Tx } from "../pool";

interface EventRow {
  id: string;
  website_id: string | null;
  website_name: string;
  type: EventType;
  detail: string | null;
  created_at: Date;
}

export async function insertEvent(
  tx: Tx,
  event: { websiteId: string | null; websiteName: string; type: EventType; detail?: string | null; at?: Date },
): Promise<void> {
  await tx.query(
    `INSERT INTO events (website_id, website_name, type, detail, created_at)
     VALUES ($1, $2, $3, $4, COALESCE($5, now()))`,
    [event.websiteId, event.websiteName, event.type, event.detail ?? null, event.at ?? null],
  );
}

export async function listEvents(limit: number, websiteId?: string): Promise<ActivityEvent[]> {
  const rows = await query<EventRow>(
    `SELECT id, website_id, website_name, type, detail, created_at
     FROM events
     WHERE ($2::uuid IS NULL OR website_id = $2)
     ORDER BY created_at DESC, id DESC
     LIMIT $1`,
    [limit, websiteId ?? null],
  );
  return rows.map((r) => ({
    id: String(r.id),
    websiteId: r.website_id,
    websiteName: r.website_name,
    type: r.type,
    detail: r.detail,
    createdAt: isoRequired(r.created_at),
  }));
}
