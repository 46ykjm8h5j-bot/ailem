import {
  collection,
  doc,
  getDocFromServer as getDoc,
  getDocsFromServer as getDocs,
  limit,
  query,
  where,
  type DocumentData,
} from "firebase/firestore";
import { z } from "zod";
import { auth, db, handleFirestoreError, OperationType } from "@/integrations/firebase/firebase";
import type { HistoryResult, TripSummary } from "./history";
import { isAdultLocationViewer, mayEnableLocation } from "./rules";

const historyInputSchema = z.object({
  memberId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
  days: z.union([z.literal(7), z.literal(30)]),
  offset: z.number().int().min(0).max(50000),
});

function mapTripSummary(id: string, d: DocumentData, places: Map<string, string>): TripSummary {
  const startPlaceId = typeof d["start_place_id"] === "string" ? d["start_place_id"] : null;
  const endPlaceId = typeof d["end_place_id"] === "string" ? d["end_place_id"] : null;
  return {
    id,
    status: d["status"] === "active" ? "active" : "completed",
    startedAt: String(d["started_at"] ?? ""),
    endedAt: typeof d["ended_at"] === "string" ? d["ended_at"] : null,
    startPlace: startPlaceId ? (places.get(startPlaceId) ?? null) : null,
    endPlace: endPlaceId ? (places.get(endPlaceId) ?? null) : null,
    startLat: Number(d["start_lat"] ?? 0),
    startLng: Number(d["start_lng"] ?? 0),
    endLat: typeof d["end_lat"] === "number" ? d["end_lat"] : null,
    endLng: typeof d["end_lng"] === "number" ? d["end_lng"] : null,
    distance: Number(d["distance_m"] ?? 0),
    duration: typeof d["duration_s"] === "number" ? d["duration_s"] : null,
    averageSpeed: typeof d["avg_speed_mps"] === "number" ? d["avg_speed_mps"] : null,
    maxSpeed: Number(d["max_speed_mps"] ?? 0),
    reason: typeof d["ended_reason"] === "string" ? d["ended_reason"] : null,
  };
}

export async function readHistory(
  input: z.infer<typeof historyInputSchema>,
): Promise<HistoryResult> {
  const parsed = historyInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false };
  const { memberId, days, offset } = parsed.data;

  await auth.authStateReady();
  const uid = auth.currentUser?.uid;
  if (!uid) return { ok: false };

  let profileSnap;
  try {
    profileSnap = await getDoc(doc(db, "profiles", uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `profiles/${uid}`);
  }
  const familyId = profileSnap?.exists() ? profileSnap.data()["family_id"] : null;
  if (typeof familyId !== "string" || !familyId) return { ok: false };

  let idxSnap;
  let targetMemberSnap;
  try {
    [idxSnap, targetMemberSnap] = await Promise.all([
      getDoc(doc(db, "families", familyId, "memberByUid", uid)),
      getDoc(doc(db, "families", familyId, "members", memberId)),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `families/${familyId}/members/${memberId}`);
  }
  if (!idxSnap?.exists() || idxSnap.data()["status"] !== "active") return { ok: false };
  if (
    !targetMemberSnap?.exists() ||
    targetMemberSnap.data()["status"] !== "active" ||
    !mayEnableLocation(String(targetMemberSnap.data()["role"] ?? ""))
  ) {
    return { ok: false };
  }

  const meId = String(idxSnap.data()["member_id"]);
  const isAdult = isAdultLocationViewer(String(idxSnap.data()["role"] ?? ""));
  if (memberId !== meId && !isAdult) return { ok: false };
  const tripsCol = collection(db, "families", familyId, "trips");

  let placesSnap;
  let tripSnaps;
  try {
    const filters = [where("member_id", "==", memberId)];
    if (memberId !== meId) {
      const setting = (
        await getDoc(doc(db, "families", familyId, "locationSettings", memberId))
      ).data();
      if (!setting || setting["state"] !== "sharing" || !setting["history_enabled"])
        return { ok: false };
      filters.push(where("audience", "==", setting["audience"]));
      if (setting["grant_at"]) filters.push(where("sharing_at", "==", setting["updated_at"]));
    }
    placesSnap = await getDocs(
      query(collection(db, "families", familyId, "savedPlaces"), limit(100)),
    );
    tripSnaps = [await getDocs(query(tripsCol, ...filters, limit(501)))];
  } catch (error) {
    if ((error as { code?: string }).code === "permission-denied") return { ok: false };
    throw error;
  }

  const placeNames = new Map<string, string>(
    placesSnap.docs.map((p) => [p.id, String(p.data()["name"] ?? "")]),
  );

  const byId = new Map<string, DocumentData>();
  for (const snap of tripSnaps) {
    if (!snap) continue;
    for (const d of snap.docs) {
      if (d.data()["member_id"] === memberId) {
        byId.set(d.id, d.data());
      }
    }
  }

  const cutoffMs = Date.now() - days * 86400000;
  const weekCutoffMs = Date.now() - 7 * 86400000;

  const allMemberTrips = [...byId.entries()]
    .map(([id, data]) => ({ id, data, startedMs: Date.parse(String(data["started_at"] ?? "")) }))
    .filter((t) => Number.isFinite(t.startedMs))
    .sort((a, b) => b.startedMs - a.startedMs || a.id.localeCompare(b.id));

  const weeklyRows = allMemberTrips.filter((t) => t.startedMs >= weekCutoffMs);
  const cappedWeek = weeklyRows.slice(0, 500);
  const ranged = allMemberTrips.filter((t) => t.startedMs >= cutoffMs);
  const page = ranged.slice(offset, offset + 50);

  return {
    ok: true,
    more: ranged.length > offset + 50,
    week: {
      count: cappedWeek.length,
      distance: cappedWeek.reduce((n, r) => n + Number(r.data["distance_m"] ?? 0), 0),
      duration: cappedWeek.reduce(
        (n, r) =>
          n + (typeof r.data["duration_s"] === "number" ? (r.data["duration_s"] as number) : 0),
        0,
      ),
      partial: weeklyRows.length > 500,
    },
    trips: page.map((t) => mapTripSummary(t.id, t.data, placeNames)),
  };
}
