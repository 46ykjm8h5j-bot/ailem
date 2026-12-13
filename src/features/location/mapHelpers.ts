import type { SavedPlaceRow } from "@/integrations/firebase/types";
import type { Dict } from "@/i18n/en";
import { EMOJI_FALLBACK } from "@/features/stickers/ailemStickers";
import { distanceM, OLD_MS, STALE_MS } from "./geo";
import type { TripSummary } from "./history";
import type { MapMember } from "./location.functions";

export type MapLayerStyle = "light" | "satellite";

export const STADIA_STYLES = {
  light: "https://tiles.stadiamaps.com/styles/alidade_smooth.json",
  dark: "https://tiles.stadiamaps.com/styles/alidade_smooth_dark.json",
  satellite: "https://tiles.stadiamaps.com/styles/alidade_satellite.json",
} as const;

export function resolveStadiaStyleUrl(layer: MapLayerStyle, isDark: boolean): string {
  if (layer === "satellite") return STADIA_STYLES.satellite;
  return isDark ? STADIA_STYLES.dark : STADIA_STYLES.light;
}

export const DAY_MS = 24 * 60 * 60 * 1000;
export const MOVING_SPEED_MPS = 1.5;
export const HEADING_MIN_DISTANCE_M = 20;

export type MemberVisualState = "live" | "stale" | "old" | "paused" | "off";

export type MemberPlaceEventSummary = {
  id: string;
  placeName: string;
  kind: "arrived" | "left";
  occurredAt: string;
};

export type MapMemberView = MapMember & {
  avatarUrl?: string | null;
  avatarKind?: "photo" | "sticker" | "initials";
  mapColorRing?: string | null;
  mapColorDiscBg?: string | null;
  mapColorText?: string | null;
  batteryLevel?: number | null;
  batteryCharging?: boolean;
  speedMps?: number | null;
  hereSince?: string | null;
  phone?: string | null;
  headingDeg?: number | null;
  placeEventsToday?: MemberPlaceEventSummary[];
  alertPrefsEnabled?: {
    placeAlertsEnabled: boolean;
    checkInsEnabled: boolean;
  } | null;
};

export type FixSample = {
  lat: number;
  lng: number;
  at: number;
};

export function memberVisualState(member: MapMember, serverNowMs: number): MemberVisualState {
  if (member.status === "paused") return "paused";
  if (
    member.status !== "sharing" ||
    member.lat === null ||
    member.lng === null ||
    !member.updatedAt
  ) {
    return "off";
  }
  const updatedMs = Date.parse(member.updatedAt);
  if (!Number.isFinite(updatedMs)) return "off";
  const age = Math.max(0, serverNowMs - updatedMs);
  if (age > DAY_MS) return "old";
  if (age > OLD_MS) return "stale";
  if (age >= STALE_MS) return "stale";
  return "live";
}

export function isMutedState(state: MemberVisualState): boolean {
  return state === "stale" || state === "old" || state === "paused" || state === "off";
}

export function isSustainedMoving(speedMps: number | null | undefined): boolean {
  return typeof speedMps === "number" && Number.isFinite(speedMps) && speedMps >= MOVING_SPEED_MPS;
}

export function computeBearingDeg(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
): number {
  const rad = Math.PI / 180;
  const lat1 = fromLat * rad;
  const lat2 = toLat * rad;
  const dLng = (toLng - fromLng) * rad;
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  const deg = (Math.atan2(y, x) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export function recordMemberFix(
  history: readonly FixSample[],
  next: FixSample,
  maxKeep = 8,
): FixSample[] {
  if (!Number.isFinite(next.lat) || !Number.isFinite(next.lng) || !Number.isFinite(next.at)) {
    return [...history];
  }
  const last = history[history.length - 1];
  if (last && next.at <= last.at && distanceM(last.lat, last.lng, next.lat, next.lng) < 1) {
    return [...history];
  }
  const merged = [...history, next];
  return merged.length > maxKeep ? merged.slice(merged.length - maxKeep) : merged;
}

/**
 * Computes movement bearing strictly from the last two accepted fixes that are >= 20 m apart
 * and still within the live freshness window (`STALE_MS`). Returns `null` if unavailable.
 */
export function computeClientHeading(
  fixes: readonly FixSample[],
  serverNowMs: number,
): number | null {
  if (fixes.length < 2) return null;
  const latest = fixes[fixes.length - 1];
  if (!latest) return null;
  if (Math.max(0, serverNowMs - latest.at) >= STALE_MS) return null;

  for (let i = fixes.length - 2; i >= 0; i--) {
    const earlier = fixes[i];
    if (!earlier) continue;
    if (latest.at - earlier.at > OLD_MS) break;
    const dist = distanceM(earlier.lat, earlier.lng, latest.lat, latest.lng);
    if (dist >= HEADING_MIN_DISTANCE_M) {
      return computeBearingDeg(earlier.lat, earlier.lng, latest.lat, latest.lng);
    }
  }
  return null;
}

export function formatShortTime(iso: string, lang: string): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return "";
  return new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit" }).format(
    new Date(parsed),
  );
}

