/**
 * SSRF protection.
 *
 * Strategy:
 * 1. Reject obviously-internal hostnames and private IP literals up front.
 * 2. Resolve DNS ourselves and reject the destination if ANY resolved address
 *    is not public unicast.
 * 3. Use the validated addresses for the actual TCP connection (safeLookup is
 *    passed as the `lookup` option to http.request). Validation and connection
 *    therefore use the same DNS answer, which closes the DNS-rebinding window
 *    between "check" and "connect".
 * 4. Redirects are followed manually and every hop goes through 1-3 again.
 */
import dns from "node:dns";
import net from "node:net";
import ipaddr from "ipaddr.js";

export class BlockedDestinationError extends Error {
  readonly code = "PULSE_BLOCKED_DESTINATION";
  constructor(message: string) {
    super(message);
    this.name = "BlockedDestinationError";
  }
}

const BLOCKED_SUFFIXES = [
  ".localhost",
  ".local",
  ".localdomain",
  ".internal",
  ".intranet",
  ".lan",
  ".home.arpa",
  ".corp",
];

export function stripBrackets(host: string): string {
  return host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
}

export function isIpLiteral(host: string): boolean {
  return net.isIP(stripBrackets(host)) !== 0;
}

/**
 * Returns a human-readable reason when the hostname must not be monitored,
 * or null when it is acceptable (subject to DNS validation).
 */
export function isBlockedHostname(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/\.$/, "");
  if (host === "localhost" || BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) {
    return "Local and internal hostnames cannot be monitored.";
  }
  if (!host.includes(".")) {
    // Single-label names ("intranet", "db") only resolve on internal networks.
    return "Enter a fully qualified public domain name.";
  }
  return null;
}

/**
 * True only for globally routable unicast addresses. ipaddr.js classifies
 * loopback, private (RFC 1918), link-local (incl. 169.254.169.254 metadata),
 * CGNAT, multicast, reserved, unique-local IPv6, 6to4/Teredo and other special
 * ranges as something other than "unicast".
 */
export function isPublicIp(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  let parsed = ipaddr.parse(address);
  if (parsed.kind() === "ipv6") {
    const v6 = parsed as ipaddr.IPv6;
    if (v6.isIPv4MappedAddress()) parsed = v6.toIPv4Address();
    else {
      const embedded = nat64EmbeddedIpv4(v6);
      if (embedded) parsed = embedded;
    }
  }
  return parsed.range() === "unicast";
}

/**
 * Networks that use DNS64/NAT64 (common on mobile hotspots and IPv6-only ISPs)
 * answer IPv4-only sites with a synthetic address in the well-known prefix
 * 64:ff9b::/96 (RFC 6052), e.g. github.com -> 64:ff9b::14cf:4952. The real
 * destination is the IPv4 address in the last 32 bits, so we validate that
 * address instead. 64:ff9b::a9fe:a9fe (169.254.169.254) is still blocked.
 */
const NAT64_PREFIX = [0x00, 0x64, 0xff, 0x9b, 0, 0, 0, 0, 0, 0, 0, 0];

function nat64EmbeddedIpv4(v6: ipaddr.IPv6): ipaddr.IPv4 | null {
  const bytes = v6.toByteArray();
  if (!NAT64_PREFIX.every((b, i) => bytes[i] === b)) return null;
  return new ipaddr.IPv4(bytes.slice(12, 16));
}

function lookupAll(hostname: string): Promise<dns.LookupAddress[]> {
  return new Promise((resolve, reject) => {
    dns.lookup(hostname, { all: true, verbatim: true }, (err, addresses) => {
      if (err) reject(err);
      else resolve(addresses);
    });
  });
}

/**
 * Validates that a hostname resolves only to public addresses.
 * Used when a website is added; the worker re-validates on every connection.
 */
export async function assertPublicDestination(hostname: string): Promise<void> {
  const host = stripBrackets(hostname);
  if (net.isIP(host)) {
    if (!isPublicIp(host)) throw new BlockedDestinationError(`${host} is not a public address`);
    return;
  }
  const reason = isBlockedHostname(host);
  if (reason) throw new BlockedDestinationError(reason);

  const addresses = await lookupAll(host);
  if (addresses.length === 0) throw new BlockedDestinationError(`${host} did not resolve`);
  const bad = addresses.find((a) => !isPublicIp(a.address));
  if (bad) {
    throw new BlockedDestinationError(`${host} resolves to a non-public address`);
  }
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | dns.LookupAddress[],
  family?: number,
) => void;

/**
 * Drop-in replacement for dns.lookup used as the `lookup` option of
 * http.request / net.connect. Handles both `all: true` (used by Node's
 * happy-eyeballs autoSelectFamily) and single-address callers.
 */
export function safeLookup(
  hostname: string,
  options: dns.LookupOptions | number | undefined,
  callback: LookupCallback,
): void {
  const opts: dns.LookupOptions = typeof options === "number" ? { family: options } : (options ?? {});

  const reason = isBlockedHostname(hostname);
  if (reason) {
    callback(new BlockedDestinationError(reason), "", 0);
    return;
  }

  dns.lookup(hostname, { ...opts, all: true, verbatim: true }, (err, addresses) => {
    if (err) {
      callback(err, "", 0);
      return;
    }
    if (addresses.length === 0) {
      callback(Object.assign(new Error(`No addresses for ${hostname}`), { code: "ENOTFOUND" }), "", 0);
      return;
    }
    // Reject if ANY address is non-public, so an attacker cannot mix a public
    // and a private record and rely on address selection order.
    if (addresses.some((a) => !isPublicIp(a.address))) {
      callback(
        new BlockedDestinationError(`${hostname} resolves to a non-public address`),
        "",
        0,
      );
      return;
    }
    if (opts.all) callback(null, addresses);
    else callback(null, addresses[0].address, addresses[0].family);
  });
}
