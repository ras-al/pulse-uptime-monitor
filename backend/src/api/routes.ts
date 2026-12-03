import crypto from "node:crypto";
import { generateExplanation, getLatestWebsiteExplanation } from "@/server/ai/explain";
import { getChartData, listChecks } from "@/server/db/repositories/checks";
import { listEvents } from "@/server/db/repositories/events";
import { countOngoingIncidents, listIncidents } from "@/server/db/repositories/incidents";
import { getSettings, updateSettings } from "@/server/db/repositories/settings";
import { getSummary, getSystemStatus, getWebsiteDetail } from "@/server/db/repositories/summary";
import {
  createWebsite,
  deleteWebsite,
  DuplicateWebsiteError,
  getWebsite,
  listWebsites,
  requestImmediateCheck,
  updateWebsite,
} from "@/server/db/repositories/websites";
import { errorMessage, logger } from "@/server/logger";
import { assertPublicDestination, BlockedDestinationError } from "@/server/monitoring/ssrf";
import { defaultNameFromHostname, parseMonitorUrl } from "@/server/monitoring/url";
import {
  apiError,
  ChartRangeSchema,
  CheckStatusSchema,
  CreateWebsiteSchema,
  ExplainRequestSchema,
  IncidentStatusSchema,
  isValidUuid,
  jsonResponse,
  UpdateSettingsSchema,
  UpdateWebsiteSchema,
  UptimePeriodSchema,
  validateJson,
} from "@/server/validation";
import { compileRoute, type RouteDefinition, type RouteRequest } from "./router";
import { DEFAULT_LEASE_TTL_SECONDS, runMonitorCycle } from "@/worker/runner";

let cronCycleInProgress = false;

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function extractCronToken(req: RouteRequest): string {
  const headerToken = req.headers["x-cron-secret"];
  if (typeof headerToken === "string" && headerToken.trim()) {
    return headerToken.trim();
  }
  const auth = req.headers.authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return "";
}

async function handleCronRun(req: RouteRequest) {
  const configuredSecret = process.env.CRON_SECRET?.trim();
  if (!configuredSecret) {
    return apiError(503, "CRON_NOT_CONFIGURED", "CRON_SECRET is not configured on the backend.");
  }

  const provided = extractCronToken(req);
  if (!provided || !timingSafeEquals(provided, configuredSecret)) {
    return apiError(401, "UNAUTHORIZED", "Invalid or missing cron secret.");
  }

  if (cronCycleInProgress) {
    return jsonResponse(200, { ok: true, skipped: true, reason: "Cycle already in progress" });
  }

  cronCycleInProgress = true;
  const started = Date.now();
  try {
    const result = await runMonitorCycle({
      holderId: "cron-scheduler",
      leaseTtlSeconds: DEFAULT_LEASE_TTL_SECONDS,
    });
    return jsonResponse(200, {
      ok: true,
      hasLease: result.hasLease,
      checked: result.checked,
      pruned: result.pruned,
      durationMs: Date.now() - started,
    });
  } finally {
    cronCycleInProgress = false;
  }
}

