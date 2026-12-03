/**
 * URL validation and normalization for monitored websites.
 * Pure functions only: DNS-based checks live in ssrf.ts.
 */
import { isBlockedHostname, isIpLiteral, isPublicIp, stripBrackets } from "./ssrf";

export const MAX_URL_LENGTH = 2048;

export type ParsedUrl =
  | { ok: true; url: string; normalized: string; hostname: string }
  | { ok: false; reason: string };

/**
 * Accepts user input such as "example.com/status" or "HTTPS://Example.com/".
 * - Adds https:// when no scheme is given.
 * - Allows only http and https.
 * - Rejects embedded credentials, local hostnames and private IP literals.
 */
export function parseMonitorUrl(raw: string): ParsedUrl {
  const input = raw.trim();
  if (!input) return { ok: false, reason: "Enter a URL." };
  if (input.length > MAX_URL_LENGTH) {
    return { ok: false, reason: `URL must be at most ${MAX_URL_LENGTH} characters.` };
  }

  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(input);
  // "example.com:8080" looks like a scheme to the regex; treat it as host:port.
  const looksLikeHostPort = /^[^/:]+:\d+(\/|$)/.test(input);
  const candidate = hasScheme && !looksLikeHostPort ? input : `https://${input}`;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { ok: false, reason: "This is not a valid URL." };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "Only http:// and https:// URLs can be monitored." };
  }
  if (url.username || url.password) {
    return { ok: false, reason: "URLs with embedded credentials are not supported." };
  }

  const hostname = url.hostname.toLowerCase();
  if (!hostname) return { ok: false, reason: "The URL has no hostname." };

  if (isIpLiteral(hostname)) {
    if (!isPublicIp(stripBrackets(hostname))) {
      return { ok: false, reason: "Private, loopback and reserved IP addresses cannot be monitored." };
    }
  } else {
    const blocked = isBlockedHostname(hostname);
    if (blocked) return { ok: false, reason: blocked };
  }

  url.hash = "";
  return {
    ok: true,
    url: url.toString(),
    normalized: normalizeUrl(url),
    hostname,
  };
}

/**
 * Canonical form used to detect duplicates. URL parsing already lowercases the
 * scheme and host, converts IDNs to punycode and drops default ports. We also
 * ignore the fragment and trailing slashes on the path.
 */
export function normalizeUrl(url: URL): string {
  const path = url.pathname.replace(/\/+$/, "");
  return `${url.protocol}//${url.host}${path}${url.search}`;
}

/** "www.example.co.uk" -> "example.co.uk" */
export function defaultNameFromHostname(hostname: string): string {
  const name = hostname.replace(/^www\./, "");
  return name.length > 100 ? name.slice(0, 100) : name;
}
