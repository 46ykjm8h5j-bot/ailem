import test from "node:test";
import assert from "node:assert/strict";
import { STALE_MS, OLD_MS } from "../features/location/geo";
import {
  buildDirectionsUrl,
  buildTodayTrailGeoJson,
  clusterMembers,
  computeBearingDeg,
  computeClientHeading,
  filterMembersByQuery,
  formatMemberStatusLine,
  getMemberCornerEmoji,
  getMemberIllustrationEmoji,
  recordMemberFix,
  reverseGeocodeCacheKey,
  sortMembersLiveFirst,
  type FixSample,
  type MapMemberView,
} from "../features/location/mapHelpers";
import {
  isSeasonalPresetActive,
  orderQuickPingPresets,
  PING_PRESETS,
} from "../features/location/pings";
import type { SavedPlaceRow } from "../integrations/firebase/types";
import { en, type Dict } from "../i18n/en";

const tEn = (k: keyof Dict) => en[k];
const NOW = Date.parse("2026-12-12T14:30:00Z");

const HOME: SavedPlaceRow = {
  id: "p-home",
  family_id: "f-1",
  created_by: "u-1",
  name: "Home",
  kind: "home",
  lat: 40.3777,
  lng: 49.8516,
  radius_m: 180,
  address_text: "Nizami St 42",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
};

test("computeBearingDeg calculates cardinal directions accurately", () => {
  const north = computeBearingDeg(40.37, 49.85, 40.38, 49.85);
  const east = computeBearingDeg(40.37, 49.85, 40.37, 49.86);
  const south = computeBearingDeg(40.38, 49.85, 40.37, 49.85);
  assert.ok(north < 2 || north > 358, `expected ~0, got ${north}`);
  assert.ok(Math.abs(east - 90) < 2, `expected ~90, got ${east}`);
  assert.ok(Math.abs(south - 180) < 2, `expected ~180, got ${south}`);
});

test("computeClientHeading requires >= 20m separation and live timestamp", () => {
  let fixes: FixSample[] = [];
  fixes = recordMemberFix(fixes, { lat: 40.3777, lng: 49.8516, at: NOW - 25_000 });
  // Too close (~6m north)
  fixes = recordMemberFix(fixes, { lat: 40.37775, lng: 49.8516, at: NOW - 10_000 });
  assert.equal(computeClientHeading(fixes, NOW), null);

  // Move >= 20m north (~111m)
  fixes = recordMemberFix(fixes, { lat: 40.3787, lng: 49.8516, at: NOW - 5_000 });
  const heading = computeClientHeading(fixes, NOW);
  assert.ok(heading !== null && (heading < 5 || heading > 355));

  // Becomes null once latest fix passes STALE_MS
  assert.equal(computeClientHeading(fixes, NOW + STALE_MS + 1000), null);

  // Becomes null if earlier fix is too old (> OLD_MS)
  const wideGapFixes: FixSample[] = [
    { lat: 40.37, lng: 49.85, at: NOW - OLD_MS - 30_000 },
    { lat: 40.38, lng: 49.85, at: NOW - 5_000 },
  ];
  assert.equal(computeClientHeading(wideGapFixes, NOW), null);
});

test("formatMemberStatusLine enforces honesty for live, moving, stale, paused, off", () => {
  const liveAtHome: MapMemberView = {
    id: "m-1",
    name: "Leyla",
    role: "adult",
    status: "sharing",
    lat: HOME.lat,
    lng: HOME.lng,
    accuracy: 12,
    updatedAt: new Date(NOW - 30_000).toISOString(),
    hereSince: new Date(NOW - 60 * 60_000).toISOString(),
  };
  const lineHome = formatMemberStatusLine(liveAtHome, HOME, NOW, "en", tEn);
  assert.ok(lineHome.includes("Home"));

  const moving: MapMemberView = {
    ...liveAtHome,
    lat: 40.4,
    lng: 49.9,
    speedMps: 6.0,
  };
  const lineMoving = formatMemberStatusLine(moving, null, NOW, "en", tEn);
  assert.ok(lineMoving.includes("Moving"));
  assert.ok(lineMoving.includes("approximate"));

  const stale: MapMemberView = {
    ...liveAtHome,
    updatedAt: new Date(NOW - 15 * 60_000).toISOString(),
  };
  assert.equal(formatMemberStatusLine(stale, HOME, NOW, "en", tEn), "Updated 15 min ago");

  const paused: MapMemberView = { ...liveAtHome, status: "paused" };
  assert.equal(formatMemberStatusLine(paused, HOME, NOW, "en", tEn), "Paused");

  assert.equal(getMemberCornerEmoji(liveAtHome, "live", HOME), "🏠");
  assert.equal(getMemberCornerEmoji(stale, "stale", HOME), null);
  assert.equal(getMemberIllustrationEmoji(paused, "paused", HOME), null);
  assert.equal(getMemberIllustrationEmoji(stale, "stale", HOME), "😴");
});

