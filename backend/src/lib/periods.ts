import type { ChartRange, UptimePeriod } from "./types";

export const PERIOD_SECONDS: Record<UptimePeriod, number> = {
  "1h": 3_600,
  "24h": 86_400,
  "7d": 604_800,
  "30d": 2_592_000,
};

export const PERIOD_LABELS: Record<UptimePeriod, string> = {
  "1h": "Last hour",
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
};

export const CHART_RANGE_LABELS: Record<ChartRange, string> = {
  "1h": "Last hour",
  "24h": "Last 24 hours",
  "7d": "Last 7 days",
};

/** Default bucket width per chart range; 0 means raw checks. */
export const CHART_BUCKET_SECONDS: Record<ChartRange, number> = {
  "1h": 0,
  "24h": 300,
  "7d": 1_800,
};
