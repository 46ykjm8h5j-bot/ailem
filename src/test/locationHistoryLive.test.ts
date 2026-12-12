import { describe, expect, it } from "vitest";
import type { HistoryResult, TripSummary } from "@/features/location/history";

describe("trip history contract", () => {
  it("represents failed reads without leaking internal fields", () => {
    const failed: HistoryResult = { ok: false };
    expect(failed).toEqual({ ok: false });
  });

  it("supports active and completed trip summaries", () => {
    const trip: TripSummary = {
      id: "trip-1",
      status: "completed",
      startedAt: "2026-01-01T10:00:00Z",
      endedAt: "2026-01-01T10:10:00Z",
      startPlace: null,
      endPlace: null,
      startLat: 40.4,
      startLng: 49.8,
      endLat: 40.41,
      endLng: 49.81,
      distance: 1234,
      duration: 600,
      averageSpeed: 2.05,
      maxSpeed: 5,
      reason: "stopped",
    };
    const ok: HistoryResult = {
      ok: true,
      trips: [trip],
      more: false,
      week: { count: 1, distance: 1234, duration: 600, partial: false },
    };
    expect(ok.ok && ok.trips[0]?.status).toBe("completed");
  });
});
