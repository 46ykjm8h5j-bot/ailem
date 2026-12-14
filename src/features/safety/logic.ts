import type { FamilyRole as Role } from "@/integrations/firebase/types";
import type { LocationAudience as Audience } from "@/integrations/firebase/types";
import type {
  AlertPreferences,
  PlaceEventKind,
  SafetyGuardianLink,
  SafetyMemberBrief,
  SavedPlaceGeo,
  SosEvent,
} from "./types";

export const SOS_MAX_PER_HOUR = 3;
export const SOS_RATE_WINDOW_MS = 60 * 60 * 1000;
export const SOS_HOLD_DURATION_MS = 3000;
export const MAX_PLACE_ACCURACY_M = 200;
export const PLACE_MIN_HYSTERESIS_M = 50;
export const PLACE_HYSTERESIS_RATIO = 0.25;
export const PLACE_TRANSITION_COOLDOWN_MS = 120 * 1000;
export const PHONE_PATTERN = /^[+0-9()\-\s]{3,30}$/;

const EARTH_RADIUS_M = 6_371_000;

export function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
  return EARTH_RADIUS_M * c;
}

export function placeExitRadiusMeters(radiusM: number): number {
  const safeRadius = Math.max(50, radiusM);
  return (
    safeRadius + Math.max(PLACE_MIN_HYSTERESIS_M, Math.round(safeRadius * PLACE_HYSTERESIS_RATIO))
  );
}

export interface PlaceCrossingInput {
  place: SavedPlaceGeo;
  lat: number;
  lng: number;
  accuracyM: number;
  prevStatus: "inside" | "outside" | null;
  lastTransitionAtMs: number | null;
  nowMs: number;
}

export interface PlaceCrossingResult {
  action: "ignore" | "baseline" | "transition" | "no_change";
  nextStatus: "inside" | "outside" | null;
  eventKind: PlaceEventKind | null;
  distanceM: number;
}

/**
 * Pure place-crossing detector with accuracy filter (>200m ignored),
 * hysteresis exit buffer, first-fix baseline (never emits bogus initial event),
 * and minimum transition cooldown.
 */
export function evaluatePlaceCrossing(input: PlaceCrossingInput): PlaceCrossingResult {
  const distanceM = haversineMeters(input.lat, input.lng, input.place.lat, input.place.lng);
  if (
    !Number.isFinite(input.accuracyM) ||
    input.accuracyM < 0 ||
    input.accuracyM > MAX_PLACE_ACCURACY_M
  ) {
    return { action: "ignore", nextStatus: input.prevStatus, eventKind: null, distanceM };
  }

  const enterRadius = Math.max(50, input.place.radius_m);
  const exitRadius = placeExitRadiusMeters(enterRadius);

  // Establish initial presence silently without firing a spurious arrived/left alert.
  if (input.prevStatus === null) {
    const initialStatus: "inside" | "outside" = distanceM <= enterRadius ? "inside" : "outside";
    return { action: "baseline", nextStatus: initialStatus, eventKind: null, distanceM };
  }

  const cooledDown =
    input.lastTransitionAtMs === null ||
    input.nowMs - input.lastTransitionAtMs >= PLACE_TRANSITION_COOLDOWN_MS;

  if (input.prevStatus === "outside" && distanceM <= enterRadius && cooledDown) {
    return { action: "transition", nextStatus: "inside", eventKind: "arrived", distanceM };
  }

  if (input.prevStatus === "inside" && distanceM >= exitRadius && cooledDown) {
    return { action: "transition", nextStatus: "outside", eventKind: "left", distanceM };
  }

  return { action: "no_change", nextStatus: input.prevStatus, eventKind: null, distanceM };
}

/**
 * Child/teen SOS reaches the family owner and every assigned guardian of that child.
 * Adult/owner SOS reaches all other active owners and adults.
 * Outsiders, removed members, and children never receive another member's SOS.
 */
export function resolveSosRecipients(
  members: readonly SafetyMemberBrief[],
  guardians: readonly SafetyGuardianLink[],
  sender: SafetyMemberBrief,
): string[] {
  const activeOthers = members.filter((m) => m.status === "active" && m.id !== sender.id);
  if (sender.role === "child" || sender.role === "teen") {
    const guardianIds = new Set(
      guardians.filter((g) => g.child_member_id === sender.id).map((g) => g.guardian_member_id),
    );
    return activeOthers
      .filter((m) => m.role === "owner" || (m.role === "adult" && guardianIds.has(m.id)))
      .map((m) => m.id)
      .slice(0, 25);
  }
  return activeOthers
    .filter((m) => m.role === "owner" || m.role === "adult")
    .map((m) => m.id)
    .slice(0, 25);
}

