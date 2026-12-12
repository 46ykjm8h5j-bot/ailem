import { describe, it, expect } from "vitest";
import {
  distanceM,
  freshness,
  isApproximate,
  tripStarts,
  tripStops,
  tripStats,
  type Fix,
} from "@/features/location/geo";

const min = 60_000;
const at = (lat: number, lng: number, t: number, accuracy = 10): Fix => ({
  lat,
  lng,
  accuracy,
  at: t,
});

describe("location rules", () => {
  it("distance: one degree of latitude is about 111.2 km", () =>
    expect(distanceM(0, 0, 1, 0)).toBeCloseTo(111195, -2));
  it("distance: same point is zero", () => expect(distanceM(40.4, 49.8, 40.4, 49.8)).toBe(0));
  it("under 2 minutes is live", () => expect(freshness(0, 2 * min - 1)).toBe("live"));
  it("2 to 10 minutes is stale", () => {
    expect(freshness(0, 2 * min)).toBe("stale");
    expect(freshness(0, 10 * min)).toBe("stale");
  });
  it("over 10 minutes is old", () => expect(freshness(0, 10 * min + 1)).toBe("old"));
  it("accuracy over 200 m is approximate", () => {
    expect(isApproximate(201)).toBe(true);
    expect(isApproximate(200)).toBe(false);
  });
  it("trip starts after >200 m in 5 minutes at >=1.5 m/s", () =>
    expect(tripStarts([at(40, 49, 0), at(40.003, 49, 2 * min)], 2 * min)).toBe(true)); // ~333 m / 120 s
  it("slow movement does not start a trip", () =>
    expect(tripStarts([at(40, 49, 0), at(40.0025, 49, 4.9 * min)], 4.9 * min)).toBe(false)); // ~278 m / 294 s < 1.5
  it("poor-accuracy fixes cannot start a trip", () =>
    expect(tripStarts([at(40, 49, 0, 500), at(40.01, 49, min, 500)], min)).toBe(false));
  it("stationary under 30 m for 5 minutes ends a trip", () =>
    expect(
      tripStops([at(40, 49, 0), at(40.0001, 49, 3 * min), at(40.0001, 49, 6 * min)], 6 * min),
    ).toBe(true));
  it("movement in the last 5 minutes keeps the trip going", () =>
    expect(tripStops([at(40, 49, 0), at(40.001, 49, 6 * min)], 6 * min)).toBe(false));
  it("stats: distance, duration, average and max speed", () => {
    const s = tripStats([at(40, 49, 0), at(40.001, 49, 30_000), at(40.002, 49, 60_000)]);
    expect(s.distance).toBeCloseTo(222.4, 0);
    expect(s.duration).toBe(60);
    expect(s.avgSpeed).toBeCloseTo(3.71, 1);
    expect(s.maxSpeed).toBeCloseTo(3.71, 1);
  });
  it("stats: gaps are marked and not counted as straight-line distance", () => {
    const s = tripStats([at(40, 49, 0), at(40.01, 49, 10 * min)]);
    expect(s.distance).toBe(0);
    expect(s.segments[0]?.gap).toBe(true);
  });
  it("stats: impossible jumps are ignored", () =>
    expect(tripStats([at(40, 49, 0), at(41, 49, 30_000)]).distance).toBe(0));
});
