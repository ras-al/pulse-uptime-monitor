import { z } from "zod";
import { CHART_RANGES, CHECK_STATUSES, UPTIME_PERIODS, type ApiErrorBody } from "@/lib/types";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export interface ApiResponsePayload {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
}

export function jsonResponse(
  status: number,
  body: unknown,
  headers?: Record<string, string>,
): ApiResponsePayload {
  return { status, body, headers };
}

export function apiError(
  status: number,
  code: string,
  message: string,
  fields?: Record<string, string>,
): ApiResponsePayload {
  const payload: ApiErrorBody = {
    error: {
      code,
      message,
      ...(fields && Object.keys(fields).length > 0 ? { fields } : {}),
    },
  };
  return jsonResponse(status, payload);
}

export function zodFieldErrors(err: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "body";
    if (!fields[key]) fields[key] = issue.message;
  }
  return fields;
}

export function validateJson<T>(
  raw: unknown,
  schema: z.ZodType<T>,
): { ok: true; data: T } | { ok: false; response: ApiResponsePayload } {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      response: apiError(
        400,
        "VALIDATION_ERROR",
        parsed.error.issues[0]?.message ?? "Invalid request payload.",
        zodFieldErrors(parsed.error),
      ),
    };
  }
  return { ok: true, data: parsed.data };
}

export const CreateWebsiteSchema = z.object({
  url: z
    .string({ error: "Website URL is required." })
    .trim()
    .min(1, "Enter a website URL.")
    .max(2048, "URL must be at most 2048 characters."),
  name: z
    .string()
    .trim()
    .max(100, "Display name must be at most 100 characters.")
    .optional(),
});

export const UpdateWebsiteSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "Display name cannot be empty.")
      .max(100, "Display name must be at most 100 characters.")
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => v.name !== undefined || v.isActive !== undefined, {
    message: "Provide at least one field to update.",
  });

export const UpdateSettingsSchema = z
  .object({
    checkIntervalSeconds: z
      .number()
      .int("Must be a whole number of seconds.")
      .min(30, "Minimum check interval is 30 seconds.")
      .max(3600, "Maximum check interval is 3600 seconds.")
      .optional(),
    slowThresholdMs: z
      .number()
      .int("Must be a whole number of milliseconds.")
      .min(100, "Minimum slow threshold is 100 ms.")
      .max(60000, "Maximum slow threshold is 60000 ms.")
      .optional(),
    requestTimeoutMs: z
      .number()
      .int("Must be a whole number of milliseconds.")
      .min(1000, "Minimum request timeout is 1000 ms.")
      .max(30000, "Maximum request timeout is 30000 ms.")
      .optional(),
    failureRetries: z
      .number()
      .int("Must be a whole number.")
      .min(0, "Minimum retries is 0.")
      .max(3, "Maximum retries is 3.")
      .optional(),
    retentionDays: z
      .number()
      .int("Must be a whole number of days.")
      .min(1, "Minimum retention is 1 day.")
      .max(365, "Maximum retention is 365 days.")
      .optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "Provide at least one setting to update.",
  });

export const ExplainRequestSchema = z.object({
  incidentId: z.string().uuid("Invalid incident ID.").optional(),
  refresh: z.boolean().optional(),
});

export const UptimePeriodSchema = z.enum(UPTIME_PERIODS).default("24h");
export const ChartRangeSchema = z.enum(CHART_RANGES).default("24h");
export const CheckStatusSchema = z.enum(CHECK_STATUSES);
export const IncidentStatusSchema = z.enum(["ONGOING", "RESOLVED"]);