export function formatFreshnessLabel(
  member: MapMember,
  serverNowMs: number,
  t: (k: keyof Dict) => string,
): string {
  const state = memberVisualState(member, serverNowMs);
  if (state === "paused") return t("loc.status.paused");
  if (state === "off" || !member.updatedAt) return t("loc.status.off");
  const updatedMs = Date.parse(member.updatedAt);
  if (!Number.isFinite(updatedMs)) return t("loc.status.off");
  const ageMs = Math.max(0, serverNowMs - updatedMs);

  if (ageMs > DAY_MS) {
    const days = Math.max(1, Math.floor(ageMs / DAY_MS));
    return t("loc.lastSeenDaysAgo").replace("{n}", String(days));
  }
  if (ageMs >= 60 * 60 * 1000) {
    const hours = Math.max(1, Math.floor(ageMs / (60 * 60 * 1000)));
    return t("loc.updatedHoursAgo").replace("{n}", String(hours));
  }
  const mins = Math.floor(ageMs / 60000);
  if (mins < 1) return t("loc.justNow");
  return t("loc.updatedMinAgo").replace("{n}", String(mins));
}

export function formatMemberStatusLine(
  member: MapMemberView,
  containingPlace: SavedPlaceRow | null,
  serverNowMs: number,
  lang: string,
  t: (k: keyof Dict) => string,
): string {
  const state = memberVisualState(member, serverNowMs);
  if (state === "paused") return t("loc.status.paused");
  if (state === "off") return t("loc.status.off");
  if (state === "stale" || state === "old") {
    return formatFreshnessLabel(member, serverNowMs, t);
  }
  if (isSustainedMoving(member.speedMps)) {
    return `${t("loc.moving")}, ${formatApproxSpeed(member.speedMps!, lang, t)}`;
  }
  if (containingPlace && member.hereSince) {
    const time = formatShortTime(member.hereSince, lang);
    if (time) {
      return t("loc.atPlaceSince").replace("{place}", containingPlace.name).replace("{time}", time);
    }
  }
  if (containingPlace) {
    return t("loc.atPlaceNow").replace("{place}", containingPlace.name);
  }
  if (member.hereSince) {
    const time = formatShortTime(member.hereSince, lang);
    if (time) {
      return t("loc.hereSince").replace("{time}", time);
    }
  }
  return formatFreshnessLabel(member, serverNowMs, t);
}

export function getMemberCornerStatusKey(
  member: MapMemberView,
  state: MemberVisualState,
  containingPlace: SavedPlaceRow | null,
): string | null {
  if (state !== "live") return null;
  if (isSustainedMoving(member.speedMps)) {
    return (member.speedMps ?? 0) >= 5.0 ? "status_moving_fast" : "status_walking";
  }
  if (!containingPlace) return null;
  if (containingPlace.kind === "home") return "status_home";
  if (containingPlace.kind === "school") return "status_school";
  if (containingPlace.kind === "work") return "status_work";
  return null;
}

export function getMemberIllustrationStatusKey(
  member: MapMemberView,
  state: MemberVisualState,
  containingPlace: SavedPlaceRow | null,
): string | null {
  if (state === "paused" || state === "off") return null;
  if (state === "stale" || state === "old") return "status_stale";
  if (isSustainedMoving(member.speedMps)) {
    return (member.speedMps ?? 0) >= 5.0 ? "status_moving_fast" : "status_walking";
  }
  if (containingPlace) {
    if (containingPlace.kind === "home") return "status_home";
    if (containingPlace.kind === "school") return "status_school";
    if (containingPlace.kind === "work") return "status_work";
    return "status_place";
  }
  if (member.lat !== null && member.lng !== null) return "status_place";
  return null;
}

