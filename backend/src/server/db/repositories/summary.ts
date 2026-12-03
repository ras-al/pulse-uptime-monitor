import { UPTIME_PERIODS, type Summary, type SystemStatus, type UptimePeriod, type UptimeStats, type WebsiteDetail } from "@/lib/types";
import { getAiConfig } from "@/server/ai/explain";
import { queryOne } from "../pool";
import { getOpenIncident } from "./incidents";
import { getLeaseHeartbeat, SCHEDULER_LEASE } from "./lease";
import { buildUptime, getUptime, getWebsite } from "./websites";

interface SummaryRow {
  total: number;
  active: number;
  paused: number;
  up: number;
  slow: number;
  down: number;
  pending: number;
  ongoing_incidents: number;
}

export async function getSummary(period: UptimePeriod): Promise<Summary> {
  const [counts, uptime] = await Promise.all([
    queryOne<SummaryRow>(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE is_active)::int AS active,
              count(*) FILTER (WHERE NOT is_active)::int AS paused,
              count(*) FILTER (WHERE is_active AND current_status = 'UP')::int AS up,
              count(*) FILTER (WHERE is_active AND current_status = 'SLOW')::int AS slow,
              count(*) FILTER (WHERE is_active AND current_status = 'DOWN')::int AS down,
              count(*) FILTER (WHERE is_active AND current_status IS NULL)::int AS pending,
              (SELECT count(*)::int FROM incidents WHERE status = 'ONGOING') AS ongoing_incidents
       FROM websites`,
    ),
    getUptime(null, period),
  ]);

  return {
    period,
    total: counts?.total ?? 0,
    active: counts?.active ?? 0,
    paused: counts?.paused ?? 0,
    up: counts?.up ?? 0,
    slow: counts?.slow ?? 0,
    down: counts?.down ?? 0,
    pending: counts?.pending ?? 0,
    ongoingIncidents: counts?.ongoing_incidents ?? 0,
    uptime,
  };
}

interface MultiUptimeRow {
  t_1h: number;
  s_1h: number;
  t_24h: number;
  s_24h: number;
  t_7d: number;
  s_7d: number;
  t_30d: number;
  s_30d: number;
}

export async function getWebsiteDetail(id: string): Promise<WebsiteDetail | null> {
  const website = await getWebsite(id);
  if (!website) return null;

  const [uptimeRow, openIncident] = await Promise.all([
    queryOne<MultiUptimeRow>(
      `SELECT
         count(*) FILTER (WHERE checked_at >= now() - interval '1 hour')::int AS t_1h,
         count(*) FILTER (WHERE checked_at >= now() - interval '1 hour' AND status <> 'DOWN')::int AS s_1h,
         count(*) FILTER (WHERE checked_at >= now() - interval '24 hours')::int AS t_24h,
         count(*) FILTER (WHERE checked_at >= now() - interval '24 hours' AND status <> 'DOWN')::int AS s_24h,
         count(*) FILTER (WHERE checked_at >= now() - interval '7 days')::int AS t_7d,
         count(*) FILTER (WHERE checked_at >= now() - interval '7 days' AND status <> 'DOWN')::int AS s_7d,
         count(*)::int AS t_30d,
         count(*) FILTER (WHERE status <> 'DOWN')::int AS s_30d
       FROM checks
       WHERE website_id = $1
         AND checked_at >= now() - interval '30 days'`,
      [id],
    ),
    getOpenIncident(id),
  ]);

  const uptime: Record<UptimePeriod, UptimeStats> = {
    "1h": buildUptime("1h", uptimeRow?.t_1h ?? 0, uptimeRow?.s_1h ?? 0),
    "24h": buildUptime("24h", uptimeRow?.t_24h ?? 0, uptimeRow?.s_24h ?? 0),
    "7d": buildUptime("7d", uptimeRow?.t_7d ?? 0, uptimeRow?.s_7d ?? 0),
    "30d": buildUptime("30d", uptimeRow?.t_30d ?? 0, uptimeRow?.s_30d ?? 0),
  };

  // Sanity check to keep UPTIME_PERIODS referenced consistently.
  for (const p of UPTIME_PERIODS) {
    if (!uptime[p]) uptime[p] = buildUptime(p, 0, 0);
  }

  return {
    ...website,
    uptime,
    openIncident,
  };
}

export async function getSystemStatus(): Promise<SystemStatus> {
  const ai = getAiConfig();
  let database: "ok" | "error" = "ok";
  let worker: SystemStatus["worker"] = { status: "never_seen", lastHeartbeatAt: null };

  try {
    await queryOne<{ ok: number }>(`SELECT 1 AS ok`);
    const lease = await getLeaseHeartbeat(SCHEDULER_LEASE);
    if (lease) {
      worker = {
        status: lease.expired ? "stale" : "running",
        lastHeartbeatAt: lease.heartbeatAt,
      };
    }
  } catch {
    database = "error";
  }

  return { database, worker, ai };
}
