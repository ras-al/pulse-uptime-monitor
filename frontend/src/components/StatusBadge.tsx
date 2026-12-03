import { statusMeaning } from "@/lib/format";
import type { DisplayStatus, IncidentStatus } from "@/lib/types";

const STYLES: Record<
  DisplayStatus | IncidentStatus,
  { dot: string; text: string; bg: string; border: string; label: string }
> = {
  UP: {
    dot: "bg-[var(--status-up)]",
    text: "text-[var(--status-up)]",
    bg: "bg-[var(--status-up-bg)]",
    border: "border-[var(--status-up-border)]",
    label: "UP",
  },
  SLOW: {
    dot: "bg-[var(--status-slow)]",
    text: "text-[var(--status-slow)]",
    bg: "bg-[var(--status-slow-bg)]",
    border: "border-[var(--status-slow-border)]",
    label: "SLOW",
  },
  DOWN: {
    dot: "bg-[var(--status-down)]",
    text: "text-[var(--status-down)]",
    bg: "bg-[var(--status-down-bg)]",
    border: "border-[var(--status-down-border)]",
    label: "DOWN",
  },
  PAUSED: {
    dot: "bg-[var(--status-neutral)]",
    text: "text-[var(--status-neutral)]",
    bg: "bg-[var(--status-neutral-bg)]",
    border: "border-[var(--status-neutral-border)]",
    label: "PAUSED",
  },
  PENDING: {
    dot: "bg-[var(--status-neutral)]",
    text: "text-[var(--status-neutral)]",
    bg: "bg-[var(--status-neutral-bg)]",
    border: "border-[var(--status-neutral-border)]",
    label: "PENDING",
  },
  ONGOING: {
    dot: "bg-[var(--status-down)]",
    text: "text-[var(--status-down)]",
    bg: "bg-[var(--status-down-bg)]",
    border: "border-[var(--status-down-border)]",
    label: "ONGOING",
  },
  RESOLVED: {
    dot: "bg-[var(--status-up)]",
    text: "text-[var(--status-up)]",
    bg: "bg-[var(--status-up-bg)]",
    border: "border-[var(--status-up-border)]",
    label: "RESOLVED",
  },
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
    <span
      title={meaning}
      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] font-medium tracking-wide ${s.bg} ${s.border} ${s.text}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} aria-hidden="true" />
      {s.label}
    </span>
  );
}

