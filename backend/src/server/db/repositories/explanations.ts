import type { ExplanationContent } from "@/lib/types";
import { isoRequired } from "../mappers";
import { query, queryOne } from "../pool";

export interface StoredExplanation {
  id: string;
  websiteId: string;
  incidentId: string | null;
  inputHash: string;
  source: "ai" | "rules";
  model: string | null;
  content: { explanation: ExplanationContent; observedFacts: string[] };
  createdAt: string;
}

interface Row {
  id: string;
  website_id: string;
  incident_id: string | null;
  input_hash: string;
  source: "ai" | "rules";
  model: string | null;
  content: StoredExplanation["content"];
  created_at: Date;
}

function map(r: Row): StoredExplanation {
  return {
    id: r.id,
    websiteId: r.website_id,
    incidentId: r.incident_id,
    inputHash: r.input_hash,
    source: r.source,
    model: r.model,
    content: r.content,
    createdAt: isoRequired(r.created_at),
  };
}

export async function findCachedExplanation(
  websiteId: string,
  inputHash: string,
  source: "ai" | "rules",
): Promise<StoredExplanation | null> {
  const row = await queryOne<Row>(
    `SELECT * FROM explanations
     WHERE website_id = $1 AND input_hash = $2 AND source = $3
     ORDER BY created_at DESC LIMIT 1`,
    [websiteId, inputHash, source],
  );
  return row ? map(row) : null;
}

export async function getLatestExplanation(websiteId: string): Promise<StoredExplanation | null> {
  const row = await queryOne<Row>(
    `SELECT * FROM explanations WHERE website_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [websiteId],
  );
  return row ? map(row) : null;
}

/** Number of AI generations for a website in the last N seconds (for rate limiting). */
export async function countRecentAiExplanations(websiteId: string, seconds: number): Promise<number> {
  const row = await queryOne<{ n: number }>(
    `SELECT count(*)::int AS n FROM explanations
     WHERE website_id = $1 AND source = 'ai' AND created_at > now() - make_interval(secs => $2)`,
    [websiteId, seconds],
  );
  return row?.n ?? 0;
}

export async function saveExplanation(input: {
  websiteId: string;
  incidentId: string | null;
  checkId: string | null;
  inputHash: string;
  source: "ai" | "rules";
  model: string | null;
  content: StoredExplanation["content"];
}): Promise<StoredExplanation> {
  const rows = await query<Row>(
    `INSERT INTO explanations (website_id, incident_id, check_id, input_hash, source, model, content)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      input.websiteId,
      input.incidentId,
      input.checkId,
      input.inputHash,
      input.source,
      input.model,
      JSON.stringify(input.content),
    ],
  );
  return map(rows[0]);
}
