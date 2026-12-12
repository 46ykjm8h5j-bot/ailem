import type {
  EventCategory,
  EventRow,
  EventVisibility,
  FamilyRole,
  ItemRow,
  Lang,
  ListKind,
  ListRow,
  RecurrenceRule,
  TaskRow,
  TaskStatus,
  TaskVisibility,
} from "@/integrations/firebase/types";
import { addDate, expandEvent, instantRange, todayInZone } from "@/features/organizer/time";
import {
  AYLA_CONTEXT_EVENT_DAYS,
  AYLA_CONTEXT_MAX_EVENTS,
  AYLA_CONTEXT_MAX_ITEMS,
  AYLA_CONTEXT_MAX_TASKS,
  AYLA_FAMILY_DAILY_LIMIT,
  AYLA_USER_DAILY_LIMIT,
} from "./config";
import {
  firestoreCommitUsageIncrement,
  firestoreGetDoc,
  firestoreRunQuery,
} from "./firestoreRest.server";

export interface AylaContextMember {
  member_id: string;
  display_name: string;
  role: FamilyRole;
}

export interface AylaContextEvent {
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  all_day: boolean;
  category: EventCategory;
  visibility: EventVisibility;
  location_text: string;
  description: string;
}

export interface AylaContextTask {
  id: string;
  title: string;
  notes: string;
  due_at: string | null;
  visibility: TaskVisibility;
  assigned_member_id: string | null;
  assigned_to_name: string | null;
}

export interface AylaContextGroceryItem {
  id: string;
  list_id: string;
  list_name: string;
  name: string;
  quantity: string;
  note: string;
  category: string;
}

export interface AylaContextGroceryList {
  id: string;
  name: string;
  kind: ListKind;
}

export interface AylaUserContext {
  uid: string;
  familyId: string;
  memberId: string;
  role: FamilyRole;
  displayName: string;
  language: Lang;
  timezone: string;
  todayIso: string;
  members: AylaContextMember[];
  events: AylaContextEvent[];
  tasks: AylaContextTask[];
  groceryLists: AylaContextGroceryList[];
  groceryItems: AylaContextGroceryItem[];
}

export interface RawFamilyContextRecords {
  uid: string;
  memberId: string;
  timezone: string;
  todayIso: string;
  members: Array<{ id: string; display_name: string; role: FamilyRole; status: string }>;
  events: EventRow[];
  tasks: TaskRow[];
  lists: ListRow[];
  items: ItemRow[];
}

export function canUserReadEvent(event: EventRow, uid: string, memberId: string): boolean {
  if (event.visibility === "family") return true;
  if (event.created_by === uid) return true;
  if (event.visibility === "selected" && event.participant_member_ids.includes(memberId)) {
    return true;
  }
  return false;
}

export function canUserReadTask(task: TaskRow, uid: string, memberId: string): boolean {
  if (task.visibility === "family") return true;
  if (task.created_by === uid) return true;
  if (task.assigned_member_id === memberId) return true;
  return false;
}

/**
 * Pure permission-filtered context builder (v1):
 * - Calendar events (next 14 days, strictly visibility-checked)
 * - Open tasks (strictly visibility-checked)
 * - Active grocery lists + open unchecked items
 * - Basic active family member names and roles
 * Never includes map locations, trip history, finance, or excluded/other-private items.
 */
