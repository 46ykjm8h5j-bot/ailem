import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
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
import type {
  LocationAudience,
  LocationSettingRow,
  MemberLocationRow,
  PlaceKind,
  SavedPlaceRow,
} from "@/integrations/firebase/types";
import { distanceM, tripStarts, tripStats, tripStops, type Fix } from "./geo";
import { effectiveSharing, isAdultLocationViewer, mayEnableLocation } from "./rules";
import { notifyPlaceCheckApi } from "@/features/safety/api";

export type MapMember = {
  id: string;
  name: string;
  role: string;
  status: string;
  lat: number | null;
  lng: number | null;
  accuracy: number | null;
  updatedAt: string | null;
};

export type MapData =
  | {
      ok: true;
      serverNow: string;
      meId: string;
      familyId: string;
      settings: {
        state: "off" | "sharing" | "paused";
        audience: "family" | "adults" | "guardians";
        pausedUntil: string | null;
        history: boolean;
      };
      viewers: string[];
      guardians: string[];
      members: MapMember[];
      places: SavedPlaceRow[];
    }
  | { ok: false };

const fixBuffer = new Map<string, Fix[]>();
const activeTripByMember = new Map<string, { id: string; startedAt: string; fixes: Fix[] }>();

function mapLocationSetting(memberId: string, d: DocumentData): LocationSettingRow {
  return {
    member_id: memberId,
    family_id: String(d["family_id"] ?? ""),
    user_id: String(d["user_id"] ?? ""),
    state: (d["state"] ?? "off") as LocationSettingRow["state"],
    audience: (d["audience"] ?? "adults") as LocationAudience,
    paused_until: typeof d["paused_until"] === "string" ? d["paused_until"] : null,
    history_enabled: d["history_enabled"] !== false,
    created_at: tsToIsoRequired(d["created_at"]),
    updated_at: tsToIsoRequired(d["updated_at"]),
  };
}

function mapMemberLocation(memberId: string, d: DocumentData): MemberLocationRow {
  return {
    member_id: memberId,
    family_id: String(d["family_id"] ?? ""),
    user_id: String(d["user_id"] ?? ""),
    lat: Number(d["lat"]),
    lng: Number(d["lng"]),
    accuracy_m: Number(d["accuracy_m"]),
    speed_mps: typeof d["speed_mps"] === "number" ? d["speed_mps"] : null,
    audience: (d["audience"] ?? "adults") as LocationAudience,
    updated_at: tsToIsoRequired(d["updated_at"]),
  };
}

function mapSavedPlace(id: string, d: DocumentData): SavedPlaceRow {
  return {
    id,
    family_id: String(d["family_id"] ?? ""),
    created_by: String(d["created_by"] ?? ""),
    name: String(d["name"] ?? ""),
    kind: (d["kind"] ?? "other") as PlaceKind,
    lat: Number(d["lat"]),
    lng: Number(d["lng"]),
    radius_m: Number(d["radius_m"]),
    address_text: typeof d["address_text"] === "string" ? d["address_text"] : "",
    created_at: tsToIsoRequired(d["created_at"]),
    updated_at: tsToIsoRequired(d["updated_at"]),
  };
}

