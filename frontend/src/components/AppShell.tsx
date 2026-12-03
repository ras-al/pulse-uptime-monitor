"use client";

import { Suspense, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import useSWR from "swr";
import {
  Activity,
  AlertTriangle,
  Globe,
  Menu,
  Moon,
  Settings as SettingsIcon,
  Sun,
  X,
} from "lucide-react";
import { swrFetcher } from "@/lib/api-client";
import { formatRelativeTime } from "@/lib/format";
import type { SystemStatus } from "@/lib/types";

interface NavItem {
  href: string;
  label: string;
  match: (path: string) => boolean;
  icon: typeof Activity;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/", label: "Overview", match: (p) => p === "/", icon: Activity },
  {
    href: "/monitors",
    label: "Monitors",
    match: (p) => p === "/monitors" || p.startsWith("/monitors/"),
    icon: Globe,
  },
  {
    href: "/incidents",
    label: "Incidents",
    match: (p) => p.startsWith("/incidents"),
    icon: AlertTriangle,
  },
  {
    href: "/settings",
    label: "Settings",
    match: (p) => p.startsWith("/settings"),
    icon: SettingsIcon,
  },
];

const THEME_EVENT = "pulse-theme-change";

function subscribeTheme(callback: () => void): () => void {
  window.addEventListener("storage", callback);
  window.addEventListener(THEME_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(THEME_EVENT, callback);
  };
}

function getThemeSnapshot(): boolean {
  return window.localStorage.getItem("pulse-theme") === "dark";
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[var(--bg-canvas)]">
          <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">{children}</main>
        </div>
      }
    >
      <AppShellInner>{children}</AppShellInner>
    </Suspense>
  );
}

function AppShellInner({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [drawerPath, setDrawerPath] = useState<string | null>(null);
  const mobileOpen = drawerPath === pathname;

  const dark = useSyncExternalStore(subscribeTheme, getThemeSnapshot, () => false);

  useEffect(() => {
    if (dark) {
      document.documentElement.setAttribute("data-theme", "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
    }
  }, [dark]);

  const { data: system } = useSWR<SystemStatus>("/api/health", swrFetcher, {
    refreshInterval: 20_000,
    revalidateOnFocus: true,
  });

  const { data: incidentsMeta } = useSWR<{ ongoingCount: number }>(
    "/api/incidents?limit=1",
    swrFetcher,
    { refreshInterval: 20_000 },
  );

  function toggleTheme() {
    window.localStorage.setItem("pulse-theme", dark ? "light" : "dark");
    window.dispatchEvent(new Event(THEME_EVENT));
  }

  const ongoingCount = incidentsMeta?.ongoingCount ?? 0;

  const workerDot =
    system?.worker.status === "running"
      ? "bg-[var(--status-up)]"
      : system?.worker.status === "stale"
        ? "bg-[var(--status-slow)]"
        : "bg-[var(--status-down)]";

  const workerLabel =
    system?.worker.status === "running"
      ? "Worker online"
      : system?.worker.status === "stale"
        ? "Worker stale"
        : system
          ? "Worker offline"
          : "Checking worker";

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between bg-[var(--bg-surface)] border-r border-[var(--border)]">
      <div>
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 h-14">
          <Link href="/" onClick={() => setDrawerPath(null)} className="flex items-center gap-2.5">
            <span
              className="flex h-6 w-6 items-center justify-center rounded border border-[var(--border-strong)] bg-[var(--bg-subtle)]"
              aria-hidden="true"
            >
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M1.5 7.5H4L5.5 3.5L8 10.5L9.75 6H12.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </span>
            <span className="font-mono text-sm font-semibold tracking-wider text-[var(--text-primary)]">
              PULSE
            </span>
          </Link>
          <button
            type="button"
            onClick={() => setDrawerPath(null)}
            aria-label="Close navigation menu"
            className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="p-2.5 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const active = item.match(pathname);
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setDrawerPath(null)}
                className={`flex items-center justify-between rounded-md px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? "bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4 shrink-0" strokeWidth={1.75} />
                  {item.label}
                </span>
                {item.href === "/incidents" && ongoingCount > 0 && (
                  <span className="rounded bg-[var(--status-down-bg)] border border-[var(--status-down-border)] px-1.5 py-0.2 font-mono text-[11px] font-medium text-[var(--status-down)] tabular-nums">
                    {ongoingCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-[var(--border)] p-3.5 space-y-3">
        <div className="space-y-1.5 text-xs">
          <div className="flex items-center justify-between text-[var(--text-secondary)]">
            <span className="flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${workerDot}`} aria-hidden="true" />
              <span>{workerLabel}</span>
            </span>
            {system?.worker.lastHeartbeatAt && (
              <span className="font-mono text-[11px] text-[var(--text-muted)]">
                {formatRelativeTime(system.worker.lastHeartbeatAt)}
              </span>
            )}
          </div>

          <div className="flex items-center justify-between text-[var(--text-muted)] font-mono text-[11px]">
            <span>DB: {system ? (system.database === "ok" ? "connected" : "error") : "…"}</span>
            <span title={system?.ai.provider === "groq" ? `AI explanations via Groq (${system.ai.model})` : "No GROQ_API_KEY set: explanations use built-in rules"}>
              AI: {system ? (system.ai.provider === "groq" ? "on" : "rules") : "…"}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={toggleTheme}
          className="flex w-full items-center justify-between rounded-md border border-[var(--border)] bg-[var(--bg-canvas)] px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
        >
          <span>{dark ? "Switch to light mode" : "Switch to dark mode"}</span>
          {dark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border)] bg-[var(--bg-surface)] px-4 lg:hidden">
        <Link href="/" className="flex items-center gap-2">
          <span className="font-mono text-sm font-semibold tracking-wider text-[var(--text-primary)]">
            PULSE
          </span>
        </Link>
        <button
          type="button"
          onClick={() => setDrawerPath(pathname)}
          aria-label="Open navigation menu"
          className="rounded-md border border-[var(--border)] p-1.5 text-[var(--text-primary)]"
        >
          <Menu className="h-4 w-4" />
        </button>
      </header>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex lg:hidden bg-black/35"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDrawerPath(null);
          }}
        >
          <div className="w-60 h-full">{sidebarContent}</div>
        </div>
      )}

      {/* Desktop persistent sidebar */}
      <aside className="hidden lg:block lg:w-56 lg:shrink-0 border-r border-[var(--border)] bg-[var(--bg-surface)]">
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Main workspace */}
      <main className="flex-1 min-w-0">
        <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
      </main>
    </div>
  );
}
