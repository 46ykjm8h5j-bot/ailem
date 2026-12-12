import assert from "node:assert/strict";
import test from "node:test";
import {
  applyMessageEdit,
  createInitialThreadFlags,
  createPreviewTextMessage,
  deleteMessagePreview,
  filterAndSortThreads,
  findSearchMatchIds,
  formatVoiceDuration,
  groupMessagesWithSeparators,
  markThreadRead,
  nextVoiceSpeed,
  stepSearchMatchIndex,
  toggleMessageReaction,
  toggleThreadFlag,
  type ChatMessageItem,
  type ChatThreadMeta,
} from "../lib/messagesPreview";

const sampleMeta: ChatThreadMeta[] = [
  {
    id: "g1",
    isGroup: true,
    memberIds: ["leyla", "rashad"],
    initialPinned: true,
    initialMuted: false,
    initialUnreadCount: 2,
    lastPreviewKind: "text",
    lastTime: "14:00",
  },
  {
    id: "d1",
    isGroup: false,
    memberIds: ["leyla", "ali"],
    initialPinned: false,
    initialMuted: true,
    initialUnreadCount: 0,
    lastPreviewKind: "voice",
    lastTime: "12:00",
  },
  {
    id: "d2",
    isGroup: false,
    memberIds: ["leyla", "grandma"],
    initialPinned: false,
    initialMuted: false,
    initialUnreadCount: 1,
    lastPreviewKind: "text",
    lastTime: "Yesterday",
  },
];

test("createInitialThreadFlags, filtering, pinned sorting, and archive toggle", () => {
  let flags = createInitialThreadFlags(sampleMeta);
  const initialVisible = filterAndSortThreads(sampleMeta, flags, "", false, (t) => t.id);
  assert.deepEqual(
    initialVisible.map((t) => t.id),
    ["g1", "d1", "d2"],
  );

  // Pin d2 -> moves above unpinned d1
  flags = toggleThreadFlag(flags, "d2", "pinned");
  const pinnedSort = filterAndSortThreads(sampleMeta, flags, "", false, (t) => t.id);
  assert.deepEqual(
    pinnedSort.map((t) => t.id),
    ["g1", "d2", "d1"],
  );

  // Archive d1 -> hidden from active, visible in archived view
  flags = toggleThreadFlag(flags, "d1", "archived");
  const activeOnly = filterAndSortThreads(sampleMeta, flags, "", false, (t) => t.id);
  const archivedOnly = filterAndSortThreads(sampleMeta, flags, "", true, (t) => t.id);
  assert.deepEqual(
    activeOnly.map((t) => t.id),
    ["g1", "d2"],
  );
  assert.deepEqual(
    archivedOnly.map((t) => t.id),
    ["d1"],
  );

  // Mark read sets unreadCount to 0
  flags = markThreadRead(flags, "g1");
  assert.equal(flags.g1?.unreadCount, 0);
});

test("toggleMessageReaction adds, increments, decrements, and removes zero counts", () => {
  const step1 = toggleMessageReaction([], "heart");
  assert.deepEqual(step1, [{ kind: "heart", count: 1, reactedByMe: true }]);

  const step2 = toggleMessageReaction(step1, "heart");
  assert.deepEqual(step2, []);

  const shared = [{ kind: "thumbs" as const, count: 2, reactedByMe: false }];
  const step3 = toggleMessageReaction(shared, "thumbs");
  assert.deepEqual(step3, [{ kind: "thumbs", count: 3, reactedByMe: true }]);
});

test("in-chat search matches across text/file/event and steps circularly", () => {
  const msgs: ChatMessageItem[] = [
    {
      id: "m1",
      chatId: "g1",
      senderId: "leyla",
      kind: "text",
      day: "today",
      time: "10:00",
      text: "Bring the football boots",
      reactions: [],
    },
    {
      id: "m2",
      chatId: "g1",
      senderId: "ali",
      kind: "file",
      day: "today",
      time: "10:05",
      text: "Form",
      fileName: "School trip form",
      reactions: [],
    },
    {
      id: "m3",
      chatId: "g1",
      senderId: "leyla",
      kind: "text",
      day: "today",
      time: "10:10",
      text: "Deleted football note",
      deleted: true,
      reactions: [],
    },
    {
      id: "m4",
      chatId: "g1",
      senderId: "leyla",
      kind: "event",
      day: "today",
      time: "10:12",
      text: "Dinner",
      eventTitle: "Football dinner",
      reactions: [],
    },
  ];

  const matches = findSearchMatchIds(msgs, "football");
  assert.deepEqual(matches, ["m1", "m4"]);
  assert.equal(stepSearchMatchIndex(0, matches.length, "next"), 1);
  assert.equal(stepSearchMatchIndex(1, matches.length, "next"), 0);
  assert.equal(stepSearchMatchIndex(0, matches.length, "prev"), 1);
});

test("voice speed cycle and duration formatting", () => {
  assert.equal(nextVoiceSpeed(1), 1.5);
  assert.equal(nextVoiceSpeed(1.5), 2);
  assert.equal(nextVoiceSpeed(2), 1);
  assert.equal(formatVoiceDuration(0), "0:00");
  assert.equal(formatVoiceDuration(18), "0:18");
  assert.equal(formatVoiceDuration(75), "1:15");
});

test("day separators, sender grouping, own-only edit/delete, and createPreviewTextMessage", () => {
  const m1 = createPreviewTextMessage("g1", "leyla", "Hello");
  m1.id = "m1";
  m1.day = "yesterday";
  const m2 = createPreviewTextMessage("g1", "leyla", "Second");
  m2.id = "m2";
  m2.day = "today";
  const m3 = createPreviewTextMessage("g1", "ali", "Reply", "m2");
  m3.id = "m3";
  m3.day = "today";

  const rows = groupMessagesWithSeparators([m1, m2, m3]);
  assert.equal(rows[0]?.type, "day");
  assert.equal(rows[0]?.day, "yesterday");
  assert.equal(rows[2]?.type, "day");
  assert.equal(rows[2]?.day, "today");

  // Edit only affects own non-deleted message
  const edited = applyMessageEdit([m1, m3], "m1", "Hello updated", "leyla");
  assert.equal(edited[0]?.text, "Hello updated");
  assert.equal(edited[0]?.edited, true);

  const deniedEdit = applyMessageEdit([m1, m3], "m3", "Tampered", "leyla");
  assert.equal(deniedEdit[1]?.text, "Reply");
  assert.equal(deniedEdit[1]?.edited, undefined);

  // Delete only affects own message
  const deleted = deleteMessagePreview([m1, m3], "m1", "leyla");
  assert.equal(deleted[0]?.deleted, true);
});
