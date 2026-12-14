import { Temporal } from "@js-temporal/polyfill";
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
import {
  addDate,
  expandEvent,
  instantRange,
  localFields,
  todayInZone,
} from "@/features/organizer/time";
import {
  AYLA_CONTEXT_DESC_MAX_CHARS,
  AYLA_CONTEXT_EVENT_DAYS,
  AYLA_CONTEXT_LOC_MAX_CHARS,
  AYLA_CONTEXT_MAX_EVENTS,
  AYLA_CONTEXT_MAX_ITEMS,
  AYLA_CONTEXT_MAX_TASKS,
  AYLA_CONTEXT_NOTES_MAX_CHARS,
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
  title: string;
  date: string;
  end_date?: string;
  start_local?: string;
  end_local?: string;
  all_day?: true;
  cat?: EventCategory;
  loc?: string;
  desc?: string;
}

export interface AylaContextTask {
  title: string;
  due_local?: string;
  notes?: string;
  assignee?: string;
}

export interface AylaContextGroceryItem {
  name: string;
  qty?: string;
  note?: string;
  cat?: string;
  list?: string;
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

function normalizeZone(rawZone: string): string {
  const candidate = rawZone?.trim() || "Asia/Baku";
  try {
    Temporal.Now.zonedDateTimeISO(candidate);
    return candidate;
  } catch {
    return "UTC";
  }
}

function trimTo(raw: string | null | undefined, maxChars: number): string | undefined {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return undefined;
  return trimmed.length > maxChars ? trimmed.slice(0, maxChars) : trimmed;
}

function formatDueLocal(dueAt: string | null | undefined, zone: string): string | undefined {
  if (!dueAt) return undefined;
  try {
    const f = localFields(dueAt, zone);
    return `${f.date} ${f.time}`;
  } catch {
    return undefined;
  }
}

function allDayEndDate(endIso: string, startDate: string): string | undefined {
  try {
    const endDate = Temporal.Instant.from(endIso)
      .toZonedDateTimeISO("UTC")
      .toPlainDate()
      .toString();
    return endDate > startDate ? endDate : undefined;
  } catch {
    const fallback = endIso.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(fallback) && fallback > startDate ? fallback : undefined;
  }
}

/**
 * Pure permission-filtered, compact, local-wall-clock context builder:
 * - Calendar events (next 14 days, strictly visibility-checked, converted to local wall-clock times)
 * - Open tasks (strictly visibility-checked, due_local in user's local timezone)
 * - Active grocery lists + open unchecked items
 * - Basic active family member names and roles
 * Drops unused IDs, visibility, nulls, and empty fields; never includes raw UTC timestamps,
 * map locations, trip history, finance, or excluded/other-private items.
 */
export function buildFilteredContextPayload(raw: RawFamilyContextRecords): {
  members: AylaContextMember[];
  events: AylaContextEvent[];
  tasks: AylaContextTask[];
  groceryLists: AylaContextGroceryList[];
  groceryItems: AylaContextGroceryItem[];
} {
  const tz = normalizeZone(raw.timezone);

  const activeMembers = raw.members
    .filter((m) => m.status === "active")
    .map((m) => ({
      member_id: m.id,
      display_name: m.display_name.trim().slice(0, 80),
      role: m.role,
    }));
  const memberNameById = new Map(activeMembers.map((m) => [m.member_id, m.display_name]));

  const from = raw.todayIso;
  const to = addDate(from, AYLA_CONTEXT_EVENT_DAYS);
  const windowRange = instantRange(from, to, tz);
  const fromMs = Date.parse(windowRange.from);
  const toMs = Date.parse(windowRange.to);

  const expandedEntries: Array<{ sortMs: number; event: AylaContextEvent }> = [];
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
      const occurrences = expandEvent(ev, from, to, tz, ev.skipped_dates);
      const loc = trimTo(ev.location_text, AYLA_CONTEXT_LOC_MAX_CHARS);
      const desc = trimTo(ev.description, AYLA_CONTEXT_DESC_MAX_CHARS);
      const cat = ev.category && ev.category !== "other" ? ev.category : undefined;
      const title = ev.title.trim().slice(0, 140);

      for (const occ of occurrences) {
        let ctxEvent: AylaContextEvent;
        if (ev.all_day) {
          const endDate = allDayEndDate(occ.end, occ.date);
          ctxEvent = {
            title,
            date: occ.date,
            ...(endDate ? { end_date: endDate } : {}),
            all_day: true,
            ...(cat ? { cat } : {}),
            ...(loc ? { loc } : {}),
            ...(desc ? { desc } : {}),
          };
        } else {
          const startLocal = localFields(occ.start, tz);
          const endLocal = localFields(occ.end, tz);
          ctxEvent = {
            title,
            date: startLocal.date,
            ...(endLocal.date !== startLocal.date ? { end_date: endLocal.date } : {}),
            start_local: startLocal.time,
            end_local: endLocal.time,
            ...(cat ? { cat } : {}),
            ...(loc ? { loc } : {}),
            ...(desc ? { desc } : {}),
          };
        }
        expandedEntries.push({
          sortMs: Date.parse(occ.start),
          event: ctxEvent,
        });
      }
    } catch {
      // Skip malformed recurrence cleanly without leaking anything
    }
  }

  expandedEntries.sort((a, b) => a.sortMs - b.sortMs || a.event.title.localeCompare(b.event.title));

  const visibleTasks: AylaContextTask[] = raw.tasks
    .filter((t) => t.status === "open" && canUserReadTask(t, raw.uid, raw.memberId))
    .sort((a, b) => {
      if (a.due_at && b.due_at) return Date.parse(a.due_at) - Date.parse(b.due_at);
      if (a.due_at) return -1;
      if (b.due_at) return 1;
      return b.created_at.localeCompare(a.created_at);
    })
    .slice(0, AYLA_CONTEXT_MAX_TASKS)
    .map((t) => {
      const dueLocal = formatDueLocal(t.due_at, tz);
      const notes = trimTo(t.notes, AYLA_CONTEXT_NOTES_MAX_CHARS);
      const assignee = t.assigned_member_id
        ? trimTo(memberNameById.get(t.assigned_member_id), 80)
        : undefined;
      return {
        title: t.title.trim().slice(0, 140),
        ...(dueLocal ? { due_local: dueLocal } : {}),
        ...(notes ? { notes } : {}),
        ...(assignee ? { assignee } : {}),
      };
    });

  const activeLists = raw.lists
    .filter((l) => !l.archived_at)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const listById = new Map(activeLists.map((l) => [l.id, l]));
  const includeListName = activeLists.length > 1;

  const openItems: AylaContextGroceryItem[] = raw.items
    .filter((item) => !item.is_checked && listById.has(item.list_id))
    .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
    .slice(0, AYLA_CONTEXT_MAX_ITEMS)
    .map((item) => {
      const qty = trimTo(item.quantity, 60);
      const note = trimTo(item.note, AYLA_CONTEXT_NOTES_MAX_CHARS);
      const cat = trimTo(item.category, 60);
      const listName = includeListName ? trimTo(listById.get(item.list_id)?.name, 80) : undefined;
      return {
        name: item.name.trim().slice(0, 120),
        ...(qty ? { qty } : {}),
        ...(note ? { note } : {}),
        ...(cat ? { cat } : {}),
        ...(listName ? { list: listName } : {}),
      };
    });

  return {
    members: activeMembers,
    events: expandedEntries.slice(0, AYLA_CONTEXT_MAX_EVENTS).map((entry) => entry.event),
    tasks: visibleTasks,
    groceryLists: activeLists.map((l) => ({
      id: l.id,
      name: l.name.trim().slice(0, 80),
      kind: l.kind,
    })),
    groceryItems: openItems,
  };
}

