/**
 * Low-level HTTP probe built on node:http/https (not fetch) so we control:
 * - DNS resolution (safeLookup, for SSRF protection),
 * - connection and total timeouts,
 * - redirects (followed manually and re-validated each hop),
 * - error codes (ENOTFOUND, CERT_HAS_EXPIRED, ...).
 *
 * Response time is measured from request start until the final response
 * headers arrive (including redirect hops). Bodies are never downloaded.
 */
import http from "node:http";
import https from "node:https";
import { performance } from "node:perf_hooks";
import type { ErrorCode } from "@/lib/types";
import { BlockedDestinationError, isBlockedHostname, isIpLiteral, isPublicIp, safeLookup, stripBrackets } from "./ssrf";

export const MAX_REDIRECTS = 5;
const MAX_CONNECT_TIMEOUT_MS = 5_000;
const AUTO_SELECT_ATTEMPT_TIMEOUT_MS = 2_000;
const USER_AGENT = "PulseUptimeMonitor/1.0 (uptime check)";
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

export interface ProbeResult {
  statusCode: number | null;
  responseTimeMs: number | null;
  errorCode: ErrorCode | null;
  errorMessage: string | null;
  method: "HEAD" | "GET";
  redirectCount: number;
}

interface HopResponse {
  statusCode: number;
  location: string | undefined;
}

