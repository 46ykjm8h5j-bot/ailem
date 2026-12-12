import {
  collection,
  deleteDoc,
  deleteField,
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
  EventCategory,
  EventCompletionRow,
  EventExceptionRow,
  EventParticipantRow,
  EventRow,
  EventVisibility,
  ItemRow,
  ListKind,
  ListRow,
  RecurrenceRule,
  RsvpResponse,
  TaskRow,
  TaskStatus,
  TaskVisibility,
} from "@/integrations/firebase/types";
import {
  ensureUserBootstrap,
  mapFamily,
  mapMember,
  mapPreferences,
  mapProfile,
  type AccountData,
} from "@/features/account/functions";
import { actionSchemas, uuid, type Action } from "./schemas";

export type ReadOrganizerInput = {
  familyId: string;
  section: "calendar" | "tasks" | "lists" | "items" | "main_list";
  from?: string;
  to?: string;
  listId?: string;
  take?: number;
  openOnly?: boolean;
  offset?: number;
  mode?: "mine" | "family" | "all";
};

const readInputSchema = z.object({
  familyId: uuid,
  section: z.enum(["calendar", "tasks", "lists", "items", "main_list"]),
  from: z.string().optional(),
  to: z.string().optional(),
  listId: uuid.optional(),
  take: z.number().int().min(1).max(50).default(50),
  openOnly: z.boolean().default(false),
  offset: z.number().int().min(0).max(1000000).default(0),
  mode: z.enum(["mine", "family", "all"]).default("all"),
});

async function requireUid(): Promise<string> {
  await auth.authStateReady();
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("unauthorized");
  return uid;
}

function mapEvent(id: string, d: DocumentData): EventRow {
  const participantIds = Array.isArray(d["participant_member_ids"])
    ? (d["participant_member_ids"] as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  const rawResponses =
    d["participant_responses"] && typeof d["participant_responses"] === "object"
      ? (d["participant_responses"] as Record<string, unknown>)
      : {};
  const participant_responses: Record<string, RsvpResponse> = {};
  for (const [k, v] of Object.entries(rawResponses)) {
    if (v === "accepted" || v === "declined" || v === "maybe") {
      participant_responses[k] = v;
    }
  }
  const skipped_dates = Array.isArray(d["skipped_dates"])
    ? (d["skipped_dates"] as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  const rawCompletions =
    d["completions"] && typeof d["completions"] === "object"
      ? (d["completions"] as Record<string, unknown>)
      : {};
  const completions: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawCompletions)) {
    if (typeof v === "string") completions[k] = v;
  }

  const event_participants: EventParticipantRow[] = participantIds.map((memberId) => ({
    event_id: id,
    member_id: memberId,
    response: participant_responses[memberId] ?? null,
  }));
  const event_exceptions: EventExceptionRow[] = skipped_dates.map((occDate) => ({
    event_id: id,
    family_id: String(d["family_id"] ?? ""),
    occurrence_date: occDate,
    kind: "skip",
  }));
  const event_completions: EventCompletionRow[] = Object.entries(completions).map(
    ([occDate, memberId]) => ({
      event_id: id,
      family_id: String(d["family_id"] ?? ""),
      occurrence_date: occDate,
      completed_by_member_id: memberId,
    }),
  );

  return {
    id,
    family_id: String(d["family_id"] ?? ""),
    created_by: String(d["created_by"] ?? ""),
    title: String(d["title"] ?? ""),
    description: typeof d["description"] === "string" ? d["description"] : "",
    location_text: typeof d["location_text"] === "string" ? d["location_text"] : "",
    category: (d["category"] ?? "other") as EventCategory,
    starts_at: String(d["starts_at"] ?? ""),
    ends_at: String(d["ends_at"] ?? ""),
    all_day: Boolean(d["all_day"]),
    timezone: String(d["timezone"] ?? "Asia/Baku"),
    visibility: (d["visibility"] ?? "private") as EventVisibility,
    recurrence: (d["recurrence"] ?? null) as RecurrenceRule | null,
    followup_enabled: Boolean(d["followup_enabled"]),
    participant_member_ids: participantIds,
    participant_responses,
    skipped_dates,
    completions,
    created_at: tsToIsoRequired(d["created_at"]),
    updated_at: tsToIsoRequired(d["updated_at"]),
    event_participants,
    event_exceptions,
    event_completions,
  };
}

