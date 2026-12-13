import type { AccountData } from "@/features/account/functions";
import type { Dict } from "@/i18n/en";
import type { LoadedEvent } from "./data";
import { addDate, instantRange, localFields, type Occurrence } from "./time";

export const LONG_PRESS_MS = 1200;
export const TOAST_UNDO_MS = 5000;
export const DONE_RETENTION_DAYS = 3;
export const HOLD_MOVE_CANCEL_PX = 10;

export const DONE_STORAGE_KEY = "ailem.home.eventDone.v1";
export const HINT_STORAGE_KEY = "ailem.home.hints.v1";

export type DoneEntry = {
  date: string;
  doneAt: number;
};

export type HomeHintKey = "deviceDone" | "holdEdit";

// In-memory fallback so completion and dismissals continue working in private/sandboxed webviews.
const memoryDoneMap = new Map<string, DoneEntry>();
const memoryDismissedHints = new Set<HomeHintKey>();

export function getDoneKey(memberId: string, eventId: string, occurrenceDate: string): string {
  return `${memberId || "self"}:${eventId}:${occurrenceDate}`;
}

export function isStaleDoneEntry(entry: DoneEntry, today: string, nowMs = Date.now()): boolean {
  const cutoffDate = addDate(today, -DONE_RETENTION_DAYS);
  if (!entry || typeof entry.date !== "string") return true;
  if (entry.date < cutoffDate) return true;
  if (
    typeof entry.doneAt === "number" &&
    nowMs - entry.doneAt > (DONE_RETENTION_DAYS + 1) * 86_400_000
  ) {
    return true;
  }
  return false;
}

function readRawDoneStorage(): Record<string, DoneEntry> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(DONE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, DoneEntry>;
  } catch {
    return null;
  }
}

function writeRawDoneStorage(entries: Record<string, DoneEntry>): boolean {
  if (typeof window === "undefined") return false;
  try {
    window.localStorage.setItem(DONE_STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

export function readPrunedDoneMap(today: string, nowMs = Date.now()): Record<string, DoneEntry> {
  const stored = readRawDoneStorage();
  const source: Record<string, DoneEntry> = stored ?? Object.fromEntries(memoryDoneMap.entries());
  const next: Record<string, DoneEntry> = {};
  let removed = false;

  for (const [key, entry] of Object.entries(source)) {
    if (isStaleDoneEntry(entry, today, nowMs)) {
      removed = true;
      memoryDoneMap.delete(key);
    } else {
      next[key] = entry;
      memoryDoneMap.set(key, entry);
    }
  }

  if (removed && stored !== null) {
    writeRawDoneStorage(next);
  }
  return next;
}

export function setEventDone({
  memberId,
  eventId,
  occurrenceDate,
  today,
  done,
  nowMs = Date.now(),
}: {
  memberId: string;
  eventId: string;
  occurrenceDate: string;
  today: string;
  done: boolean;
  nowMs?: number;
}): Record<string, DoneEntry> {
  const key = getDoneKey(memberId, eventId, occurrenceDate);
  const current = readPrunedDoneMap(today, nowMs);
  if (done) {
    const entry: DoneEntry = { date: occurrenceDate, doneAt: nowMs };
    current[key] = entry;
    memoryDoneMap.set(key, entry);
  } else {
    delete current[key];
    memoryDoneMap.delete(key);
  }
  writeRawDoneStorage(current);
  return current;
}

export function clearHomeDeviceMemoryForTests(): void {
  memoryDoneMap.clear();
  memoryDismissedHints.clear();
}

function readHintsStorage(): Partial<Record<HomeHintKey, boolean>> | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(HINT_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Partial<Record<HomeHintKey, boolean>>;
  } catch {
    return null;
  }
}

export function isHomeHintDismissed(hint: HomeHintKey): boolean {
  if (memoryDismissedHints.has(hint)) return true;
  const stored = readHintsStorage();
  if (stored?.[hint]) {
    memoryDismissedHints.add(hint);
    return true;
  }
  return false;
}

export function dismissHomeHint(hint: HomeHintKey): void {
  memoryDismissedHints.add(hint);
  const stored = readHintsStorage() ?? {};
  stored[hint] = true;
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(HINT_STORAGE_KEY, JSON.stringify(stored));
    } catch {
      // Safe fallback: kept in memoryDismissedHints for the session.
    }
  }
}