class ProbeError extends Error {
  constructor(
    readonly probeCode: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Validates a redirect target or initial URL before connecting. */
function assertAllowedTarget(url: URL): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ProbeError("INVALID_REDIRECT", `Redirect to unsupported protocol ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new ProbeError("INVALID_REDIRECT", "Redirect target contains credentials");
  }
  const host = url.hostname;
  if (isIpLiteral(host)) {
    // net.connect skips the lookup function for IP literals, so check here.
    if (!isPublicIp(stripBrackets(host))) {
      throw new BlockedDestinationError(`${host} is not a public address`);
    }
  } else {
    const reason = isBlockedHostname(host);
    if (reason) throw new BlockedDestinationError(reason);
  }
}

function requestHop(
  url: URL,
  method: "HEAD" | "GET",
  deadline: number,
  connectTimeoutMs: number,
): Promise<HopResponse> {
  return new Promise((resolve, reject) => {
    const remaining = deadline - performance.now();
    if (remaining <= 0) {
      reject(new ProbeError("TIMEOUT", "Request timed out"));
      return;
    }

    const transport = url.protocol === "https:" ? https : http;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(totalTimer);
      if (connectTimer) clearTimeout(connectTimer);
      fn();
    };

    const req = transport.request(url, {
      method,
      // A fresh connection per check: accurate timing and no reuse of a
      // socket that was validated against an older DNS answer.
      agent: false,
      lookup: safeLookup as unknown as http.RequestOptions["lookup"],
      headers: {
        "user-agent": USER_AGENT,
        accept: "*/*",
        "accept-encoding": "identity",
        connection: "close",
      },
      // Default TLS verification stays on; certificate problems are reported as DOWN.
      rejectUnauthorized: true,
      // Node tries each resolved address in turn ("happy eyeballs") and by
      // default abandons an attempt after only 250 ms. On networks with DNS64
      // but broken IPv6, a distant IPv4 server that needs >250 ms to connect
      // was abandoned for a dead IPv6 address and wrongly reported as a
      // timeout. Give each address a realistic window instead.
      autoSelectFamilyAttemptTimeout: AUTO_SELECT_ATTEMPT_TIMEOUT_MS,
    } as https.RequestOptions);

    const totalTimer = setTimeout(() => {
      req.destroy(new ProbeError("TIMEOUT", `No response within ${Math.round(remaining)} ms`));
    }, remaining);

    let connectTimer: NodeJS.Timeout | undefined;
    req.on("socket", (socket) => {
      if (!socket.connecting) return;
      connectTimer = setTimeout(() => {
        req.destroy(
          new ProbeError("CONNECTION_TIMEOUT", `Could not connect within ${connectTimeoutMs} ms`),
        );
      }, connectTimeoutMs);
      socket.once("connect", () => connectTimer && clearTimeout(connectTimer));
    });

    req.on("response", (res) => {
      const location = res.headers.location;
      const statusCode = res.statusCode ?? 0;
      // Discard the body without reading it.
      res.destroy();
      finish(() => resolve({ statusCode, location }));
    });

    req.on("error", (err) => finish(() => reject(err)));
    req.end();
  });
}

const TLS_CODES = new Set([
  "CERT_HAS_EXPIRED",
  "CERT_NOT_YET_VALID",
  "CERT_REVOKED",
  "CERT_UNTRUSTED",
  "CERT_SIGNATURE_FAILURE",
  "CERT_REJECTED",
  "DEPTH_ZERO_SELF_SIGNED_CERT",
  "SELF_SIGNED_CERT_IN_CHAIN",
  "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY",
  "ERR_TLS_CERT_ALTNAME_INVALID",
  "HOSTNAME_MISMATCH",
  "EPROTO",
]);

const TLS_DESCRIPTIONS: Record<string, string> = {
  CERT_HAS_EXPIRED: "TLS certificate has expired",
  CERT_NOT_YET_VALID: "TLS certificate is not yet valid",
  CERT_REVOKED: "TLS certificate has been revoked",
  DEPTH_ZERO_SELF_SIGNED_CERT: "TLS certificate is self-signed",
  SELF_SIGNED_CERT_IN_CHAIN: "TLS certificate chain contains a self-signed certificate",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE: "TLS certificate verification failed (incomplete chain)",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "TLS certificate verification failed (unknown issuer)",
  ERR_TLS_CERT_ALTNAME_INVALID: "TLS certificate does not match the hostname",
};

function truncate(s: string, max = 300): string {
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

/** Maps a Node.js network/TLS error into PULSE's error vocabulary. */
export function describeError(err: unknown): { code: ErrorCode; message: string } {
  if (err instanceof ProbeError) return { code: err.probeCode, message: err.message };
  if (err instanceof BlockedDestinationError) {
    return { code: "BLOCKED_DESTINATION", message: `Blocked for security reasons: ${err.message}` };
  }

  const e = err as NodeJS.ErrnoException & { reason?: string };
  const code = e?.code ?? "";
  const raw = truncate(e?.message ?? String(err));

  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "EAI_NODATA" || code === "EAI_NONAME") {
    return { code: "DNS_FAILURE", message: `DNS lookup failed (${code})` };
  }
  if (code === "ECONNREFUSED") return { code: "CONNECTION_REFUSED", message: "Connection refused by the server" };
  if (code === "ECONNRESET" || code === "EPIPE") {
    return { code: "CONNECTION_RESET", message: `Connection was reset by the server (${code})` };
  }
  if (code === "ETIMEDOUT" || code === "ECONNABORTED") {
    return { code: "CONNECTION_TIMEOUT", message: `Connection timed out (${code})` };
  }
  if (code === "EHOSTUNREACH" || code === "ENETUNREACH" || code === "EHOSTDOWN") {
    return { code: "HOST_UNREACHABLE", message: `Host is unreachable (${code})` };
  }
  if (TLS_CODES.has(code) || code.startsWith("ERR_SSL_") || code.startsWith("ERR_TLS_")) {
    const description = TLS_DESCRIPTIONS[code] ?? "TLS/SSL handshake failed";
    return { code: "TLS_ERROR", message: `${description} (${code}): ${raw}` };
  }
  if (code.startsWith("HPE_")) {
    return { code: "INVALID_RESPONSE", message: `Server sent an invalid HTTP response (${code})` };
  }
  return { code: "NETWORK_ERROR", message: code ? `${raw} (${code})` : raw };
}

async function probeWithMethod(
  startUrl: string,
  method: "HEAD" | "GET",
  timeoutMs: number,
): Promise<ProbeResult> {
  const start = performance.now();
  const deadline = start + timeoutMs;
  const connectTimeoutMs = Math.min(timeoutMs, MAX_CONNECT_TIMEOUT_MS);
  let current = new URL(startUrl);
  let redirectCount = 0;

  try {
    for (;;) {
      assertAllowedTarget(current);
      const hop = await requestHop(current, method, deadline, connectTimeoutMs);

      if (REDIRECT_STATUSES.has(hop.statusCode) && hop.location) {
        if (redirectCount >= MAX_REDIRECTS) {
          throw new ProbeError("TOO_MANY_REDIRECTS", `Stopped after ${MAX_REDIRECTS} redirects`);
        }
        let next: URL;
        try {
          next = new URL(hop.location, current);
        } catch {
          throw new ProbeError("INVALID_REDIRECT", "Redirect Location header is not a valid URL");
        }
        redirectCount++;
        current = next;
        continue;
      }

      const elapsed = Math.round(performance.now() - start);
      const isHttpError = hop.statusCode >= 400 || hop.statusCode < 200;
      return {
        statusCode: hop.statusCode,
        responseTimeMs: elapsed,
        errorCode: isHttpError ? "HTTP_ERROR" : null,
        errorMessage: isHttpError ? `Server responded with HTTP ${hop.statusCode}` : null,
        method,
        redirectCount,
      };
    }
  } catch (err) {
    const { code, message } = describeError(err);
    return {
      statusCode: null,
      responseTimeMs: null,
      errorCode: code,
      errorMessage: message,
      method,
      redirectCount,
    };
  }
}

/**
 * HEAD first (cheap), then GET when HEAD looks unsupported or misbehaves.
 * Many servers answer HEAD with 403/404/405/501 while GET works fine, so any
 * HTTP error on HEAD is confirmed with a GET before being reported.
 */
export async function probe(url: string, timeoutMs: number): Promise<ProbeResult> {
  const head = await probeWithMethod(url, "HEAD", timeoutMs);
  const shouldFallback =
    (head.statusCode !== null && head.statusCode >= 400) ||
    head.errorCode === "CONNECTION_RESET" ||
    head.errorCode === "INVALID_RESPONSE";
  if (!shouldFallback) return head;
  return probeWithMethod(url, "GET", timeoutMs);
}