export function getMemberCornerEmoji(
  member: MapMemberView,
  state: MemberVisualState,
  containingPlace: SavedPlaceRow | null,
): string | null {
  const key = getMemberCornerStatusKey(member, state, containingPlace);
  return key ? (EMOJI_FALLBACK[key] ?? null) : null;
}

export function getMemberIllustrationEmoji(
  member: MapMemberView,
  state: MemberVisualState,
  containingPlace: SavedPlaceRow | null,
): string | null {
  const key = getMemberIllustrationStatusKey(member, state, containingPlace);
  return key ? (EMOJI_FALLBACK[key] ?? null) : null;
}

export function formatApproxSpeed(
  speedMps: number,
  lang: string,
  t: (k: keyof Dict) => string,
): string {
  const kmh = new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(speedMps * 3.6);
  return t("loc.speedApprox").replace("{v}", kmh);
}

export function initialsFromName(name: string): string {
  const clean = name.trim();
  if (!clean) return "?";
  return clean
    .split(/\s+/)
    .map((w) => w[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function reverseGeocodeCacheKey(
  lat: number,
  lng: number,
  updatedAt?: string | null,
): string {
  return `${lat.toFixed(4)},${lng.toFixed(4)},${updatedAt ?? ""}`;
}

export function buildDirectionsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export function findContainingPlace(
  lat: number | null,
  lng: number | null,
  places: SavedPlaceRow[],
): SavedPlaceRow | null {
  if (lat === null || lng === null) return null;
  let best: { place: SavedPlaceRow; dist: number } | null = null;
  for (const place of places) {
    const d = distanceM(lat, lng, place.lat, place.lng);
    if (d <= place.radius_m && (!best || d < best.dist)) {
      best = { place, dist: d };
    }
  }
  return best?.place ?? null;
}

export function membersInsidePlace(
  place: SavedPlaceRow,
  members: MapMemberView[],
): MapMemberView[] {
  return members.filter(
    (m) =>
      m.status === "sharing" &&
      m.lat !== null &&
      m.lng !== null &&
      distanceM(m.lat, m.lng, place.lat, place.lng) <= place.radius_m,
  );
}

const STATE_SORT_RANK: Record<MemberVisualState, number> = {
  live: 0,
  stale: 1,
  paused: 2,
  old: 3,
  off: 4,
};

export function sortMembersLiveFirst(
  members: readonly MapMemberView[],
  serverNowMs: number,
): MapMemberView[] {
  return members
    .map((member, index) => ({
      member,
      index,
      rank: STATE_SORT_RANK[memberVisualState(member, serverNowMs)],
    }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((entry) => entry.member);
}

export function filterMembersByQuery(
  members: readonly MapMemberView[],
  places: SavedPlaceRow[],
  query: string,
  serverNowMs?: number,
): MapMemberView[] {
  const q = query.trim().toLocaleLowerCase();
  if (!q) return [...members];
  return members.filter((m) => {
    if (m.name.toLocaleLowerCase().includes(q)) return true;
    const isLive = serverNowMs === undefined || memberVisualState(m, serverNowMs) === "live";
    if (isLive) {
      const place = findContainingPlace(m.lat, m.lng, places);
      if (place && place.name.toLocaleLowerCase().includes(q)) return true;
    }
    return false;
  });
}

function sameLocalDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * Builds today's recorded trip segments as a GeoJSON MultiLineString so missing GPS
 * intervals naturally appear as disconnected gaps (no straight-line bridging across gaps).
 */
export function buildTodayTrailGeoJson(
  trips: readonly TripSummary[],
  serverNowMs: number,
  livePoint?: [number, number] | null,
) {
  const segments: Array<[[number, number], [number, number]]> = [];
  for (const trip of trips) {
    const startMs = Date.parse(trip.startedAt);
    if (!Number.isFinite(startMs) || !sameLocalDay(startMs, serverNowMs)) continue;
    const startCoord: [number, number] = [trip.startLng, trip.startLat];
    if (trip.endLat !== null && trip.endLng !== null) {
      if (
        Math.abs(trip.startLat - trip.endLat) > 1e-6 ||
        Math.abs(trip.startLng - trip.endLng) > 1e-6
      ) {
        segments.push([startCoord, [trip.endLng, trip.endLat]]);
      }
    } else if (trip.status === "active" && livePoint) {
      if (
        Math.abs(trip.startLat - livePoint[1]) > 1e-6 ||
        Math.abs(trip.startLng - livePoint[0]) > 1e-6
      ) {
        segments.push([startCoord, livePoint]);
      }
    }
  }

  if (segments.length === 0) {
    return {
      type: "FeatureCollection" as const,
      features: [] as Array<{
        type: "Feature";
        properties: Record<string, never>;
        geometry: {
          type: "MultiLineString";
          coordinates: Array<[[number, number], [number, number]]>;
        };
      }>,
    };
  }

  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: {},
        geometry: {
          type: "MultiLineString" as const,
          coordinates: segments,
        },
      },
    ],
  };
}

export type MarkerCluster = {
  id: string;
  lat: number;
  lng: number;
  members: MapMemberView[];
};

function projectWorld(lat: number, lng: number, zoom: number): [number, number] {
  const scale = 256 * Math.pow(2, zoom);
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sin = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale;
  return [x, y];
}

/** Groups overlapping positioned members within ~46px at the current map zoom. */
export function clusterMembers(
  members: MapMemberView[],
  zoom: number,
  thresholdPx = 46,
): MarkerCluster[] {
  const positioned = members.filter(
    (m): m is MapMemberView & { lat: number; lng: number } => m.lat !== null && m.lng !== null,
  );
  const visited = new Set<string>();
  const clusters: MarkerCluster[] = [];

  for (let i = 0; i < positioned.length; i++) {
    const seed = positioned[i];
    if (!seed || visited.has(seed.id)) continue;
    visited.add(seed.id);
    const group: Array<MapMemberView & { lat: number; lng: number }> = [seed];
    const [sx, sy] = projectWorld(seed.lat, seed.lng, zoom);

    for (let j = i + 1; j < positioned.length; j++) {
      const other = positioned[j];
      if (!other || visited.has(other.id)) continue;
      const [ox, oy] = projectWorld(other.lat, other.lng, zoom);
      const dist = Math.hypot(sx - ox, sy - oy);
      if (dist <= thresholdPx) {
        visited.add(other.id);
        group.push(other);
      }
    }

    const avgLat = group.reduce((sum, m) => sum + m.lat, 0) / group.length;
    const avgLng = group.reduce((sum, m) => sum + m.lng, 0) / group.length;
    clusters.push({
      id:
        group.length === 1
          ? seed.id
          : `cluster:${group
              .map((m) => m.id)
              .sort()
              .join(",")}`,
      lat: avgLat,
      lng: avgLng,
      members: group,
    });
  }
  return clusters;
}

/** Builds a GeoJSON Polygon approximating a ground-accurate circle of `radiusM` meters. */
export function createCirclePolygon(
  lat: number,
  lng: number,
  radiusM: number,
  steps = 48,
): {
  type: "Feature";
  properties: { id?: string; name?: string; kind?: string };
  geometry: { type: "Polygon"; coordinates: [number, number][][] };
} {
  const earthRadius = 6371008.8;
  const latRad = (lat * Math.PI) / 180;
  const dLat = (radiusM / earthRadius) * (180 / Math.PI);
  const cosLat = Math.max(0.01, Math.cos(latRad));
  const dLng = dLat / cosLat;
  const ring: [number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const theta = (i / steps) * 2 * Math.PI;
    ring.push([lng + dLng * Math.cos(theta), lat + dLat * Math.sin(theta)]);
  }

  return {
    type: "Feature",
    properties: {},
    geometry: {
      type: "Polygon",
      coordinates: [ring],
    },
  };
}

export function interpolateLngLat(
  from: [number, number],
  to: [number, number],
  t: number,
): [number, number] {
  const clamped = Math.max(0, Math.min(1, t));
  const eased = 1 - Math.pow(1 - clamped, 3);
  return [from[0] + (to[0] - from[0]) * eased, from[1] + (to[1] - from[1]) * eased];
}

export function roleLabelKey(
  role: string,
): "loc.role.owner" | "loc.role.adult" | "loc.role.teen" | "loc.role.child" {
  if (role === "owner") return "loc.role.owner";
  if (role === "teen") return "loc.role.teen";
  if (role === "child") return "loc.role.child";
  return "loc.role.adult";
}