async function resolveMyFamily() {
  await auth.authStateReady();
  const uid = auth.currentUser?.uid;
  if (!uid) return null;

  let profileSnap;
  try {
    profileSnap = await getDoc(doc(db, "profiles", uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `profiles/${uid}`);
  }
  if (!profileSnap.exists()) return null;
  const familyId = profileSnap.data()["family_id"];
  if (typeof familyId !== "string" || !familyId) return null;

  let idxSnap;
  try {
    idxSnap = await getDoc(doc(db, "families", familyId, "memberByUid", uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `families/${familyId}/memberByUid/${uid}`);
  }
  if (!idxSnap.exists() || idxSnap.data()["status"] !== "active") return null;

  return {
    uid,
    familyId,
    meId: String(idxSnap.data()["member_id"]),
    role: String(idxSnap.data()["role"]),
  };
}

export async function readMap(
  input: {
    audience?: "family" | "adults" | "guardians";
  } = {},
): Promise<MapData> {
  const ctx = await resolveMyFamily();
  if (!ctx) return { ok: false };
  const { familyId, meId, role } = ctx;
  const isAdult = isAdultLocationViewer(role);

  let membersSnap;
  let guardiansSnap;
  let placesSnap;
  try {
    [membersSnap, guardiansSnap, placesSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, "families", familyId, "members"),
          where("status", "==", "active"),
          limit(200),
        ),
      ),
      getDocs(query(collection(db, "families", familyId, "guardians"), limit(200))),
      getDocs(query(collection(db, "families", familyId, "savedPlaces"), limit(200))),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `families/${familyId}/members`);
  }

  const members = membersSnap.docs
    .map((d) => ({
      id: d.id,
      display_name: String(d.data()["display_name"] ?? ""),
      role: String(d.data()["role"] ?? "adult"),
      created_at: tsToIso(d.data()["created_at"]) ?? "",
    }))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));

  const guardians = guardiansSnap.docs.map((d) => ({
    guardian_member_id: String(d.data()["guardian_member_id"]),
    child_member_id: String(d.data()["child_member_id"]),
  }));

  const places = placesSnap.docs
    .map((d) => mapSavedPlace(d.id, d.data()))
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));

  const myWards = isAdult
    ? guardians.filter((g) => g.guardian_member_id === meId).map((g) => g.child_member_id)
    : [];

  let ownSettingSnap;
  let ownLocSnap;
  let famSettingsSnap;
  let famLocsSnap;
  let adultSettingsSnap;
  let adultLocsSnap;

  try {
    [ownSettingSnap, ownLocSnap, famSettingsSnap, famLocsSnap, adultSettingsSnap, adultLocsSnap] =
      await Promise.all([
        getDoc(doc(db, "families", familyId, "locationSettings", meId)),
        getDoc(doc(db, "families", familyId, "memberLocations", meId)),
        isAdult
          ? getDocs(
              query(
                collection(db, "families", familyId, "locationSettings"),
                where("audience", "==", "family"),
                limit(200),
              ),
            )
          : Promise.resolve(null),
        isAdult
          ? getDocs(
              query(
                collection(db, "families", familyId, "memberLocations"),
                where("audience", "==", "family"),
                limit(200),
              ),
            )
          : Promise.resolve(null),
        isAdult
          ? getDocs(
              query(
                collection(db, "families", familyId, "locationSettings"),
                where("audience", "==", "adults"),
                limit(200),
              ),
            )
          : Promise.resolve(null),
        isAdult
          ? getDocs(
              query(
                collection(db, "families", familyId, "memberLocations"),
                where("audience", "==", "adults"),
                limit(200),
              ),
            )
          : Promise.resolve(null),
      ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `families/${familyId}/memberLocations`);
  }

  const settingsMap = new Map<string, LocationSettingRow>();
  const locMap = new Map<string, MemberLocationRow>();

  if (ownSettingSnap.exists()) {
    settingsMap.set(meId, mapLocationSetting(meId, ownSettingSnap.data()));
  }
  if (ownLocSnap.exists()) {
    locMap.set(meId, mapMemberLocation(meId, ownLocSnap.data()));
  }
  if (famSettingsSnap) {
    for (const d of famSettingsSnap.docs) {
      settingsMap.set(d.id, mapLocationSetting(d.id, d.data()));
    }
  }
  if (famLocsSnap) {
    for (const d of famLocsSnap.docs) {
      locMap.set(d.id, mapMemberLocation(d.id, d.data()));
    }
  }
  if (adultSettingsSnap) {
    for (const d of adultSettingsSnap.docs) {
      settingsMap.set(d.id, mapLocationSetting(d.id, d.data()));
    }
  }
  if (adultLocsSnap) {
    for (const d of adultLocsSnap.docs) {
      locMap.set(d.id, mapMemberLocation(d.id, d.data()));
    }
  }

  if (isAdult && myWards.length > 0) {
    try {
      const wardDocs = await Promise.all(
        myWards.flatMap((wardId) => [
          getDoc(doc(db, "families", familyId, "locationSettings", wardId)).catch(() => null),
          getDoc(doc(db, "families", familyId, "memberLocations", wardId)).catch(() => null),
        ]),
      );
      for (let i = 0; i < myWards.length; i++) {
        const wardId = myWards[i]!;
        const sSnap = wardDocs[i * 2];
        const lSnap = wardDocs[i * 2 + 1];
        if (sSnap?.exists()) settingsMap.set(wardId, mapLocationSetting(wardId, sSnap.data()));
        if (lSnap?.exists()) locMap.set(wardId, mapMemberLocation(wardId, lSnap.data()));
      }
    } catch {
      /* Ignore unreadable ward entries when audience is restricted */
    }
  }

  const nowMs = Date.now();
  const s = settingsMap.get(meId);
  const youth = role === "child" || role === "teen";
  const guardianIds = guardians
    .filter((g) => g.child_member_id === meId)
    .map((g) => g.guardian_member_id);
  const audience = input.audience ?? s?.audience ?? (youth ? "guardians" : "adults");
  const viewers = members.filter(
    (m) =>
      m.id !== meId &&
      (guardianIds.includes(m.id) ||
        (!youth &&
          isAdultLocationViewer(m.role) &&
          (audience === "family" || audience === "adults"))),
  );

  return {
    ok: true,
    serverNow: new Date(nowMs).toISOString(),
    meId,
    familyId,
    settings: {
      state: s?.state ?? "off",
      audience: s?.audience ?? (youth ? "guardians" : "adults"),
      pausedUntil: s?.paused_until ?? null,
      history: s?.history_enabled ?? true,
    },
    viewers: viewers.map((v) => v.id),
    guardians: guardianIds,
    members: members.map((m) => {
      const canInspectMember = isAdult || m.id === meId;
      const setting = canInspectMember ? settingsMap.get(m.id) : undefined;
      const isPaused =
        setting?.state === "paused" &&
        setting.paused_until !== null &&
        Date.parse(setting.paused_until) > nowMs;
      const isSharing =
        setting !== undefined && effectiveSharing(setting.state, setting.paused_until, nowMs);
      const status = isPaused ? "paused" : isSharing ? "sharing" : "not_shared";
      const p =
        canInspectMember && mayEnableLocation(m.role) && isSharing ? locMap.get(m.id) : undefined;
      return {
        id: m.id,
        name: m.display_name,
        role: m.role,
        status,
        lat: p?.lat ?? null,
        lng: p?.lng ?? null,
        accuracy: p?.accuracy_m ?? null,
        updatedAt: p?.updated_at ?? null,
      };
    }),
    places,
  };
}

