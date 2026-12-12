import type { Fix } from "./geo";

export const isAdultLocationViewer = (role: string) => role === "owner" || role === "adult";
export const mayEnableLocation = (role: string) =>
  role === "owner" || role === "adult" || role === "teen" || role === "child";
export const effectiveSharing = (state: string, until: string | null, now: number) =>
  state === "sharing" ||
  (state === "paused" &&
    until !== null &&
    Number.isFinite(Date.parse(until)) &&
    Date.parse(until) <= now);

// Never improve a device's accuracy or accept a cached position as a fresh update.
export const usableFix = (fix: Fix, now: number) =>
  Number.isFinite(fix.lat) &&
  Number.isFinite(fix.lng) &&
  Number.isFinite(fix.accuracy) &&
  fix.lat >= -90 &&
  fix.lat <= 90 &&
  fix.lng >= -180 &&
  fix.lng <= 180 &&
  fix.accuracy > 0 &&
  fix.accuracy <= 5000 &&
  Number.isFinite(fix.at) &&
  fix.at <= now + 1000 &&
  now - fix.at <= 30000;