export function buildFilteredContextPayload(raw: RawFamilyContextRecords): {
  members: AylaContextMember[];
  events: AylaContextEvent[];
  tasks: AylaContextTask[];
  groceryLists: AylaContextGroceryList[];
  groceryItems: AylaContextGroceryItem[];
} {
  const activeMembers = raw.members
    .filter((m) => m.status === "active")
    .map((m) => ({
      member_id: m.id,
      display_name: m.display_name.slice(0, 80),
      role: m.role,
    }));
  const memberNameById = new Map(activeMembers.map((m) => [m.member_id, m.display_name]));

  const from = raw.todayIso;
  const to = addDate(from, AYLA_CONTEXT_EVENT_DAYS);
  const windowRange = instantRange(from, to, raw.timezone);
  const fromMs = Date.parse(windowRange.from);
  const toMs = Date.parse(windowRange.to);

  const expandedEvents: AylaContextEvent[] = [];
  for (const ev of raw.events) {
    if (!canUserReadEvent(ev, raw.uid, raw.memberId)) continue;
    const sMs = Date.parse(ev.starts_at);
    const eMs = Date.parse(ev.ends_at);
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs)) continue;
    if (ev.recurrence) {
      if (sMs >= toMs || (ev.recurrence.until && ev.recurrence.until < from)) continue;
    } else if (sMs >= toMs || eMs < fromMs) {
      continue;
    }

    try {
      const occurrences = expandEvent(ev, from, to, raw.timezone, ev.skipped_dates);
      for (const occ of occurrences) {
        expandedEvents.push({
          id: ev.id,
          title: ev.title.slice(0, 140),
          date: occ.date,
          start: occ.start,
          end: occ.end,
          all_day: ev.all_day,
          category: ev.category,
          visibility: ev.visibility,
          location_text: ev.location_text.slice(0, 140),
          description: ev.description.slice(0, 400),
        });
      }
    } catch {
      // Skip malformed recurrence cleanly without leaking anything
    }
  }

  expandedEvents.sort(
    (a, b) => Date.parse(a.start) - Date.parse(b.start) || a.title.localeCompare(b.title),
  );

  const visibleTasks: AylaContextTask[] = raw.tasks
    .filter((t) => t.status === "open" && canUserReadTask(t, raw.uid, raw.memberId))
    .sort((a, b) => {
      if (a.due_at && b.due_at) return Date.parse(a.due_at) - Date.parse(b.due_at);
      if (a.due_at) return -1;
      if (b.due_at) return 1;
      return b.created_at.localeCompare(a.created_at);
    })
    .slice(0, AYLA_CONTEXT_MAX_TASKS)
    .map((t) => ({
      id: t.id,
      title: t.title.slice(0, 140),
      notes: t.notes.slice(0, 400),
      due_at: t.due_at,
      visibility: t.visibility,
      assigned_member_id: t.assigned_member_id,
      assigned_to_name: t.assigned_member_id
        ? (memberNameById.get(t.assigned_member_id) ?? null)
        : null,
    }));

  const activeLists = raw.lists
    .filter((l) => !l.archived_at)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const listById = new Map(activeLists.map((l) => [l.id, l]));

  const openItems: AylaContextGroceryItem[] = raw.items
    .filter((item) => !item.is_checked && listById.has(item.list_id))
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
    .slice(0, AYLA_CONTEXT_MAX_ITEMS)
    .map((item) => ({
      id: item.id,
      list_id: item.list_id,
      list_name: listById.get(item.list_id)?.name ?? "",
      name: item.name.slice(0, 120),
      quantity: item.quantity.slice(0, 60),
      note: item.note.slice(0, 200),
      category: item.category.slice(0, 60),
    }));

  return {
    members: activeMembers,
    events: expandedEvents.slice(0, AYLA_CONTEXT_MAX_EVENTS),
    tasks: visibleTasks,
    groceryLists: activeLists.map((l) => ({
      id: l.id,
      name: l.name.slice(0, 80),
      kind: l.kind,
    })),
    groceryItems: openItems,
  };
}

function asLanguage(value: unknown, override?: Lang): Lang {
  if (
    override &&
    (override === "az" || override === "en" || override === "ru" || override === "tr")
  ) {
    return override;
  }
  if (value === "az" || value === "en" || value === "ru" || value === "tr") return value;
  return "az";
}

function asRole(value: unknown): FamilyRole {
  if (value === "owner" || value === "adult" || value === "teen" || value === "child") {
    return value;
  }
  return "child";
}

function toEventRow(id: string, d: Record<string, unknown>): EventRow {
  const participantIds = Array.isArray(d["participant_member_ids"])
    ? (d["participant_member_ids"] as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  const skipped_dates = Array.isArray(d["skipped_dates"])
    ? (d["skipped_dates"] as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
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
    timezone: typeof d["timezone"] === "string" && d["timezone"] ? d["timezone"] : "Asia/Baku",
    visibility: (d["visibility"] ?? "private") as EventVisibility,
    recurrence: (d["recurrence"] ?? null) as RecurrenceRule | null,
    followup_enabled: Boolean(d["followup_enabled"]),
    participant_member_ids: participantIds,
    participant_responses: {},
    skipped_dates,
    completions: {},
    event_participants: [],
    event_exceptions: [],
    event_completions: [],
    created_at: String(d["created_at"] ?? ""),
    updated_at: String(d["updated_at"] ?? ""),
  };
}

function toTaskRow(id: string, d: Record<string, unknown>): TaskRow {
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
    completed_at: typeof d["completed_at"] === "string" ? d["completed_at"] : null,
    completed_by_member_id:
      typeof d["completed_by_member_id"] === "string" ? d["completed_by_member_id"] : null,
    created_at: String(d["created_at"] ?? ""),
    updated_at: String(d["updated_at"] ?? ""),
  };
}

