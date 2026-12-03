import type { UptimeBucket } from "@/lib/types";
import { formatShortTime } from "@/lib/format";

export function UptimeStrip({ buckets }: { buckets: UptimeBucket[] }) {
  if (!buckets || buckets.length === 0) return null;

  return (
    <div
      className="flex items-center gap-[2px]"
      role="img"
      aria-label="Last 24 hours, one bar per hour: green up, amber slow, red down, grey no checks"
    >
      {buckets.map((bucket) => {
        let color = "bg-[var(--border-strong)] opacity-45";
        let state = "No checks";
        if (bucket.total > 0) {
          if (bucket.down > 0) {
            color = "bg-[var(--status-down)]";
            state = `${bucket.down}/${bucket.total} down`;
          } else if (bucket.slow > 0) {
            color = "bg-[var(--status-slow)]";
            state = `${bucket.slow}/${bucket.total} slow`;
          } else {
            color = "bg-[var(--status-up)]";
            state = `${bucket.total}/${bucket.total} up`;
          }
        }
        return (
          <span
            key={bucket.start}
            title={`${formatShortTime(bucket.start)} - ${formatShortTime(new Date(Date.parse(bucket.start) + 3_600_000).toISOString())}: ${state}`}
            className={`inline-block h-4 w-[3px] rounded-[1px] ${color}`}
          />
        );
      })}
    </div>
  );
}

