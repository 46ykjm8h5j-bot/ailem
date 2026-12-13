import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberRow } from "@/integrations/firebase/types";
import {
  aggregateReactions,
  buildMessagePreview,
  canDirectMessage,
  canSoftDeleteMessage,
  computeRateLimitTransition,
  computeSeenByMemberIds,
  countUnreadMessages,
  hasThreadUnread,
  makeDirectThreadId,
  mergeMessagesChronologically,
  sanitizeMessageText,
  sortThreadsForDisplay,
} from "@/features/messages/messagingLogic";
import {
  RealMessagingError,
  type RealChatMessage,
  type RealMessageThread,
} from "@/features/messages/types";

// ---- Mock Firestore for isolated repository unit tests ----

const mockDocs = new Map<string, Record<string, unknown>>();
const getDocCalls: string[] = [];
const getDocsCalls: Array<{ path: string; constraints: unknown[] }> = [];
const setDocCalls: Array<{ path: string; data: Record<string, unknown> }> = [];
const updateDocCalls: Array<{ path: string; data: Record<string, unknown> }> = [];
const committedBatches: Array<
  Array<{ op: "set" | "update" | "delete"; path: string; data?: Record<string, unknown> }>
> = [];
const snapshotListeners: Array<{
  path: string;
  constraints: unknown[];
  next: (snap: unknown) => void;
}> = [];
let nextSetDocError: Error | null = null;