/**
 * Matches EventDetails and firestore.rules:
 * adults can edit their own events, and the family owner can also edit family-visible events.
 * Youth (child/teen) cannot edit events.
 */
export function canEditHomeEvent(event: LoadedEvent, account: AccountData): boolean {
  const role = account.membership?.role;
  const isAdult = role === "owner" || role === "adult";
  if (!isAdult) return false;
  const creator = event.created_by === account.profile?.id;
  return creator || (role === "owner" && event.visibility === "family");
}

/**
 * Strict 24-hour HH:MM string in the viewer's target timezone via Temporal.
 */
export function formatTime24(instant: string, zone: string): string {
  return localFields(instant, zone).time;
}

export function formatInCountdown(diffMs: number, t: (k: keyof Dict) => string): string {
  const totalMinutes = Math.max(1, Math.ceil(diffMs / 60_000));
  if (totalMinutes < 60) {
    return t("real.home.timeline.inMin").replace("{m}", String(totalMinutes));
  }
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (m === 0) {
    return t("real.home.timeline.inHours").replace("{h}", String(h));
  }
  return t("real.home.timeline.inHoursMin").replace("{h}", String(h)).replace("{m}", String(m));
}

export type TimelineGroups = {
  allDay: Occurrence[];
  now: Occurrence[];
  next: { occurrence: Occurrence; startsInMs: number } | null;
  later: Occurrence[];
  earlier: Occurrence[];
  upcoming: Occurrence[];
  hasAnyToday: boolean;
};

export function classifyTimelineOccurrences(
  occurrences: Occurrence[],
  {
    nowMs,
    today,
    zone,
  }: {
    nowMs: number;
    today: string;
    zone: string;
  },
): TimelineGroups {
  const sorted = [...occurrences].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  const todayUtcStart = Date.parse(`${today}T00:00:00Z`);
  const tomorrowUtcStart = Date.parse(`${addDate(today, 1)}T00:00:00Z`);
  const { to: todayEndIso } = instantRange(today, addDate(today, 1), zone);
  const todayEndMs = Date.parse(todayEndIso);
  const currentMinute = Math.floor(nowMs / 60_000);

  const allDay: Occurrence[] = [];
  const now: Occurrence[] = [];
  const laterTodayCandidates: Occurrence[] = [];
  const earlier: Occurrence[] = [];
  const upcoming: Occurrence[] = [];

  for (const occ of sorted) {
    const startMs = Date.parse(occ.start);
    const endMs = Date.parse(occ.end);

    if (occ.event.all_day) {
      if (startMs < tomorrowUtcStart && endMs > todayUtcStart) {
        allDay.push(occ);
      } else if (startMs >= tomorrowUtcStart) {
        upcoming.push(occ);
      }
      continue;
    }

    if (startMs >= todayEndMs) {
      upcoming.push(occ);
      continue;
    }

    const isZeroDurationNow = endMs <= startMs && Math.floor(startMs / 60_000) === currentMinute;
    const isOngoing = startMs <= nowMs && nowMs < endMs;

    if (isOngoing || isZeroDurationNow) {
      now.push(occ);
    } else if (endMs <= nowMs) {
      earlier.push(occ);
    } else {
      laterTodayCandidates.push(occ);
    }
  }

  let next: TimelineGroups["next"] = null;
  let later: Occurrence[] = [];
  if (laterTodayCandidates.length > 0) {
    const first = laterTodayCandidates[0]!;
    next = {
      occurrence: first,
      startsInMs: Math.max(0, Date.parse(first.start) - nowMs),
    };
    later = laterTodayCandidates.slice(1);
  }

  const hasAnyToday =
    allDay.length > 0 || now.length > 0 || next !== null || later.length > 0 || earlier.length > 0;

  return {
    allDay,
    now,
    next,
    later,
    earlier,
    upcoming,
    hasAnyToday,
  };
}

