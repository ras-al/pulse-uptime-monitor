import "dotenv/config";
import http from "node:http";
import { closePool, configurePool } from "@/server/db/pool";
import { errorMessage, logger } from "@/server/logger";
import { dispatchRequest } from "./router";
import { API_ROUTES } from "./routes";

const PORT = Number(process.env.PORT ?? "4000");

export function createApiServer(): http.Server {
  return http.createServer((req, res) => {
    void dispatchRequest(API_ROUTES, req, res);
  });
}

async function main(): Promise<void> {
  configurePool({ max: 10, applicationName: "pulse-api" });

  const server = createApiServer();

  server.listen(PORT, () => {
    logger.info("api.server_listening", { port: PORT });
  });

  const shutdown = (signal: string) => {
    logger.info("api.shutting_down", { signal });
    server.close(async (err) => {
      if (err) logger.warn("api.close_error", { error: errorMessage(err) });
      await closePool().catch(() => undefined);
      logger.info("api.stopped");
      process.exit(0);
    });
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

// Only start listening when executed as the entrypoint (not during Vitest imports).
if (process.env.VITEST === undefined) {
  main().catch(async (err) => {
    logger.error("api.fatal", { error: errorMessage(err) });
    await closePool().catch(() => undefined);
    process.exit(1);
  });
}

