import "dotenv/config";
import { closePool, configurePool, queryOne } from "@/server/db/pool";
import { errorMessage, logger } from "@/server/logger";
import { DEFAULT_LEASE_TTL_SECONDS, runMonitorCycle } from "./runner";

const CRON_HOLDER = "cron-scheduler";

async function main(): Promise<void> {
  const start = Date.now();
  configurePool({ max: 5, applicationName: "pulse-worker-cron" });

  await queryOne<{ ok: number }>(`SELECT 1 AS ok`);
  const result = await runMonitorCycle({
    holderId: CRON_HOLDER,
    leaseTtlSeconds: DEFAULT_LEASE_TTL_SECONDS,
    pruneAlways: true,
  });

  logger.info("worker.cron_cycle_finished", {
    hasLease: result.hasLease,
    checked: result.checked,
    pruned: result.pruned,
    durationMs: Date.now() - start,
  });

  await closePool();
}

main().catch(async (err) => {
  logger.error("worker.cron_fatal", { error: errorMessage(err) });
  await closePool().catch(() => undefined);
  process.exit(1);
});

