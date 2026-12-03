import type { IncomingMessage, ServerResponse } from "node:http";
import { errorMessage, logger } from "@/server/logger";
import { apiError, type ApiResponsePayload } from "@/server/validation";

const MAX_BODY_BYTES = 64 * 1024;

export interface RouteRequest {
  method: string;
  pathname: string;
  searchParams: URLSearchParams;
  params: Record<string, string>;
  headers: IncomingMessage["headers"];
  readJson: () => Promise<unknown>;
}

export type RouteHandler = (req: RouteRequest) => Promise<ApiResponsePayload>;

export interface RouteDefinition {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  pattern: RegExp;
  paramNames: string[];
  handler: RouteHandler;
}

export function compileRoute(
  method: RouteDefinition["method"],
  pathTemplate: string,
  handler: RouteHandler,
): RouteDefinition {
  const paramNames: string[] = [];
  const regexSource = pathTemplate
    .split("/")
    .map((segment) => {
      if (segment.startsWith(":")) {
        paramNames.push(segment.slice(1));
        return "([^/]+)";
      }
      return segment.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    })
    .join("/");

  return {
    method,
    pattern: new RegExp(`^${regexSource}$`),
    paramNames,
    handler,
  };
}

export class PayloadTooLargeError extends Error {}
export class InvalidJsonError extends Error {}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on("data", (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(new PayloadTooLargeError("Request body exceeds 64 KB limit."));
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new InvalidJsonError("Request body must be valid JSON."));
      }
    });

    req.on("error", (err) => reject(err));
  });
}

function allowedOrigins(): string[] {
  const raw = process.env.CORS_ORIGIN?.trim();
  if (!raw) return ["*"];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function applyCorsHeaders(req: IncomingMessage, res: ServerResponse): void {
  const origins = allowedOrigins();
  const reqOrigin = req.headers.origin;

  if (origins.includes("*")) {
    res.setHeader("Access-Control-Allow-Origin", "*");
  } else if (reqOrigin && origins.includes(reqOrigin)) {
    res.setHeader("Access-Control-Allow-Origin", reqOrigin);
    res.setHeader("Vary", "Origin");
  }

  res.setHeader("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, x-cron-secret");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "no-store");
}

export async function dispatchRequest(
  routes: RouteDefinition[],
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  applyCorsHeaders(req, res);

  const method = (req.method ?? "GET").toUpperCase();
  if (method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const parsedUrl = new URL(req.url ?? "/", "http://localhost");
  const pathname = parsedUrl.pathname.replace(/\/+$/, "") || "/";

  for (const route of routes) {
    if (route.method !== method) continue;
    const match = route.pattern.exec(pathname);
    if (!match) continue;

    const params: Record<string, string> = {};
    route.paramNames.forEach((name, idx) => {
      params[name] = decodeURIComponent(match[idx + 1]);
    });

    let result: ApiResponsePayload;
    try {
      let cachedBody: Promise<unknown> | undefined;
      result = await route.handler({
        method,
        pathname,
        searchParams: parsedUrl.searchParams,
        params,
        headers: req.headers,
        readJson: () => {
          if (!cachedBody) cachedBody = readJsonBody(req);
          return cachedBody;
        },
      });
    } catch (err) {
      if (err instanceof PayloadTooLargeError) {
        result = apiError(413, "PAYLOAD_TOO_LARGE", err.message);
      } else if (err instanceof InvalidJsonError) {
        result = apiError(400, "INVALID_JSON", err.message);
      } else {
        logger.error("api.unhandled_error", { method, pathname, error: errorMessage(err) });
        result = apiError(500, "INTERNAL_ERROR", "An unexpected server error occurred.");
      }
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json; charset=utf-8",
      ...result.headers,
    };
    res.writeHead(result.status, headers);
    res.end(JSON.stringify(result.body));
    return;
  }

  const notFound = apiError(404, "NOT_FOUND", "API route not found.");
  res.writeHead(notFound.status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(notFound.body));
}

