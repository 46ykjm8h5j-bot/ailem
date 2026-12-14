import { z } from "zod";
import type { FamilyRole as Role } from "@/integrations/firebase/types";
import type { LocationAudience as Audience } from "@/integrations/firebase/types";
import {
  firestoreGetDoc,
  firestoreRunQuery,
  verifyFirebaseBearerToken,
  type FirestoreValue,
} from "../ayla/firestoreRest.server";
import {
  beginFirestoreTransaction,
  buildCreateWrite,
  buildUpdateWrite,
  commitFirestoreTransaction,
  getDocInTransaction,
  intVal,
  nullableStrVal,
  rollbackFirestoreTransaction,
  strListVal,
  strVal,
  tsVal,
  type FirestoreRestWrite,
} from "../money/firestoreTx.server";
import {
  MAX_PLACE_ACCURACY_M,
  canCancelSos,
  canResolveSos,
  defaultAlertPreferences,
  evaluatePlaceCrossing,
  evaluateSosRateLimit,
  resolveAudienceRecipients,
  resolveSosRecipients,
} from "./logic";
import type {
  AlertPreferences,
  PlaceAlertPref,
  SafetyGuardianLink,
  SafetyMemberBrief,
  SavedPlaceGeo,
  SosEvent,
} from "./types";

const idPattern = /^[a-zA-Z0-9_-]{1,128}$/;
const idSchema = z.string().regex(idPattern);

const triggerSosSchema = z.object({
  familyId: idSchema,
  note: z.string().max(200).optional(),
});

const sosActionSchema = z.object({
  familyId: idSchema,
  sosId: idSchema,
});

const checkInSchema = z.object({
  familyId: idSchema,
  placeId: idSchema.nullable().optional(),
  note: z.string().max(100).optional(),
});

const placeCheckSchema = z.object({
  familyId: idSchema,
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  accuracyM: z.number().finite().min(0).max(10000),
});

interface SafetyActor {
  uid: string;
  idToken: string;
  familyId: string;
  memberId: string;
  role: Role;
}

function jsonResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function nullableNumVal(n: number | null): FirestoreValue {
  return n === null ? { nullValue: null } : { doubleValue: n };
}

