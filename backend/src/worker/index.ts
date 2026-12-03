import "dotenv/config";
import crypto from "node:crypto";
import os from "node:os";
import cron from "node-cron";
import type { Settings } from "@/lib/types";
import { closePool, configurePool, queryOne } from "@/server/db/pool";
import {
  claimDueWebsites,
  pruneChecks,
  recordCheckResult,
  type DueWebsite,
} from "@/server/db/repositories/checks";
import { acquireOrRenewLease, releaseLease, SCHEDULER_LEASE } from "@/server/db/repositories/lease";
import { getSettings } from "@/server/db/repositories/settings";
import { errorMessage, logger } from "@/server/logger";
import { classifyStatus } from "@/server/monitoring/classify";
import { probe, type ProbeResult } from "@/server/monitoring/probe";

const TICK_CRON = "*/10 * * * * *";
const LEASE_TTL_SECONDS = 45;
const CLAIM_BATCH_SIZE = 25;
const CHECK_CONCURRENCY = 8;
const RETRY_DELAY_MS = 500;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;
const SHUTDOWN_DRAIN_TIMEOUT_MS = 15_000;

const holderId = `${os.hostname()}-${process.pid}-${crypto.randomUUID().slice(0, 8)}`;

let shuttingDown = false;
let tickInProgress = false;
let lastLeaseState: boolean | null = null;
let lastPrunedAt = 0;

const inFlightWebsiteIds = new Set<string>();
const inFlightTasks = new Set<Promise<void>>();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function probeWithRetries(
  url: string,
  settings: Settings,
): Promise<{ result: ProbeResult; attempts: number }> {
  const maxAttempts = 1 + settings.failureRetries;
  let attempts = 0;
  let lastResult!: ProbeResult;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    attempts = attempt;
    lastResult = await probe(url, settings.requestTimeoutMs);
    const status = classifyStatus(
      {
        statusCode: lastResult.statusCode,
        responseTimeMs: lastResult.responseTimeMs,
        errorCode: lastResult.errorCode,
      },
      settings.slowThresholdMs,
    );

    if (status !== "DOWN") {
      return { result: lastResult, attempts };
    }
    if (lastResult.errorCode === "BLOCKED_DESTINATION") {
      return { result: lastResult, attempts };
    }
    if (attempt < maxAttempts && !shuttingDown) {
      await sleep(RETRY_DELAY_MS);
    }
  }

  return { result: lastResult, attempts };
}

async function checkWebsite(site: DueWebsite, settings: Settings): Promise<void> {
  if (inFlightWebsiteIds.has(site.id)) return;
  inFlightWebsiteIds.add(site.id);

  try {
    const { result, attempts } = await probeWithRetries(site.url, settings);
    const status = classifyStatus(
      {
        statusCode: result.statusCode,
        responseTimeMs: result.responseTimeMs,
        errorCode: result.errorCode,
      },
      settings.slowThresholdMs,
    );

    const outcome = await recordCheckResult({
      websiteId: site.id,
      checkedAt: new Date(),
      status,
      responseTimeMs: result.responseTimeMs,
      statusCode: result.statusCode,
      errorCode: result.errorCode,
      errorMessage: result.errorMessage,
      method: result.method,
      redirectCount: result.redirectCount,
      attempts,
    });

    if (!outcome) {
      logger.info("worker.website_deleted_mid_check", { websiteId: site.id, url: site.url });
      return;
    }

    logger.info("worker.check_completed", {
      websiteId: site.id,
      name: site.name,
      status,
      statusCode: result.statusCode,
      responseTimeMs: result.responseTimeMs,
      errorCode: result.errorCode,
      attempts,
    });

    if (outcome.incidentOpened) {
      logger.warn("worker.incident_opened", {
        websiteId: site.id,
        name: site.name,
        errorCode: result.errorCode,
        errorMessage: result.errorMessage,
      });
    } else if (outcome.incidentResolved) {
      logger.info("worker.incident_resolved", {
        websiteId: site.id,
        name: site.name,
        status,
        responseTimeMs: result.responseTimeMs,
      });
    }
  } catch (err) {
    logger.error("worker.check_failed", {
      websiteId: site.id,
      url: site.url,
      error: errorMessage(err),
    });
  } finally {
    inFlightWebsiteIds.delete(site.id);
  }
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  workerFn: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length && !shuttingDown) {
      const current = items[index++];
      const task = workerFn(current);
      inFlightTasks.add(task);
      try {
        await task;
      } finally {
        inFlightTasks.delete(task);
      }
    }
  });
  await Promise.all(runners);
}

async function runTick(): Promise<void> {
  if (shuttingDown || tickInProgress) return;
  tickInProgress = true;

  try {
    const hasLease = await acquireOrRenewLease(SCHEDULER_LEASE, holderId, LEASE_TTL_SECONDS);
    if (hasLease !== lastLeaseState) {
      lastLeaseState = hasLease;
      logger.info(hasLease ? "worker.lease_acquired" : "worker.lease_standby", {
        holder: holderId,
      });
    }
    if (!hasLease) return;

    const settings = await getSettings();

    // Drain due websites in bounded batches so spikes are handled smoothly.
    while (!shuttingDown) {
      const due = await claimDueWebsites(CLAIM_BATCH_SIZE, settings.checkIntervalSeconds);
      if (due.length === 0) break;

      await runWithConcurrency(due, CHECK_CONCURRENCY, (site) => checkWebsite(site, settings));

      // Renew lease between large batches to prevent expiry during a backlog.
      if (due.length === CLAIM_BATCH_SIZE && !shuttingDown) {
        const stillHeld = await acquireOrRenewLease(SCHEDULER_LEASE, holderId, LEASE_TTL_SECONDS);
        if (!stillHeld) break;
      }
    }

    const now = Date.now();
    if (!shuttingDown && now - lastPrunedAt >= PRUNE_INTERVAL_MS) {
      lastPrunedAt = now;
      const deleted = await pruneChecks(settings.retentionDays);
      if (deleted > 0) {
        logger.info("worker.checks_pruned", { deleted, retentionDays: settings.retentionDays });
      }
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

  // Verify initial DB connectivity; transient retries live inside pool.ts.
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

  // Run an immediate tick instead of waiting for the first cron boundary.
  await runTick();
}

main().catch(async (err) => {
  logger.error("worker.fatal", { error: errorMessage(err) });
  await closePool().catch(() => undefined);
  process.exit(1);
});
