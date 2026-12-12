import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { z } from "zod";
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  tsToIso,
  tsToIsoRequired,
} from "@/integrations/firebase/firebase";
import type { PingRow, PingSettingsRow, PingType } from "@/integrations/firebase/types";
import {
  canSendPingPreset,
  checkPingRateLimits,
  type CooldownSnapshot,
  type RateLimitSnapshot,
} from "./pings";

const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

export const pingTypeSchema = z.enum([
  "thinking_of_you",
  "call_me",
  "are_you_ok",
  "arrived_safely",
  "slow_down",
  "snowball",
]);

const sendPingSchema = z.object({
  familyId: idSchema,
  toMemberId: idSchema,
  type: pingTypeSchema,
});

function mapPing(id: string, d: DocumentData): PingRow {
  return {
    id,
    fromMemberId: String(d["fromMemberId"] ?? ""),
    toMemberId: String(d["toMemberId"] ?? ""),
    type: (d["type"] ?? "thinking_of_you") as PingType,
    createdAt: tsToIsoRequired(d["createdAt"]),
    seenAt: tsToIso(d["seenAt"]),
  };
}

function mapPingSettings(memberId: string, d: DocumentData): PingSettingsRow {
  const rawMuted = d["mutedMemberIds"];
  const mutedMemberIds = Array.isArray(rawMuted)
    ? rawMuted.filter((v): v is string => typeof v === "string").slice(0, 100)
    : [];
  return {
    memberId,
    muteAll: Boolean(d["muteAll"]),
    mutedMemberIds,
    updatedAt: tsToIsoRequired(d["updatedAt"]),
  };
}