function makeDocId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "")}`.slice(0, 64);
}

async function authenticateSafetyActor(request: Request, familyId: string): Promise<SafetyActor> {
  const { uid, idToken } = await verifyFirebaseBearerToken(request.headers.get("authorization"));
  const memberIndex = await firestoreGetDoc(`families/${familyId}/memberByUid/${uid}`, idToken);
  if (!memberIndex || memberIndex.data["status"] !== "active") {
    throw new Error("forbidden");
  }
  const memberId = String(memberIndex.data["member_id"] ?? "");
  const role = String(memberIndex.data["role"] ?? "") as Role;
  if (!memberId || !["owner", "adult", "teen", "child"].includes(role)) {
    throw new Error("forbidden");
  }
  return { uid, idToken, familyId, memberId, role };
}

async function loadFamilyGraph(
  familyId: string,
  idToken: string,
): Promise<{
  members: SafetyMemberBrief[];
  guardians: SafetyGuardianLink[];
}> {
  const [memberDocs, guardianDocs] = await Promise.all([
    firestoreRunQuery(`families/${familyId}`, "members", idToken, { limit: 100 }),
    firestoreRunQuery(`families/${familyId}`, "guardians", idToken, { limit: 200 }),
  ]);

  const members: SafetyMemberBrief[] = memberDocs.map((d) => ({
    id: d.id,
    role: String(d.data["role"] ?? "adult") as Role,
    status: String(d.data["status"] ?? "removed") as SafetyMemberBrief["status"],
  }));

  const guardians: SafetyGuardianLink[] = guardianDocs
    .filter((d) => {
      const guardian = memberDocs.find((m) => m.id === d.data["guardian_member_id"]);
      return (
        guardian &&
        typeof d.data["assigned_by"] === "string" &&
        d.data["assigned_by"] !== guardian.data["user_id"]
      );
    })
    .map((d) => ({
      guardian_member_id: String(d.data["guardian_member_id"] ?? ""),
      child_member_id: String(d.data["child_member_id"] ?? ""),
    }));

  return { members, guardians };
}

async function loadAlertPreferencesMap(
  familyId: string,
  idToken: string,
): Promise<Record<string, AlertPreferences>> {
  const docs = await firestoreRunQuery(`families/${familyId}`, "alertPreferences", idToken, {
    limit: 100,
  });
  const out: Record<string, AlertPreferences> = {};
  for (const d of docs) {
    const rawPerPlace = (d.data["perPlace"] ?? {}) as Record<string, Record<string, unknown>>;
    const perPlace: Record<string, PlaceAlertPref> = {};
    for (const [pid, val] of Object.entries(rawPerPlace)) {
      if (val && typeof val === "object") {
        perPlace[pid] = {
          arrived: val["arrived"] !== false,
          left: val["left"] !== false,
        };
      }
    }
    const base = defaultAlertPreferences(d.id);
    out[d.id] = {
      ...base,
      sosEnabled: d.data["sosEnabled"] !== false,
      checkInsEnabled: d.data["checkInsEnabled"] !== false,
      placeAlertsEnabled: d.data["placeAlertsEnabled"] !== false,
      perPlace,
      updatedAt: typeof d.data["updatedAt"] === "string" ? d.data["updatedAt"] : null,
    };
  }
  return out;
}

function buildSafetyAuditWrite(params: {
  actor: SafetyActor;
  action:
    | "sos_triggered"
    | "sos_cancelled"
    | "sos_resolved"
    | "check_in_created"
    | "place_event_recorded";
  targetType: "sos_event" | "check_in" | "place_event";
  targetId: string;
  detail: string;
}): FirestoreRestWrite {
  const logId = makeDocId("slog");
  return buildCreateWrite(
    `families/${params.actor.familyId}/auditLog/${logId}`,
    {
      id: strVal(logId),
      family_id: strVal(params.actor.familyId),
      actor_user_id: strVal(params.actor.uid),
      actor_member_id: strVal(params.actor.memberId),
      action: strVal(params.action),
      source: strVal("safety"),
      target_type: strVal(params.targetType),
      target_id: strVal(params.targetId),
      detail: strVal(params.detail.slice(0, 120)),
    },
    ["created_at"],
  );
}

function buildAlertWrites(params: {
  familyId: string;
  kind: "sos" | "arrived" | "left" | "checked_in";
  subjectMemberId: string;
  placeId: string | null;
  sosId: string | null;
  checkInId: string | null;
  placeEventId: string | null;
  note: string;
  recipientMemberIds: string[];
}): { alertId: string; writes: FirestoreRestWrite[] } {
  const alertId = makeDocId("alt");
  const recipients = Array.from(new Set(params.recipientMemberIds)).slice(0, 25);
  const writes: FirestoreRestWrite[] = [
    buildCreateWrite(
      `families/${params.familyId}/alerts/${alertId}`,
      {
        kind: strVal(params.kind),
        subjectMemberId: strVal(params.subjectMemberId),
        placeId: nullableStrVal(params.placeId),
        sosId: nullableStrVal(params.sosId),
        checkInId: nullableStrVal(params.checkInId),
        placeEventId: nullableStrVal(params.placeEventId),
        note: strVal(params.note.slice(0, 200)),
        recipientMemberIds: strListVal(recipients),
      },
      ["createdAt"],
    ),
  ];

  for (const rId of recipients) {
    writes.push(
      buildCreateWrite(
        `families/${params.familyId}/alerts/${alertId}/alertRecipients/${rId}`,
        {
          memberId: strVal(rId),
          readAt: { nullValue: null },
        },
        [],
      ),
    );
  }
  return { alertId, writes };
}

async function readSharedCoordsIfSharing(
  actor: SafetyActor,
  transaction: string,
  forSos = false,
): Promise<{
  sharing: boolean;
  audience: Audience;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
}> {
  // Safety messages outlive consent and can reach non-viewers. Never copy youth fixes.
  if (actor.role === "child" || actor.role === "teen")
    return { sharing: false, audience: "guardians", lat: null, lng: null, accuracyM: null };
  const setting = await getDocInTransaction(
    `families/${actor.familyId}/locationSettings/${actor.memberId}`,
    transaction,
    actor.idToken,
  );
  const audienceRaw = String(setting?.data["audience"] ?? "family");
  const audience: Audience =
    audienceRaw === "adults" || audienceRaw === "guardians" ? audienceRaw : "family";

  if (!setting || setting.data["state"] !== "sharing") {
    return { sharing: false, audience, lat: null, lng: null, accuracyM: null };
  }

  const loc = await getDocInTransaction(
    `families/${actor.familyId}/memberLocations/${actor.memberId}`,
    transaction,
    actor.idToken,
  );
  if (forSos) {
    const stamp = Date.parse(String(loc?.data["updated_at"] ?? ""));
    const start = Date.parse(String(setting.data["updated_at"] ?? ""));
    const age = Date.now() - stamp;
    if (
      !(age >= 0 && age < 295000 && stamp >= start) ||
      !["family", "adults"].includes(String(audienceRaw)) ||
      loc?.data["audience"] !== audienceRaw ||
      loc.data["user_id"] !== actor.uid ||
      setting.data["user_id"] !== actor.uid
    ) {
      return { sharing: false, audience, lat: null, lng: null, accuracyM: null };
    }
  }
  const lat = typeof loc?.data["lat"] === "number" ? loc.data["lat"] : null;
  const lng = typeof loc?.data["lng"] === "number" ? loc.data["lng"] : null;
  const accuracyM = typeof loc?.data["accuracy_m"] === "number" ? loc.data["accuracy_m"] : null;

  if (
    lat === null ||
    lng === null ||
    accuracyM === null ||
    lat < -90 ||
    lat > 90 ||
    lng < -180 ||
    lng > 180 ||
    accuracyM < 0 ||
    accuracyM > 10000
  ) {
    return { sharing: true, audience, lat: null, lng: null, accuracyM: null };
  }

  return { sharing: true, audience, lat, lng, accuracyM };
}

async function handleTriggerSos(
  actor: SafetyActor,
  body: unknown,
  withoutFix = false,
): Promise<Response> {
  const parsed = triggerSosSchema.safeParse(body);
  if (!parsed.success) return jsonResponse(400, { code: "invalid_request" });
  const note = (parsed.data.note ?? "").trim().slice(0, 200);

  const { members, guardians } = await loadFamilyGraph(actor.familyId, actor.idToken);
  const recipients = resolveSosRecipients(members, guardians, {
    id: actor.memberId,
    role: actor.role,
    status: "active",
  });

  let attemptedFix = false;
  const tx = await beginFirestoreTransaction(actor.idToken);
  try {
    const rateDoc = await getDocInTransaction(
      `families/${actor.familyId}/sosRateLimits/${actor.memberId}`,
      tx,
      actor.idToken,
    );

    const nowMs = Date.now();
    const existingWindowMs =
      typeof rateDoc?.data["windowStart"] === "string"
        ? Date.parse(rateDoc.data["windowStart"])
        : Number.NaN;
    const existingCount = Number(rateDoc?.data["count"] ?? 0);
    const rateDecision = evaluateSosRateLimit(
      rateDoc && Number.isFinite(existingWindowMs)
        ? { windowStartMs: existingWindowMs, count: existingCount }
        : null,
      nowMs,
    );

    if (!rateDecision.allowed) {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      return jsonResponse(429, {
        code: "sos_rate_limited",
        retryAfterSec: rateDecision.retryAfterSec,
      });
    }

    // A location read is optional. Never delay a youth alert for a fix.
    const coords = withoutFix
      ? { lat: null, lng: null, accuracyM: null }
      : await readSharedCoordsIfSharing(actor, tx, true).catch(() => ({
          lat: null,
          lng: null,
          accuracyM: null,
        }));
    attemptedFix = coords.lat !== null;
    const sosId = makeDocId("sos");
    const audienceScope = actor.role === "child" || actor.role === "teen" ? "guardians" : "adults";

    const sosWrite = buildCreateWrite(
      `families/${actor.familyId}/sosEvents/${sosId}`,
      {
        memberId: strVal(actor.memberId),
        senderRole: strVal(actor.role),
        audienceScope: strVal(audienceScope),
        state: strVal("active"),
        lat: nullableNumVal(coords.lat),
        lng: nullableNumVal(coords.lng),
        accuracyM: nullableNumVal(coords.accuracyM),
        note: strVal(note),
        recipientMemberIds: strListVal(recipients),
        resolvedAt: { nullValue: null },
        resolvedBy: { nullValue: null },
      },
      ["createdAt"],
    );

    const rateWrite = rateDoc?.updateTime
      ? buildUpdateWrite(
          `families/${actor.familyId}/sosRateLimits/${actor.memberId}`,
          {
            memberId: strVal(actor.memberId),
            ...(rateDecision.resetWindow
              ? {}
              : { windowStart: tsVal(String(rateDoc.data["windowStart"])) }),
            count: intVal(rateDecision.nextCount),
            lastSosId: strVal(sosId),
          },
          rateDoc.updateTime,
          rateDecision.resetWindow ? ["windowStart", "updatedAt"] : ["updatedAt"],
        )
      : buildCreateWrite(
          `families/${actor.familyId}/sosRateLimits/${actor.memberId}`,
          {
            memberId: strVal(actor.memberId),
            count: intVal(1),
            lastSosId: strVal(sosId),
          },
          ["windowStart", "updatedAt"],
        );

    const { alertId, writes: alertWrites } = buildAlertWrites({
      familyId: actor.familyId,
      kind: "sos",
      subjectMemberId: actor.memberId,
      placeId: null,
      sosId,
      checkInId: null,
      placeEventId: null,
      note,
      recipientMemberIds: recipients,
    });

    const auditWrite = buildSafetyAuditWrite({
      actor,
      action: "sos_triggered",
      targetType: "sos_event",
      targetId: sosId,
      detail: coords.lat !== null ? "sos_with_location" : "sos_no_location",
    });

    await commitFirestoreTransaction(
      tx,
      [sosWrite, rateWrite, ...alertWrites, auditWrite],
      actor.idToken,
    );

    return jsonResponse(200, {
      ok: true,
      sosId,
      alertId,
      sharedLocation: coords.lat !== null,
      recipientCount: recipients.length,
    });
  } catch (err) {
    await rollbackFirestoreTransaction(tx, actor.idToken);
    // Retry only a definitively rejected write. A lost response might
    // already represent a committed SOS and must never trigger a second one.
    if (
      attemptedFix &&
      err instanceof Error &&
      ["tx_conflict", "forbidden"].includes(err.message)
    ) {
      return handleTriggerSos(actor, body, true);
    }
    throw err;
  }
}

async function handleSosStateChange(
  actor: SafetyActor,
  body: unknown,
  nextState: "cancelled" | "resolved",
): Promise<Response> {
  const parsed = sosActionSchema.safeParse(body);
  if (!parsed.success) return jsonResponse(400, { code: "invalid_request" });
  const { sosId } = parsed.data;

  const tx = await beginFirestoreTransaction(actor.idToken);
  try {
    const sosDoc = await getDocInTransaction(
      `families/${actor.familyId}/sosEvents/${sosId}`,
      tx,
      actor.idToken,
    );
    if (!sosDoc || !sosDoc.updateTime) {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      return jsonResponse(404, { code: "not_found" });
    }

    const sos: Pick<SosEvent, "memberId" | "state"> = {
      memberId: String(sosDoc.data["memberId"] ?? ""),
      state: String(sosDoc.data["state"] ?? "") as SosEvent["state"],
    };

    if (sos.state !== "active") {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      return jsonResponse(409, { code: "already_closed" });
    }

    if (nextState === "cancelled") {
      if (!canCancelSos(sos, actor.memberId)) {
        await rollbackFirestoreTransaction(tx, actor.idToken);
        return jsonResponse(403, { code: "forbidden" });
      }
    } else {
      let isGuardian = false;
      if (actor.role === "adult" && sos.memberId !== actor.memberId) {
        const gDoc = await getDocInTransaction(
          `families/${actor.familyId}/guardians/${actor.memberId}_${sos.memberId}`,
          tx,
          actor.idToken,
        );
        isGuardian =
          !!gDoc &&
          gDoc.data["guardian_member_id"] === actor.memberId &&
          gDoc.data["child_member_id"] === sos.memberId &&
          typeof gDoc.data["assigned_by"] === "string" &&
          gDoc.data["assigned_by"] !== actor.uid;
      }
      const listed = sosDoc.data["recipientMemberIds"];
      if (
        sos.memberId !== actor.memberId &&
        (!Array.isArray(listed) || !listed.includes(actor.memberId))
      ) {
        await rollbackFirestoreTransaction(tx, actor.idToken);
        return jsonResponse(403, { code: "forbidden" });
      }
      if (!canResolveSos(sos, actor.memberId, actor.role, isGuardian)) {
        await rollbackFirestoreTransaction(tx, actor.idToken);
        return jsonResponse(403, { code: "forbidden" });
      }
    }

    const updateWrite = buildUpdateWrite(
      `families/${actor.familyId}/sosEvents/${sosId}`,
      {
        state: strVal(nextState),
        resolvedBy: strVal(actor.memberId),
      },
      sosDoc.updateTime,
      ["resolvedAt"],
      ["state", "resolvedBy"],
    );

    const auditWrite = buildSafetyAuditWrite({
      actor,
      action: nextState === "cancelled" ? "sos_cancelled" : "sos_resolved",
      targetType: "sos_event",
      targetId: sosId,
      detail: `${nextState}:${actor.memberId}`,
    });

    await commitFirestoreTransaction(tx, [updateWrite, auditWrite], actor.idToken);
    return jsonResponse(200, { ok: true, sosId, state: nextState });
  } catch (err) {
    await rollbackFirestoreTransaction(tx, actor.idToken);
    throw err;
  }
}

async function handleCheckIn(actor: SafetyActor, body: unknown): Promise<Response> {
  const parsed = checkInSchema.safeParse(body);
  if (!parsed.success) return jsonResponse(400, { code: "invalid_request" });
  const note = (parsed.data.note ?? "").trim().slice(0, 100);
  const placeId =
    actor.role === "child" || actor.role === "teen" ? null : (parsed.data.placeId ?? null);

  const [{ members, guardians }, prefsByMember] = await Promise.all([
    loadFamilyGraph(actor.familyId, actor.idToken),
    loadAlertPreferencesMap(actor.familyId, actor.idToken),
  ]);

  const tx = await beginFirestoreTransaction(actor.idToken);
  try {
    if (placeId) {
      const placeDoc = await getDocInTransaction(
        `families/${actor.familyId}/savedPlaces/${placeId}`,
        tx,
        actor.idToken,
      );
      if (!placeDoc) {
        await rollbackFirestoreTransaction(tx, actor.idToken);
        return jsonResponse(404, { code: "place_not_found" });
      }
    }

    const coords = await readSharedCoordsIfSharing(actor, tx);
    const recipients = resolveAudienceRecipients({
      members,
      guardians,
      subject: { id: actor.memberId, role: actor.role, status: "active" },
      audience: coords.audience,
      prefsByMember,
      eventKind: "checked_in",
      placeId,
    });

    const checkInId = makeDocId("chk");
    const checkInWrite = buildCreateWrite(
      `families/${actor.familyId}/checkIns/${checkInId}`,
      {
        memberId: strVal(actor.memberId),
        placeId: nullableStrVal(placeId),
        lat: nullableNumVal(coords.lat),
        lng: nullableNumVal(coords.lng),
        accuracyM: nullableNumVal(coords.accuracyM),
        note: strVal(note),
        audience: strVal(coords.audience),
      },
      ["createdAt"],
    );

    const writes: FirestoreRestWrite[] = [checkInWrite];
    let alertId: string | null = null;
    if (recipients.length > 0) {
      const built = buildAlertWrites({
        familyId: actor.familyId,
        kind: "checked_in",
        subjectMemberId: actor.memberId,
        placeId,
        sosId: null,
        checkInId,
        placeEventId: null,
        note,
        recipientMemberIds: recipients,
      });
      alertId = built.alertId;
      writes.push(...built.writes);
    }

    writes.push(
      buildSafetyAuditWrite({
        actor,
        action: "check_in_created",
        targetType: "check_in",
        targetId: checkInId,
        detail: placeId ? `place:${placeId}` : "manual_safe",
      }),
    );

    await commitFirestoreTransaction(tx, writes, actor.idToken);
    return jsonResponse(200, {
      ok: true,
      checkInId,
      alertId,
      sharedLocation: coords.lat !== null,
      recipientCount: recipients.length,
    });
  } catch (err) {
    await rollbackFirestoreTransaction(tx, actor.idToken);
    throw err;
  }
}

async function handlePlaceCheck(actor: SafetyActor, body: unknown): Promise<Response> {
  const parsed = placeCheckSchema.safeParse(body);
  if (!parsed.success) return jsonResponse(400, { code: "invalid_request" });
  if (actor.role === "child" || actor.role === "teen")
    return jsonResponse(403, { code: "forbidden" });
  const { lat, lng, accuracyM } = parsed.data;

  // Ignore fixes with poor accuracy (>200m)
  if (accuracyM > MAX_PLACE_ACCURACY_M) {
    return jsonResponse(200, { ok: true, ignored: "poor_accuracy", events: [] });
  }

  const settingDoc = await firestoreGetDoc(
    `families/${actor.familyId}/locationSettings/${actor.memberId}`,
    actor.idToken,
  );
  if (!settingDoc || settingDoc.data["state"] !== "sharing") {
    return jsonResponse(200, { ok: true, ignored: "not_sharing", events: [] });
  }
  const audienceRaw = String(settingDoc.data["audience"] ?? "family");
  const audience: Audience =
    audienceRaw === "adults" || audienceRaw === "guardians" ? audienceRaw : "family";

  const [placeDocs, { members, guardians }, prefsByMember] = await Promise.all([
    firestoreRunQuery(`families/${actor.familyId}`, "savedPlaces", actor.idToken, { limit: 100 }),
    loadFamilyGraph(actor.familyId, actor.idToken),
    loadAlertPreferencesMap(actor.familyId, actor.idToken),
  ]);

  const places: SavedPlaceGeo[] = placeDocs
    .map((d) => ({
      id: d.id,
      name: String(d.data["name"] ?? ""),
      lat: Number(d.data["lat"]),
      lng: Number(d.data["lng"]),
      radius_m: Number(d.data["radius_m"] ?? 100),
    }))
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Number.isFinite(p.radius_m));

  const createdEvents: Array<{ eventId: string; placeId: string; kind: "arrived" | "left" }> = [];
  const nowMs = Date.now();

  for (const place of places) {
    const presenceId = `${actor.memberId}_${place.id}`;
    const tx = await beginFirestoreTransaction(actor.idToken);
    try {
      const presenceDoc = await getDocInTransaction(
        `families/${actor.familyId}/placePresence/${presenceId}`,
        tx,
        actor.idToken,
      );

      const prevStatus =
        presenceDoc &&
        (presenceDoc.data["status"] === "inside" || presenceDoc.data["status"] === "outside")
          ? (presenceDoc.data["status"] as "inside" | "outside")
          : null;
      const lastTransIso =
        typeof presenceDoc?.data["lastTransitionAt"] === "string"
          ? presenceDoc.data["lastTransitionAt"]
          : null;
      const lastTransitionAtMs = lastTransIso ? Date.parse(lastTransIso) : null;

      const decision = evaluatePlaceCrossing({
        place,
        lat,
        lng,
        accuracyM,
        prevStatus,
        lastTransitionAtMs:
          lastTransitionAtMs !== null && Number.isFinite(lastTransitionAtMs)
            ? lastTransitionAtMs
            : null,
        nowMs,
      });

      if (decision.action === "baseline" && decision.nextStatus) {
        const baselineWrite = buildCreateWrite(
          `families/${actor.familyId}/placePresence/${presenceId}`,
          {
            memberId: strVal(actor.memberId),
            placeId: strVal(place.id),
            status: strVal(decision.nextStatus),
            lastTransitionAt: { nullValue: null },
            lastEventId: { nullValue: null },
          },
          ["updatedAt"],
        );
        await commitFirestoreTransaction(tx, [baselineWrite], actor.idToken);
        continue;
      }

      if (
        decision.action === "transition" &&
        decision.nextStatus &&
        decision.eventKind &&
        presenceDoc?.updateTime
      ) {
        const eventId = makeDocId("pev");
        const presenceWrite = buildUpdateWrite(
          `families/${actor.familyId}/placePresence/${presenceId}`,
          {
            memberId: strVal(actor.memberId),
            placeId: strVal(place.id),
            status: strVal(decision.nextStatus),
            lastEventId: strVal(eventId),
          },
          presenceDoc.updateTime,
          ["lastTransitionAt", "updatedAt"],
        );

        const eventWrite = buildCreateWrite(
          `families/${actor.familyId}/placeEvents/${eventId}`,
          {
            memberId: strVal(actor.memberId),
            placeId: strVal(place.id),
            kind: strVal(decision.eventKind),
            audience: strVal(audience),
          },
          ["occurredAt"],
        );

        const recipients = resolveAudienceRecipients({
          members,
          guardians,
          subject: { id: actor.memberId, role: actor.role, status: "active" },
          audience,
          prefsByMember,
          eventKind: decision.eventKind,
          placeId: place.id,
        });

        const writes: FirestoreRestWrite[] = [presenceWrite, eventWrite];
        if (recipients.length > 0) {
          const built = buildAlertWrites({
            familyId: actor.familyId,
            kind: decision.eventKind,
            subjectMemberId: actor.memberId,
            placeId: place.id,
            sosId: null,
            checkInId: null,
            placeEventId: eventId,
            note: place.name.slice(0, 200),
            recipientMemberIds: recipients,
          });
          writes.push(...built.writes);
        }

        writes.push(
          buildSafetyAuditWrite({
            actor,
            action: "place_event_recorded",
            targetType: "place_event",
            targetId: eventId,
            detail: `${decision.eventKind}:${place.id}`,
          }),
        );

        await commitFirestoreTransaction(tx, writes, actor.idToken);
        createdEvents.push({ eventId, placeId: place.id, kind: decision.eventKind });
        continue;
      }

      await rollbackFirestoreTransaction(tx, actor.idToken);
    } catch (err) {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      const msg = err instanceof Error ? err.message : "";
      if (msg === "tx_conflict") continue;
      throw err;
    }
  }

  return jsonResponse(200, { ok: true, events: createdEvents });
}

export async function handleSafetyRequest(request: Request, pathname: string): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse(405, { code: "method_not_allowed" });
  }

  let body: Record<string, unknown>;
  try {
    const raw = (await request.json()) as unknown;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      return jsonResponse(400, { code: "invalid_request" });
    }
    body = raw as Record<string, unknown>;
  } catch {
    return jsonResponse(400, { code: "invalid_request" });
  }

  const famParsed = idSchema.safeParse(body["familyId"]);
  const authHeader = request.headers.get("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    return jsonResponse(401, { code: "unauthorized" });
  }
  if (!famParsed.success) {
    return jsonResponse(400, { code: "invalid_request" });
  }

  try {
    const actor = await authenticateSafetyActor(request, famParsed.data);

    switch (pathname) {
      case "/api/safety/sos/trigger":
        return await handleTriggerSos(actor, body);
      case "/api/safety/sos/cancel":
        return await handleSosStateChange(actor, body, "cancelled");
      case "/api/safety/sos/resolve":
        return await handleSosStateChange(actor, body, "resolved");
      case "/api/safety/check-in":
        return await handleCheckIn(actor, body);
      case "/api/safety/place-check":
        return await handlePlaceCheck(actor, body);
      default:
        return jsonResponse(404, { code: "not_found" });
    }
  } catch (err) {
    const code = err instanceof Error ? err.message : "server_error";
    if (code === "unauthorized") return jsonResponse(401, { code: "unauthorized" });
    if (code === "forbidden") return jsonResponse(403, { code: "forbidden" });
    if (code === "tx_conflict") return jsonResponse(409, { code: "tx_conflict" });
    if (code === "firestore_rejected") return jsonResponse(400, { code: "rejected" });
    return jsonResponse(500, { code: "server_error" });
  }
}
