import type { Dict } from "@/i18n/en";
import type { PingRow, PingSettingsRow, PingType } from "@/integrations/firebase/types";

export const PING_COOLDOWN_MS = 30_000;
export const PING_DAILY_LIMIT = 20;
export const PING_DAY_MS = 24 * 60 * 60 * 1000;
export const FAST_MOVING_MPS = 5.0;

export type PingPreset = {
  type: PingType;
  labelKey: keyof Dict;
  sentenceKey: keyof Dict;
  seasonal?: boolean;
};

export const PING_PRESETS: readonly PingPreset[] = [
  {
    type: "thinking_of_you",
    labelKey: "ping.preset.thinking_of_you.label",
    sentenceKey: "ping.preset.thinking_of_you.sentence",
  },
  {
    type: "call_me",
    labelKey: "ping.preset.call_me.label",
    sentenceKey: "ping.preset.call_me.sentence",
  },
  {
    type: "are_you_ok",
    labelKey: "ping.preset.are_you_ok.label",
    sentenceKey: "ping.preset.are_you_ok.sentence",
  },
  {
    type: "arrived_safely",
    labelKey: "ping.preset.arrived_safely.label",
    sentenceKey: "ping.preset.arrived_safely.sentence",
  },
  {
    type: "slow_down",
    labelKey: "ping.preset.slow_down.label",
    sentenceKey: "ping.preset.slow_down.sentence",
  },
  {
    type: "snowball",
    labelKey: "ping.preset.snowball.label",
    sentenceKey: "ping.preset.snowball.sentence",
    seasonal: true,
  },
] as const;

export const YOUTH_ALLOWED_PINGS: ReadonlySet<PingType> = new Set([
  "thinking_of_you",
  "call_me",
  "snowball",
]);

export function getPingPreset(type: PingType): PingPreset {
  return PING_PRESETS.find((p) => p.type === type) ?? PING_PRESETS[0]!;
}

export function isAdultRole(role: string): boolean {
  return role === "owner" || role === "adult";
}

export function isYouthRole(role: string): boolean {
  return role === "child" || role === "teen";
}

export type PingActor = {
  id: string;
  familyId: string;
  role: string;
  status?: string;
};

/**
 * Returns the exact presets `sender` may send to `recipient`:
 * - Same family, both active, never self.
 * - Adults & owners can send all 6 presets to any family member.
 * - Children & teens can only ping adults, owners, or assigned guardians in the family,
 *   and only "thinking_of_you", "call_me", and "snowball".
 */
export function allowedPingPresetsForTarget(
  sender: PingActor,
  recipient: PingActor | null | undefined,
  isRecipientGuardianOfSender = false,
): PingPreset[] {
  if (!recipient) return [];
  if (sender.status && sender.status !== "active") return [];
  if (recipient.status && recipient.status !== "active") return [];
  if (!sender.familyId || sender.familyId !== recipient.familyId) return [];
  if (sender.id === recipient.id) return [];

  if (isAdultRole(sender.role)) {
    return [...PING_PRESETS];
  }

  if (isYouthRole(sender.role)) {
    const canReachRecipient = isAdultRole(recipient.role) || isRecipientGuardianOfSender;
    if (!canReachRecipient) return [];
    return PING_PRESETS.filter((p) => YOUTH_ALLOWED_PINGS.has(p.type));
  }

  return [];
}

export function canSendPingPreset(
  sender: PingActor,
  recipient: PingActor | null | undefined,
  type: PingType,
  isRecipientGuardianOfSender = false,
): boolean {
  return allowedPingPresetsForTarget(sender, recipient, isRecipientGuardianOfSender).some(
    (p) => p.type === type,
  );
}

export type RateLimitSnapshot = {
  windowStartMs: number;
  count: number;
} | null;

export type CooldownSnapshot = {
  lastSentAtMs: number;
} | null;

/**
 * Pure mirror of the Firestore security rules rate limits:
 * - Max 1 ping per recipient per 30 seconds
 * - Max 20 pings per sender per rolling 24 hours
 */
export function checkPingRateLimits(
  rateLimit: RateLimitSnapshot,
  cooldown: CooldownSnapshot,
  nowMs: number,
):
  | { ok: true; nextCount: number; nextWindowStartMs: number }
  | { ok: false; reason: "cooldown" | "daily_limit" } {
  if (cooldown && nowMs - cooldown.lastSentAtMs < PING_COOLDOWN_MS) {
    return { ok: false, reason: "cooldown" };
  }

  if (!rateLimit || nowMs - rateLimit.windowStartMs >= PING_DAY_MS) {
    return { ok: true, nextCount: 1, nextWindowStartMs: nowMs };
  }

  if (rateLimit.count >= PING_DAILY_LIMIT) {
    return { ok: false, reason: "daily_limit" };
  }

  return {
    ok: true,
    nextCount: rateLimit.count + 1,
    nextWindowStartMs: rateLimit.windowStartMs,
  };
}

export function isPingMuted(
  ping: Pick<PingRow, "fromMemberId">,
  settings: Pick<PingSettingsRow, "muteAll" | "mutedMemberIds"> | null | undefined,
): boolean {
  if (!settings) return false;
  if (settings.muteAll) return true;
  return settings.mutedMemberIds.includes(ping.fromMemberId);
}

/** Safety rule: suppress incoming banners when recipient speed exceeds ~5 m/s. */
export function shouldSuppressPingBanner(recipientSpeedMps: number | null | undefined): boolean {
  return (
    typeof recipientSpeedMps === "number" &&
    Number.isFinite(recipientSpeedMps) &&
    recipientSpeedMps > FAST_MOVING_MPS
  );
}

/** Returns unseen, unmuted pings addressed to `myMemberId`, newest first. */
export function filterDeliverableIncomingPings(
  pings: PingRow[],
  myMemberId: string,
  settings: Pick<PingSettingsRow, "muteAll" | "mutedMemberIds"> | null | undefined,
): PingRow[] {
  return pings
    .filter((p) => p.toMemberId === myMemberId && p.seenAt === null && !isPingMuted(p, settings))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

/** Returns the newest ping sent by `myMemberId` to `recipientId` (for subtle "Seen" state). */
export function latestOutgoingPingTo(
  pings: PingRow[],
  myMemberId: string,
  recipientId: string,
): PingRow | null {
  let latest: PingRow | null = null;
  let latestMs = -Infinity;
  for (const p of pings) {
    if (p.fromMemberId !== myMemberId || p.toMemberId !== recipientId) continue;
    const ms = Date.parse(p.createdAt);
    const score = Number.isFinite(ms) ? ms : 0;
    if (!latest || score >= latestMs) {
      latest = p;
      latestMs = score;
    }
  }
  return latest;
}
