import "dotenv/config";
import crypto from "node:crypto";
import os from "node:os";
import cron from "node-cron";
import { closePool, configurePool, queryOne } from "@/server/db/pool";
import { releaseLease, SCHEDULER_LEASE } from "@/server/db/repositories/lease";
import { errorMessage, logger } from "@/server/logger";
import { DEFAULT_LEASE_TTL_SECONDS, runMonitorCycle } from "./runner";

const TICK_CRON = "*/10 * * * * *";
const SHUTDOWN_DRAIN_TIMEOUT_MS = 15_000;

const holderId = `${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;

let shuttingDown = false;
let tickInProgress = false;
let lastLeaseState: boolean | null = null;

const inFlightWebsiteIds = new Set<string>();
const inFlightTasks = new Set<Promise<void>>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runTick(): Promise<void> {
  if (shuttingDown || tickInProgress) return;
  tickInProgress = true;

  try {
    const result = await runMonitorCycle({
      holderId,
      leaseTtlSeconds: DEFAULT_LEASE_TTL_SECONDS,
      isShuttingDown: () => shuttingDown,
      inFlightWebsiteIds,
      inFlightTasks,
    });

    if (result.hasLease !== lastLeaseState) {
      lastLeaseState = result.hasLease;
      logger.info(result.hasLease ? "worker.lease_acquired" : "worker.lease_standby", {
        holder: holderId,
      });
    }
  } catch (err) {
    logger.error("worker.tick_error", { error: errorMessage(err) });
  } finally {
    tickInProgress = false;
  }
}

async function main(): Promise<void> {
  configurePool({ max: 6, applicationName: "pulse-worker" });

  logger.info("worker.starting", { holder: holderId });

  await queryOne<{ ok: number }>(`SELECT 1 AS ok`);
  logger.info("worker.db_connected", { holder: holderId });

  const task = cron.schedule(
    TICK_CRON,
    () => {
      void runTick();
    },
    { noOverlap: true, name: "pulse-monitor-scheduler" },
  );

  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info("worker.shutting_down", { signal, inFlight: inFlightTasks.size });

    task.stop();
    task.destroy();

    if (inFlightTasks.size > 0) {
      await Promise.race([
        Promise.allSettled(Array.from(inFlightTasks)),
        sleep(SHUTDOWN_DRAIN_TIMEOUT_MS),
      ]);
    }

    await releaseLease(SCHEDULER_LEASE, holderId).catch((err) => {
      logger.warn("worker.release_lease_failed", { error: errorMessage(err) });
    });
    await closePool().catch(() => undefined);
    logger.info("worker.stopped", { holder: holderId });
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  await runTick();
}

main().catch(async (err) => {
  logger.error("worker.fatal", { error: errorMessage(err) });
  await closePool().catch(() => undefined);
  process.exit(1);
});
