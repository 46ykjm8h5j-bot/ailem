// Pure location rules shared by the map UI and unit tests. They mirror the database rules
// in update_my_location / record_place_event so the UI never claims more than the server.
export type Fix = { lat: number; lng: number; accuracy: number; at: number };

// Part A: live under 2 minutes, stale 2–10 minutes, old over 10 minutes.
export const STALE_MS = 2 * 60 * 1000;
export const OLD_MS = 10 * 60 * 1000;
export const APPROXIMATE_M = 200;
export const GAP_MS = 180 * 1000;

export function distanceM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const h =
    Math.sin(r(bLat - aLat) / 2) ** 2 +
    Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Freshness of a position, measured against server time. */
export function freshness(updatedAt: number, serverNow: number): "live" | "stale" | "old" {
  const age = Math.max(0, serverNow - updatedAt);
  if (age > OLD_MS) return "old";
  if (age >= STALE_MS) return "stale";
  return "live";
}

export const isApproximate = (accuracy: number) => accuracy > APPROXIMATE_M;

/** A trip starts after >200 m within 5 minutes at a sustained >=1.5 m/s (good fixes only). */
export function tripStarts(fixes: Fix[], now: number): boolean {
  const good = fixes.filter((f) => f.accuracy <= 100 && f.at >= now - 5 * 60 * 1000);
  const first = good[0],
    last = good[good.length - 1];
  if (!first || !last || last === first) return false;
  const d = distanceM(first.lat, first.lng, last.lat, last.lng);
  const s = (last.at - first.at) / 1000;
  return s > 0 && d > 200 && d / s >= 1.5;
}

/** A trip ends when every fix of the last 5 minutes stays within 30 m of the newest. */
export function tripStops(fixes: Fix[], now: number): boolean {
  const newest = fixes[fixes.length - 1];
  if (!newest) return false;
  const anchorIndex = fixes.map((f) => f.at <= now - 5 * 60 * 1000).lastIndexOf(true);
  if (anchorIndex < 0) return false;
  return fixes
    .slice(anchorIndex)
    .every((f) => distanceM(f.lat, f.lng, newest.lat, newest.lng) < 30);
}

/** Distance and speeds over accepted segments; gaps and poor-accuracy jumps are excluded. */
export function tripStats(fixes: Fix[]) {
  let distance = 0,
    max = 0;
  const segments: { from: Fix; to: Fix; gap: boolean }[] = [];
  for (let i = 1; i < fixes.length; i++) {
    const a = fixes[i - 1],
      b = fixes[i];
    if (!a || !b) continue;
    const dt = (b.at - a.at) / 1000;
    const d = distanceM(a.lat, a.lng, b.lat, b.lng);
    const gap = dt * 1000 > GAP_MS;
    segments.push({ from: a, to: b, gap });
    if (!gap && dt > 0 && a.accuracy <= 100 && b.accuracy <= 100 && d / dt <= 70) {
      distance += d;
      max = Math.max(max, d / dt);
    }
  }
  const first = fixes[0],
    last = fixes[fixes.length - 1];
  const duration = first && last ? Math.max(0, (last.at - first.at) / 1000) : 0;
  return {
    distance,
    duration,
    avgSpeed: duration > 0 ? distance / duration : 0,
    maxSpeed: max,
    segments,
  };
}