vi.mock("firebase/firestore", () => {
  const doc = (_db: unknown, ...segments: string[]) => ({
    __type: "doc",
    path: segments.join("/"),
  });
  const collection = (_db: unknown, ...segments: string[]) => ({
    __type: "collection",
    path: segments.join("/"),
  });
  const where = (field: string, op: string, value: unknown) => ({ __c: "where", field, op, value });
  const orderBy = (field: string, dir = "asc") => ({ __c: "orderBy", field, dir });
  const limit = (n: number) => ({ __c: "limit", n });
  const startAfter = (cursor: unknown) => ({ __c: "startAfter", cursor });
  const query = (target: { path: string }, ...constraints: unknown[]) => ({
    __type: "query",
    path: target.path,
    constraints,
  });
  const serverTimestamp = () => ({ __serverTimestamp: true });
  const deleteField = () => ({ __deleteField: true });

  const resolveTimestampMs = (v: unknown): number => {
    if (typeof v === "string") return Date.parse(v) || 0;
    if (v && typeof v === "object" && "toDate" in v) {
      return (v as { toDate: () => Date }).toDate().getTime();
    }
    return 0;
  };

  const applyQuery = (ref: { path: string; constraints?: unknown[] }) => {
    const prefix = `${ref.path}/`;
    let entries: Array<{ id: string; path: string; data: Record<string, unknown> }> = [];
    for (const [k, v] of mockDocs.entries()) {
      if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/")) {
        entries.push({ id: k.slice(prefix.length), path: k, data: { ...v } });
      }
    }

    const constraints = ref.constraints ?? [];
    for (const rawC of constraints) {
      const c = rawC as Record<string, unknown>;
      if (c["__c"] === "where") {
        const field = String(c["field"]);
        const op = String(c["op"]);
        const val = c["value"];
        entries = entries.filter((e) => {
          const fv = e.data[field];
          if (op === "==") return fv === val;
          if (op === "array-contains") return Array.isArray(fv) && fv.includes(val);
          return true;
        });
      }
    }

    for (const rawC of constraints) {
      const c = rawC as Record<string, unknown>;
      if (c["__c"] === "orderBy") {
        const field = String(c["field"]);
        const dir = String(c["dir"]);
        entries.sort((a, b) => {
          const av = resolveTimestampMs(a.data[field]);
          const bv = resolveTimestampMs(b.data[field]);
          return dir === "desc" ? bv - av : av - bv;
        });
      }
    }

    for (const rawC of constraints) {
      const c = rawC as Record<string, unknown>;
      if (c["__c"] === "startAfter") {
        const cursor = c["cursor"] as { id?: string } | undefined;
        if (cursor?.id) {
          const idx = entries.findIndex((e) => e.id === cursor.id);
          if (idx >= 0) entries = entries.slice(idx + 1);
        }
      }
    }

    for (const rawC of constraints) {
      const c = rawC as Record<string, unknown>;
      if (c["__c"] === "limit") {
        entries = entries.slice(0, Number(c["n"]));
      }
    }

    return entries.map((e) => ({
      id: e.id,
      data: () => ({ ...e.data }),
    }));
  };

  const getDoc = async (ref: { path: string }) => {
    getDocCalls.push(ref.path);
    const data = mockDocs.get(ref.path);
    return {
      id: ref.path.split("/").pop() ?? "",
      exists: () => data !== undefined,
      data: () => (data ? { ...data } : undefined),
    };
  };

  const getDocs = async (ref: { path: string; constraints?: unknown[] }) => {
    getDocsCalls.push({ path: ref.path, constraints: ref.constraints ?? [] });
    return { docs: applyQuery(ref) };
  };

  const setDoc = async (ref: { path: string }, data: Record<string, unknown>) => {
    setDocCalls.push({ path: ref.path, data });
    if (nextSetDocError) {
      const err = nextSetDocError;
      nextSetDocError = null;
      throw err;
    }
    mockDocs.set(ref.path, { ...data });
  };

  const updateDoc = async (ref: { path: string }, data: Record<string, unknown>) => {
    updateDocCalls.push({ path: ref.path, data });
    const prev = { ...(mockDocs.get(ref.path) ?? {}) };
    for (const [k, v] of Object.entries(data)) {
      if (k.includes(".")) {
        const [top, sub] = k.split(".");
        const map = { ...((prev[top!] as Record<string, unknown> | undefined) ?? {}) };
        if (v && typeof v === "object" && "__deleteField" in v) {
          delete map[sub!];
        } else {
          map[sub!] = v;
        }
        prev[top!] = map;
      } else {
        prev[k] = v;
      }
    }
    mockDocs.set(ref.path, prev);
  };

  const writeBatch = () => {
    const ops: Array<{
      op: "set" | "update" | "delete";
      path: string;
      data?: Record<string, unknown>;
    }> = [];
    return {
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        ops.push({ op: "set", path: ref.path, data });
      },
      update: (ref: { path: string }, data: Record<string, unknown>) => {
        ops.push({ op: "update", path: ref.path, data });
      },
      delete: (ref: { path: string }) => {
        ops.push({ op: "delete", path: ref.path });
      },
      commit: async () => {
        committedBatches.push(ops);
        for (const item of ops) {
          if (item.op === "set" && item.data) {
            mockDocs.set(item.path, { ...item.data });
          } else if (item.op === "update" && item.data) {
            const prev = mockDocs.get(item.path) ?? {};
            mockDocs.set(item.path, { ...prev, ...item.data });
          } else if (item.op === "delete") {
            mockDocs.delete(item.path);
          }
        }
      },
    };
  };

  const onSnapshot = (
    ref: { __type?: string; path: string; constraints?: unknown[] },
    next: (snap: unknown) => void,
  ) => {
    snapshotListeners.push({ path: ref.path, constraints: ref.constraints ?? [], next });
    if (ref.__type === "doc") {
      const data = mockDocs.get(ref.path);
      next({
        id: ref.path.split("/").pop() ?? "",
        exists: () => data !== undefined,
        data: () => (data ? { ...data } : undefined),
      });
    } else {
      next({ docs: applyQuery(ref) });
    }
    return () => {};
  };

  return {
    collection,
    deleteField,
    doc,
    getDoc,
    getDocs,
    limit,
    onSnapshot,
    orderBy,
    query,
    serverTimestamp,
    setDoc,
    startAfter,
    updateDoc,
    where,
    writeBatch,
  };
});