export function buildCompactContextSnapshot(
  ctx: Pick<AylaUserContext, "members" | "events" | "tasks" | "groceryLists" | "groceryItems">,
) {
  return {
    members: ctx.members.map((m) => ({
      id: m.member_id,
      name: m.display_name,
      role: m.role,
    })),
    events: ctx.events,
    tasks: ctx.tasks,
    lists: ctx.groceryLists,
    items: ctx.groceryItems,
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

function cap(key: string, maximum: number) {
  const raw = process.env[key]?.trim();
  if (raw === undefined) return maximum;
  if (!/^\d+$/.test(raw) || Number(raw) > maximum) throw Error("invalid_quota");
  return Number(raw);
}

function usageCount(value: unknown): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0)
    throw Error("invalid_quota");
  return value;
}

export async function verifyAndConsumeAylaRateLimit(params: {
  familyId: string;
  uid: string;
  date: string;
  idToken: string;
}): Promise<{ userCount: number; familyCount: number }> {
  const { familyId, uid, idToken, date } = params;
  const month = date.slice(0, 7);
  const userCap = cap("AYLA_USER_DAILY_LIMIT", AYLA_USER_DAILY_LIMIT);
  const familyCap = cap("AYLA_FAMILY_DAILY_LIMIT", AYLA_FAMILY_DAILY_LIMIT);
  const userMonthCap = cap("AYLA_USER_MONTHLY_LIMIT", 31 * AYLA_USER_DAILY_LIMIT);
  const familyMonthCap = cap("AYLA_FAMILY_MONTHLY_LIMIT", 31 * AYLA_FAMILY_DAILY_LIMIT);
  if (![userCap, familyCap, userMonthCap, familyMonthCap].every(Boolean)) throw Error("rate_limit");
  const parent = "families/" + familyId;
  const path = parent + "/aylaUsage/";
  const userDay = uid + "_" + date;
  for (let attempt = 0; attempt < 7; attempt++) {
    // Read shared versions FIRST. Every success changes both versions, even
    // when two callers have different user IDs. Never retry an unknown commit.
    const counters = await Promise.all(
      [month, date].map(async (period) => {
        const row = await firestoreGetDoc(path + period, idToken);
        if (row && !row.updateTime) throw Error("invalid_quota");
        return {
          period,
          count: row ? usageCount(row.data["count"]) : 0,
          ...(row?.updateTime ? { updateTime: row.updateTime } : {}),
        };
      }),
    );
    const [mine, records] = await Promise.all([
      firestoreGetDoc(path + userDay, idToken),
      // Include legacy usage and all members. Rollups have no date field.
      firestoreRunQuery(parent, "aylaUsage", idToken, {
        limit: null,
        where: {
          compositeFilter: {
            op: "AND",
            filters: [
              {
                fieldFilter: {
                  field: { fieldPath: "date" },
                  op: "GREATER_THAN_OR_EQUAL",
                  value: { stringValue: month + "-01" },
                },
              },
              {
                fieldFilter: {
                  field: { fieldPath: "date" },
                  op: "LESS_THAN_OR_EQUAL",
                  value: { stringValue: month + "-31" },
                },
              },
            ],
          },
        },
      }),
    ]);
    let familyDay = 0,
      userMonth = 0,
      familyMonth = 0;
    for (const row of records) {
      const n = usageCount(row.data["count"]);
      familyMonth += n;
      if (row.data["date"] === date) familyDay += n;
      if (row.data["user_id"] === uid) userMonth += n;
    }
    // Aggregate counters survive individual account cleanup.
    familyDay = Math.max(familyDay, counters[1]!.count);
    familyMonth = Math.max(familyMonth, counters[0]!.count);
    const user = mine ? usageCount(mine.data["count"]) : 0;
    if (
      user >= userCap ||
      familyDay >= familyCap ||
      userMonth >= userMonthCap ||
      familyMonth >= familyMonthCap
    )
      throw Error("rate_limit");
    try {
      await firestoreCommitUsageIncrement({
        familyId,
        uid,
        date,
        idToken,
        currentCount: user,
        counters,
        ...(mine?.updateTime ? { existingUpdateTime: mine.updateTime } : {}),
      });
      return { userCount: user + 1, familyCount: familyDay + 1 };
    } catch (e) {
      if (!(e instanceof Error) || attempt === 6) throw e;
      // Rules can reject stale counts before the updateTime precondition.
      // A changed version and still-authorized read distinguish contention.
      if (e.message === "forbidden") {
        const current = await firestoreGetDoc(path + month, idToken);
        if (!current || current.updateTime === counters[0]!.updateTime) throw e;
      } else if (e.message !== "usage_conflict") throw e;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 10 * 2 ** attempt));
    }
  }
  throw Error("usage_conflict");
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

  const timezone = normalizeZone(
    typeof profileDoc.data["timezone"] === "string" && profileDoc.data["timezone"]
      ? profileDoc.data["timezone"]
      : "Asia/Baku",
  );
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