function mapTask(id: string, d: DocumentData): TaskRow {
  return {
    id,
    family_id: String(d["family_id"] ?? ""),
    created_by: String(d["created_by"] ?? ""),
    title: String(d["title"] ?? ""),
    notes: typeof d["notes"] === "string" ? d["notes"] : "",
    assigned_member_id:
      typeof d["assigned_member_id"] === "string" ? d["assigned_member_id"] : null,
    due_at: typeof d["due_at"] === "string" ? d["due_at"] : null,
    visibility: (d["visibility"] ?? "private") as TaskVisibility,
    linked_event_id: typeof d["linked_event_id"] === "string" ? d["linked_event_id"] : null,
    status: (d["status"] ?? "open") as TaskStatus,
    completed_at: tsToIso(d["completed_at"]),
    completed_by_member_id:
      typeof d["completed_by_member_id"] === "string" ? d["completed_by_member_id"] : null,
    created_at: tsToIsoRequired(d["created_at"]),
    updated_at: tsToIsoRequired(d["updated_at"]),
  };
}

function mapList(id: string, d: DocumentData): ListRow {
  return {
    id,
    family_id: String(d["family_id"] ?? ""),
    created_by: String(d["created_by"] ?? ""),
    name: String(d["name"] ?? ""),
    kind: (d["kind"] ?? "weekly") as ListKind,
    archived_at: tsToIso(d["archived_at"]),
    created_at: tsToIsoRequired(d["created_at"]),
    updated_at: tsToIsoRequired(d["updated_at"]),
  };
}

function mapItem(id: string, d: DocumentData): ItemRow {
  return {
    id,
    family_id: String(d["family_id"] ?? ""),
    list_id: String(d["list_id"] ?? ""),
    created_by: String(d["created_by"] ?? ""),
    name: String(d["name"] ?? ""),
    quantity: typeof d["quantity"] === "string" ? d["quantity"] : "",
    note: typeof d["note"] === "string" ? d["note"] : "",
    category: typeof d["category"] === "string" ? d["category"] : "",
    assigned_member_id:
      typeof d["assigned_member_id"] === "string" ? d["assigned_member_id"] : null,
    is_checked: Boolean(d["is_checked"]),
    checked_at: tsToIso(d["checked_at"]),
    checked_by_member_id:
      typeof d["checked_by_member_id"] === "string" ? d["checked_by_member_id"] : null,
    sort_order: typeof d["sort_order"] === "number" ? d["sort_order"] : 0,
    created_at: tsToIsoRequired(d["created_at"]),
    updated_at: tsToIsoRequired(d["updated_at"]),
  };
}

