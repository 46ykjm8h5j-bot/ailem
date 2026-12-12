import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { reverseGeocodeServer, searchAddressServer } from "@/features/location/geocoding.server";

const enabled = process.env["AILEM_GEOCODE_LIVE_TESTS"] === "1";
const stadiaKey = process.env["STADIA_MAPS_API_KEY"];

const marker = randomUUID();
const query = `Nizami Street, Baku ${marker}`;
const userId = `geocode-test-${marker}`;
const coordinateSeed = Number.parseInt(marker.replaceAll("-", "").slice(0, 8), 16);
const lat = -60 + (coordinateSeed % 120000000) / 1000000;
const lng = -160 + (coordinateSeed % 320000000) / 1000000;

describe.skipIf(!enabled)("live Stadia geocoding", () => {
  it("rejects calls without an authenticated user id", async () => {
    const result = await searchAddressServer("", query, stadiaKey ?? "");
    expect(result).toEqual({ ok: false, error: "forbidden" });
  });

  it("returns and caches a Stadia address search", async () => {
    if (!stadiaKey) throw new Error("STADIA_MAPS_API_KEY is required");
    const first = await searchAddressServer(userId, query, stadiaKey);
    expect(first.ok).toBe(true);
    const second = await searchAddressServer(userId, query, stadiaKey);
    expect(second).toEqual(first);
  });

  it("sends rounded coordinates to reverse geocoding", async () => {
    if (!stadiaKey) throw new Error("STADIA_MAPS_API_KEY is required");
    const result = await reverseGeocodeServer(userId, lat, lng, stadiaKey);
    expect(result.ok).toBe(true);
  });
});