const sharingSchema = z.object({
  state: z.enum(["off", "sharing", "paused"]),
  audience: z.enum(["family", "adults", "guardians"]).optional(),
  pausedUntil: z.string().datetime().optional(),
  history: z.boolean().optional(),
});

export async function setSharing(input: z.infer<typeof sharingSchema>): Promise<{ ok: boolean }> {
  const parsed = sharingSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const data = parsed.data;
  const ctx = await resolveMyFamily();
  if (!ctx || !mayEnableLocation(ctx.role)) return { ok: false };

  const settingRef = doc(db, "families", ctx.familyId, "locationSettings", ctx.meId);
  const locRef = doc(db, "families", ctx.familyId, "memberLocations", ctx.meId);
  const path = `families/${ctx.familyId}/locationSettings/${ctx.meId}`;

  let existingSnap;
  let existingLocSnap;
  try {
    [existingSnap, existingLocSnap] = await Promise.all([getDoc(settingRef), getDoc(locRef)]);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }

  const prev = existingSnap.exists() ? existingSnap.data() : null;
  const isYouth = ctx.role === "child" || ctx.role === "teen";
  const defaultAudience: LocationAudience = isYouth ? "guardians" : "adults";
  const requestedAudience = isYouth && data.audience === "family" ? "guardians" : data.audience;
  const nextAudience: LocationAudience =
    requestedAudience ?? (prev?.["audience"] as LocationAudience | undefined) ?? defaultAudience;
  const nextHistory =
    data.history !== undefined ? data.history : prev?.["history_enabled"] !== false;
  const nextPausedUntil = data.state === "paused" ? (data.pausedUntil ?? null) : null;

  const batch = writeBatch(db);
  if (existingSnap.exists()) {
    batch.update(settingRef, {
      state: data.state,
      audience: nextAudience,
      paused_until: nextPausedUntil,
      history_enabled: nextHistory,
      updated_at: serverTimestamp(),
    });
  } else {
    batch.set(settingRef, {
      member_id: ctx.meId,
      family_id: ctx.familyId,
      user_id: ctx.uid,
      state: data.state,
      audience: nextAudience,
      paused_until: nextPausedUntil,
      history_enabled: nextHistory,
      created_at: serverTimestamp(),
      updated_at: serverTimestamp(),
    });
  }

  if (data.state !== "sharing") {
    batch.delete(locRef);
  } else if (existingLocSnap.exists()) {
    batch.update(locRef, {
      audience: nextAudience,
      updated_at: serverTimestamp(),
    });
  }

  const prevState = prev ? String(prev["state"] ?? "off") : null;
  if (prevState !== data.state) {
    const logId = crypto.randomUUID();
    batch.set(doc(db, "families", ctx.familyId, "auditLog", logId), {
      id: logId,
      family_id: ctx.familyId,
      actor_user_id: ctx.uid,
      actor_member_id: ctx.meId,
      action: "sharing_changed",
      source: "location",
      target_type: "location_setting",
      target_id: ctx.meId,
      detail: `${prevState ?? "none"}->${data.state}:${nextAudience}`.slice(0, 120),
      created_at: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return { ok: true };
}

const fixSchema = z.object({
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  accuracy: z.number().finite().positive().max(5000),
  speed: z.number().finite().min(0).max(100).optional(),
});

export async function sendLocation(input: z.infer<typeof fixSchema>): Promise<{ ok: boolean }> {
  const parsed = fixSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const data = parsed.data;
  const ctx = await resolveMyFamily();
  if (!ctx || !mayEnableLocation(ctx.role)) return { ok: false };

  const settingRef = doc(db, "families", ctx.familyId, "locationSettings", ctx.meId);
  let settingSnap;
  try {
    settingSnap = await getDoc(settingRef);
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.GET,
      `families/${ctx.familyId}/locationSettings/${ctx.meId}`,
    );
  }
  if (!settingSnap.exists()) return { ok: false };
  const s = mapLocationSetting(ctx.meId, settingSnap.data());
  const now = Date.now();
  if (!effectiveSharing(s.state, s.paused_until, now)) return { ok: false };

  // Ensure Firestore locationSettings.state == 'sharing' before writing memberLocations
  if (s.state !== "sharing") {
    try {
      const logId = crypto.randomUUID();
      const resumeBatch = writeBatch(db);
      resumeBatch.update(settingRef, {
        state: "sharing",
        paused_until: null,
        updated_at: serverTimestamp(),
      });
      resumeBatch.set(doc(db, "families", ctx.familyId, "auditLog", logId), {
        id: logId,
        family_id: ctx.familyId,
        actor_user_id: ctx.uid,
        actor_member_id: ctx.meId,
        action: "sharing_changed",
        source: "location",
        target_type: "location_setting",
        target_id: ctx.meId,
        detail: `${s.state}->sharing:${s.audience}`.slice(0, 120),
        created_at: serverTimestamp(),
      });
      await resumeBatch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `families/${ctx.familyId}/locationSettings/${ctx.meId}`,
      );
    }
  }

  const locPath = `families/${ctx.familyId}/memberLocations/${ctx.meId}`;
  try {
    await setDoc(doc(db, "families", ctx.familyId, "memberLocations", ctx.meId), {
      member_id: ctx.meId,
      family_id: ctx.familyId,
      user_id: ctx.uid,
      lat: data.lat,
      lng: data.lng,
      accuracy_m: data.accuracy,
      speed_mps: data.speed ?? null,
      audience: s.audience,
      updated_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, locPath);
  }

  // Server-side place arrival/departure evaluation (best-effort; never alters trips or blocks fixes)
  void notifyPlaceCheckApi(ctx.familyId, data.lat, data.lng, data.accuracy).catch(() => {});

  if (s.history_enabled) {
    const fix: Fix = { lat: data.lat, lng: data.lng, accuracy: data.accuracy, at: now };
    const key = `${ctx.familyId}:${ctx.meId}`;
    const history = fixBuffer.get(key) ?? [];
    history.push(fix);
    const trimmed = history.filter((f) => now - f.at <= 15 * 60 * 1000).slice(-60);
    fixBuffer.set(key, trimmed);

    const active = activeTripByMember.get(key);
    if (!active && tripStarts(trimmed, now)) {
      const tripId = crypto.randomUUID();
      const first = trimmed[0] ?? fix;
      const startedAt = new Date(first.at).toISOString();
      const stats = tripStats(trimmed);
      activeTripByMember.set(key, { id: tripId, startedAt, fixes: [...trimmed] });
      try {
        await setDoc(doc(db, "families", ctx.familyId, "trips", tripId), {
          id: tripId,
          family_id: ctx.familyId,
          member_id: ctx.meId,
          user_id: ctx.uid,
          status: "active",
          started_at: startedAt,
          ended_at: null,
          start_place_id: null,
          end_place_id: null,
          start_lat: first.lat,
          start_lng: first.lng,
          end_lat: fix.lat,
          end_lng: fix.lng,
          distance_m: Math.max(0, stats.distance),
          duration_s: Math.max(0, Math.round(stats.duration)),
          avg_speed_mps: stats.avgSpeed,
          max_speed_mps: stats.maxSpeed,
          ended_reason: null,
          audience: s.audience,
          created_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.CREATE,
          `families/${ctx.familyId}/trips/${tripId}`,
        );
      }
    } else if (active) {
      active.fixes.push(fix);
      const stats = tripStats(active.fixes);
      const stopped = tripStops(active.fixes, now);
      const prevFix = active.fixes[active.fixes.length - 2];
      const movedEnough = prevFix
        ? distanceM(prevFix.lat, prevFix.lng, fix.lat, fix.lng) >= 10
        : true;
      if (stopped || movedEnough) {
        try {
          await setDoc(
            doc(db, "families", ctx.familyId, "trips", active.id),
            {
              status: stopped ? "completed" : "active",
              ended_at: stopped ? new Date(now).toISOString() : null,
              end_lat: fix.lat,
              end_lng: fix.lng,
              distance_m: Math.max(0, stats.distance),
              duration_s: Math.max(0, Math.round(stats.duration)),
              avg_speed_mps: stats.avgSpeed,
              max_speed_mps: stats.maxSpeed,
              ended_reason: stopped ? "stopped" : null,
              audience: s.audience,
            },
            { merge: true },
          );
          if (stopped) activeTripByMember.delete(key);
        } catch (error) {
          handleFirestoreError(
            error,
            OperationType.UPDATE,
            `families/${ctx.familyId}/trips/${active.id}`,
          );
        }
      }
    }
  }

  return { ok: true };
}

const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

export const savedPlaceSchema = z.object({
  id: idSchema.optional(),
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["home", "school", "work", "other"]),
  lat: z.number().finite().min(-90).max(90),
  lng: z.number().finite().min(-180).max(180),
  radius_m: z.number().finite().min(50).max(500),
  address_text: z.string().trim().max(240).default(""),
});

export async function saveSavedPlace(
  input: z.infer<typeof savedPlaceSchema>,
): Promise<{ ok: true; id: string } | { ok: false; error: "invalid" | "forbidden" | "save" }> {
  const parsed = savedPlaceSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const data = parsed.data;
  const ctx = await resolveMyFamily();
  if (!ctx || !isAdultLocationViewer(ctx.role)) return { ok: false, error: "forbidden" };

  const placeId = data.id ?? crypto.randomUUID();
  const path = `families/${ctx.familyId}/savedPlaces/${placeId}`;
  const ref = doc(db, "families", ctx.familyId, "savedPlaces", placeId);

  try {
    if (data.id) {
      await updateDoc(ref, {
        name: data.name,
        kind: data.kind,
        lat: data.lat,
        lng: data.lng,
        radius_m: Math.round(data.radius_m),
        address_text: data.address_text,
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: placeId,
        family_id: ctx.familyId,
        created_by: ctx.uid,
        name: data.name,
        kind: data.kind,
        lat: data.lat,
        lng: data.lng,
        radius_m: Math.round(data.radius_m),
        address_text: data.address_text,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
    return { ok: true, id: placeId };
  } catch (error) {
    handleFirestoreError(error, data.id ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteSavedPlace(
  placeId: string,
): Promise<{ ok: boolean; error?: "invalid" | "forbidden" | "save" }> {
  const parsed = idSchema.safeParse(placeId);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const ctx = await resolveMyFamily();
  if (!ctx || !isAdultLocationViewer(ctx.role)) return { ok: false, error: "forbidden" };

  const path = `families/${ctx.familyId}/savedPlaces/${parsed.data}`;
  try {
    await deleteDoc(doc(db, "families", ctx.familyId, "savedPlaces", parsed.data));
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