test("buildTodayTrailGeoJson omits non-today trips and keeps separate segments as gaps", () => {
  const fc = buildTodayTrailGeoJson(
    [
      {
        id: "t-old",
        status: "completed",
        startedAt: "2026-12-10T08:00:00Z",
        endedAt: "2026-12-10T08:20:00Z",
        startPlace: null,
        endPlace: null,
        startLat: 40.37,
        startLng: 49.85,
        endLat: 40.38,
        endLng: 49.86,
        distance: 1200,
        duration: 1200,
        averageSpeed: 1,
        maxSpeed: 2,
        reason: "stopped",
      },
      {
        id: "t-today-1",
        status: "completed",
        startedAt: "2026-12-12T08:00:00Z",
        endedAt: "2026-12-12T08:20:00Z",
        startPlace: "Home",
        endPlace: "School",
        startLat: 40.3777,
        startLng: 49.8516,
        endLat: 40.3915,
        endLng: 49.8692,
        distance: 2100,
        duration: 1200,
        averageSpeed: 1.7,
        maxSpeed: 5,
        reason: "stopped",
      },
      {
        id: "t-today-2",
        status: "active",
        startedAt: "2026-12-12T13:00:00Z",
        endedAt: null,
        startPlace: "School",
        endPlace: null,
        startLat: 40.3915,
        startLng: 49.8692,
        endLat: null,
        endLng: null,
        distance: 900,
        duration: null,
        averageSpeed: null,
        maxSpeed: 3,
        reason: null,
      },
    ],
    NOW,
    [49.875, 40.4],
  );
  assert.equal(fc.features.length, 1);
  assert.equal(fc.features[0]?.geometry.type, "MultiLineString");
  assert.equal(fc.features[0]?.geometry.coordinates.length, 2);
});

test("sortMembersLiveFirst, filterMembersByQuery, cache keys, and Directions URL", () => {
  const members: MapMemberView[] = [
    {
      id: "m-off",
      name: "Off Member",
      role: "adult",
      status: "not_shared",
      lat: null,
      lng: null,
      accuracy: null,
      updatedAt: null,
    },
    {
      id: "m-stale",
      name: "Rashad",
      role: "adult",
      status: "sharing",
      lat: HOME.lat,
      lng: HOME.lng,
      accuracy: 20,
      updatedAt: new Date(NOW - 20 * 60_000).toISOString(),
    },
    {
      id: "m-live",
      name: "Leyla",
      role: "owner",
      status: "sharing",
      lat: HOME.lat,
      lng: HOME.lng,
      accuracy: 10,
      updatedAt: new Date(NOW - 10_000).toISOString(),
    },
  ];
  const sorted = sortMembersLiveFirst(members, NOW);
  assert.deepEqual(
    sorted.map((m) => m.id),
    ["m-live", "m-stale", "m-off"],
  );
  // Stale member shouldn't match containing place name as "live at Home"
  assert.deepEqual(
    filterMembersByQuery(members, [HOME], "Home", NOW).map((m) => m.id),
    ["m-live"],
  );
  assert.equal(
    reverseGeocodeCacheKey(40.37771, 49.85164, "2026-12-12T14:29:00Z"),
    "40.3777,49.8516,2026-12-12T14:29:00Z",
  );
  assert.equal(
    buildDirectionsUrl(40.37, 49.85),
    "https://www.google.com/maps/search/?api=1&query=40.37,49.85",
  );
});

test("orderQuickPingPresets context sorting and seasonal date rules", () => {
  const dec = new Date("2026-12-12T12:00:00Z");
  const jul = new Date("2026-07-12T12:00:00Z");
  const novruzDay = new Date("2026-03-15T12:00:00Z");
  const apr = new Date("2026-04-10T12:00:00Z");

  assert.equal(isSeasonalPresetActive("snowball", dec), true);
  assert.equal(isSeasonalPresetActive("snowball", jul), false);
  assert.equal(isSeasonalPresetActive("novruz", novruzDay), true);
  assert.equal(isSeasonalPresetActive("novruz", apr), false);

  const fastOrder = orderQuickPingPresets(PING_PRESETS, { movingFast: true }, dec);
  assert.equal(fastOrder[0]?.type, "slow_down");

  const staleOrder = orderQuickPingPresets(PING_PRESETS, { staleOrOld: true }, jul);
  assert.equal(staleOrder[0]?.type, "are_you_ok");
  assert.equal(
    staleOrder.some((p) => p.type === "snowball"),
    false,
  );

  const arrivedOrder = orderQuickPingPresets(PING_PRESETS, { justArrived: true }, dec);
  assert.equal(arrivedOrder[0]?.type, "arrived_safely");
});

test("clusterMembers performs smoothly for 12-member families", () => {
  const twelve: MapMemberView[] = Array.from({ length: 12 }, (_, idx) => ({
    id: `m-${idx}`,
    name: `Member ${idx}`,
    role: idx === 0 ? "owner" : idx < 4 ? "adult" : "child",
    status: "sharing",
    lat: 40.37 + (idx % 4) * 0.015,
    lng: 49.84 + Math.floor(idx / 4) * 0.015,
    accuracy: 15,
    updatedAt: new Date(NOW - 30_000).toISOString(),
  }));
  const t0 = performance.now();
  const clusters = clusterMembers(twelve, 13);
  const elapsedMs = performance.now() - t0;
  assert.ok(clusters.length >= 1 && clusters.length <= 12);
  assert.ok(elapsedMs < 50, `expected < 50ms, got ${elapsedMs}ms`);
});