function timestampToMs(val: unknown): number | null {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof (val as { toMillis?: unknown }).toMillis === "function") {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === "string") {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export type SendPingResult =
  | { ok: true; pingId: string }
  | { ok: false; error: "invalid" | "forbidden" | "rate_limited" | "send_failed" };

/**
 * Atomically sends a preset ping, updates rolling 24h rate limit + 30s recipient cooldown,
 * and appends a privacy-preserving `ping_sent` record to `families/{familyId}/auditLog`.
 */
export async function sendPing(input: {
  familyId: string;
  toMemberId: string;
  type: PingType;
}): Promise<SendPingResult> {
  const parsed = sendPingSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { familyId, toMemberId, type } = parsed.data;

  await auth.authStateReady();
  const uid = auth.currentUser?.uid;
  if (!uid) return { ok: false, error: "forbidden" };

  let meIdxSnap;
  let targetMemberSnap;
  try {
    [meIdxSnap, targetMemberSnap] = await Promise.all([
      getDoc(doc(db, "families", familyId, "memberByUid", uid)),
      getDoc(doc(db, "families", familyId, "members", toMemberId)),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `families/${familyId}/memberByUid/${uid}`);
  }

  if (!meIdxSnap.exists() || meIdxSnap.data()["status"] !== "active") {
    return { ok: false, error: "forbidden" };
  }
  if (!targetMemberSnap.exists() || targetMemberSnap.data()["status"] !== "active") {
    return { ok: false, error: "forbidden" };
  }

  const fromMemberId = String(meIdxSnap.data()["member_id"]);
  const senderRole = String(meIdxSnap.data()["role"]);
  const targetRole = String(targetMemberSnap.data()["role"]);

  let isGuardian = false;
  if (senderRole === "child" || senderRole === "teen") {
    try {
      const guardSnap = await getDoc(
        doc(db, "families", familyId, "guardians", `${toMemberId}_${fromMemberId}`),
      );
      isGuardian = guardSnap.exists();
    } catch {
      isGuardian = false;
    }
  }

  if (
    !canSendPingPreset(
      { id: fromMemberId, familyId, role: senderRole, status: "active" },
      { id: toMemberId, familyId, role: targetRole, status: "active" },
      type,
      isGuardian,
    )
  ) {
    return { ok: false, error: "forbidden" };
  }

  const rateLimitRef = doc(db, "families", familyId, "pingRateLimits", fromMemberId);
  const pairId = `${fromMemberId}_${toMemberId}`;
  const cooldownRef = doc(db, "families", familyId, "pingCooldowns", pairId);

  let rateSnap;
  let cooldownSnap;
  try {
    [rateSnap, cooldownSnap] = await Promise.all([getDoc(rateLimitRef), getDoc(cooldownRef)]);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `families/${familyId}/pingRateLimits/${fromMemberId}`,
    );
  }

  const nowMs = Date.now();
  const rateSnapshot: RateLimitSnapshot = rateSnap.exists()
    ? {
        windowStartMs: timestampToMs(rateSnap.data()["windowStart"]) ?? 0,
        count: Number(rateSnap.data()["count"] ?? 0),
      }
    : null;
  const cooldownSnapshot: CooldownSnapshot = cooldownSnap.exists()
    ? { lastSentAtMs: timestampToMs(cooldownSnap.data()["lastSentAt"]) ?? 0 }
    : null;

  const limitCheck = checkPingRateLimits(rateSnapshot, cooldownSnapshot, nowMs);
  if (!limitCheck.ok) {
    return { ok: false, error: "rate_limited" };
  }

  const pingId = crypto.randomUUID();
  const logId = crypto.randomUUID();
  const pingRef = doc(db, "families", familyId, "pings", pingId);
  const auditRef = doc(db, "families", familyId, "auditLog", logId);

  const batch = writeBatch(db);
  batch.set(pingRef, {
    fromMemberId,
    toMemberId,
    type,
    createdAt: serverTimestamp(),
    seenAt: null,
  });

  if (rateSnap.exists() && limitCheck.nextCount > 1) {
    batch.update(rateLimitRef, {
      windowStart: rateSnap.data()["windowStart"],
      count: limitCheck.nextCount,
      lastPingId: pingId,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(rateLimitRef, {
      memberId: fromMemberId,
      windowStart: serverTimestamp(),
      count: 1,
      lastPingId: pingId,
      updatedAt: serverTimestamp(),
    });
  }

  if (cooldownSnap.exists()) {
    batch.update(cooldownRef, {
      lastSentAt: serverTimestamp(),
      lastPingId: pingId,
    });
  } else {
    batch.set(cooldownRef, {
      fromMemberId,
      toMemberId,
      lastSentAt: serverTimestamp(),
      lastPingId: pingId,
    });
  }

  batch.set(auditRef, {
    id: logId,
    family_id: familyId,
    actor_user_id: uid,
    actor_member_id: fromMemberId,
    action: "ping_sent",
    source: "ping",
    target_type: "ping",
    target_id: pingId,
    created_at: serverTimestamp(),
  });

  try {
    await batch.commit();
    return { ok: true, pingId };
  } catch (error) {
    const code = (error as { code?: string })?.code ?? "";
    if (code === "permission-denied") {
      // Server rules may reject when client clock lags behind server request.time cooldown/window
      return { ok: false, error: "rate_limited" };
    }
    return { ok: false, error: "send_failed" };
  }
}

export async function markPingSeen(familyId: string, pingId: string): Promise<{ ok: boolean }> {
  if (!idSchema.safeParse(familyId).success || !idSchema.safeParse(pingId).success) {
    return { ok: false };
  }
  const path = `families/${familyId}/pings/${pingId}`;
  try {
    await updateDoc(doc(db, "families", familyId, "pings", pingId), {
      seenAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (error) {
    const code = (error as { code?: string })?.code ?? "";
    if (code === "permission-denied" || code === "not-found") {
      return { ok: false };
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function readPingSettings(
  familyId: string,
  memberId: string,
): Promise<PingSettingsRow> {
  const fallback: PingSettingsRow = {
    memberId,
    muteAll: false,
    mutedMemberIds: [],
    updatedAt: "",
  };
  if (!idSchema.safeParse(familyId).success || !idSchema.safeParse(memberId).success) {
    return fallback;
  }
  const path = `families/${familyId}/pingSettings/${memberId}`;
  try {
    const snap = await getDoc(doc(db, "families", familyId, "pingSettings", memberId));
    if (!snap.exists()) return fallback;
    return mapPingSettings(memberId, snap.data());
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function savePingSettings(input: {
  familyId: string;
  memberId: string;
  muteAll: boolean;
  mutedMemberIds: string[];
}): Promise<{ ok: boolean }> {
  if (!idSchema.safeParse(input.familyId).success || !idSchema.safeParse(input.memberId).success) {
    return { ok: false };
  }
  const cleanMuted = Array.from(
    new Set(input.mutedMemberIds.filter((id) => idSchema.safeParse(id).success)),
  ).slice(0, 100);
  const path = `families/${input.familyId}/pingSettings/${input.memberId}`;
  try {
    await setDoc(doc(db, "families", input.familyId, "pingSettings", input.memberId), {
      memberId: input.memberId,
      muteAll: Boolean(input.muteAll),
      mutedMemberIds: cleanMuted,
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

/**
 * Subscribes in real time (while AILEM is open) to incoming & outgoing pings for `memberId`.
 * Skips the incoming listener altogether when `muteAll` is enabled so muted pings are never delivered.
 */
export function subscribeMyPings(opts: {
  familyId: string;
  memberId: string;
  muteAll: boolean;
  onIncoming: (pings: PingRow[]) => void;
  onOutgoing: (pings: PingRow[]) => void;
  onError?: (error: unknown) => void;
}): () => void {
  const { familyId, memberId, muteAll, onIncoming, onOutgoing, onError } = opts;
  if (!familyId || !memberId) return () => {};

  const pingsCol = collection(db, "families", familyId, "pings");
  const unsubs: Array<() => void> = [];

  if (muteAll) {
    onIncoming([]);
  } else {
    const inQ = query(pingsCol, where("toMemberId", "==", memberId), limit(30));
    unsubs.push(
      onSnapshot(
        inQ,
        (snap) => {
          onIncoming(snap.docs.map((d) => mapPing(d.id, d.data())));
        },
        (err) => {
          onError?.(err);
        },
      ),
    );
  }

  const outQ = query(pingsCol, where("fromMemberId", "==", memberId), limit(30));
  unsubs.push(
    onSnapshot(
      outQ,
      (snap) => {
        onOutgoing(snap.docs.map((d) => mapPing(d.id, d.data())));
      },
      (err) => {
        onError?.(err);
      },
    ),
  );

  return () => {
    unsubs.forEach((fn) => fn());
  };
}
