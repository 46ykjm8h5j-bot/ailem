import test from "node:test";
import assert from "node:assert/strict";
import {
  EMOJI_FALLBACK,
  STICKER_FOR,
  STICKER_SVG,
  stickerDataUri,
} from "../features/stickers/ailemStickers";
import {
  getMemberCornerStatusKey,
  getMemberIllustrationStatusKey,
  getMemberCornerEmoji,
  getMemberIllustrationEmoji,
  type MapMemberView,
} from "../features/location/mapHelpers";
import type { SavedPlaceRow } from "../integrations/firebase/types";

test("STICKER_FOR maps every key to valid STICKER_SVG", () => {
  const keys = Object.keys(STICKER_FOR);
  assert.ok(keys.length >= 25, `Expected >= 25 sticker keys, found ${keys.length}`);

  for (const key of keys) {
    const svgName = STICKER_FOR[key]!;
    assert.ok(
      svgName in STICKER_SVG,
      `Key ${key} points to ${svgName} which is missing in STICKER_SVG`,
    );
    const svg = STICKER_SVG[svgName]!;
    assert.ok(svg.startsWith("<svg"), `SVG for ${svgName} must start with <svg`);
    assert.ok(svg.endsWith("</svg>"), `SVG for ${svgName} must end with </svg>`);
  }
});

test("stickerDataUri returns data URI for known keys and null for unknown", () => {
  for (const key of Object.keys(STICKER_FOR)) {
    const uri = stickerDataUri(key);
    assert.ok(uri, `stickerDataUri must return string for ${key}`);
    assert.ok(
      uri.startsWith("data:image/svg+xml;utf8,"),
      `Expected data URI prefix for ${key}, got ${uri?.slice(0, 30)}`,
    );
  }

  // Raw SVG name also works
  assert.ok(stickerDataUri("heart")?.startsWith("data:image/svg+xml;utf8,"));

  // Unknown key returns null
  assert.equal(stickerDataUri("non_existent_key_xyz"), null);
});

test("EMOJI_FALLBACK covers all app ping and status keys", () => {
  for (const key of Object.keys(STICKER_FOR)) {
    assert.ok(key in EMOJI_FALLBACK, `Key ${key} should have an entry in EMOJI_FALLBACK`);
    assert.ok((EMOJI_FALLBACK[key]?.length ?? 0) > 0, `Emoji for ${key} must not be empty`);
  }
});

test("map status helpers produce correct status_* keys and emoji fallbacks", () => {
  const homePlace: SavedPlaceRow = {
    id: "p-home",
    family_id: "f1",
    name: "Home",
    kind: "home",
    center: [49.85, 40.37],
    radius_m: 150,
    created_at: "2026-01-01T00:00:00Z",
  };

  const schoolPlace: SavedPlaceRow = {
    ...homePlace,
    id: "p-school",
    name: "School",
    kind: "school",
  };

  const workPlace: SavedPlaceRow = {
    ...homePlace,
    id: "p-work",
    name: "Work",
    kind: "work",
  };

  const memberAtHome: MapMemberView = {
    id: "m-1",
    name: "Ali",
    role: "adult",
    status: "sharing",
    lat: 40.37,
    lng: 49.85,
    accuracy: 10,
    speedMps: 0,
    updatedAt: new Date().toISOString(),
  };

  // Live at home
  assert.equal(getMemberCornerStatusKey(memberAtHome, "live", homePlace), "status_home");
  assert.equal(getMemberCornerEmoji(memberAtHome, "live", homePlace), "🏠");
  assert.equal(getMemberIllustrationStatusKey(memberAtHome, "live", homePlace), "status_home");
  assert.equal(getMemberIllustrationEmoji(memberAtHome, "live", homePlace), "🏠");

  // Live at school
  assert.equal(getMemberCornerStatusKey(memberAtHome, "live", schoolPlace), "status_school");
  assert.equal(getMemberCornerEmoji(memberAtHome, "live", schoolPlace), "🏫");
  assert.equal(getMemberIllustrationStatusKey(memberAtHome, "live", schoolPlace), "status_school");

  // Live at work
  assert.equal(getMemberCornerStatusKey(memberAtHome, "live", workPlace), "status_work");
  assert.equal(getMemberCornerEmoji(memberAtHome, "live", workPlace), "💼");
  assert.equal(getMemberIllustrationStatusKey(memberAtHome, "live", workPlace), "status_work");

  // Moving fast (>= 5 m/s)
  const memberDriving: MapMemberView = { ...memberAtHome, speedMps: 12.0 };
  assert.equal(getMemberCornerStatusKey(memberDriving, "live", null), "status_moving_fast");
  assert.equal(getMemberIllustrationStatusKey(memberDriving, "live", null), "status_moving_fast");

  // Walking (1.5 m/s)
  const memberWalking: MapMemberView = { ...memberAtHome, speedMps: 1.8 };
  assert.equal(getMemberCornerStatusKey(memberWalking, "live", null), "status_walking");
  assert.equal(getMemberIllustrationStatusKey(memberWalking, "live", null), "status_walking");

  // Stale
  assert.equal(getMemberCornerStatusKey(memberAtHome, "stale", homePlace), null);
  assert.equal(getMemberIllustrationStatusKey(memberAtHome, "stale", homePlace), "status_stale");
  assert.equal(getMemberIllustrationEmoji(memberAtHome, "stale", homePlace), "😴");

  // Paused / Off
  assert.equal(getMemberIllustrationStatusKey(memberAtHome, "paused", homePlace), null);
  assert.equal(getMemberIllustrationStatusKey(memberAtHome, "off", homePlace), null);
});