vi.mock("@/integrations/firebase/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "uid-owner" } },
  OperationType: {
    CREATE: "create",
    UPDATE: "update",
    DELETE: "delete",
    LIST: "list",
    GET: "get",
    WRITE: "write",
  },
  handleFirestoreError: vi.fn(),
  tsToIso: (v: unknown) => {
    if (!v) return null;
    if (typeof v === "string") return v;
    if (v && typeof v === "object" && "toDate" in v) {
      return (v as { toDate: () => Date }).toDate().toISOString();
    }
    return null;
  },
  tsToIsoRequired: (v: unknown) => {
    if (typeof v === "string") return v;
    if (v && typeof v === "object" && "toDate" in v) {
      return (v as { toDate: () => Date }).toDate().toISOString();
    }
    return "2026-12-12T10:00:00.000Z";
  },
}));

import { FirebaseMessageRepository } from "@/features/messages/firebaseMessageRepository";

function makeMember(
  id: string,
  role: MemberRow["role"],
  status: MemberRow["status"] = "active",
): MemberRow {
  return {
    id,
    family_id: "fam-1",
    user_id: `uid-${id}`,
    display_name: id,
    role,
    status,
    relationship: null,
    joined_at: "2026-01-01T00:00:00.000Z",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

const ROSTER: MemberRow[] = [
  makeMember("m-owner", "owner"),
  makeMember("m-guardian", "adult"),
  makeMember("m-adult", "adult"),
  makeMember("m-teen", "teen"),
  makeMember("m-child1", "child"),
  makeMember("m-child2", "child"),
  makeMember("m-removed", "adult", "removed"),
];

describe("Messaging Pure Logic (messagingLogic.ts)", () => {
  it("builds deterministic sorted direct thread IDs regardless of argument order", () => {
    expect(makeDirectThreadId("m-z", "m-a")).toBe("dm_m-a_m-z");
    expect(makeDirectThreadId("m-a", "m-z")).toBe("dm_m-a_m-z");
    expect(() => makeDirectThreadId("m-a", "m-a")).toThrow(RealMessagingError);
  });

  it("enforces canDirectMessage role matrix identically to firestore.rules", () => {
    const owner = ROSTER[0]!;
    const adult = ROSTER[2]!;
    const teen = ROSTER[3]!;
    const child1 = ROSTER[4]!;
    const child2 = ROSTER[5]!;
    const removed = ROSTER[6]!;

    expect(canDirectMessage(adult, owner)).toBe(true);
    expect(canDirectMessage(adult, child1)).toBe(true);
    expect(canDirectMessage(child1, owner)).toBe(true);
    expect(canDirectMessage(child1, adult)).toBe(true);
    expect(canDirectMessage(teen, adult)).toBe(true);
    expect(canDirectMessage(teen, child1)).toBe(true);

    // Denied pairs
    expect(canDirectMessage(child1, child2)).toBe(false);
    expect(canDirectMessage(child1, teen)).toBe(false);
    expect(canDirectMessage(adult, removed)).toBe(false);
    expect(canDirectMessage(adult, adult)).toBe(false);
    expect(canDirectMessage(adult, null)).toBe(false);
  });

  it("enforces canSoftDeleteMessage matrix (sender, owner/guardian for child in family only)", () => {
    expect(
      canSoftDeleteMessage({
        viewerMemberId: "m-adult",
        viewerRole: "adult",
        threadId: "dm_m-adult_m-owner",
        senderId: "m-adult",
        senderRole: "adult",
      }),
    ).toBe(true);

    expect(
      canSoftDeleteMessage({
        viewerMemberId: "m-owner",
        viewerRole: "owner",
        threadId: "family",
        senderId: "m-child1",
        senderRole: "child",
      }),
    ).toBe(true);

    expect(
      canSoftDeleteMessage({
        viewerMemberId: "m-guardian",
        viewerRole: "adult",
        guardianChildIds: ["m-child1"],
        threadId: "family",
        senderId: "m-child1",
        senderRole: "child",
      }),
    ).toBe(true);

    // Non-guardian adult cannot delete child message
    expect(
      canSoftDeleteMessage({
        viewerMemberId: "m-adult",
        viewerRole: "adult",
        guardianChildIds: [],
        threadId: "family",
        senderId: "m-child1",
        senderRole: "child",
      }),
    ).toBe(false);

    // Owner cannot delete child message inside a DIRECT thread
    expect(
      canSoftDeleteMessage({
        viewerMemberId: "m-owner",
        viewerRole: "owner",
        threadId: "dm_m-child1_m-owner",
        senderId: "m-child1",
        senderRole: "child",
      }),
    ).toBe(false);

    // Owner cannot delete another adult's message in family thread
    expect(
      canSoftDeleteMessage({
        viewerMemberId: "m-owner",
        viewerRole: "owner",
        threadId: "family",
        senderId: "m-adult",
        senderRole: "adult",
      }),
    ).toBe(false);
  });

  it("validates plain-text length (1..2000) and truncates previews to <= 80 chars", () => {
    expect(() => sanitizeMessageText("   ")).toThrow(RealMessagingError);
    expect(() => sanitizeMessageText("a".repeat(2001))).toThrow(RealMessagingError);
    expect(sanitizeMessageText("  Hello\nworld  ")).toBe("Hello\nworld");

    const longPreview = buildMessagePreview("text", "x".repeat(120));
    expect(longPreview.length).toBeLessThanOrEqual(80);
    expect(buildMessagePreview("sticker", "ignored")).toBe("");
  });

  it("computes rate-limit transitions (create, cooldown, increment, 500 cap, 24h reset)", () => {
    const baseMs = Date.parse("2026-12-12T12:00:00.000Z");
    const rawTs = { toDate: () => new Date(baseMs - 60_000) };

    expect(
      computeRateLimitTransition({ existing: null, nowMs: baseMs, nextMessageId: "m1" }),
    ).toEqual({ mode: "create", count: 1 });

    // Cooldown (< 700ms)
    expect(() =>
      computeRateLimitTransition({
        existing: {
          windowStartMs: baseMs - 60_000,
          windowStartRaw: rawTs,
          count: 1,
          lastSentAtMs: baseMs - 300,
          lastMessageId: "m1",
        },
        nowMs: baseMs,
        nextMessageId: "m2",
      }),
    ).toThrow(/rate_limit_cooldown/);

    // Increment preserves original windowStartRaw
    expect(
      computeRateLimitTransition({
        existing: {
          windowStartMs: baseMs - 60_000,
          windowStartRaw: rawTs,
          count: 12,
          lastSentAtMs: baseMs - 2_000,
          lastMessageId: "m12",
        },
        nowMs: baseMs,
        nextMessageId: "m13",
      }),
    ).toEqual({ mode: "increment", count: 13, preserveWindowStartRaw: rawTs });

    // 500th already sent inside 24h -> daily cap error
    expect(() =>
      computeRateLimitTransition({
        existing: {
          windowStartMs: baseMs - 60_000,
          windowStartRaw: rawTs,
          count: 500,
          lastSentAtMs: baseMs - 2_000,
          lastMessageId: "m500",
        },
        nowMs: baseMs,
        nextMessageId: "m501",
      }),
    ).toThrow(/rate_limit_daily/);

    // >= 24h resets to count 1
    expect(
      computeRateLimitTransition({
        existing: {
          windowStartMs: baseMs - 25 * 60 * 60 * 1000,
          windowStartRaw: rawTs,
          count: 500,
          lastSentAtMs: baseMs - 60_000,
          lastMessageId: "m500",
        },
        nowMs: baseMs,
        nextMessageId: "m501",
      }),
    ).toEqual({ mode: "reset", count: 1 });
  });

  it("aggregates reactions canonically and computes unread, seen-by, thread sorting, and chronological merge", () => {
    const agg = aggregateReactions(
      { "m-owner": "heart", "m-adult": "heart", "m-child1": "hug", "m-bad": "invalid_key" },
      "m-owner",
    );
    expect(agg.reactions).toEqual([
      { kind: "heart", count: 2, reactedByMe: true },
      { kind: "hug", count: 1, reactedByMe: false },
    ]);
    expect(agg.reactionsByMember).toEqual({
      "m-owner": "heart",
      "m-adult": "heart",
      "m-child1": "hug",
    });

    const thread: RealMessageThread = {
      id: "family",
      familyId: "fam-1",
      type: "family",
      memberIds: [],
      lastMessage: {
        id: "m2",
        senderId: "m-adult",
        kind: "text",
        preview: "Hi",
        at: "2026-12-12T10:05:00.000Z",
      },
      createdAt: "2026-12-12T10:00:00.000Z",
      updatedAt: "2026-12-12T10:05:00.000Z",
    };

    expect(hasThreadUnread(thread, null, "m-owner")).toBe(true);
    expect(hasThreadUnread(thread, null, "m-adult")).toBe(false);
    expect(
      hasThreadUnread(
        thread,
        { memberId: "m-owner", lastReadAt: "2026-12-12T10:06:00.000Z", lastReadMessageId: "m2" },
        "m-owner",
      ),
    ).toBe(false);

    const msgs: RealChatMessage[] = [
      {
        id: "m1",
        threadId: "family",
        senderId: "m-owner",
        kind: "text",
        text: "First",
        sticker: null,
        replyTo: null,
        reactionsByMember: {},
        reactions: [],
        deleted: false,
        deletedAt: null,
        deletedBy: null,
        createdAt: "2026-12-12T10:01:00.000Z",
      },
      {
        id: "m2",
        threadId: "family",
        senderId: "m-adult",
        kind: "text",
        text: "Second",
        sticker: null,
        replyTo: null,
        reactionsByMember: {},
        reactions: [],
        deleted: false,
        deletedAt: null,
        deletedBy: null,
        createdAt: "2026-12-12T10:05:00.000Z",
      },
    ];

    expect(
      countUnreadMessages(
        msgs,
        { memberId: "m-owner", lastReadAt: "2026-12-12T10:02:00.000Z", lastReadMessageId: "m1" },
        "m-owner",
      ),
    ).toBe(1);

    expect(
      computeSeenByMemberIds("2026-12-12T10:01:00.000Z", "m-owner", {
        "m-owner": {
          memberId: "m-owner",
          lastReadAt: "2026-12-12T10:06:00.000Z",
          lastReadMessageId: "m2",
        },
        "m-adult": {
          memberId: "m-adult",
          lastReadAt: "2026-12-12T10:03:00.000Z",
          lastReadMessageId: "m1",
        },
        "m-child1": {
          memberId: "m-child1",
          lastReadAt: "2026-12-12T10:00:00.000Z",
          lastReadMessageId: null,
        },
      }),
    ).toEqual(["m-adult"]);

    const dmThread: RealMessageThread = {
      id: "dm_m-adult_m-owner",
      familyId: "fam-1",
      type: "direct",
      memberIds: ["m-adult", "m-owner"],
      lastMessage: {
        id: "d1",
        senderId: "m-adult",
        kind: "text",
        preview: "DM",
        at: "2026-12-12T11:00:00.000Z",
      },
      createdAt: "2026-12-12T10:00:00.000Z",
      updatedAt: "2026-12-12T11:00:00.000Z",
    };

    // Pinned family beats newer unpinned DM
    const sorted = sortThreadsForDisplay([dmThread, thread], {
      family: {
        memberId: "m-owner",
        threadId: "family",
        pinned: true,
        muted: false,
        updatedAt: "2026-12-12T10:00:00.000Z",
      },
    });
    expect(sorted.map((t) => t.id)).toEqual(["family", "dm_m-adult_m-owner"]);

    // Chronological merge deduplicates and lets live override older
    const merged = mergeMessagesChronologically(
      [msgs[0]!],
      [{ ...msgs[0]!, text: "Updated" }, msgs[1]!],
    );
    expect(merged.map((m) => `${m.id}:${m.text}`)).toEqual(["m1:Updated", "m2:Second"]);
  });
});

describe("FirebaseMessageRepository (Stage 2)", () => {
  let nowMs = Date.parse("2026-12-12T12:00:00.000Z");
  let idSeq = 0;

  beforeEach(() => {
    mockDocs.clear();
    getDocCalls.length = 0;
    getDocsCalls.length = 0;
    setDocCalls.length = 0;
    updateDocCalls.length = 0;
    committedBatches.length = 0;
    snapshotListeners.length = 0;
    nextSetDocError = null;
    nowMs = Date.parse("2026-12-12T12:00:00.000Z");
    idSeq = 0;
  });

  const makeRepo = (
    memberId = "m-owner",
    memberRole: MemberRow["role"] = "owner",
    guardianChildIds: string[] = [],
  ) =>
    new FirebaseMessageRepository({
      familyId: "fam-1",
      memberId,
      memberRole,
      members: ROSTER,
      guardianChildIds,
      now: () => nowMs,
      generateId: () => `msg_${++idSeq}`,
    });

  it("ensures family thread once and recovers cleanly from a simultaneous create race", async () => {
    const repo = makeRepo();
    const created = await repo.ensureFamilyThread();
    expect(created.id).toBe("family");
    expect(setDocCalls).toHaveLength(1);
    expect(setDocCalls[0]?.path).toBe("families/fam-1/threads/family");

    // Simulate race: remove from repo cache via fresh instance, seed doc, force setDoc error
    const repo2 = makeRepo();
    mockDocs.delete("families/fam-1/threads/family");
    // Seed before retry getDoc triggers after setDoc throws
    nextSetDocError = Object.assign(new Error("permission-denied"), { code: "permission-denied" });
    mockDocs.set("families/fam-1/threads/family", {
      id: "family",
      family_id: "fam-1",
      type: "family",
      last_message: null,
      created_at: "2026-12-12T11:00:00.000Z",
      updated_at: "2026-12-12T11:00:00.000Z",
    });
    const existing = await repo2.ensureFamilyThread();
    expect(existing.id).toBe("family");
  });

  it("enforces child direct-message safety BEFORE writing to Firestore", async () => {
    const childRepo = makeRepo("m-child1", "child");
    await expect(childRepo.ensureDirectThread("m-child2")).rejects.toMatchObject({
      code: "direct_message_not_allowed",
    });
    await expect(childRepo.ensureDirectThread("m-teen")).rejects.toMatchObject({
      code: "direct_message_not_allowed",
    });
    expect(setDocCalls).toHaveLength(0);

    // Child -> adult is allowed and produces sorted ID
    const thread = await childRepo.ensureDirectThread("m-adult");
    expect(thread.id).toBe("dm_m-adult_m-child1");
    expect(thread.memberIds).toEqual(["m-adult", "m-child1"]);
  });

  it("commits an atomic 3-write batch (thread + message + rate limit) for text and sticker sends", async () => {
    const repo = makeRepo();

    // First send creates family thread + message + rate limit atomically
    const sent1 = await repo.sendMessage("family", {
      kind: "text",
      text: "Hello everyone!",
      replyTo: { id: "m-old", senderId: "m-adult", preview: "Hey" },
    });
    expect(sent1.id).toBe("msg_1");
    expect(committedBatches).toHaveLength(1);
    const batch1 = committedBatches[0]!;
    expect(batch1.map((o) => `${o.op}:${o.path}`)).toEqual([
      "set:families/fam-1/threads/family",
      "set:families/fam-1/threads/family/messages/msg_1",
      "set:families/fam-1/messageRateLimits/m-owner",
    ]);
    expect(batch1[1]?.data?.["reply_to"]).toEqual({
      id: "m-old",
      sender_id: "m-adult",
      preview: "Hey",
    });

    // Simulate Firestore storing concrete timestamps on rateLimit doc
    const sent1Ms = nowMs;
    const originalWindowTs = { toDate: () => new Date(sent1Ms) };
    mockDocs.set("families/fam-1/messageRateLimits/m-owner", {
      memberId: "m-owner",
      windowStart: originalWindowTs,
      count: 1,
      lastMessageId: "msg_1",
      lastSentAt: { toDate: () => new Date(sent1Ms) },
      updatedAt: { toDate: () => new Date(sent1Ms) },
    });

    // Sending within 700ms throws rate_limit_cooldown without committing a batch
    nowMs += 400;
    await expect(
      repo.sendMessage("family", { kind: "sticker", sticker: "heart" }),
    ).rejects.toMatchObject({ code: "rate_limit_cooldown" });
    expect(committedBatches).toHaveLength(1);

    // After >= 700ms, sticker send updates thread + creates message + increments rate limit preserving windowStart
    nowMs += 500;
    const sent2 = await repo.sendMessage("family", { kind: "sticker", sticker: "heart" });
    expect(sent2.kind).toBe("sticker");
    expect(sent2.text).toBe("");
    expect(sent2.sticker).toBe("heart");
    expect(committedBatches).toHaveLength(2);
    const batch2 = committedBatches[1]!;
    expect(batch2.map((o) => `${o.op}:${o.path}`)).toEqual([
      "update:families/fam-1/threads/family",
      "set:families/fam-1/threads/family/messages/msg_3",
      "update:families/fam-1/messageRateLimits/m-owner",
    ]);
    expect(batch2[2]?.data?.["windowStart"]).toBe(originalWindowTs);
    expect(batch2[2]?.data?.["count"]).toBe(2);
  });

  it("rejects invalid sticker, empty text, unsupported kind, and child reply in teen-child thread before any write", async () => {
    const ownerRepo = makeRepo();
    await expect(
      ownerRepo.sendMessage("family", { kind: "sticker", sticker: "not_a_real_sticker" }),
    ).rejects.toMatchObject({ code: "invalid_sticker" });
    await expect(
      ownerRepo.sendMessage("family", { kind: "text", text: "   " }),
    ).rejects.toMatchObject({ code: "empty_message" });
    await expect(
      ownerRepo.sendMessage("family", { kind: "photo" as "text", text: "hi" }),
    ).rejects.toMatchObject({ code: "unsupported_kind" });

    // Even if teen created dm_m-child1_m-teen, child1 cannot send into it
    const childRepo = makeRepo("m-child1", "child");
    await expect(
      childRepo.sendMessage("dm_m-child1_m-teen", { kind: "text", text: "Hi teen" }),
    ).rejects.toMatchObject({ code: "direct_message_not_allowed" });
    expect(committedBatches).toHaveLength(0);
  });

  it("toggles reactions using targeted reactions.<me> field updates and rejects unknown keys", async () => {
    mockDocs.set("families/fam-1/threads/family/messages/m1", {
      id: "m1",
      thread_id: "family",
      sender_id: "m-adult",
      kind: "text",
      text: "Hello",
      reactions: {},
      deleted: false,
      created_at: "2026-12-12T10:00:00.000Z",
    });

    const repo = makeRepo("m-owner", "owner");
    await repo.toggleReaction("family", "m1", "heart", null);
    expect(updateDocCalls[0]?.data).toEqual({ "reactions.m-owner": "heart" });

    await repo.toggleReaction("family", "m1", "heart", "heart");
    expect(updateDocCalls[1]?.data).toEqual({ "reactions.m-owner": { __deleteField: true } });

    await expect(repo.toggleReaction("family", "m1", "unknown" as "heart")).rejects.toMatchObject({
      code: "invalid_reaction",
    });
  });

  it("soft-deletes messages with exact 5 fields and enforces moderation boundary", async () => {
    const guardianRepo = makeRepo("m-guardian", "adult", ["m-child1"]);
    await guardianRepo.softDeleteMessage("family", "m-child-msg", {
      senderId: "m-child1",
      senderRole: "child",
    });
    expect(updateDocCalls[0]).toEqual({
      path: "families/fam-1/threads/family/messages/m-child-msg",
      data: {
        deleted: true,
        text: "",
        sticker: null,
        deleted_at: { __serverTimestamp: true },
        deleted_by: "m-guardian",
      },
    });

    // Non-guardian adult rejected before writing
    const adultRepo = makeRepo("m-adult", "adult", []);
    await expect(
      adultRepo.softDeleteMessage("family", "m-child-msg", {
        senderId: "m-child1",
        senderRole: "child",
      }),
    ).rejects.toMatchObject({ code: "delete_not_allowed" });
    expect(updateDocCalls).toHaveLength(1);
  });

  it("writes read watermarks once per message and skips no-op threadPref writes", async () => {
    mockDocs.set("families/fam-1/threads/family", {
      id: "family",
      family_id: "fam-1",
      type: "family",
      last_message: null,
      created_at: "2026-12-12T10:00:00.000Z",
      updated_at: "2026-12-12T10:00:00.000Z",
    });

    const repo = makeRepo();
    await repo.markRead("family", "msg_1");
    await repo.markRead("family", "msg_1"); // duplicate -> skipped
    expect(setDocCalls).toHaveLength(1);
    expect(setDocCalls[0]?.path).toBe("families/fam-1/threads/family/reads/m-owner");

    await repo.setThreadPref("family", { pinned: true });
    await repo.setThreadPref("family", { pinned: true }); // no-op -> skipped
    expect(setDocCalls).toHaveLength(2);
    expect(setDocCalls[1]?.path).toBe("families/fam-1/threadPrefs/m-owner_family");
  });

  it("queries threads strictly via family getDoc + array-contains direct query (never unfiltered scan) and paginates messages", async () => {
    mockDocs.set("families/fam-1/threads/family", {
      id: "family",
      family_id: "fam-1",
      type: "family",
      last_message: null,
      created_at: "2026-12-12T10:00:00.000Z",
      updated_at: "2026-12-12T10:00:00.000Z",
    });
    mockDocs.set("families/fam-1/threads/dm_m-adult_m-owner", {
      id: "dm_m-adult_m-owner",
      family_id: "fam-1",
      type: "direct",
      member_ids: ["m-adult", "m-owner"],
      last_message: null,
      created_at: "2026-12-12T10:01:00.000Z",
      updated_at: "2026-12-12T10:01:00.000Z",
    });
    mockDocs.set("families/fam-1/threads/dm_m-adult_m-guardian", {
      id: "dm_m-adult_m-guardian",
      family_id: "fam-1",
      type: "direct",
      member_ids: ["m-adult", "m-guardian"],
      last_message: null,
      created_at: "2026-12-12T10:02:00.000Z",
      updated_at: "2026-12-12T10:02:00.000Z",
    });

    const repo = makeRepo("m-owner", "owner");
    const threads = await repo.listThreads();
    expect(threads.map((t) => t.id).sort()).toEqual(["dm_m-adult_m-owner", "family"]);
    expect(getDocsCalls[0]?.constraints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          __c: "where",
          field: "member_ids",
          op: "array-contains",
          value: "m-owner",
        }),
      ]),
    );

    // Pagination: 3 messages, pageSize = 2
    for (let i = 1; i <= 3; i += 1) {
      mockDocs.set(`families/fam-1/threads/family/messages/m${i}`, {
        id: `m${i}`,
        thread_id: "family",
        sender_id: "m-owner",
        kind: "text",
        text: `Msg ${i}`,
        reactions: {},
        deleted: false,
        created_at: `2026-12-12T10:0${i}:00.000Z`,
      });
    }

    const page1 = await repo.listMessages("family", 2);
    expect(page1.messages.map((m) => m.id)).toEqual(["m2", "m3"]);
    expect(page1.hasMore).toBe(true);

    const page2 = await repo.loadOlderMessages("family", page1.oldestCursor, 2);
    expect(page2.messages.map((m) => m.id)).toEqual(["m1"]);
    expect(page2.hasMore).toBe(false);
  });

  it("HARD DATA RULE: real messaging backend modules never import sampleData or demo messageRepository", () => {
    const files = [
      "src/features/messages/types.ts",
      "src/features/messages/messagingLogic.ts",
      "src/features/messages/firebaseMessageRepository.ts",
    ];
    for (const rel of files) {
      const content = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(content).not.toContain("sampleData");
      expect(content).not.toContain("messageRepository");
    }
  });
});
