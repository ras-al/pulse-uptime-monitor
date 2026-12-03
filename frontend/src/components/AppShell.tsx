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
import { tagStyle } from "@/lib/ui";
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
          <main className="mx-auto w-full max-w-[1400px] px-4 py-5 md:px-8 md:py-6">{children}</main>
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
    <div className="flex h-full flex-col bg-[var(--bg-sidebar)]">
      {/* Brand */}
      <div className="flex items-center justify-between gap-2 px-4 pt-6 pb-6">
        <Link
          href="/"
          onClick={() => setDrawerPath(null)}
          className="flex min-w-0 flex-1 items-center gap-3 rounded-lg"
        >
          <span
            className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-[var(--accent)] bg-[var(--accent)] text-[var(--accent-fg)]"
            aria-hidden="true"
          >
            <svg width="22" height="22" viewBox="0 0 14 14" fill="none">
              <path
                d="M1.5 7.5H4L5.5 3.5L8 10.5L9.75 6H12.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="truncate text-lg font-medium text-[var(--text-primary)]">Pulse</span>
        </Link>
        <button
          type="button"
          onClick={() => setDrawerPath(null)}
          aria-label="Close navigation menu"
          className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] lg:hidden"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation */}
      <nav aria-label="Primary navigation" className="no-scrollbar flex-1 overflow-y-auto px-4 pb-4">
        <p className="px-2 py-3 text-sm tracking-tight text-[var(--text-muted)]">Monitoring</p>
        <ul className="space-y-2">
          {NAV_ITEMS.map((item) => {
            const active = item.match(pathname);
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  onClick={() => setDrawerPath(null)}
                  aria-current={active ? "page" : undefined}
                  className={`flex items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-[15px] leading-5 transition-colors ${
                    active
                      ? "nav-item-active font-medium"
                      : "text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.75} />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.href === "/incidents" && ongoingCount > 0 && (
                    <span
                      className="pulse-tag rounded-full! px-2! py-0! font-mono tabular-nums"
                      style={tagStyle("var(--status-down)")}
                      aria-label={`${ongoingCount} ongoing`}
                    >
                      {ongoingCount}
                    </span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>

      {/* System status (template's user block) */}
      <div className="space-y-3 px-4 pt-0 pb-5">
        <div className="border-t border-[var(--border)]" />
        <div className="flex min-w-0 items-center gap-3">
          <span className="icon-tile relative size-10" aria-hidden="true">
            <Activity className="h-5 w-5" strokeWidth={1.75} />
            <span
              className={`absolute -right-0.5 -bottom-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-[var(--bg-sidebar)] ${workerDot}`}
            />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="truncate text-sm leading-none font-medium text-[var(--text-primary)]">
              {workerLabel}
            </span>
            <span className="truncate font-mono text-[11px] leading-none text-[var(--text-muted)]">
              {system?.worker.lastHeartbeatAt
                ? `beat ${formatRelativeTime(system.worker.lastHeartbeatAt)}`
                : "no heartbeat"}
            </span>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
            title={dark ? "Switch to light mode" : "Switch to dark mode"}
            className="rounded-md p-2 text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
        <div className="flex items-center justify-between font-mono text-[11px] text-[var(--text-muted)]">
          <span>DB {system ? (system.database === "ok" ? "connected" : "error") : "…"}</span>
          <span
            title={
              system?.ai.provider === "groq"
                ? `AI explanations via Groq (${system.ai.model})`
                : "No GROQ_API_KEY set: explanations use built-in rules"
            }
          >
            AI {system ? (system.ai.provider === "groq" ? "Groq" : "rules") : "…"}
          </span>
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-sidebar)] lg:h-svh lg:flex-row lg:overflow-hidden">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-[var(--border)] bg-[var(--bg-sidebar)] px-4 lg:hidden">
        <Link href="/" className="flex items-center gap-2.5">
          <span
            className="flex size-8 items-center justify-center rounded-lg bg-[var(--accent)] text-[var(--accent-fg)]"
            aria-hidden="true"
          >
            <svg width="16" height="16" viewBox="0 0 14 14" fill="none">
              <path
                d="M1.5 7.5H4L5.5 3.5L8 10.5L9.75 6H12.5"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="text-base font-medium text-[var(--text-primary)]">Pulse</span>
        </Link>
        <button
          type="button"
          onClick={() => setDrawerPath(pathname)}
          aria-label="Open navigation menu"
          className="rounded-md p-1.5 text-[var(--text-primary)] hover:bg-[var(--bg-hover)]"
        >
          <Menu className="h-5 w-5" />
        </button>
      </header>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-black/35 lg:hidden"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setDrawerPath(null);
          }}
        >
          <div className="h-full w-[15.625rem] border-r border-[var(--border)]">{sidebarContent}</div>
        </div>
      )}

      {/* Desktop persistent sidebar */}
      <aside className="hidden p-0.5 lg:block lg:w-[15.625rem] lg:shrink-0">{sidebarContent}</aside>

      {/* Main workspace: inset frame, as in the template */}
      <main className="flex min-h-0 min-w-0 flex-1 flex-col lg:p-0.5 lg:pl-0">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--bg-canvas)] shadow-custom lg:overflow-y-auto lg:rounded-l-xl lg:border lg:border-[var(--border)]">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-5 md:px-8 md:py-6">{children}</div>
        </div>
      </main>
    </div>
  );
}
