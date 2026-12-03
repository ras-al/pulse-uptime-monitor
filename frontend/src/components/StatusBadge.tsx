import { statusMeaning } from "@/lib/format";
import { tagStyle } from "@/lib/ui";
import type { DisplayStatus, IncidentStatus } from "@/lib/types";

const STYLES: Record<DisplayStatus | IncidentStatus, { color: string; label: string }> = {
  UP: { color: "var(--status-up)", label: "Up" },
  SLOW: { color: "var(--status-slow)", label: "Slow" },
  DOWN: { color: "var(--status-down)", label: "Down" },
  PAUSED: { color: "var(--status-neutral)", label: "Paused" },
  PENDING: { color: "var(--status-neutral)", label: "Pending" },
  ONGOING: { color: "var(--status-down)", label: "Ongoing" },
  RESOLVED: { color: "var(--status-up)", label: "Resolved" },
};

const INCIDENT_MEANING: Record<IncidentStatus, string> = {
  ONGOING: "The outage is still happening.",
  RESOLVED: "The website recovered and this outage is over.",
};

export function StatusBadge({
  status,
  slowThresholdMs,
}: {
  status: DisplayStatus | IncidentStatus;
  slowThresholdMs?: number;
}) {
  const s = STYLES[status];
  const meaning =
    status === "ONGOING" || status === "RESOLVED"
      ? INCIDENT_MEANING[status]
      : statusMeaning(status, slowThresholdMs);
  return (
    <span title={meaning} className="pulse-tag whitespace-nowrap" style={tagStyle(s.color)}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: s.color }} aria-hidden="true" />
      {s.label}
    </span>
  );
}
