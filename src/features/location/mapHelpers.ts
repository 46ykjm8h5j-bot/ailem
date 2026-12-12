import type { SavedPlaceRow } from "@/integrations/firebase/types";
import type { Dict } from "@/i18n/en";
import { distanceM, OLD_MS, STALE_MS } from "./geo";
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

export type MemberVisualState = "live" | "stale" | "old" | "paused" | "off";

export type MapMemberView = MapMember & {
  avatarUrl?: string | null;
  batteryLevel?: number | null;
  batteryCharging?: boolean;
  speedMps?: number | null;
  hereSince?: string | null;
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
