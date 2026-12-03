import type { ApiErrorBody } from "./types";

const API_BASE = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/+$/, "");

export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  return `${API_BASE}${path.startsWith("/") ? path : `/${path}`}`;
}

export class ApiClientError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly fields?: Record<string, string>,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }

  const res = await fetch(apiUrl(path), { ...init, headers });
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const errBody = data as Partial<ApiErrorBody> | null;
    if (errBody?.error) {
      throw new ApiClientError(
        res.status,
        errBody.error.code,
        errBody.error.message,
        errBody.error.fields,
      );
    }
    throw new ApiClientError(
      res.status,
      "HTTP_ERROR",
      `Request failed with status ${res.status}`,
    );
  }

  return data as T;
}

export const swrFetcher = <T>(path: string): Promise<T> => apiFetch<T>(path);