function toListRow(id: string, d: Record<string, unknown>): ListRow {
  return {
    id,
    family_id: String(d["family_id"] ?? ""),
    created_by: String(d["created_by"] ?? ""),
    name: String(d["name"] ?? ""),
    kind: (d["kind"] ?? "weekly") as ListKind,
    archived_at: typeof d["archived_at"] === "string" ? d["archived_at"] : null,
    created_at: String(d["created_at"] ?? ""),
    updated_at: String(d["updated_at"] ?? ""),
  };
}

function toItemRow(id: string, d: Record<string, unknown>): ItemRow {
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
    checked_at: typeof d["checked_at"] === "string" ? d["checked_at"] : null,
    checked_by_member_id:
      typeof d["checked_by_member_id"] === "string" ? d["checked_by_member_id"] : null,
    sort_order: typeof d["sort_order"] === "number" ? d["sort_order"] : 0,
    created_at: String(d["created_at"] ?? ""),
    updated_at: String(d["updated_at"] ?? ""),
  };
}

export async function verifyAndConsumeAylaRateLimit(params: {
  familyId: string;
  uid: string;
  date: string;
  idToken: string;
  userDailyLimit?: number;
  familyDailyLimit?: number;
}): Promise<{ userCount: number; familyCount: number }> {
  const userCap = params.userDailyLimit ?? AYLA_USER_DAILY_LIMIT;
  const familyCap = params.familyDailyLimit ?? AYLA_FAMILY_DAILY_LIMIT;
  const usageId = `${params.uid}_${params.date}`;

  const [myUsageDoc, familyUsageDocs] = await Promise.all([
    firestoreGetDoc(`families/${params.familyId}/aylaUsage/${usageId}`, params.idToken),
    firestoreRunQuery(`families/${params.familyId}`, "aylaUsage", params.idToken, {
      where: {
        fieldFilter: {
          field: { fieldPath: "date" },
          op: "EQUAL",
          value: { stringValue: params.date },
        },
      },
      limit: 200,
    }),
  ]);

  const currentUserCount =
    typeof myUsageDoc?.data["count"] === "number" ? myUsageDoc.data["count"] : 0;
  let currentFamilyTotal = 0;
  for (const row of familyUsageDocs) {
    if (typeof row.data["count"] === "number") {
      currentFamilyTotal += row.data["count"];
    }
  }

  if (currentUserCount >= userCap || currentFamilyTotal >= familyCap) {
    throw new Error("rate_limit");
  }

  await firestoreCommitUsageIncrement({
    familyId: params.familyId,
    uid: params.uid,
    date: params.date,
    idToken: params.idToken,
    currentCount: currentUserCount,
    ...(myUsageDoc?.updateTime ? { existingUpdateTime: myUsageDoc.updateTime } : {}),
  });

  return {
    userCount: currentUserCount + 1,
    familyCount: currentFamilyTotal + 1,
  };
}

