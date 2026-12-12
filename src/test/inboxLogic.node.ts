import test from "node:test";
import assert from "node:assert/strict";
import {
  INBOX_SWIPE_THRESHOLD,
  applyItemAction,
  countSegments,
  countUnreadInboxItems,
  createDefaultNotificationSettings,
  createInitialInboxState,
  filterInboxItems,
  formatBellBadge,
  groupItemsByDay,
  markAllAsRead,
  resolveSwipeOutcome,
  toggleCategorySetting,
  toggleMutedMember,
} from "../lib/inboxPreview";
import { inboxItems } from "../lib/sampleData";

test("formatBellBadge caps at 99+ and omits zero/negative", () => {
  assert.equal(formatBellBadge(0), null);
  assert.equal(formatBellBadge(-3), null);
  assert.equal(formatBellBadge(1), "1");
  assert.equal(formatBellBadge(99), "99");
  assert.equal(formatBellBadge(100), "99+");
  assert.equal(formatBellBadge(450), "99+");
});

test("segment counts and filtering partition all, action, and updates accurately", () => {
  const state = createInitialInboxState(inboxItems);
  const counts = countSegments(inboxItems, state, "all");
  assert.equal(counts.all, 11);
  assert.equal(counts.action + counts.updates, counts.all);

  const actionItems = filterInboxItems({
    items: inboxItems,
    viewMode: "inbox",
    segment: "action",
    memberId: "all",
    stateMap: state,
  });
  assert.equal(actionItems.length, counts.action);
  assert.ok(actionItems.every((i) => i.needsAction));

  const updateItems = filterInboxItems({
    items: inboxItems,
    viewMode: "inbox",
    segment: "updates",
    memberId: "all",
    stateMap: state,
  });
  assert.equal(updateItems.length, counts.updates);
  assert.ok(updateItems.every((i) => !i.needsAction));

  const aliCounts = countSegments(inboxItems, state, "ali");
  const aliItems = filterInboxItems({
    items: inboxItems,
    viewMode: "inbox",
    segment: "all",
    memberId: "ali",
    stateMap: state,
  });
  assert.equal(aliItems.length, aliCounts.all);
  assert.ok(aliItems.every((i) => i.personId === "ali"));
});

test("groupItemsByDay excludes pinned SOS and preserves Today/Yesterday/Earlier order", () => {
  const groups = groupItemsByDay(inboxItems);
  assert.deepEqual(
    groups.map((g) => g.day),
    ["today", "yesterday", "earlier"],
  );
  assert.ok(groups.every((g) => g.items.every((item) => !item.pinned)));
});

test("resolveSwipeOutcome enforces threshold boundaries", () => {
  assert.equal(resolveSwipeOutcome(INBOX_SWIPE_THRESHOLD), "mark_read");
  assert.equal(resolveSwipeOutcome(INBOX_SWIPE_THRESHOLD - 1), null);
  assert.equal(resolveSwipeOutcome(-INBOX_SWIPE_THRESHOLD), "snooze_archive");
  assert.equal(resolveSwipeOutcome(-(INBOX_SWIPE_THRESHOLD - 1)), null);
});

test("applyItemAction and markAllAsRead update item states immutably", () => {
  const initial = createInitialInboxState(inboxItems);
  const unreadBefore = countUnreadInboxItems(inboxItems, initial);
  assert.ok(unreadBefore > 0);

  const snoozed = applyItemAction(initial, "inb-purchase", "snooze");
  assert.equal(snoozed["inb-purchase"]?.snoozed, true);
  assert.equal(snoozed["inb-purchase"]?.read, true);

  const snoozedList = filterInboxItems({
    items: inboxItems,
    viewMode: "snoozed",
    segment: "all",
    memberId: "all",
    stateMap: snoozed,
  });
  assert.deepEqual(
    snoozedList.map((i) => i.id),
    ["inb-purchase"],
  );

  const restored = applyItemAction(snoozed, "inb-purchase", "restore");
  assert.equal(restored["inb-purchase"]?.snoozed, false);

  const allRead = markAllAsRead(
    initial,
    inboxItems.map((i) => i.id),
  );
  assert.equal(countUnreadInboxItems(inboxItems, allRead), 0);
});

test("toggleCategorySetting locks Safety ON and toggleMutedMember toggles members", () => {
  let settings = createDefaultNotificationSettings();
  assert.equal(settings.categories.safety, true);

  // Attempting to toggle Safety off keeps it true
  settings = toggleCategorySetting(settings, "safety");
  assert.equal(settings.categories.safety, true);

  settings = toggleCategorySetting(settings, "pings");
  assert.equal(settings.categories.pings, false);

  settings = toggleMutedMember(settings, "ali");
  assert.deepEqual(settings.mutedMemberIds, ["ali"]);
  settings = toggleMutedMember(settings, "ali");
  assert.deepEqual(settings.mutedMemberIds, []);
});
