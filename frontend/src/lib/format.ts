import type { DisplayStatus, Website } from "./types";

export function displayStatusOf(website: Pick<Website, "isActive" | "currentStatus">): DisplayStatus {
  if (!website.isActive) return "PAUSED";
  return website.currentStatus ?? "PENDING";
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return "Never";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "Unknown";
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 5) return "Just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export function formatExactTimestamp(iso: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}

export function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

export function formatMs(ms: number | null): string {
  if (ms === null || ms === undefined) return "-";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)} s`;
  return `${ms} ms`;
}

export function formatUptime(percent: number | null): string {
  if (percent === null || percent === undefined) return "-";
  return `${percent.toFixed(2)}%`;
}

export function formatDurationSeconds(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const remSec = seconds % 60;
  if (mins < 60) return remSec > 0 ? `${mins}m ${remSec}s` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  const remMin = mins % 60;
  if (hours < 24) return remMin > 0 ? `${hours}h ${remMin}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}


/** Plain-language meaning of each status, shown in tooltips and the legend. */
export function statusMeaning(status: DisplayStatus, slowThresholdMs = 2000): string {
  const slowText = formatMs(slowThresholdMs);
  switch (status) {
    case "UP":
      return `Working normally: answered with HTTP 200-399 in under ${slowText}.`;
    case "SLOW":
      return `Working, but slow: answered successfully but took ${slowText} or longer.`;
    case "DOWN":
      return "Not working: returned an HTTP error (400-599) or could not be reached (DNS, timeout, SSL, connection error).";
    case "PAUSED":
      return "Monitoring is paused for this website. No checks are running.";
    case "PENDING":
    default:
      return "Waiting for the first check to finish.";
  }
}

/**
 * Short, non-technical reason for a failure, e.g. "SSL certificate expired".
 * Uses the stored error code plus the raw message for finer detail.
 */
export function friendlyReason(
  errorCode: string | null,
  statusCode: number | null,
  errorMessage: string | null = null,
): string | null {
  const msg = errorMessage ?? "";
  switch (errorCode) {
    case "TLS_ERROR":
      if (msg.includes("CERT_HAS_EXPIRED")) return "SSL certificate expired";
      if (msg.includes("ALTNAME") || msg.includes("HOSTNAME_MISMATCH"))
        return "SSL certificate is for a different domain";
      if (msg.includes("SELF_SIGNED")) return "SSL certificate is self-signed";
      return "SSL/TLS certificate problem";
    case "DNS_FAILURE":
      return "Domain name not found (DNS)";
    case "CONNECTION_REFUSED":
      return "Server refused the connection";
    case "CONNECTION_RESET":
      return "Server dropped the connection";
    case "CONNECTION_TIMEOUT":
      return "Could not connect in time";
    case "TIMEOUT":
      return "Website took too long to respond";
    case "HOST_UNREACHABLE":
      return "Server is unreachable";
    case "BLOCKED_DESTINATION":
      return "Blocked: points to a private network";
    case "TOO_MANY_REDIRECTS":
      return "Too many redirects";
    case "INVALID_REDIRECT":
      return "Broken redirect";
    case "INVALID_RESPONSE":
      return "Server sent an invalid response";
    case "HTTP_ERROR":
      if (statusCode === null) return "Server returned an error";
      if (statusCode === 404) return "Page not found (HTTP 404)";
      if (statusCode === 401 || statusCode === 403) return `Access denied (HTTP ${statusCode})`;
      if (statusCode === 429) return "Too many requests (HTTP 429)";
      if (statusCode === 502 || statusCode === 504) return `Bad gateway / upstream down (HTTP ${statusCode})`;
      if (statusCode === 503) return "Service unavailable (HTTP 503)";
      if (statusCode >= 500) return `Server error (HTTP ${statusCode})`;
      return `Request rejected (HTTP ${statusCode})`;
    case "NETWORK_ERROR":
      return "Network error";
    default:
      return null;
  }
}
