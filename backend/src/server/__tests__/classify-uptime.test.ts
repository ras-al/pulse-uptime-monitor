import { describe, expect, it } from "vitest";
import { classifyStatus, planTransition } from "@/server/monitoring/classify";
import { buildUptime } from "@/server/db/repositories/websites";

describe("Status classification", () => {
  it("classifies 200-399 below slow threshold as UP", () => {
    expect(
      classifyStatus({ statusCode: 200, responseTimeMs: 320, errorCode: null }, 2000),
    ).toBe("UP");
    expect(
      classifyStatus({ statusCode: 304, responseTimeMs: 1999, errorCode: null }, 2000),
    ).toBe("UP");
  });

  it("classifies 200-399 at or above slow threshold as SLOW", () => {
    expect(
      classifyStatus({ statusCode: 200, responseTimeMs: 2000, errorCode: null }, 2000),
    ).toBe("SLOW");
    expect(
      classifyStatus({ statusCode: 204, responseTimeMs: 3800, errorCode: null }, 2000),
    ).toBe("SLOW");
  });

  it("classifies 4xx/5xx and network failures as DOWN", () => {
    expect(
      classifyStatus({ statusCode: 404, responseTimeMs: 120, errorCode: "HTTP_ERROR" }, 2000),
    ).toBe("DOWN");
    expect(
      classifyStatus({ statusCode: 503, responseTimeMs: 400, errorCode: "HTTP_ERROR" }, 2000),
    ).toBe("DOWN");
    expect(
      classifyStatus({ statusCode: null, responseTimeMs: null, errorCode: "TIMEOUT" }, 2000),
    ).toBe("DOWN");
  });
});

describe("Incident transition planning", () => {
  it("opens an incident on transition to DOWN without creating duplicates", () => {
    expect(planTransition("UP", false, "DOWN")).toEqual({
      openIncident: true,
      updateOpenIncident: false,
      resolveIncident: false,
      events: ["WENT_DOWN"],
    });

    expect(planTransition("DOWN", true, "DOWN")).toEqual({
      openIncident: false,
      updateOpenIncident: true,
      resolveIncident: false,
      events: [],
    });
  });

  it("resolves an open incident on recovery to UP or SLOW", () => {
    expect(planTransition("DOWN", true, "UP")).toEqual({
      openIncident: false,
      updateOpenIncident: false,
      resolveIncident: true,
      events: ["RECOVERED"],
    });

    expect(planTransition("DOWN", true, "SLOW")).toEqual({
      openIncident: false,
      updateOpenIncident: false,
      resolveIncident: true,
      events: ["RECOVERED"],
    });
  });

  it("emits BECAME_SLOW only on initial transition into SLOW", () => {
    expect(planTransition("UP", false, "SLOW")).toEqual({
      openIncident: false,
      updateOpenIncident: false,
      resolveIncident: false,
      events: ["BECAME_SLOW"],
    });

    expect(planTransition("SLOW", false, "SLOW")).toEqual({
      openIncident: false,
      updateOpenIncident: false,
      resolveIncident: false,
      events: [],
    });
  });
});

describe("Uptime calculation", () => {
  it("returns null for zero completed checks and excludes DOWN from successful checks", () => {
    expect(buildUptime("24h", 0, 0).uptimePercent).toBeNull();
    expect(buildUptime("24h", 10, 9).uptimePercent).toBe(90);
    expect(buildUptime("7d", 3, 2).uptimePercent).toBe(66.67);
  });
});

