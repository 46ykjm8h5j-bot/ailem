export type InboxSegment = "all" | "action" | "updates";
export type InboxViewMode = "inbox" | "snoozed" | "archived";
export type InboxDayGroup = "today" | "yesterday" | "earlier";

export type InboxCategory =
  "requests" | "calendar" | "tasks" | "money" | "safety" | "pings" | "ayla";

export type InboxItemType =
  | "purchase_request"
  | "allowance_paid"
  | "event_invite"
  | "conflict_notice"
  | "task_assigned"
  | "ping_received"
  | "arrival_alert"
  | "sos_alert"
  | "grocery_reminder"
  | "ayla_suggestion"
  | "weekly_summary";

export interface InboxPreviewItem {
  id: string;
  type: InboxItemType;
  category: InboxCategory;
  personId: string;
  day: InboxDayGroup;
  needsAction: boolean;
  initialUnread: boolean;
  pinned?: boolean;
  dismissible?: boolean;
}

export interface InboxItemState {
  read: boolean;
  snoozed: boolean;
  archived: boolean;
  dismissed: boolean;
}

export type InboxStateMap = Record<string, InboxItemState>;

export interface InboxNotificationSettings {
  categories: Record<InboxCategory, boolean>;
  mutedMemberIds: string[];
  quietHoursEnabled: boolean;
  quietFrom: string;
  quietTo: string;
}

export const INBOX_SWIPE_THRESHOLD = 72;

export const INBOX_CATEGORIES: InboxCategory[] = [
  "requests",
  "calendar",
  "tasks",
  "money",
  "safety",
  "pings",
  "ayla",
];

export function formatBellBadge(count: number): string | null {
  if (!Number.isFinite(count) || count <= 0) return null;
  const whole = Math.floor(count);
  if (whole <= 0) return null;
  return whole > 99 ? "99+" : String(whole);
}

export function createInitialInboxState(items: readonly InboxPreviewItem[]): InboxStateMap {
  const map: InboxStateMap = {};
  for (const item of items) {
    map[item.id] = {
      read: !item.initialUnread,
      snoozed: false,
      archived: false,
      dismissed: false,
    };
  }
  return map;
}

export function createDefaultNotificationSettings(): InboxNotificationSettings {
  return {
    categories: {
      requests: true,
      calendar: true,
      tasks: true,
      money: true,
      safety: true,
      pings: true,
      ayla: true,
    },
    mutedMemberIds: [],
    quietHoursEnabled: false,
    quietFrom: "22:00",
    quietTo: "07:30",
  };
}

export function countUnreadInboxItems(
  items: readonly InboxPreviewItem[],
  stateMap: InboxStateMap,
): number {
  let count = 0;
  for (const item of items) {
    const st = stateMap[item.id];
    if (!st) continue;
    if (!st.snoozed && !st.archived && !st.dismissed && !st.read) {
      count += 1;
    }
  }
  return count;
}

export function countSegments(
  items: readonly InboxPreviewItem[],
  stateMap: InboxStateMap,
  memberId: string = "all",
): Record<InboxSegment, number> {
  let all = 0;
  let action = 0;
  let updates = 0;
  for (const item of items) {
    const st = stateMap[item.id];
    if (!st || st.snoozed || st.archived || st.dismissed) continue;
    if (memberId !== "all" && item.personId !== memberId) continue;
    all += 1;
    if (item.needsAction) action += 1;
    else updates += 1;
  }
  return { all, action, updates };
}

export function filterInboxItems({
  items,
  viewMode,
  segment,
  memberId,
  stateMap,
}: {
  items: readonly InboxPreviewItem[];
  viewMode: InboxViewMode;
  segment: InboxSegment;
  memberId: string;
  stateMap: InboxStateMap;
}): InboxPreviewItem[] {
  return items.filter((item) => {
    const st = stateMap[item.id];
    if (!st || st.dismissed) return false;
    if (memberId !== "all" && item.personId !== memberId) return false;

    if (viewMode === "snoozed") return st.snoozed;
    if (viewMode === "archived") return st.archived;

    if (st.snoozed || st.archived) return false;
    if (segment === "action") return item.needsAction;
    if (segment === "updates") return !item.needsAction;
    return true;
  });
}

export function groupItemsByDay(
  items: readonly InboxPreviewItem[],
): { day: InboxDayGroup; items: InboxPreviewItem[] }[] {
  const order: InboxDayGroup[] = ["today", "yesterday", "earlier"];
  const result: { day: InboxDayGroup; items: InboxPreviewItem[] }[] = [];
  for (const day of order) {
    const bucket = items.filter((item) => !item.pinned && item.day === day);
    if (bucket.length > 0) {
      result.push({ day, items: bucket });
    }
  }
  return result;
}

export function resolveSwipeOutcome(
  dx: number,
  threshold: number = INBOX_SWIPE_THRESHOLD,
): "mark_read" | "snooze_archive" | null {
  if (dx >= threshold) return "mark_read";
  if (dx <= -threshold) return "snooze_archive";
  return null;
}

export function applyItemAction(
  stateMap: InboxStateMap,
  itemId: string,
  action: "read" | "unread" | "snooze" | "archive" | "restore" | "dismiss",
): InboxStateMap {
  const current = stateMap[itemId];
  if (!current) return stateMap;

  const updated: InboxItemState = { ...current };
  switch (action) {
    case "read":
      updated.read = true;
      break;
    case "unread":
      updated.read = false;
      break;
    case "snooze":
      updated.snoozed = true;
      updated.archived = false;
      updated.read = true;
      break;
    case "archive":
      updated.archived = true;
      updated.snoozed = false;
      updated.read = true;
      break;
    case "restore":
      updated.snoozed = false;
      updated.archived = false;
      updated.dismissed = false;
      break;
    case "dismiss":
      updated.dismissed = true;
      updated.read = true;
      break;
  }

  return {
    ...stateMap,
    [itemId]: updated,
  };
}

export function markAllAsRead(stateMap: InboxStateMap, itemIds: readonly string[]): InboxStateMap {
  const next: InboxStateMap = { ...stateMap };
  for (const id of itemIds) {
    const cur = next[id];
    if (cur && !cur.read) {
      next[id] = { ...cur, read: true };
    }
  }
  return next;
}

export function toggleCategorySetting(
  settings: InboxNotificationSettings,
  category: InboxCategory,
): InboxNotificationSettings {
  // Safety alerts are always locked ON and cannot be disabled.
  if (category === "safety") {
    return {
      ...settings,
      categories: { ...settings.categories, safety: true },
    };
  }
  return {
    ...settings,
    categories: {
      ...settings.categories,
      [category]: !settings.categories[category],
    },
  };
}

export function toggleMutedMember(
  settings: InboxNotificationSettings,
  personId: string,
): InboxNotificationSettings {
  const exists = settings.mutedMemberIds.includes(personId);
  return {
    ...settings,
    mutedMemberIds: exists
      ? settings.mutedMemberIds.filter((id) => id !== personId)
      : [...settings.mutedMemberIds, personId],
  };
}
