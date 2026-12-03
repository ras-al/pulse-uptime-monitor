import { describe, expect, it } from "vitest";
import { defaultNameFromHostname, parseMonitorUrl } from "@/server/monitoring/url";
import { isBlockedHostname, isPublicIp } from "@/server/monitoring/ssrf";

describe("URL parsing & normalization", () => {
  it("adds https:// when no scheme is provided", () => {
    const res = parseMonitorUrl("example.com/health/");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.url).toBe("https://example.com/health/");
      expect(res.normalized).toBe("https://example.com/health");
      expect(res.hostname).toBe("example.com");
    }
  });

  it("normalizes uppercase hosts, fragments, and trailing slashes", () => {
    const res = parseMonitorUrl("HTTPS://API.Example.COM:443/v1/#section");
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.normalized).toBe("https://api.example.com/v1");
    }
  });

  it("rejects non-HTTP protocols and embedded credentials", () => {
    expect(parseMonitorUrl("ftp://example.com").ok).toBe(false);
    expect(parseMonitorUrl("javascript:alert(1)").ok).toBe(false);
    expect(parseMonitorUrl("https://user:pass@example.com").ok).toBe(false);
  });

  it("rejects localhost, internal domains, and private IP literals", () => {
    expect(parseMonitorUrl("http://localhost:3000").ok).toBe(false);
    expect(parseMonitorUrl("http://127.0.0.1:8080").ok).toBe(false);
    expect(parseMonitorUrl("http://10.0.0.5").ok).toBe(false);
    expect(parseMonitorUrl("http://192.168.1.1").ok).toBe(false);
    expect(parseMonitorUrl("http://169.254.169.254/latest/meta-data/").ok).toBe(false);
    expect(parseMonitorUrl("http://[::1]/").ok).toBe(false);
    expect(parseMonitorUrl("http://metadata.google.internal").ok).toBe(false);
    expect(parseMonitorUrl("http://database").ok).toBe(false);
  });

  it("generates clean default names from hostnames", () => {
    expect(defaultNameFromHostname("www.example.co.uk")).toBe("example.co.uk");
    expect(defaultNameFromHostname("status.acme.dev")).toBe("status.acme.dev");
  });
});

describe("SSRF IP & hostname checks", () => {
  it("allows globally routable public IPs and rejects internal ranges", () => {
    expect(isPublicIp("93.184.216.34")).toBe(true);
    expect(isPublicIp("2606:2800:220:1:248:1893:25c8:1946")).toBe(true);

    expect(isPublicIp("127.0.0.1")).toBe(false);
    expect(isPublicIp("10.1.2.3")).toBe(false);
    expect(isPublicIp("172.16.0.1")).toBe(false);
    expect(isPublicIp("192.168.0.1")).toBe(false);
    expect(isPublicIp("169.254.169.254")).toBe(false);
    expect(isPublicIp("100.64.0.1")).toBe(false);
    expect(isPublicIp("::1")).toBe(false);
    expect(isPublicIp("fc00::1")).toBe(false);
    expect(isPublicIp("::ffff:127.0.0.1")).toBe(false);
  });

  it("blocks internal suffixes and single-label hostnames", () => {
    expect(isBlockedHostname("localhost")).not.toBeNull();
    expect(isBlockedHostname("service.internal")).not.toBeNull();
    expect(isBlockedHostname("printer.local")).not.toBeNull();
    expect(isBlockedHostname("redis")).not.toBeNull();
    expect(isBlockedHostname("example.com")).toBeNull();
  });
});

describe("NAT64 / DNS64 addresses", () => {
  it("allows 64:ff9b::/96 when the embedded IPv4 address is public", () => {
    // github.com as synthesized by a DNS64 resolver
    expect(isPublicIp("64:ff9b::14cf:4952")).toBe(true);
  });

  it("blocks 64:ff9b::/96 when the embedded IPv4 address is private or metadata", () => {
    expect(isPublicIp("64:ff9b::a9fe:a9fe")).toBe(false); // 169.254.169.254
    expect(isPublicIp("64:ff9b::7f00:1")).toBe(false); // 127.0.0.1
    expect(isPublicIp("64:ff9b::a00:5")).toBe(false); // 10.0.0.5
  });

  it("keeps blocking the local-use NAT64 prefix 64:ff9b:1::/48", () => {
    expect(isPublicIp("64:ff9b:1::14cf:4952")).toBe(false);
  });
});
