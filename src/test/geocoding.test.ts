import { describe, expect, it } from "vitest";
import {
  geocodeSearchSchema,
  normalizeGeocodeQuery,
  parseProviderPlaces,
  reverseGeocodeSchema,
  roundGeocodeCoordinate,
} from "@/features/location/geocoding";

describe("geocoding validation and privacy", () => {
  it("accepts a trimmed address from two to 200 characters", () => {
    expect(geocodeSearchSchema.safeParse({ query: "  Nizami Street  " })).toMatchObject({
      success: true,
      data: { query: "Nizami Street" },
    });
    expect(geocodeSearchSchema.safeParse({ query: "x" }).success).toBe(false);
    expect(geocodeSearchSchema.safeParse({ query: "x".repeat(201) }).success).toBe(false);
  });

  it("normalizes repeated whitespace and compatibility characters for the cache key", () => {
    expect(normalizeGeocodeQuery("  Nizami\u00a0\u00a0Street  ")).toBe("Nizami Street");
  });

  it("rejects missing, non-finite and out-of-range coordinates", () => {
    expect(reverseGeocodeSchema.safeParse({ lat: 40.4093, lng: 49.8671 }).success).toBe(true);
    for (const input of [
      { lat: 91, lng: 0 },
      { lat: 0, lng: -181 },
      { lat: Number.NaN, lng: 0 },
      { lat: 40 },
    ]) {
      expect(reverseGeocodeSchema.safeParse(input).success).toBe(false);
    }
  });

  it("rounds coordinates sent for reverse lookup to three decimal places", () => {
    expect(roundGeocodeCoordinate(40.409264)).toBe(40.409);
    expect(roundGeocodeCoordinate(49.867092)).toBe(49.867);
    expect(roundGeocodeCoordinate(-0.00001)).toBe(0);
  });

  it("returns only place fields and discards unrelated provider data", () => {
    const results = parseProviderPlaces({
      features: [
        {
          geometry: { type: "Point", coordinates: [49.8671, 40.4093] },
          properties: {
            gid: "openstreetmap:venue:example",
            name: "Old City",
            label: "Old City, Baku",
            privateProviderField: "discard",
          },
        },
      ],
    });
    expect(results).toEqual([
      {
        id: "openstreetmap:venue:example",
        name: "Old City",
        label: "Old City, Baku",
        lat: 40.4093,
        lng: 49.8671,
      },
    ]);
    expect(results?.[0]).not.toHaveProperty("privateProviderField");
  });

  it("skips malformed features but retains valid places", () => {
    const results = parseProviderPlaces({
      features: [
        { geometry: { coordinates: [500, 40] }, properties: { label: "Invalid" } },
        { geometry: { coordinates: [49.8, 40.4] }, properties: { label: "Baku, Azerbaijan" } },
      ],
    });
    expect(results).toHaveLength(1);
    expect(results?.[0]?.label).toBe("Baku, Azerbaijan");
  });

  it("rejects a malformed provider envelope and limits results", () => {
    expect(parseProviderPlaces({ unexpected: true })).toBeNull();
    const features = Array.from({ length: 10 }, (_, index) => ({
      geometry: { coordinates: [49 + index / 1000, 40] },
      properties: { label: `Place ${index}` },
    }));
    expect(parseProviderPlaces({ features }, 8)).toHaveLength(8);
  });
});
