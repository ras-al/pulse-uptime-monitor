import { describe, expect, it } from "vitest";
import {
  buildObservedFacts,
  computeInputHash,
  sanitizeUntrustedText,
  type ExplanationContext,
} from "@/server/ai/facts";
import { buildRuleBasedExplanation } from "@/server/ai/rules";
import type { Website } from "@/lib/types";

function makeWebsite(overrides: Partial<Website> = {}): Website {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Example",
    url: "https://example.com/",
    isActive: true,
    currentStatus: "UP",
    lastCheckedAt: "2026-12-03T00:00:00.000Z",
    lastResponseTimeMs: 180,
    lastStatusCode: 200,
    lastErrorCode: null,
    lastErrorMessage: null,
    createdAt: "2026-12-01T00:00:00.000Z",
    ...overrides,
  };
}

function makeCtx(overrides: Partial<ExplanationContext> = {}): ExplanationContext {
  return {
    website: makeWebsite(),
    incident: null,
    recentChecks: [],
    lastSuccessfulCheck: null,
    slowThresholdMs: 2000,
    ...overrides,
  };
}

describe("Rule-based explanation fallback & observed facts", () => {
  it("sanitizes control characters and truncates untrusted error text", () => {
    expect(sanitizeUntrustedText("line1\n\tline2\u0007")).toBe("line1 line2");
    expect(sanitizeUntrustedText("x".repeat(400), 50)?.length).toBe(50);
  });

  it("explains slow responses with measured latency", () => {
    const ctx = makeCtx({
      website: makeWebsite({
        currentStatus: "SLOW",
        lastResponseTimeMs: 3800,
        lastStatusCode: 200,
      }),
    });
    const explanation = buildRuleBasedExplanation(ctx);
    expect(explanation.summary).toContain("3.80 seconds");
    expect(explanation.recommendedActions.length).toBeGreaterThan(0);
  });

  it("explains TLS errors, DNS failures, timeouts, and HTTP 4xx/5xx", () => {
    const cases = [
      { errorCode: "TLS_ERROR" as const, statusCode: null, match: /HTTPS|certificate/i },
      { errorCode: "DNS_FAILURE" as const, statusCode: null, match: /DNS|domain/i },
      { errorCode: "CONNECTION_TIMEOUT" as const, statusCode: null, match: /TCP connection|timeout/i },
      { errorCode: "CONNECTION_REFUSED" as const, statusCode: null, match: /refused/i },
      { errorCode: "HTTP_ERROR" as const, statusCode: 404, match: /HTTP 404/i },
      { errorCode: "HTTP_ERROR" as const, statusCode: 502, match: /HTTP 502/i },
    ];

    for (const c of cases) {
      const ctx = makeCtx({
        website: makeWebsite({
          currentStatus: "DOWN",
          lastStatusCode: c.statusCode,
          lastResponseTimeMs: null,
          lastErrorCode: c.errorCode,
          lastErrorMessage: "Simulated failure",
        }),
      });
      const res = buildRuleBasedExplanation(ctx);
      expect(res.summary).toMatch(c.match);
      expect(res.evidence.length).toBeGreaterThan(0);
      expect(res.recommendedActions.length).toBeGreaterThan(0);
    }
  });

  it("builds deterministic observed facts and stable input hashes", () => {
    const ctx = makeCtx({
      website: makeWebsite({
        currentStatus: "DOWN",
        lastErrorCode: "TLS_ERROR",
        lastErrorMessage: "TLS certificate has expired",
        lastResponseTimeMs: null,
        lastStatusCode: null,
      }),
    });
    const facts = buildObservedFacts(ctx);
    expect(facts.some((f) => f.includes("https://example.com/"))).toBe(true);
    expect(facts.some((f) => f.includes("TLS_ERROR"))).toBe(true);

    const h1 = computeInputHash(ctx);
    const h2 = computeInputHash(ctx);
    expect(h1).toBe(h2);
  });

  it("says 'SSL certificate expired' in plain words for an expired certificate", () => {
    const ctx = makeCtx({
      website: makeWebsite({
        currentStatus: "DOWN",
        lastStatusCode: null,
        lastResponseTimeMs: null,
        lastErrorCode: "TLS_ERROR",
        lastErrorMessage: "TLS certificate has expired (CERT_HAS_EXPIRED): certificate has expired",
      }),
    });
    const res = buildRuleBasedExplanation(ctx);
    expect(res.summary).toMatch(/^SSL certificate expired/);
    expect(res.likelyCause).toMatch(/expiry date/);
  });
});
