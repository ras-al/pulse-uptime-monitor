import { Suspense } from "react";
import { MonitorDetailClient } from "@/components/MonitorDetailClient";

export default function MonitorDetailPage({ params }: PageProps<"/monitors/[id]">) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 py-4">
          <div className="h-5 w-24 rounded bg-[var(--bg-subtle)]" />
          <div className="h-24 w-full rounded bg-[var(--bg-subtle)]" />
          <div className="h-64 w-full rounded bg-[var(--bg-subtle)]" />
        </div>
      }
    >
      <MonitorDetailLoader params={params} />
    </Suspense>
  );
}

async function MonitorDetailLoader({ params }: Pick<PageProps<"/monitors/[id]">, "params">) {
  const { id } = await params;
  return <MonitorDetailClient id={id} />;
}

