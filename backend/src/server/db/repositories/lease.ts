import { iso } from "../mappers";
import { query, queryOne } from "../pool";

export const SCHEDULER_LEASE = "scheduler";

/**
 * Acquires the lease if it is free or expired, or renews it if we already
 * hold it. Returns true when this holder owns the lease afterwards.
 */
export async function acquireOrRenewLease(name: string, holder: string, ttlSeconds: number): Promise<boolean> {
  const rows = await query<{ holder: string }>(
    `INSERT INTO worker_leases (name, holder, acquired_at, heartbeat_at, expires_at)
     VALUES ($1, $2, now(), now(), now() + make_interval(secs => $3))
     ON CONFLICT (name) DO UPDATE SET
       holder = EXCLUDED.holder,
       heartbeat_at = now(),
       expires_at = EXCLUDED.expires_at,
       acquired_at = CASE WHEN worker_leases.holder = EXCLUDED.holder
                          THEN worker_leases.acquired_at ELSE now() END
     WHERE worker_leases.holder = EXCLUDED.holder OR worker_leases.expires_at < now()
     RETURNING holder`,
    [name, holder, ttlSeconds],
  );
  return rows[0]?.holder === holder;
}

export async function releaseLease(name: string, holder: string): Promise<void> {
  await query(`DELETE FROM worker_leases WHERE name = $1 AND holder = $2`, [name, holder]);
}

export async function getLeaseHeartbeat(name: string): Promise<{ heartbeatAt: string; expired: boolean } | null> {
  const row = await queryOne<{ heartbeat_at: Date; expired: boolean }>(
    `SELECT heartbeat_at, expires_at < now() AS expired FROM worker_leases WHERE name = $1`,
    [name],
  );
  return row ? { heartbeatAt: iso(row.heartbeat_at)!, expired: row.expired } : null;
}
