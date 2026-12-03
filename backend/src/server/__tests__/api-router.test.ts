import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type http from "node:http";
import { createApiServer } from "@/api/server";

let server: http.Server;
let baseUrl: string;

beforeAll(async () => {
  server = createApiServer();
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address();
  if (!addr || typeof addr === "string") throw new Error("Unexpected server address");
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
});

describe("Backend HTTP API router", () => {
  it("handles CORS preflight OPTIONS requests", async () => {
    const res = await fetch(`${baseUrl}/api/websites`, { method: "OPTIONS" });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-methods")).toContain("POST");
  });

  it("returns 404 JSON for unknown routes", async () => {
    const res = await fetch(`${baseUrl}/api/does-not-exist`);
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("NOT_FOUND");
  });

  it("rejects invalid UUIDs before querying the database", async () => {
    const res = await fetch(`${baseUrl}/api/websites/not-a-uuid`);
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("INVALID_ID");
  });

  it("rejects malformed JSON bodies cleanly", async () => {
    const res = await fetch(`${baseUrl}/api/websites`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad json",
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe("INVALID_JSON");
  });

  it("rejects SSRF loopback URLs with 400 INVALID_URL", async () => {
    const res = await fetch(`${baseUrl}/api/websites`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: "http://127.0.0.1:8080/admin" }),
    });
    expect(res.status).toBe(400);
    const body = (await res.json()) as { error: { code: string; fields?: Record<string, string> } };
    expect(body.error.code).toBe("INVALID_URL");
    expect(body.error.fields?.url).toBeTruthy();
  });

  it("protects /api/cron/run with CRON_SECRET", async () => {
    const prev = process.env.CRON_SECRET;
    try {
      delete process.env.CRON_SECRET;
      const unconfigured = await fetch(`${baseUrl}/api/cron/run`, { method: "POST" });
      expect(unconfigured.status).toBe(503);

      process.env.CRON_SECRET = "test-cron-secret";
      const missingAuth = await fetch(`${baseUrl}/api/cron/run`, { method: "POST" });
      expect(missingAuth.status).toBe(401);

      const wrongAuth = await fetch(`${baseUrl}/api/cron/run`, {
        method: "POST",
        headers: { authorization: "Bearer wrong-secret" },
      });
      expect(wrongAuth.status).toBe(401);
    } finally {
      if (prev === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = prev;
    }
  });
});