export async function loadPermittedAylaContext(params: {
  uid: string;
  idToken: string;
  languageOverride?: Lang;
}): Promise<AylaUserContext> {
  const profileDoc = await firestoreGetDoc(`profiles/${params.uid}`, params.idToken);
  if (!profileDoc) throw new Error("forbidden");

  const familyId =
    typeof profileDoc.data["family_id"] === "string" && profileDoc.data["family_id"]
      ? profileDoc.data["family_id"]
      : "";
  if (!familyId) throw new Error("forbidden");

  const memberIdx = await firestoreGetDoc(
    `families/${familyId}/memberByUid/${params.uid}`,
    params.idToken,
  );
  if (!memberIdx || memberIdx.data["status"] !== "active") {
    throw new Error("forbidden");
  }

  const memberId = String(memberIdx.data["member_id"] ?? "");
  const role = asRole(memberIdx.data["role"]);
  if (!memberId) throw new Error("forbidden");

  const timezone =
    typeof profileDoc.data["timezone"] === "string" && profileDoc.data["timezone"]
      ? profileDoc.data["timezone"]
      : "Asia/Baku";
  const todayIso = todayInZone(timezone);
  const language = asLanguage(profileDoc.data["language"], params.languageOverride);
  const displayName =
    typeof profileDoc.data["display_name"] === "string" && profileDoc.data["display_name"]
      ? profileDoc.data["display_name"]
      : "Family Member";

  // Run rule-aligned scoped queries using the caller's own Firebase token
  const [
    membersDocs,
    familyEventsDocs,
    myEventsDocs,
    selectedEventsDocs,
    familyTasksDocs,
    assignedTasksDocs,
    createdTasksDocs,
    listsDocs,
    itemsDocs,
  ] = await Promise.all([
    firestoreRunQuery(`families/${familyId}`, "members", params.idToken, { limit: 200 }),
    firestoreRunQuery(`families/${familyId}`, "events", params.idToken, {
      where: {
        fieldFilter: {
          field: { fieldPath: "visibility" },
          op: "EQUAL",
          value: { stringValue: "family" },
        },
      },
      limit: 200,
    }),
    firestoreRunQuery(`families/${familyId}`, "events", params.idToken, {
      where: {
        fieldFilter: {
          field: { fieldPath: "created_by" },
          op: "EQUAL",
          value: { stringValue: params.uid },
        },
      },
      limit: 200,
    }),
    firestoreRunQuery(`families/${familyId}`, "events", params.idToken, {
      where: {
        fieldFilter: {
          field: { fieldPath: "participant_member_ids" },
          op: "ARRAY_CONTAINS",
          value: { stringValue: memberId },
        },
      },
      limit: 200,
    }),
    firestoreRunQuery(`families/${familyId}`, "tasks", params.idToken, {
      where: {
        fieldFilter: {
          field: { fieldPath: "visibility" },
          op: "EQUAL",
          value: { stringValue: "family" },
        },
      },
      limit: 200,
    }),
    firestoreRunQuery(`families/${familyId}`, "tasks", params.idToken, {
      where: {
        fieldFilter: {
          field: { fieldPath: "assigned_member_id" },
          op: "EQUAL",
          value: { stringValue: memberId },
        },
      },
      limit: 200,
    }),
    firestoreRunQuery(`families/${familyId}`, "tasks", params.idToken, {
      where: {
        fieldFilter: {
          field: { fieldPath: "created_by" },
          op: "EQUAL",
          value: { stringValue: params.uid },
        },
      },
      limit: 200,
    }),
    firestoreRunQuery(`families/${familyId}`, "groceryLists", params.idToken, { limit: 100 }),
    firestoreRunQuery(`families/${familyId}`, "groceryItems", params.idToken, { limit: 300 }),
  ]);

  const eventsById = new Map<string, EventRow>();
  for (const doc of [...familyEventsDocs, ...myEventsDocs, ...selectedEventsDocs]) {
    if (!eventsById.has(doc.id)) eventsById.set(doc.id, toEventRow(doc.id, doc.data));
  }

  const tasksById = new Map<string, TaskRow>();
  for (const doc of [...familyTasksDocs, ...assignedTasksDocs, ...createdTasksDocs]) {
    if (!tasksById.has(doc.id)) tasksById.set(doc.id, toTaskRow(doc.id, doc.data));
  }

  const members = membersDocs.map((m) => ({
    id: m.id,
    display_name: String(m.data["display_name"] ?? ""),
    role: asRole(m.data["role"]),
    status: String(m.data["status"] ?? "removed"),
  }));

  const lists = listsDocs.map((l) => toListRow(l.id, l.data));
  const items = itemsDocs.map((i) => toItemRow(i.id, i.data));

  const filtered = buildFilteredContextPayload({
    uid: params.uid,
    memberId,
    timezone,
    todayIso,
    members,
    events: [...eventsById.values()],
    tasks: [...tasksById.values()],
    lists,
    items,
  });

  return {
    uid: params.uid,
    familyId,
    memberId,
    role,
    displayName,
    language,
    timezone,
    todayIso,
    ...filtered,
  };
}