export async function readOrganizer(rawInput: ReadOrganizerInput): Promise<{
  events: EventRow[];
  tasks: TaskRow[];
  lists: ListRow[];
  items: ItemRow[];
  more: boolean;
}> {
  const data = readInputSchema.parse(rawInput);
  const uid = await requireUid();
  const familyId = data.familyId;
  const offset = data.offset;
  const take = data.take;

  let memberIdxSnap;
  try {
    memberIdxSnap = await getDoc(doc(db, "families", familyId, "memberByUid", uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `families/${familyId}/memberByUid/${uid}`);
  }
  if (!memberIdxSnap.exists() || memberIdxSnap.data()["status"] !== "active") {
    throw new Error("organizer_unavailable");
  }
  const myMemberId = String(memberIdxSnap.data()["member_id"]);

  if (data.section === "calendar") {
    if (
      !data.from ||
      !data.to ||
      !Number.isFinite(Date.parse(data.from)) ||
      !Number.isFinite(Date.parse(data.to)) ||
      Date.parse(data.to) <= Date.parse(data.from) ||
      Date.parse(data.to) - Date.parse(data.from) > 65 * 86400000
    ) {
      throw new Error("organizer_unavailable");
    }

    const eventsCol = collection(db, "families", familyId, "events");
    let snaps;
    try {
      snaps = await Promise.all([
        getDocs(query(eventsCol, where("visibility", "==", "family"), limit(200))),
        data.mode !== "family"
          ? getDocs(query(eventsCol, where("created_by", "==", uid), limit(200)))
          : Promise.resolve(null),
        data.mode !== "family"
          ? getDocs(
              query(
                eventsCol,
                where("participant_member_ids", "array-contains", myMemberId),
                limit(200),
              ),
            )
          : Promise.resolve(null),
      ]);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `families/${familyId}/events`);
    }

    const byId = new Map<string, EventRow>();
    for (const snap of snaps) {
      if (!snap) continue;
      for (const docSnap of snap.docs) {
        if (!byId.has(docSnap.id)) {
          byId.set(docSnap.id, mapEvent(docSnap.id, docSnap.data()));
        }
      }
    }

    const fromMs = Date.parse(data.from);
    const toMs = Date.parse(data.to);
    const fromDay = data.from.slice(0, 10);

    const matching = [...byId.values()]
      .filter((e) => {
        if (data.mode === "family" && e.visibility !== "family") return false;
        if (
          data.mode === "mine" &&
          e.created_by !== uid &&
          !e.participant_member_ids.includes(myMemberId)
        ) {
          return false;
        }
        const sMs = Date.parse(e.starts_at);
        const eMs = Date.parse(e.ends_at);
        if (e.recurrence) {
          return sMs < toMs && (!e.recurrence.until || e.recurrence.until >= fromDay);
        }
        return sMs < toMs && eMs >= fromMs;
      })
      .sort(
        (a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id),
      );

    const page = matching.slice(offset, offset + 50);
    return {
      events: page,
      tasks: [],
      lists: [],
      items: [],
      more: matching.length > offset + 50,
    };
  }

  if (data.section === "tasks") {
    const tasksCol = collection(db, "families", familyId, "tasks");
    let snaps;
    try {
      snaps = await Promise.all([
        data.mode === "family" || data.mode === "all"
          ? getDocs(query(tasksCol, where("visibility", "==", "family"), limit(200)))
          : Promise.resolve(null),
        data.mode === "mine" || data.mode === "all"
          ? getDocs(query(tasksCol, where("assigned_member_id", "==", myMemberId), limit(200)))
          : Promise.resolve(null),
        data.mode === "mine" || data.mode === "all"
          ? getDocs(query(tasksCol, where("created_by", "==", uid), limit(200)))
          : Promise.resolve(null),
      ]);
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `families/${familyId}/tasks`);
    }

    const byId = new Map<string, TaskRow>();
    for (const snap of snaps) {
      if (!snap) continue;
      for (const docSnap of snap.docs) {
        if (!byId.has(docSnap.id)) {
          byId.set(docSnap.id, mapTask(docSnap.id, docSnap.data()));
        }
      }
    }

    const filtered = [...byId.values()]
      .filter((task) => {
        if (data.openOnly && task.status !== "open") return false;
        if (data.mode === "family") return task.visibility === "family";
        if (data.mode === "mine") {
          return (
            task.assigned_member_id === myMemberId ||
            (task.assigned_member_id === null && task.created_by === uid)
          );
        }
        return true;
      })
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.id.localeCompare(b.id));

    const page = filtered.slice(offset, offset + take);
    return {
      events: [],
      tasks: page,
      lists: [],
      items: [],
      more: filtered.length > offset + take,
    };
  }

  if (data.section === "main_list" || data.section === "lists") {
    let snap;
    try {
      snap = await getDocs(query(collection(db, "families", familyId, "groceryLists"), limit(200)));
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, `families/${familyId}/groceryLists`);
    }
    const allLists = snap.docs
      .map((d) => mapList(d.id, d.data()))
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));

    if (data.section === "main_list") {
      const active = allLists.filter((l) => !l.archived_at);
      const main = active.find((l) => l.kind === "weekly") ?? active[0];
      return {
        events: [],
        tasks: [],
        lists: main ? [main] : [],
        items: [],
        more: false,
      };
    }

    const filtered = allLists.filter((l) => {
      if (data.mode === "mine") return !l.archived_at;
      if (data.mode === "family") return Boolean(l.archived_at);
      return true;
    });
    const page = filtered.slice(offset, offset + take);
    return {
      events: [],
      tasks: [],
      lists: page,
      items: [],
      more: filtered.length > offset + take,
    };
  }

  if (!data.listId) throw new Error("organizer_unavailable");
  let itemSnap;
  try {
    itemSnap = await getDocs(
      query(
        collection(db, "families", familyId, "groceryItems"),
        where("list_id", "==", data.listId),
        limit(500),
      ),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `families/${familyId}/groceryItems`);
  }

  const filtered = itemSnap.docs
    .map((d) => mapItem(d.id, d.data()))
    .filter((item) => !data.openOnly || !item.is_checked)
    .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id));

  const page = filtered.slice(offset, offset + take);
  return {
    events: [],
    tasks: [],
    lists: [],
    items: page,
    more: filtered.length > offset + take,
  };
}

