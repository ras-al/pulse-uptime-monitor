import type { CheckStatus, EventType } from "@/lib/types";

export interface ClassifyInput {
  statusCode: number | null;
  responseTimeMs: number | null;
  errorCode: string | null;
}

/**
 * UP   : HTTP 200-399 and response time below the slow threshold.
 * SLOW : HTTP 200-399 and response time at or above the slow threshold.
 * DOWN : HTTP 400-599 (or any other non-2xx/3xx code), DNS, connection,
 *        timeout and TLS failures.
 */
export function classifyStatus(input: ClassifyInput, slowThresholdMs: number): CheckStatus {
  const { statusCode, responseTimeMs } = input;
  if (statusCode === null || responseTimeMs === null) return "DOWN";
  if (statusCode < 200 || statusCode > 399) return "DOWN";
  return responseTimeMs >= slowThresholdMs ? "SLOW" : "UP";
}

export function isSuccessful(status: CheckStatus): boolean {
  return status !== "DOWN";
}

export interface TransitionPlan {
  openIncident: boolean;
  updateOpenIncident: boolean;
  resolveIncident: boolean;
  events: EventType[];
}

/**
 * Decides what a new check result means for incidents and the activity feed.
 * Driven by persisted state (previous status + whether an incident is open),
 * so it behaves correctly after worker restarts.
 *
 * - DOWN with no open incident opens one (this includes a site that is down on
 *   its very first check). Consecutive DOWN checks only update the open incident.
 * - UP/SLOW with an open incident resolves it.
 * - Entering SLOW from anything other than DOWN emits BECAME_SLOW.
 */
export function planTransition(
  previous: CheckStatus | null,
  hasOpenIncident: boolean,
  next: CheckStatus,
): TransitionPlan {
  if (next === "DOWN") {
    return {
      openIncident: !hasOpenIncident,
      updateOpenIncident: hasOpenIncident,
      resolveIncident: false,
      events: hasOpenIncident ? [] : ["WENT_DOWN"],
    };
  }

  const events: EventType[] = [];
  if (hasOpenIncident) events.push("RECOVERED");
  else if (next === "SLOW" && previous !== "SLOW") events.push("BECAME_SLOW");

  return {
    openIncident: false,
    updateOpenIncident: false,
    resolveIncident: hasOpenIncident,
    events,
  };
}
