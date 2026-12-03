import type { Settings } from "@/lib/types";
import {
  claimDueWebsites,
  pruneChecks,
  recordCheckResult,
  type DueWebsite,
} from "@/server/db/repositories/checks";
import { acquireOrRenewLease, SCHEDULER_LEASE } from "@/server/db/repositories/lease";
import { getSettings } from "@/server/db/repositories/settings";
import { errorMessage, logger } from "@/server/logger";
import { classifyStatus } from "@/server/monitoring/classify";
import { probe, type ProbeResult } from "@/server/monitoring/probe";

export const DEFAULT_LEASE_TTL_SECONDS = 90;
const CLAIM_BATCH_SIZE = 25;
const CHECK_CONCURRENCY = 8;
const RETRY_DELAY_MS = 500;
const PRUNE_INTERVAL_MS = 60 * 60 * 1000;

let lastPrunedAt = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function probeWithRetries(
  url: string,
  settings: Settings,
  isShuttingDown: () => boolean,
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
    if (attempt < maxAttempts && !isShuttingDown()) {
      await sleep(RETRY_DELAY_MS);
    }
  }

  return { result: lastResult, attempts };
}

async function checkWebsite(
  site: DueWebsite,
  settings: Settings,
  inFlightWebsiteIds: Set<string>,
  isShuttingDown: () => boolean,
): Promise<boolean> {
  if (inFlightWebsiteIds.has(site.id)) return false;
  inFlightWebsiteIds.add(site.id);

  try {
    const { result, attempts } = await probeWithRetries(site.url, settings, isShuttingDown);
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
      return false;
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

    return true;
  } catch (err) {
    logger.error("worker.check_failed", {
      websiteId: site.id,
      url: site.url,
      error: errorMessage(err),
    });
    return false;
  } finally {
    inFlightWebsiteIds.delete(site.id);
  }
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  isShuttingDown: () => boolean,
  inFlightTasks: Set<Promise<void>>,
  workerFn: (item: T) => Promise<void>,
): Promise<void> {
  let index = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (index < items.length && !isShuttingDown()) {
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

export interface CycleResult {
  hasLease: boolean;
  checked: number;
  pruned: number;
}

export interface CycleOptions {
  holderId: string;
  leaseTtlSeconds?: number;
  isShuttingDown?: () => boolean;
  inFlightWebsiteIds?: Set<string>;
  inFlightTasks?: Set<Promise<void>>;
  pruneAlways?: boolean;
}

/**
 * Runs one monitoring cycle: acquires/renews the scheduler lease, claims all
 * due websites in batches, probes them concurrently, and prunes expired checks.
 */
export async function runMonitorCycle(opts: CycleOptions): Promise<CycleResult> {
  const ttl = opts.leaseTtlSeconds ?? DEFAULT_LEASE_TTL_SECONDS;
  const isShuttingDown = opts.isShuttingDown ?? (() => false);
  const inFlightWebsiteIds = opts.inFlightWebsiteIds ?? new Set<string>();
  const inFlightTasks = opts.inFlightTasks ?? new Set<Promise<void>>();

  const hasLease = await acquireOrRenewLease(SCHEDULER_LEASE, opts.holderId, ttl);
  if (!hasLease) {
    return { hasLease: false, checked: 0, pruned: 0 };
  }

  const settings = await getSettings();
  let checked = 0;

  while (!isShuttingDown()) {
    const due = await claimDueWebsites(CLAIM_BATCH_SIZE, settings.checkIntervalSeconds);
    if (due.length === 0) break;

    await runWithConcurrency(due, CHECK_CONCURRENCY, isShuttingDown, inFlightTasks, async (site) => {
      const ok = await checkWebsite(site, settings, inFlightWebsiteIds, isShuttingDown);
      if (ok) checked++;
    });

    if (due.length === CLAIM_BATCH_SIZE && !isShuttingDown()) {
      const stillHeld = await acquireOrRenewLease(SCHEDULER_LEASE, opts.holderId, ttl);
      if (!stillHeld) break;
    }
  }

  let pruned = 0;
  const now = Date.now();
  if (!isShuttingDown() && (opts.pruneAlways || now - lastPrunedAt >= PRUNE_INTERVAL_MS)) {
    lastPrunedAt = now;
    pruned = await pruneChecks(settings.retentionDays);
    if (pruned > 0) {
      logger.info("worker.checks_pruned", { deleted: pruned, retentionDays: settings.retentionDays });
    }
  }

  return { hasLease: true, checked, pruned };
}

