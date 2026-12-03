"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import type { Website } from "@/lib/types";
import { useToast } from "./ToastProvider";

interface AddWebsiteModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: (website: Website) => void;
}

export function AddWebsiteModal({ open, onClose, onCreated }: AddWebsiteModalProps) {
  if (!open) return null;
  return <AddWebsiteDialog onClose={onClose} onCreated={onCreated} />;
}

function AddWebsiteDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (website: Website) => void;
}) {
  const { notify } = useToast();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const urlInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => urlInputRef.current?.focus(), 10);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [submitting, onClose]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFieldErrors({});
    setFormError(null);

    if (!url.trim()) {
      setFieldErrors({ url: "Enter a website URL." });
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ website: Website }>("/api/websites", {
        method: "POST",
        body: JSON.stringify({
          url: url.trim(),
          name: name.trim() || undefined,
        }),
      });
      notify(`Added ${res.website.name} to monitoring`, "success");
      onCreated(res.website);
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.fields) setFieldErrors(err.fields);
        setFormError(err.message);
      } else {
        setFormError("Failed to add website. Check your connection and try again.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-website-title"
        className="w-full max-w-md rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom shadow-lg"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5">
          <h2 id="add-website-title" className="text-base font-semibold text-[var(--text-primary)]">
            Add a website to monitor
          </h2>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {formError && !fieldErrors.url && !fieldErrors.name && (
            <div
              role="alert"
              className="rounded border border-[var(--status-down-border)] bg-[var(--status-down-bg)] px-3 py-2 text-sm text-[var(--status-down)]"
            >
              {formError}
            </div>
          )}

          <div>
            <label
              htmlFor="monitor-url"
              className="block text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]"
            >
              Website URL
            </label>
            <input
              ref={urlInputRef}
              id="monitor-url"
              type="text"
              inputMode="url"
              autoComplete="off"
              placeholder="https://example.com/health"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              disabled={submitting}
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom px-3 py-2 font-mono text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)]"
            />
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Paste any public website address. <span className="font-mono">https://</span> is added if missing.
              Private networks and localhost are blocked for security.
            </p>
            {fieldErrors.url && (
              <p className="mt-1 text-xs font-medium text-[var(--status-down)]">{fieldErrors.url}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="monitor-name"
              className="block text-xs font-medium uppercase tracking-wider text-[var(--text-secondary)]"
            >
              Display Name <span className="font-normal text-[var(--text-muted)]">(optional)</span>
            </label>
            <input
              id="monitor-name"
              type="text"
              maxLength={100}
              placeholder="Defaults to hostname"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={submitting}
              className="mt-1.5 w-full rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom px-3 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--border-strong)]"
            />
            {fieldErrors.name && (
              <p className="mt-1 text-xs font-medium text-[var(--status-down)]">{fieldErrors.name}</p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[var(--border)]">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg-surface)] shadow-custom px-3.5 py-1.5 text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-md bg-[var(--accent)] px-4 py-1.5 text-sm font-medium text-[var(--accent-fg)] hover:bg-[var(--accent-hover)] disabled:opacity-50"
            >
              {submitting ? "Checking URL..." : "Add website"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