export async function organizerAction(input: {
  familyId: string;
  id: string;
  action: Action;
  payload: unknown;
}): Promise<{ ok: boolean; error: "save" | "invalid" | "forbidden" | null }> {
  const header = z
    .object({ familyId: uuid, id: uuid, action: z.string(), payload: z.unknown() })
    .safeParse(input);
  if (!header.success) return { ok: false, error: "invalid" };
  const { familyId, id, action, payload } = header.data;
  const schema = Object.hasOwn(actionSchemas, action) ? actionSchemas[action as Action] : null;
  if (!schema) return { ok: false, error: "invalid" };
  const parsed = schema.safeParse(payload);
  if (!parsed.success) return { ok: false, error: "invalid" };

  const uid = await requireUid();
  let memberIdxSnap;
  try {
    memberIdxSnap = await getDoc(doc(db, "families", familyId, "memberByUid", uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `families/${familyId}/memberByUid/${uid}`);
  }
  if (!memberIdxSnap.exists() || memberIdxSnap.data()["status"] !== "active") {
    return { ok: false, error: "forbidden" };
  }
  const myMemberId = String(memberIdxSnap.data()["member_id"]);
  const memberRole = String(memberIdxSnap.data()["role"] ?? "");
  const isYouth = memberRole === "child" || memberRole === "teen";

  switch (action as Action) {
    case "event_create": {
      const p = actionSchemas.event_create.parse(payload);
      const path = `families/${familyId}/events/${id}`;
      try {
        await setDoc(doc(db, "families", familyId, "events", id), {
          id,
          family_id: familyId,
          created_by: uid,
          title: p.title,
          description: p.description,
          location_text: p.location_text,
          category: p.category,
          starts_at: p.starts_at,
          ends_at: p.ends_at,
          all_day: p.all_day,
          timezone: p.timezone,
          visibility: p.visibility,
          recurrence: p.recurrence,
          followup_enabled: p.followup_enabled,
          participant_member_ids: p.visibility === "private" ? [] : (p.participants ?? []),
          participant_responses: {},
          skipped_dates: [],
          completions: {},
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
      return { ok: true, error: null };
    }

    case "event_edit": {
      if (isYouth) return { ok: false, error: "forbidden" };
      const p = actionSchemas.event_edit.parse(payload);
      const ref = doc(db, "families", familyId, "events", id);
      const path = `families/${familyId}/events/${id}`;
      let snap;
      try {
        snap = await getDoc(ref);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, path);
      }
      if (!snap.exists()) return { ok: false, error: "save" };
      const existingParticipants = Array.isArray(snap.data()["participant_member_ids"])
        ? (snap.data()["participant_member_ids"] as string[])
        : [];
      const nextParticipants =
        p.visibility === "private" ? [] : (p.participants ?? existingParticipants);
      try {
        await updateDoc(ref, {
          title: p.title,
          description: p.description,
          location_text: p.location_text,
          category: p.category,
          starts_at: p.starts_at,
          ends_at: p.ends_at,
          all_day: p.all_day,
          timezone: p.timezone,
          visibility: p.visibility,
          recurrence: p.recurrence,
          followup_enabled: p.followup_enabled,
          participant_member_ids: nextParticipants,
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ok: true, error: null };
    }

    case "event_delete": {
      if (isYouth) return { ok: false, error: "forbidden" };
      const path = `families/${familyId}/events/${id}`;
      try {
        await deleteDoc(doc(db, "families", familyId, "events", id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
      return { ok: true, error: null };
    }

    case "event_rsvp": {
      const p = actionSchemas.event_rsvp.parse(payload);
      const path = `families/${familyId}/events/${id}`;
      try {
        await updateDoc(doc(db, "families", familyId, "events", id), {
          [`participant_responses.${myMemberId}`]: p.response,
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ok: true, error: null };
    }

    case "event_skip": {
      if (isYouth) return { ok: false, error: "forbidden" };
      const p = actionSchemas.event_skip.parse(payload);
      const ref = doc(db, "families", familyId, "events", id);
      const path = `families/${familyId}/events/${id}`;
      let snap;
      try {
        snap = await getDoc(ref);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, path);
      }
      if (!snap.exists()) return { ok: false, error: "save" };
      const current = Array.isArray(snap.data()["skipped_dates"])
        ? (snap.data()["skipped_dates"] as string[])
        : [];
      const next = p.value
        ? Array.from(new Set([...current, p.date]))
        : current.filter((d) => d !== p.date);
      try {
        await updateDoc(ref, {
          skipped_dates: next,
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ok: true, error: null };
    }

    case "event_complete": {
      const p = actionSchemas.event_complete.parse(payload);
      const path = `families/${familyId}/events/${id}`;
      try {
        await updateDoc(doc(db, "families", familyId, "events", id), {
          [`completions.${p.date}`]: p.value ? myMemberId : deleteField(),
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ok: true, error: null };
    }

    case "task_create": {
      const p = actionSchemas.task_create.parse(payload);
      const path = `families/${familyId}/tasks/${id}`;
      try {
        await setDoc(doc(db, "families", familyId, "tasks", id), {
          id,
          family_id: familyId,
          created_by: uid,
          title: p.title,
          notes: p.notes,
          assigned_member_id: p.assigned_member_id,
          due_at: p.due_at,
          visibility: p.visibility,
          linked_event_id: p.linked_event_id,
          status: "open",
          completed_at: null,
          completed_by_member_id: null,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
      return { ok: true, error: null };
    }

    case "task_edit": {
      const p = actionSchemas.task_edit.parse(payload);
      const path = `families/${familyId}/tasks/${id}`;
      try {
        await updateDoc(doc(db, "families", familyId, "tasks", id), {
          title: p.title,
          notes: p.notes,
          assigned_member_id: p.assigned_member_id,
          due_at: p.due_at,
          visibility: p.visibility,
          linked_event_id: p.linked_event_id,
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ok: true, error: null };
    }

    case "task_status": {
      const p = actionSchemas.task_status.parse(payload);
      const path = `families/${familyId}/tasks/${id}`;
      try {
        await updateDoc(doc(db, "families", familyId, "tasks", id), {
          status: p.value ? "done" : "open",
          completed_at: p.value ? serverTimestamp() : null,
          completed_by_member_id: p.value ? myMemberId : null,
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ok: true, error: null };
    }

    case "task_delete": {
      const path = `families/${familyId}/tasks/${id}`;
      try {
        await deleteDoc(doc(db, "families", familyId, "tasks", id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
      return { ok: true, error: null };
    }

    case "list_create": {
      if (isYouth) return { ok: false, error: "forbidden" };
      const p = actionSchemas.list_create.parse(payload);
      const path = `families/${familyId}/groceryLists/${id}`;
      try {
        await setDoc(doc(db, "families", familyId, "groceryLists", id), {
          id,
          family_id: familyId,
          created_by: uid,
          name: p.name,
          kind: p.kind,
          archived_at: null,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
      return { ok: true, error: null };
    }

    case "list_edit": {
      if (isYouth) return { ok: false, error: "forbidden" };
      const p = actionSchemas.list_edit.parse(payload);
      const path = `families/${familyId}/groceryLists/${id}`;
      try {
        await updateDoc(doc(db, "families", familyId, "groceryLists", id), {
          name: p.name,
          kind: p.kind,
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ok: true, error: null };
    }

    case "list_archive": {
      if (isYouth) return { ok: false, error: "forbidden" };
      const p = actionSchemas.list_archive.parse(payload);
      const path = `families/${familyId}/groceryLists/${id}`;
      try {
        await updateDoc(doc(db, "families", familyId, "groceryLists", id), {
          archived_at: p.value ? serverTimestamp() : null,
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ok: true, error: null };
    }

    case "list_delete": {
      if (isYouth) return { ok: false, error: "forbidden" };
      const path = `families/${familyId}/groceryLists/${id}`;
      let itemsSnap;
      try {
        itemsSnap = await getDocs(
          query(
            collection(db, "families", familyId, "groceryItems"),
            where("list_id", "==", id),
            limit(500),
          ),
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `families/${familyId}/groceryItems`);
      }
      const batch = writeBatch(db);
      for (const itemDoc of itemsSnap.docs) {
        batch.delete(itemDoc.ref);
      }
      batch.delete(doc(db, "families", familyId, "groceryLists", id));
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
      return { ok: true, error: null };
    }

    case "item_create": {
      const p = actionSchemas.item_create.parse(payload);
      if (!p.list_id) return { ok: false, error: "invalid" };
      const path = `families/${familyId}/groceryItems/${id}`;
      let existingSnap;
      try {
        existingSnap = await getDocs(
          query(
            collection(db, "families", familyId, "groceryItems"),
            where("list_id", "==", p.list_id),
            limit(500),
          ),
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `families/${familyId}/groceryItems`);
      }
      const maxOrder = existingSnap.docs.reduce((acc, d) => {
        const order =
          typeof d.data()["sort_order"] === "number" ? (d.data()["sort_order"] as number) : 0;
        return Math.max(acc, order);
      }, 0);
      try {
        await setDoc(doc(db, "families", familyId, "groceryItems", id), {
          id,
          family_id: familyId,
          list_id: p.list_id,
          created_by: uid,
          name: p.name,
          quantity: p.quantity,
          note: p.note,
          category: p.category,
          assigned_member_id: p.assigned_member_id,
          is_checked: false,
          checked_at: null,
          checked_by_member_id: null,
          sort_order: Math.min(999999, maxOrder + 1),
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
      return { ok: true, error: null };
    }

    case "item_edit": {
      const p = actionSchemas.item_edit.parse(payload);
      const path = `families/${familyId}/groceryItems/${id}`;
      try {
        await updateDoc(doc(db, "families", familyId, "groceryItems", id), {
          name: p.name,
          quantity: p.quantity,
          note: p.note,
          category: p.category,
          assigned_member_id: p.assigned_member_id,
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ok: true, error: null };
    }

    case "item_check": {
      const p = actionSchemas.item_check.parse(payload);
      const path = `families/${familyId}/groceryItems/${id}`;
      try {
        await updateDoc(doc(db, "families", familyId, "groceryItems", id), {
          is_checked: p.value,
          checked_at: p.value ? serverTimestamp() : null,
          checked_by_member_id: p.value ? myMemberId : null,
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      return { ok: true, error: null };
    }

    case "item_delete": {
      const path = `families/${familyId}/groceryItems/${id}`;
      try {
        await deleteDoc(doc(db, "families", familyId, "groceryItems", id));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
      return { ok: true, error: null };
    }

    case "item_reorder": {
      if (isYouth) return { ok: false, error: "forbidden" };
      const p = actionSchemas.item_reorder.parse(payload);
      const listPath = `families/${familyId}/groceryItems`;
      let snap;
      try {
        snap = await getDocs(
          query(
            collection(db, "families", familyId, "groceryItems"),
            where("list_id", "==", id),
            limit(500),
          ),
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, listPath);
      }
      const docs = snap.docs
        .map((d) => ({ ref: d.ref, id: d.id, sort_order: Number(d.data()["sort_order"] ?? 0) }))
        .sort((a, b) => a.sort_order - b.sort_order || a.id.localeCompare(b.id));

      // Normalize sequential sort_order while honoring requested order permutation
      const inOrder = p.order.filter((itemId) => docs.some((d) => d.id === itemId));
      const remaining = docs.filter((d) => !inOrder.includes(d.id));
      const orderedIds: string[] = [];

      if (inOrder.length === 2 && docs.length >= 2) {
        const idxA = docs.findIndex((d) => d.id === inOrder[0]);
        const idxB = docs.findIndex((d) => d.id === inOrder[1]);
        const positions = [idxA, idxB].sort((x, y) => x - y);
        const clone = docs.map((d) => d.id);
        clone[positions[0]!] = inOrder[0]!;
        clone[positions[1]!] = inOrder[1]!;
        orderedIds.push(...clone);
      } else {
        orderedIds.push(...inOrder, ...remaining.map((d) => d.id));
      }

      const batch = writeBatch(db);
      orderedIds.forEach((itemId, index) => {
        batch.update(doc(db, "families", familyId, "groceryItems", itemId), {
          sort_order: index + 1,
          updated_at: serverTimestamp(),
        });
      });
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, listPath);
      }
      return { ok: true, error: null };
    }
  }
}

export async function initializeTimezone(input: { timezone: string }): Promise<{ ok: boolean }> {
  const parsed = z.object({ timezone: z.string().min(1).max(100) }).safeParse(input);
  if (!parsed.success) return { ok: false };
  const uid = await requireUid();
  const path = `profiles/${uid}`;
  const ref = doc(db, "profiles", uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data()["timezone_initialized"] === false) {
      await updateDoc(ref, {
        timezone: parsed.data.timezone,
        timezone_initialized: true,
        updated_at: serverTimestamp(),
      });
    }
    return { ok: true };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function readShell(): Promise<AccountData> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error("unauthorized");
  await ensureUserBootstrap(user);

  let profileSnap;
  let prefsSnap;
  try {
    [profileSnap, prefsSnap] = await Promise.all([
      getDoc(doc(db, "profiles", user.uid)),
      getDoc(doc(db, "user_preferences", user.uid)),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `profiles/${user.uid}`);
  }
  if (!profileSnap.exists()) throw new Error("account_unavailable");
  const profile = mapProfile(profileSnap.id, profileSnap.data());
  const preferences = prefsSnap.exists() ? mapPreferences(user.uid, prefsSnap.data()) : null;

  if (!profile.family_id) {
    return {
      profile,
      preferences,
      membership: null,
      family: null,
      members: [],
      invitations: [],
      guardians: [],
    };
  }

  const familyId = profile.family_id;
  let idxSnap;
  try {
    idxSnap = await getDoc(doc(db, "families", familyId, "memberByUid", user.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `families/${familyId}/memberByUid/${user.uid}`);
  }
  if (!idxSnap.exists() || idxSnap.data()["status"] !== "active") {
    try {
      await updateDoc(doc(db, "profiles", user.uid), {
        family_id: null,
        updated_at: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `profiles/${user.uid}`);
    }
    return {
      profile: { ...profile, family_id: null },
      preferences,
      membership: null,
      family: null,
      members: [],
      invitations: [],
      guardians: [],
    };
  }

  const memberId = String(idxSnap.data()["member_id"]);
  let familySnap;
  let membersSnap;
  try {
    [familySnap, membersSnap] = await Promise.all([
      getDoc(doc(db, "families", familyId)),
      getDocs(
        query(
          collection(db, "families", familyId, "members"),
          where("status", "==", "active"),
          limit(200),
        ),
      ),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `families/${familyId}`);
  }
  if (!familySnap.exists()) throw new Error("account_unavailable");

  const members = membersSnap.docs
    .map((d) => mapMember(d.id, d.data()))
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
  const membership = members.find((m) => m.id === memberId) ?? null;

  return {
    profile,
    preferences,
    membership,
    family: mapFamily(familySnap.id, familySnap.data()),
    members,
    invitations: [],
    guardians: [],
  };
}
