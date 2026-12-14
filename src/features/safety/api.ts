import { useEffect, useMemo, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  limit,
  onSnapshot,
  or,
  and,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
} from "firebase/firestore";
import { auth, db, handleFirestoreError, OperationType } from "@/integrations/firebase/firebase";
import type { FamilyRole as Role } from "@/integrations/firebase/types";
import { defaultAlertPreferences } from "./logic";
import type {
  AlertPreferences,
  BloodType,
  EmergencyContact,
  EmergencyContactVisibility,
  EmergencyInfo,
  PlaceAlertPref,
  SafetyAlert,
  SafetyGuardianLink,
  SavedPlaceGeo,
  SosEvent,
  SosReceipt,
} from "./types";

function tsToIso(val: unknown): string | null {
  if (!val) return null;
  if (typeof val === "string") return val;
  if (
    typeof val === "object" &&
    "toDate" in val &&
    typeof (val as { toDate: () => Date }).toDate === "function"
  ) {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

export type SafetyApiResult<T = Record<string, unknown>> =
  ({ ok: true } & T) | { ok: false; code: string; retryAfterSec?: number };

async function postSafetyApi<T extends Record<string, unknown>>(
  path: string,
  payload: Record<string, unknown>,
): Promise<SafetyApiResult<T>> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, code: "offline" };
  }
  const user = auth.currentUser;
  if (!user) return { ok: false, code: "unauthorized" };
  let token: string;
  try {
    token = await user.getIdToken();
  } catch {
    return { ok: false, code: "offline" };
  }

  try {
    const res = await fetch(path, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        code: typeof json["code"] === "string" ? json["code"] : "server_error",
        ...(typeof json["retryAfterSec"] === "number"
          ? { retryAfterSec: json["retryAfterSec"] }
          : {}),
      };
    }
    return { ok: true, ...(json as T) };
  } catch {
    return { ok: false, code: "offline" };
  }
}

export function triggerSosApi(familyId: string, note: string) {
  return postSafetyApi<{
    sosId: string;
    alertId: string;
    sharedLocation: boolean;
    recipientCount: number;
  }>("/api/safety/sos/trigger", {
    familyId,
    note: note.trim().slice(0, 200),
  });
}

export function cancelSosApi(familyId: string, sosId: string) {
  return postSafetyApi<{ sosId: string; state: "cancelled" }>("/api/safety/sos/cancel", {
    familyId,
    sosId,
  });
}

export function resolveSosApi(familyId: string, sosId: string) {
  return postSafetyApi<{ sosId: string; state: "resolved" }>("/api/safety/sos/resolve", {
    familyId,
    sosId,
  });
}

export function sendCheckInApi(familyId: string, placeId: string | null, note: string) {
  return postSafetyApi<{
    checkInId: string;
    alertId: string | null;
    sharedLocation: boolean;
    recipientCount: number;
  }>("/api/safety/check-in", {
    familyId,
    placeId,
    note: note.trim().slice(0, 100),
  });
}

export function notifyPlaceCheckApi(familyId: string, lat: number, lng: number, accuracyM: number) {
  return postSafetyApi<{
    events: Array<{ eventId: string; placeId: string; kind: "arrived" | "left" }>;
  }>("/api/safety/place-check", {
    familyId,
    lat,
    lng,
    accuracyM,
  });
}