export function defaultAlertPreferences(memberId: string): AlertPreferences {
  return {
    memberId,
    sosEnabled: true,
    checkInsEnabled: true,
    placeAlertsEnabled: true,
    perPlace: {},
    updatedAt: null,
  };
}

/**
 * Computes eligible alert recipients for place events or check-ins, honoring:
 * 1) the subject's location sharing audience ('family' | 'adults' | 'guardians'), and
 * 2) each recipient's per-member and per-place alert preferences.
 */
export function resolveAudienceRecipients(params: {
  members: readonly SafetyMemberBrief[];
  guardians: readonly SafetyGuardianLink[];
  subject: SafetyMemberBrief;
  audience: Audience;
  prefsByMember: Record<string, AlertPreferences | undefined>;
  eventKind: "checked_in" | "arrived" | "left";
  placeId: string | null;
}): string[] {
  const { members, guardians, subject, audience, prefsByMember, eventKind, placeId } = params;
  const guardianIds = new Set(
    guardians.filter((g) => g.child_member_id === subject.id).map((g) => g.guardian_member_id),
  );

  const eligible = members.filter((m) => {
    if (m.status !== "active" || m.id === subject.id) return false;
    if (audience === "guardians") {
      if (m.role !== "owner" && !guardianIds.has(m.id)) return false;
    } else if (audience === "adults") {
      if (m.role !== "owner" && m.role !== "adult") return false;
    }
    const pref = prefsByMember[m.id] ?? defaultAlertPreferences(m.id);
    if (eventKind === "checked_in") {
      return pref.checkInsEnabled;
    }
    if (!pref.placeAlertsEnabled) return false;
    if (placeId && pref.perPlace[placeId]) {
      const pp = pref.perPlace[placeId];
      return eventKind === "arrived" ? pp.arrived : pp.left;
    }
    return true;
  });

  return eligible.map((m) => m.id).slice(0, 25);
}

export function evaluateSosRateLimit(
  existing: { windowStartMs: number; count: number } | null,
  nowMs: number,
): { allowed: boolean; nextCount: number; resetWindow: boolean; retryAfterSec: number } {
  if (!existing || nowMs - existing.windowStartMs >= SOS_RATE_WINDOW_MS) {
    return { allowed: true, nextCount: 1, resetWindow: true, retryAfterSec: 0 };
  }
  if (existing.count >= SOS_MAX_PER_HOUR) {
    const remainingMs = Math.max(1000, SOS_RATE_WINDOW_MS - (nowMs - existing.windowStartMs));
    return {
      allowed: false,
      nextCount: existing.count,
      resetWindow: false,
      retryAfterSec: Math.ceil(remainingMs / 1000),
    };
  }
  return {
    allowed: true,
    nextCount: existing.count + 1,
    resetWindow: false,
    retryAfterSec: 0,
  };
}

export function canCancelSos(
  sos: Pick<SosEvent, "memberId" | "state">,
  actorMemberId: string,
): boolean {
  return sos.state === "active" && sos.memberId === actorMemberId;
}

export function canResolveSos(
  sos: Pick<SosEvent, "memberId" | "state">,
  actorMemberId: string,
  actorRole: Role,
  isGuardianOfSender: boolean,
): boolean {
  if (sos.state !== "active") return false;
  if (sos.memberId === actorMemberId) return true;
  if (actorRole === "owner") return true;
  if (actorRole === "adult" && isGuardianOfSender) return true;
  return false;
}

export function canViewEmergencyInfo(
  targetMemberId: string,
  actorMemberId: string,
  actorRole: Role,
  isGuardianOfTarget: boolean,
): boolean {
  if (targetMemberId === actorMemberId) return true;
  if (actorRole === "owner") return true;
  if (actorRole === "adult" && isGuardianOfTarget) return true;
  return false;
}

export function isValidPhoneNumber(phone: string): boolean {
  return PHONE_PATTERN.test(phone.trim());
}

/**
 * Produces a safe `tel:` href stripping any non-dialable characters and blocking scheme injection.
 */
export function sanitizeTelHref(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const cleaned = phone.trim().replace(/[^+0-9]/g, "");
  if (cleaned.length < 3 || cleaned.length > 20) return null;
  return `tel:${cleaned}`;
}
