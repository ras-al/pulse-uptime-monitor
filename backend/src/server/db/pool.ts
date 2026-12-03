import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { logger } from "../logger";

/**
 * A single pg Pool per process. In Next.js dev mode modules are re-evaluated on
 * every edit, so the pool is cached on globalThis to avoid leaking connections.
 */
const globalForPool = globalThis as unknown as { __pulsePool?: Pool };

export interface PoolOptions {
  max?: number;
  applicationName?: string;
}

let poolOptions: PoolOptions = {};

/** Must be called before the first query to take effect (the worker uses this). */
export function configurePool(options: PoolOptions): void {
  poolOptions = options;
}

export function getPool(): Pool {
  if (globalForPool.__pulsePool) return globalForPool.__pulsePool;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const pool = new Pool({
    connectionString,
    max: poolOptions.max ?? 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    // Neon terminates idle connections; keepalive helps detect dead sockets early.
    keepAlive: true,
    application_name: poolOptions.applicationName ?? "pulse-web",
    statement_timeout: 15_000,
  });

  // Without this listener an idle client error (e.g. Neon scaling to zero)
  // would crash the process. The pool discards the broken client and creates
  // a fresh one on the next query, which is our reconnection strategy.
  pool.on("error", (err) => {
    logger.warn("db.idle_client_error", { error: err.message });
  });

  globalForPool.__pulsePool = pool;
  return pool;
}

const TRANSIENT_CODES = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "EPIPE",
  "57P01", // admin_shutdown
  "57P02", // crash_shutdown
  "57P03", // cannot_connect_now
  "08000", // connection_exception
  "08003", // connection_does_not_exist
  "08006", // connection_failure
  "08001", // sqlclient_unable_to_establish_sqlconnection
  "53300", // too_many_connections
]);

export function isTransientDbError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  // Node reports a failed multi-address connect (IPv4 + IPv6) as an
  // AggregateError with an empty message; look at the individual failures.
  if (err instanceof AggregateError && err.errors.some((e) => isTransientDbError(e))) {
    return true;
  }
  const code = (err as { code?: string }).code;
  if (code && TRANSIENT_CODES.has(code)) return true;
  return /Connection terminated|connection timeout|timeout exceeded when trying to connect/i.test(
    err.message,
  );
}

async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (!isTransientDbError(err) || attempt === attempts) throw err;
      const delay = 250 * 2 ** (attempt - 1);
      logger.warn("db.transient_error_retry", {
        attempt,
        delayMs: delay,
        error: (err as Error).message,
      });
      await new Promise((r) => setTimeout(r, delay));
    }
  }
  throw lastError;
}

/** Runs a parameterized query. Retries only transient connection-level failures. */
export async function query<T extends QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const result = await withRetry(() => getPool().query<T>(text, params));
  return result.rows;
}

export async function queryOne<T extends QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

export type Tx = Pick<PoolClient, "query">;

/**
 * Runs fn inside a transaction. Acquiring the connection is retried on
 * transient errors; the transaction body itself is not, because a failure
 * during COMMIT leaves the outcome unknown.
 */
export async function transaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await withRetry(() => getPool().connect());
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // The connection is unusable; destroy it instead of returning it to the pool.
      broken = true;
    }
    throw err;
  } finally {
    client.release(broken);
  }
}

export async function closePool(): Promise<void> {
  const pool = globalForPool.__pulsePool;
  if (pool) {
    globalForPool.__pulsePool = undefined;
    await pool.end();
  }
}