export async function acknowledgeSosReceipt(
  familyId: string,
  sosId: string,
  sosMemberId: string,
  myMemberId: string,
): Promise<{ ok: boolean; code?: string }> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return { ok: false, code: "offline" };
  }
  const receiptId = `${sosId}_${myMemberId}`;
  const path = `families/${familyId}/sosReceipts/${receiptId}`;
  try {
    await setDoc(doc(db, "families", familyId, "sosReceipts", receiptId), {
      sosId,
      memberId: myMemberId,
      sosMemberId,
      seenAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
    return { ok: false, code: "error" };
  }
}

export async function markAlertRead(
  familyId: string,
  alertId: string,
  myMemberId: string,
): Promise<{ ok: boolean }> {
  const path = `families/${familyId}/alerts/${alertId}/alertRecipients/${myMemberId}`;
  try {
    await updateDoc(
      doc(db, "families", familyId, "alerts", alertId, "alertRecipients", myMemberId),
      { readAt: serverTimestamp() },
    );
    return { ok: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
    return { ok: false };
  }
}

export async function saveAlertPreferencesClient(
  familyId: string,
  memberId: string,
  prefs: Pick<
    AlertPreferences,
    "sosEnabled" | "checkInsEnabled" | "placeAlertsEnabled" | "perPlace"
  >,
): Promise<{ ok: boolean }> {
  const path = `families/${familyId}/alertPreferences/${memberId}`;
  const sanitizedPerPlace: Record<string, PlaceAlertPref> = {};
  for (const [k, v] of Object.entries(prefs.perPlace).slice(0, 50)) {
    sanitizedPerPlace[k] = { arrived: Boolean(v.arrived), left: Boolean(v.left) };
  }
  try {
    await setDoc(doc(db, "families", familyId, "alertPreferences", memberId), {
      memberId,
      sosEnabled: Boolean(prefs.sosEnabled),
      checkInsEnabled: Boolean(prefs.checkInsEnabled),
      placeAlertsEnabled: Boolean(prefs.placeAlertsEnabled),
      perPlace: sanitizedPerPlace,
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return { ok: false };
  }
}

export async function saveEmergencyContactClient(
  familyId: string,
  createdByMemberId: string,
  input: {
    id?: string;
    name: string;
    relation: string;
    phone: string;
    memberVisibility: EmergencyContactVisibility;
  },
): Promise<{ ok: boolean; id?: string }> {
  const id = input.id ?? `ec_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  const path = `families/${familyId}/emergencyContacts/${id}`;
  try {
    if (input.id) {
      await updateDoc(doc(db, "families", familyId, "emergencyContacts", id), {
        name: input.name.trim().slice(0, 80),
        relation: input.relation.trim().slice(0, 60),
        phone: input.phone.trim().slice(0, 30),
        memberVisibility: input.memberVisibility,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, "families", familyId, "emergencyContacts", id), {
        name: input.name.trim().slice(0, 80),
        relation: input.relation.trim().slice(0, 60),
        phone: input.phone.trim().slice(0, 30),
        memberVisibility: input.memberVisibility,
        createdBy: createdByMemberId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { ok: true, id };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return { ok: false };
  }
}

export async function deleteEmergencyContactClient(
  familyId: string,
  contactId: string,
): Promise<{ ok: boolean }> {
  const path = `families/${familyId}/emergencyContacts/${contactId}`;
  try {
    await deleteDoc(doc(db, "families", familyId, "emergencyContacts", contactId));
    return { ok: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
    return { ok: false };
  }
}

export async function saveEmergencyInfoClient(
  familyId: string,
  targetMemberId: string,
  updatedByMemberId: string,
  input: {
    bloodType: BloodType | null;
    allergies: string;
    medications: string;
    doctor: string;
    notes: string;
    phone: string | null;
  },
): Promise<{ ok: boolean }> {
  const path = `families/${familyId}/emergencyInfo/${targetMemberId}`;
  const cleanPhone =
    input.phone && input.phone.trim().length > 0 ? input.phone.trim().slice(0, 30) : null;
  try {
    await setDoc(doc(db, "families", familyId, "emergencyInfo", targetMemberId), {
      memberId: targetMemberId,
      bloodType: input.bloodType,
      allergies: input.allergies.trim().slice(0, 300),
      medications: input.medications.trim().slice(0, 300),
      doctor: input.doctor.trim().slice(0, 160),
      notes: input.notes.trim().slice(0, 400),
      phone: cleanPhone,
      updatedBy: updatedByMemberId,
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
    return { ok: false };
  }
}

function mapSosDoc(id: string, data: DocumentData): SosEvent {
  return {
    id,
    memberId: String(data["memberId"] ?? ""),
    senderRole: String(data["senderRole"] ?? "adult") as Role,
    audienceScope: data["audienceScope"] === "guardians" ? "guardians" : "adults",
    state: data["state"] === "resolved" || data["state"] === "cancelled" ? data["state"] : "active",
    lat: typeof data["lat"] === "number" ? data["lat"] : null,
    lng: typeof data["lng"] === "number" ? data["lng"] : null,
    accuracyM: typeof data["accuracyM"] === "number" ? data["accuracyM"] : null,
    note: String(data["note"] ?? ""),
    recipientMemberIds: Array.isArray(data["recipientMemberIds"])
      ? (data["recipientMemberIds"] as string[])
      : [],
    createdAt: tsToIso(data["createdAt"]),
    resolvedAt: tsToIso(data["resolvedAt"]),
    resolvedBy: typeof data["resolvedBy"] === "string" ? data["resolvedBy"] : null,
  };
}

function mapAlertDoc(id: string, data: DocumentData): SafetyAlert {
  return {
    id,
    kind: (["sos", "arrived", "left", "checked_in"].includes(String(data["kind"]))
      ? data["kind"]
      : "checked_in") as SafetyAlert["kind"],
    subjectMemberId: String(data["subjectMemberId"] ?? ""),
    placeId: typeof data["placeId"] === "string" ? data["placeId"] : null,
    sosId: typeof data["sosId"] === "string" ? data["sosId"] : null,
    checkInId: typeof data["checkInId"] === "string" ? data["checkInId"] : null,
    placeEventId: typeof data["placeEventId"] === "string" ? data["placeEventId"] : null,
    note: String(data["note"] ?? ""),
    recipientMemberIds: Array.isArray(data["recipientMemberIds"])
      ? (data["recipientMemberIds"] as string[])
      : [],
    createdAt: tsToIso(data["createdAt"]),
  };
}

function mapEmergencyInfoDoc(memberId: string, data: DocumentData): EmergencyInfo {
  return {
    memberId,
    bloodType: typeof data["bloodType"] === "string" ? (data["bloodType"] as BloodType) : null,
    allergies: String(data["allergies"] ?? ""),
    medications: String(data["medications"] ?? ""),
    doctor: String(data["doctor"] ?? ""),
    notes: String(data["notes"] ?? ""),
    phone: typeof data["phone"] === "string" ? data["phone"] : null,
    updatedBy: String(data["updatedBy"] ?? ""),
    updatedAt: tsToIso(data["updatedAt"]),
  };
}

export function useFamilySafetyLive(params: {
  familyId: string;
  myMemberId: string;
  myRole: Role;
  guardians: readonly SafetyGuardianLink[];
  members: readonly { id: string; role: Role; status: string }[];
  enabled: boolean;
}) {
  const { familyId, myMemberId, myRole, guardians, enabled } = params;
  const [ownSosList, setOwnSosList] = useState<SosEvent[]>([]);
  const [incomingSosList, setIncomingSosList] = useState<SosEvent[]>([]);
  const [wardSosMap, setWardSosMap] = useState<Record<string, SosEvent[]>>({});
  const [receiptsBySos, setReceiptsBySos] = useState<Record<string, SosReceipt[]>>({});
  const [alerts, setAlerts] = useState<SafetyAlert[]>([]);
  const [readMap, setReadMap] = useState<Record<string, string | null>>({});

  const wardIdsKey = useMemo(
    () =>
      guardians
        .filter((g) => g.guardian_member_id === myMemberId)
        .map((g) => g.child_member_id)
        .sort()
        .join(","),
    [guardians, myMemberId],
  );

  // 1. Subscribe to own SOS events
  useEffect(() => {
    if (!enabled || !familyId || !myMemberId) return;
    const unsub = onSnapshot(
      query(
        collection(db, "families", familyId, "sosEvents"),
        where("memberId", "==", myMemberId),
        where("state", "==", "active"),
      ),
      (snap) => {
        const list = snap.docs
          .map((d) => mapSosDoc(d.id, d.data()))
          .sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? ""));
        setOwnSosList(list);
      },
      () => setOwnSosList([]),
    );
    return unsub;
  }, [enabled, familyId, myMemberId]);

  // Recipients must be named on the SOS and remain eligible.
  useEffect(() => {
    if (!enabled || !familyId || !myMemberId) return;
    if (myRole !== "owner" && myRole !== "adult") {
      setIncomingSosList([]);
      setWardSosMap({});
      return;
    }

    setWardSosMap({});
    setIncomingSosList([]);
    const unsubs: Array<() => void> = [];
    if (myRole === "owner") {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, "families", familyId, "sosEvents"),
            and(
              where("recipientMemberIds", "array-contains", myMemberId),
              where("state", "==", "active"),
              or(where("audienceScope", "==", "adults"), where("lat", "==", null)),
            ),
          ),
          { includeMetadataChanges: true },
          (snap) => {
            setIncomingSosList(
              snap.metadata.fromCache ? [] : snap.docs.map((d) => mapSosDoc(d.id, d.data())),
            );
          },
          () => setIncomingSosList([]),
        ),
      );
    } else {
      unsubs.push(
        onSnapshot(
          query(
            collection(db, "families", familyId, "sosEvents"),
            where("recipientMemberIds", "array-contains", myMemberId),
            where("audienceScope", "==", "adults"),
            where("state", "==", "active"),
          ),
          { includeMetadataChanges: true },
          (snap) => {
            setIncomingSosList(
              snap.metadata.fromCache ? [] : snap.docs.map((d) => mapSosDoc(d.id, d.data())),
            );
          },
          () => setIncomingSosList([]),
        ),
      );
      const wardIds = wardIdsKey ? wardIdsKey.split(",") : [];
      for (const wardId of wardIds) {
        unsubs.push(
          onSnapshot(
            query(
              collection(db, "families", familyId, "sosEvents"),
              where("recipientMemberIds", "array-contains", myMemberId),
              where("memberId", "==", wardId),
              where("lat", "==", null),
              where("state", "==", "active"),
            ),
            { includeMetadataChanges: true },
            (snap) => {
              setWardSosMap((prev) => ({
                ...prev,
                [wardId]: snap.metadata.fromCache
                  ? []
                  : snap.docs.map((d) => mapSosDoc(d.id, d.data())),
              }));
            },
            () => setWardSosMap((prev) => ({ ...prev, [wardId]: [] })),
          ),
        );
      }
    }

    return () => {
      for (const u of unsubs) u();
    };
  }, [enabled, familyId, myMemberId, myRole, wardIdsKey]);

  const activeOwnSos = useMemo(
    () => ownSosList.find((s) => s.state === "active") ?? null,
    [ownSosList],
  );

  const activeIncomingSos = useMemo(() => {
    const merged = new Map<string, SosEvent>();
    for (const s of incomingSosList) {
      if (s.state === "active" && s.memberId !== myMemberId) merged.set(s.id, s);
    }
    for (const list of Object.values(wardSosMap)) {
      for (const s of list) {
        if (s.state === "active" && s.memberId !== myMemberId) merged.set(s.id, s);
      }
    }
    return Array.from(merged.values()).sort(
      (a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? ""),
    );
  }, [incomingSosList, wardSosMap, myMemberId]);

  const activeSosIdsKey = useMemo(() => {
    const ids: string[] = [];
    if (activeOwnSos) ids.push(activeOwnSos.id);
    for (const s of activeIncomingSos.slice(0, 5)) ids.push(s.id);
    return ids.sort().join(",");
  }, [activeOwnSos, activeIncomingSos]);

  // 3. Subscribe to receipts for active SOS events
  useEffect(() => {
    if (!enabled || !familyId || !myMemberId || !activeSosIdsKey) {
      setReceiptsBySos({});
      return;
    }
    const sosList = [...(activeOwnSos ? [activeOwnSos] : []), ...activeIncomingSos.slice(0, 5)];
    const unsubs: Array<() => void> = [];
    for (const sos of sosList) {
      const q = query(
        collection(db, "families", familyId, "sosReceipts"),
        where("sosId", "==", sos.id),
        where(sos.memberId === myMemberId ? "sosMemberId" : "memberId", "==", myMemberId),
      );
      unsubs.push(
        onSnapshot(
          q,
          { includeMetadataChanges: true },
          (snap) => {
            if (snap.metadata.hasPendingWrites || snap.metadata.fromCache) return;
            const list: SosReceipt[] = snap.docs
              .map((d) => {
                const data = d.data();
                return {
                  id: d.id,
                  sosId: String(data["sosId"] ?? ""),
                  memberId: String(data["memberId"] ?? ""),
                  sosMemberId: String(data["sosMemberId"] ?? ""),
                  seenAt: tsToIso(data["seenAt"]),
                };
              })
              .filter((r) => r.sosId === sos.id);
            setReceiptsBySos((prev) => ({ ...prev, [sos.id]: list }));
          },
          (err) =>
            handleFirestoreError(err, OperationType.LIST, `families/${familyId}/sosReceipts`),
        ),
      );
    }
    return () => {
      for (const u of unsubs) u();
    };
  }, [enabled, familyId, myMemberId, myRole, activeSosIdsKey, activeOwnSos, activeIncomingSos]);

  // A historical youth alert must disappear when the guardian link is revoked.
  const sources = params.members
    .filter(
      (m) =>
        m.status === "active" &&
        m.id !== myMemberId &&
        (myRole === "owner" ||
          (myRole === "adult" &&
            (m.role === "adult" || m.role === "owner" || wardIdsKey.split(",").includes(m.id)))),
    )
    .map((m) => m.id)
    .sort()
    .join(",");
  useEffect(() => {
    setAlerts([]);
    if (!enabled || !familyId || !myMemberId) return;
    const rows = new Map<string, SafetyAlert[]>();
    const stops = ["", ...sources.split(",").filter(Boolean)].map((id) => {
      const q = query(
        collection(db, "families", familyId, "alerts"),
        where("recipientMemberIds", "array-contains", myMemberId),
        ...(id
          ? [where("kind", "==", "sos"), where("subjectMemberId", "==", id)]
          : [where("kind", "in", ["arrived", "left", "checked_in"])]),
      );
      function update(list: SafetyAlert[]) {
        rows.set(id, list);
        setAlerts(
          [...rows.values()]
            .flat()
            .sort((a, b) => Date.parse(b.createdAt ?? "") - Date.parse(a.createdAt ?? ""))
            .slice(0, 40),
        );
      }
      return onSnapshot(
        q,
        { includeMetadataChanges: true },
        (snap) =>
          update(snap.metadata.fromCache ? [] : snap.docs.map((d) => mapAlertDoc(d.id, d.data()))),
        () => update([]),
      );
    });
    return () => stops.forEach((stop) => stop());
  }, [familyId, myMemberId, enabled, sources]);

  const alertIdsKey = useMemo(
    () =>
      alerts
        .slice(0, 25)
        .map((a) => a.id)
        .join(","),
    [alerts],
  );

  // Load read state for recent alerts cleanly (one-shot fetch per alert ID when alerts change)
  useEffect(() => {
    if (!enabled || !familyId || !myMemberId || !alertIdsKey) return;
    let cancelled = false;
    const ids = alertIdsKey.split(",");
    void Promise.all(
      ids.map(async (aid) => {
        try {
          const snap = await getDoc(
            doc(db, "families", familyId, "alerts", aid, "alertRecipients", myMemberId),
          );
          if (!snap.exists()) return [aid, null] as const;
          return [aid, tsToIso(snap.data()["readAt"])] as const;
        } catch {
          return [aid, null] as const;
        }
      }),
    ).then((entries) => {
      if (cancelled) return;
      setReadMap((prev) => {
        const next = { ...prev };
        for (const [aid, r] of entries) next[aid] = r;
        return next;
      });
    });
    return () => {
      cancelled = true;
    };
  }, [enabled, familyId, myMemberId, alertIdsKey]);

  const alertsWithRead = useMemo(
    () =>
      alerts.map((a) => ({
        ...a,
        readAt: readMap[a.id] ?? null,
      })),
    [alerts, readMap],
  );

  const unreadAlertsCount = useMemo(
    () => alertsWithRead.filter((a) => !a.readAt).length,
    [alertsWithRead],
  );

  const markLocalRead = async (alertId: string) => {
    setReadMap((prev) => ({ ...prev, [alertId]: new Date().toISOString() }));
    await markAlertRead(familyId, alertId, myMemberId);
  };

  return {
    activeOwnSos,
    activeIncomingSos,
    receiptsBySos,
    alerts: alertsWithRead,
    unreadAlertsCount,
    markAlertRead: markLocalRead,
  };
}

export function useEmergencySafetyData(params: {
  familyId: string;
  myMemberId: string;
  myRole: Role;
  memberIdsToCheck: readonly string[];
  enabled: boolean;
}) {
  const { familyId, myMemberId, myRole, memberIdsToCheck, enabled } = params;
  const [contacts, setContacts] = useState<EmergencyContact[]>([]);
  const [infoByMember, setInfoByMember] = useState<Record<string, EmergencyInfo>>({});
  const [alertPrefs, setAlertPrefs] = useState<AlertPreferences>(() =>
    defaultAlertPreferences(myMemberId),
  );
  const [loading, setLoading] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);

  const idsKey = useMemo(() => [...memberIdsToCheck].sort().join(","), [memberIdsToCheck]);

  useEffect(() => {
    if (!enabled || !familyId || !myMemberId) return;
    const q =
      myRole === "owner" || myRole === "adult"
        ? query(collection(db, "families", familyId, "emergencyContacts"), limit(50))
        : query(
            collection(db, "families", familyId, "emergencyContacts"),
            where("memberVisibility", "==", "family"),
            limit(50),
          );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list: EmergencyContact[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: d.id,
            name: String(data["name"] ?? ""),
            relation: String(data["relation"] ?? ""),
            phone: String(data["phone"] ?? ""),
            memberVisibility: data["memberVisibility"] === "adults_only" ? "adults_only" : "family",
            createdBy: String(data["createdBy"] ?? ""),
            createdAt: tsToIso(data["createdAt"]),
            updatedAt: tsToIso(data["updatedAt"]),
          };
        });
        setContacts(list);
      },
      (err) =>
        handleFirestoreError(err, OperationType.LIST, `families/${familyId}/emergencyContacts`),
    );
    return unsub;
  }, [enabled, familyId, myMemberId, myRole]);

  useEffect(() => {
    if (!enabled || !familyId || !myMemberId) return;
    let cancelled = false;
    setLoading(true);
    const targetIds = idsKey ? idsKey.split(",") : [myMemberId];

    void Promise.all([
      getDoc(doc(db, "families", familyId, "alertPreferences", myMemberId)).catch(() => null),
      ...targetIds.map(async (mid) => {
        try {
          const snap = await getDoc(doc(db, "families", familyId, "emergencyInfo", mid));
          if (!snap.exists()) return [mid, null] as const;
          return [mid, mapEmergencyInfoDoc(mid, snap.data())] as const;
        } catch {
          return [mid, null] as const;
        }
      }),
    ]).then(([prefSnap, ...infoEntries]) => {
      if (cancelled) return;
      if (prefSnap && prefSnap.exists()) {
        const d = prefSnap.data();
        const rawPerPlace = (d["perPlace"] ?? {}) as Record<string, Record<string, unknown>>;
        const perPlace: Record<string, PlaceAlertPref> = {};
        for (const [k, v] of Object.entries(rawPerPlace)) {
          if (v && typeof v === "object") {
            perPlace[k] = { arrived: v["arrived"] !== false, left: v["left"] !== false };
          }
        }
        setAlertPrefs({
          memberId: myMemberId,
          sosEnabled: d["sosEnabled"] !== false,
          checkInsEnabled: d["checkInsEnabled"] !== false,
          placeAlertsEnabled: d["placeAlertsEnabled"] !== false,
          perPlace,
          updatedAt: tsToIso(d["updatedAt"]),
        });
      } else {
        setAlertPrefs(defaultAlertPreferences(myMemberId));
      }
      const nextInfo: Record<string, EmergencyInfo> = {};
      for (const entry of infoEntries) {
        if (!entry) continue;
        const [mid, val] = entry;
        if (val) nextInfo[mid] = val;
      }
      setInfoByMember(nextInfo);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [enabled, familyId, myMemberId, idsKey, reloadNonce]);

  return {
    contacts,
    infoByMember,
    alertPrefs,
    loading,
    refresh: () => setReloadNonce((n) => n + 1),
  };
}

export function useSafetyContext(params: {
  familyId: string;
  myMemberId: string;
  enabled: boolean;
}) {
  const { familyId, myMemberId, enabled } = params;
  const [guardians, setGuardians] = useState<SafetyGuardianLink[]>([]);
  const [places, setPlaces] = useState<SavedPlaceGeo[]>([]);
  const [isSharingLocation, setIsSharingLocation] = useState(false);

  useEffect(() => {
    if (!enabled || !familyId || !myMemberId) return;
    const unsubGuardians = onSnapshot(
      query(collection(db, "families", familyId, "guardians"), limit(100)),
      (snap) => {
        setGuardians(
          snap.docs.map((d) => ({
            guardian_member_id: String(d.data()["guardian_member_id"] ?? ""),
            child_member_id: String(d.data()["child_member_id"] ?? ""),
          })),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `families/${familyId}/guardians`),
    );

    const unsubPlaces = onSnapshot(
      query(collection(db, "families", familyId, "savedPlaces"), limit(100)),
      (snap) => {
        setPlaces(
          snap.docs.map((d) => ({
            id: d.id,
            name: String(d.data()["name"] ?? ""),
            lat: Number(d.data()["lat"] ?? 0),
            lng: Number(d.data()["lng"] ?? 0),
            radius_m: Number(d.data()["radius_m"] ?? 150),
          })),
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `families/${familyId}/savedPlaces`),
    );

    const unsubSetting = onSnapshot(
      doc(db, "families", familyId, "locationSettings", myMemberId),
      (snap) => {
        if (!snap.exists()) {
          setIsSharingLocation(false);
          return;
        }
        setIsSharingLocation(snap.data()["state"] === "sharing");
      },
      () => {
        setIsSharingLocation(false);
      },
    );

    return () => {
      unsubGuardians();
      unsubPlaces();
      unsubSetting();
    };
  }, [enabled, familyId, myMemberId]);

  return { guardians, places, isSharingLocation };
}