export const API_ROUTES: RouteDefinition[] = [
  // Health & diagnostics
  compileRoute("GET", "/api/health", async () => {
    const status = await getSystemStatus();
    return jsonResponse(status.database === "ok" ? 200 : 503, status);
  }),

  // Secret-protected endpoint for external cron triggers (e.g. cron-job.org / GitHub Actions)
  compileRoute("POST", "/api/cron/run", handleCronRun),
  compileRoute("GET", "/api/cron/run", handleCronRun),

  // Websites list & summary
  compileRoute("GET", "/api/websites", async (req) => {
    const rawPeriod = req.searchParams.get("period") ?? "24h";
    const parsedPeriod = UptimePeriodSchema.safeParse(rawPeriod);
    if (!parsedPeriod.success) {
      return apiError(400, "INVALID_PERIOD", "Period must be one of: 1h, 24h, 7d, 30d.");
    }
    const period = parsedPeriod.data;
    const [summary, websites] = await Promise.all([getSummary(period), listWebsites(period)]);
    return jsonResponse(200, { period, summary, websites });
  }),

  // Create website
  compileRoute("POST", "/api/websites", async (req) => {
    const body = validateJson(await req.readJson(), CreateWebsiteSchema);
    if (!body.ok) return body.response;

    const parsed = parseMonitorUrl(body.data.url);
    if (!parsed.ok) {
      return apiError(400, "INVALID_URL", parsed.reason, { url: parsed.reason });
    }

    try {
      await assertPublicDestination(parsed.hostname);
    } catch (err) {
      if (err instanceof BlockedDestinationError) {
        return apiError(400, "BLOCKED_DESTINATION", err.message, { url: err.message });
      }
      const code = (err as NodeJS.ErrnoException)?.code;
      if (code === "ENOTFOUND" || code === "EAI_NONAME" || code === "EAI_NODATA" || code === "EAI_AGAIN") {
        const msg = "Could not resolve domain via DNS. Verify the hostname and try again.";
        return apiError(400, "DNS_RESOLUTION_FAILED", msg, { url: msg });
      }
      logger.warn("api.websites.dns_check_error", {
        hostname: parsed.hostname,
        error: errorMessage(err),
      });
      const msg = "Could not verify destination hostname via DNS right now.";
      return apiError(400, "DNS_CHECK_FAILED", msg, { url: msg });
    }

    const name = body.data.name?.trim() || defaultNameFromHostname(parsed.hostname);

    try {
      const website = await createWebsite({
        name,
        url: parsed.url,
        normalizedUrl: parsed.normalized,
      });
      return jsonResponse(201, { website });
    } catch (err) {
      if (err instanceof DuplicateWebsiteError) {
        return apiError(409, "DUPLICATE_WEBSITE", err.message, { url: err.message });
      }
      throw err;
    }
  }),

  // Website detail
  compileRoute("GET", "/api/websites/:id", async (req) => {
    const { id } = req.params;
    if (!isValidUuid(id)) return apiError(400, "INVALID_ID", "Invalid website identifier.");

    const website = await getWebsiteDetail(id);
    if (!website) return apiError(404, "NOT_FOUND", "Website not found.");
    return jsonResponse(200, { website });
  }),

  // Update website
  compileRoute("PATCH", "/api/websites/:id", async (req) => {
    const { id } = req.params;
    if (!isValidUuid(id)) return apiError(400, "INVALID_ID", "Invalid website identifier.");

    const body = validateJson(await req.readJson(), UpdateWebsiteSchema);
    if (!body.ok) return body.response;

    const website = await updateWebsite(id, body.data);
    if (!website) return apiError(404, "NOT_FOUND", "Website not found.");
    return jsonResponse(200, { website });
  }),

  // Delete website
  compileRoute("DELETE", "/api/websites/:id", async (req) => {
    const { id } = req.params;
    if (!isValidUuid(id)) return apiError(400, "INVALID_ID", "Invalid website identifier.");

    const deleted = await deleteWebsite(id);
    if (!deleted) return apiError(404, "NOT_FOUND", "Website not found.");
    return jsonResponse(200, { deleted: true });
  }),

  // Queue immediate check
  compileRoute("POST", "/api/websites/:id/check", async (req) => {
    const { id } = req.params;
    if (!isValidUuid(id)) return apiError(400, "INVALID_ID", "Invalid website identifier.");

    const website = await getWebsite(id);
    if (!website) return apiError(404, "NOT_FOUND", "Website not found.");
    if (!website.isActive) {
      return apiError(409, "MONITORING_PAUSED", "Resume monitoring before scheduling a check.");
    }

    const scheduled = await requestImmediateCheck(id);
    return jsonResponse(200, { scheduled });
  }),

  // Paginated check history
  compileRoute("GET", "/api/websites/:id/checks", async (req) => {
    const { id } = req.params;
    if (!isValidUuid(id)) return apiError(400, "INVALID_ID", "Invalid website identifier.");

    const website = await getWebsite(id);
    if (!website) return apiError(404, "NOT_FOUND", "Website not found.");

    const rawLimit = Number(req.searchParams.get("limit") ?? "25");
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 25;

    const beforeIdRaw = req.searchParams.get("beforeId");
    const beforeId = beforeIdRaw && /^\d+$/.test(beforeIdRaw) ? beforeIdRaw : undefined;

    const statusRaw = req.searchParams.get("status");
    const statusParsed = statusRaw ? CheckStatusSchema.safeParse(statusRaw) : null;
    const status = statusParsed?.success ? statusParsed.data : undefined;

    const result = await listChecks(id, { limit, beforeId, status });
    return jsonResponse(200, result);
  }),

  // Response-time chart
  compileRoute("GET", "/api/websites/:id/chart", async (req) => {
    const { id } = req.params;
    if (!isValidUuid(id)) return apiError(400, "INVALID_ID", "Invalid website identifier.");

    const website = await getWebsite(id);
    if (!website) return apiError(404, "NOT_FOUND", "Website not found.");

    const parsedRange = ChartRangeSchema.safeParse(req.searchParams.get("range") ?? "24h");
    const range = parsedRange.success ? parsedRange.data : "24h";
    const settings = await getSettings();
    const chart = await getChartData(
      id,
      range,
      settings.checkIntervalSeconds,
      settings.slowThresholdMs,
    );
    return jsonResponse(200, chart);
  }),

  // Per-website incidents
  compileRoute("GET", "/api/websites/:id/incidents", async (req) => {
    const { id } = req.params;
    if (!isValidUuid(id)) return apiError(400, "INVALID_ID", "Invalid website identifier.");

    const website = await getWebsite(id);
    if (!website) return apiError(404, "NOT_FOUND", "Website not found.");

    const rawLimit = Number(req.searchParams.get("limit") ?? "20");
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 20;
    const cursor = req.searchParams.get("cursor") ?? undefined;

    const result = await listIncidents({ websiteId: id, limit, cursor });
    return jsonResponse(200, result);
  }),

  // Get latest cached explanation
  compileRoute("GET", "/api/websites/:id/explain", async (req) => {
    const { id } = req.params;
    if (!isValidUuid(id)) return apiError(400, "INVALID_ID", "Invalid website identifier.");

    const website = await getWebsite(id);
    if (!website) return apiError(404, "NOT_FOUND", "Website not found.");

    const explanation = await getLatestWebsiteExplanation(id);
    return jsonResponse(200, { explanation });
  }),

  // Generate AI or fallback explanation
  compileRoute("POST", "/api/websites/:id/explain", async (req) => {
    const { id } = req.params;
    if (!isValidUuid(id)) return apiError(400, "INVALID_ID", "Invalid website identifier.");

    const body = validateJson(await req.readJson(), ExplainRequestSchema);
    if (!body.ok) return body.response;

    const explanation = await generateExplanation({
      websiteId: id,
      incidentId: body.data.incidentId,
      refresh: body.data.refresh ?? false,
    });
    if (!explanation) return apiError(404, "NOT_FOUND", "Website not found.");

    return jsonResponse(200, { explanation });
  }),

  // Global incidents
  compileRoute("GET", "/api/incidents", async (req) => {
    const statusParam = req.searchParams.get("status");
    const parsedStatus = statusParam ? IncidentStatusSchema.safeParse(statusParam) : null;
    const status = parsedStatus?.success ? parsedStatus.data : undefined;

    const websiteIdRaw = req.searchParams.get("websiteId");
    const websiteId = websiteIdRaw && isValidUuid(websiteIdRaw) ? websiteIdRaw : undefined;

    const rawLimit = Number(req.searchParams.get("limit") ?? "30");
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.trunc(rawLimit))) : 30;
    const cursor = req.searchParams.get("cursor") ?? undefined;

    const [result, ongoingCount] = await Promise.all([
      listIncidents({ status, websiteId, limit, cursor }),
      countOngoingIncidents(),
    ]);

    return jsonResponse(200, { ...result, ongoingCount });
  }),

  // Activity events
  compileRoute("GET", "/api/events", async (req) => {
    const limitParam = Number(req.searchParams.get("limit") ?? "20");
    const limit = Number.isFinite(limitParam)
      ? Math.min(Math.max(Math.trunc(limitParam), 1), 100)
      : 20;

    const websiteId = req.searchParams.get("websiteId") ?? undefined;
    if (websiteId !== undefined && !isValidUuid(websiteId)) {
      return apiError(400, "INVALID_WEBSITE_ID", "Invalid websiteId filter.");
    }

    const events = await listEvents(limit, websiteId);
    return jsonResponse(200, { events });
  }),

  // Settings
  compileRoute("GET", "/api/settings", async () => {
    const [settings, system] = await Promise.all([getSettings(), getSystemStatus()]);
    return jsonResponse(200, { settings, system });
  }),

  compileRoute("PATCH", "/api/settings", async (req) => {
    const body = validateJson(await req.readJson(), UpdateSettingsSchema);
    if (!body.ok) return body.response;

    const settings = await updateSettings(body.data);
    return jsonResponse(200, { settings });
  }),
];

