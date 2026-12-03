/**
 * Types shared by the API, the worker and the UI. This module must stay free
 * of server-only imports so client components can use it.
 */

export const CHECK_STATUSES = ["UP", "SLOW", "DOWN"] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];

/** Display status adds states that are not stored on checks. */
export type DisplayStatus = CheckStatus | "PAUSED" | "PENDING";

export const UPTIME_PERIODS = ["1h", "24h", "7d", "30d"] as const;
export type UptimePeriod = (typeof UPTIME_PERIODS)[number];

export const CHART_RANGES = ["1h", "24h", "7d"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];

export const ERROR_CODES = [
  "DNS_FAILURE",
  "CONNECTION_REFUSED",
  "CONNECTION_RESET",
  "CONNECTION_TIMEOUT",
  "TIMEOUT",
  "TLS_ERROR",
  "HOST_UNREACHABLE",
  "BLOCKED_DESTINATION",
  "TOO_MANY_REDIRECTS",
  "INVALID_REDIRECT",
  "INVALID_RESPONSE",
  "HTTP_ERROR",
  "NETWORK_ERROR",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export interface Website {
  id: string;
  name: string;
  url: string;
  isActive: boolean;
  currentStatus: CheckStatus | null;
  lastCheckedAt: string | null;
  lastResponseTimeMs: number | null;
  lastStatusCode: number | null;
  lastErrorCode: ErrorCode | null;
  lastErrorMessage: string | null;
  createdAt: string;
}

export interface UptimeStats {
  period: UptimePeriod;
  totalChecks: number;
  successfulChecks: number;
  /** null when there are no completed checks in the period. */
  uptimePercent: number | null;
}

/** One hourly bucket for the compact uptime bar in tables. */
export interface UptimeBucket {
  start: string;
  total: number;
  down: number;
  slow: number;
}

export interface WebsiteListItem extends Website {
  uptime: UptimeStats;
  avgResponseTimeMs: number | null;
  hasOpenIncident: boolean;
  buckets: UptimeBucket[];
}

export interface WebsiteDetail extends Website {
  uptime: Record<UptimePeriod, UptimeStats>;
  openIncident: Incident | null;
}

export interface CheckRecord {
  id: string;
  checkedAt: string;
  status: CheckStatus;
  responseTimeMs: number | null;
  statusCode: number | null;
  errorCode: ErrorCode | null;
  errorMessage: string | null;
  method: string | null;
  redirectCount: number;
  attempts: number;
}

export interface ChartPoint {
  t: string;
  avgMs: number | null;
  maxMs: number | null;
  total: number;
  down: number;
  slow: number;
}

export interface ChartData {
  range: ChartRange;
  bucketSeconds: number;
  slowThresholdMs: number;
  points: ChartPoint[];
}

export type IncidentStatus = "ONGOING" | "RESOLVED";

export interface Incident {
  id: string;
  websiteId: string;
  websiteName: string;
  websiteUrl: string;
  status: IncidentStatus;
  startedAt: string;
  resolvedAt: string | null;
  durationSeconds: number;
  errorCode: ErrorCode | null;
  errorMessage: string | null;
  statusCode: number | null;
  lastErrorCode: ErrorCode | null;
  lastErrorMessage: string | null;
  failedChecks: number;
}

export type EventType =
  | "WEBSITE_ADDED"
  | "WEBSITE_REMOVED"
  | "MONITORING_PAUSED"
  | "MONITORING_RESUMED"
  | "WENT_DOWN"
  | "RECOVERED"
  | "BECAME_SLOW";

export interface ActivityEvent {
  id: string;
  websiteId: string | null;
  websiteName: string;
  type: EventType;
  detail: string | null;
  createdAt: string;
}

export interface Summary {
  period: UptimePeriod;
  total: number;
  active: number;
  paused: number;
  up: number;
  slow: number;
  down: number;
  pending: number;
  ongoingIncidents: number;
  uptime: UptimeStats;
}

export interface Settings {
  checkIntervalSeconds: number;
  slowThresholdMs: number;
  requestTimeoutMs: number;
  failureRetries: number;
  retentionDays: number;
  updatedAt: string;
}

export interface SystemStatus {
  database: "ok" | "error";
  worker: {
    status: "running" | "stale" | "never_seen";
    lastHeartbeatAt: string | null;
  };
  ai: {
    provider: "groq" | "rules";
    model: string | null;
  };
}

export type Confidence = "low" | "medium" | "high";

export interface ExplanationContent {
  summary: string;
  likelyCause: string;
  evidence: string[];
  recommendedActions: string[];
  confidence: Confidence;
}

export interface Explanation {
  id: string;
  websiteId: string;
  incidentId: string | null;
  source: "ai" | "rules";
  model: string | null;
  createdAt: string;
  /** Facts computed by PULSE from monitoring data, never by the model. */
  observedFacts: string[];
  content: ExplanationContent;
  /** Set when an AI explanation was requested but the rule-based one was used. */
  notice: string | null;
  cached: boolean;
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    fields?: Record<string, string>;
  };
}