export function categoryBarClass(category: LoadedEvent["category"]): string {
  switch (category) {
    case "health":
    case "family":
    case "home":
      return "bg-forest";
    case "sport":
    case "school":
      return "bg-orb-core";
    case "celebration":
      return "bg-accent";
    case "work":
      return "bg-ink/70";
    default:
      return "bg-muted-foreground/50";
  }
}

/**
 * Resolves the single-line display name shown in the greeting:
 * prefers member nickname if non-empty, otherwise first word of displayName.
 */
export function resolveGreetingName(displayName: string, nickname?: string | null): string {
  const nick = (nickname ?? "").trim();
  if (nick) return nick;
  const trimmed = displayName.trim();
  if (!trimmed) return "";
  return trimmed.split(/\s+/)[0] ?? trimmed;
}

export type TodayHeaderStatus =
  | { kind: "count"; remainingCount: number }
  | { kind: "all_done"; remainingCount: 0 }
  | { kind: "empty"; remainingCount: 0 };

/**
 * Computes remaining events for Today header (allDay + now + next + later).
 * Earlier today events NEVER count as remaining; when 0 remain and earlier > 0, shows "All done".
 */
export function getTodayHeaderStatus(groups: TimelineGroups): TodayHeaderStatus {
  const remainingCount =
    groups.allDay.length + groups.now.length + (groups.next ? 1 : 0) + groups.later.length;

  if (remainingCount > 0) {
    return { kind: "count", remainingCount };
  }
  if (groups.earlier.length > 0) {
    return { kind: "all_done", remainingCount: 0 };
  }
  return { kind: "empty", remainingCount: 0 };
}

export type AylaHomeSuggestion = {
  id: "plan_tomorrow" | "add_groceries" | "homework" | "organize_day" | "week_plan";
  labelKey: keyof Dict;
  promptKey: keyof Dict;
};

/**
 * Picks at most 2 contextual suggestion chips for the Home Ayla strip.
 */
export function getContextualAylaSuggestions({
  isYouth,
  hour,
  groceriesLoadedAndEmpty,
  openTasksCount,
}: {
  isYouth: boolean;
  hour: number;
  groceriesLoadedAndEmpty: boolean;
  openTasksCount: number;
}): AylaHomeSuggestion[] {
  const result: AylaHomeSuggestion[] = [];

  if (hour >= 17) {
    result.push({
      id: "plan_tomorrow",
      labelKey: "real.home.chip.planTomorrow",
      promptKey: "real.home.chip.planTomorrowPrompt",
    });
  }

  if (isYouth) {
    result.push({
      id: "homework",
      labelKey: "ai.chip.homework",
      promptKey: "ai.chip.homework",
    });
    if (result.length < 2) {
      result.push({
        id: "organize_day",
        labelKey: "real.home.chip.organizeDay",
        promptKey: "real.home.chip.organizeDayPrompt",
      });
    }
    return result.slice(0, 2);
  }

  if (groceriesLoadedAndEmpty) {
    result.push({
      id: "add_groceries",
      labelKey: "real.home.chip.addGroceries",
      promptKey: "real.home.chip.addGroceriesPrompt",
    });
  }

  if (result.length < 2 && openTasksCount > 0) {
    result.push({
      id: "organize_day",
      labelKey: "real.home.chip.organizeDay",
      promptKey: "real.home.chip.organizeDayPrompt",
    });
  }

  if (result.length < 2) {
    result.push({
      id: "week_plan",
      labelKey: "real.home.chip.weekPlan",
      promptKey: "real.home.chip.weekPlanPrompt",
    });
  }

  if (result.length < 2 && !result.some((s) => s.id === "add_groceries")) {
    result.push({
      id: "add_groceries",
      labelKey: "real.home.chip.addGroceries",
      promptKey: "real.home.chip.addGroceriesPrompt",
    });
  }

  return result.slice(0, 2);
}
