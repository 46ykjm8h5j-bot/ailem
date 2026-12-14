import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";

const hasEmulator = Boolean(process.env["FIRESTORE_EMULATOR_HOST"]);

function makeDirectThreadId(a: string, b: string): string {
  const [first, second] = a < b ? [a, b] : [b, a];
  return `dm_${first}_${second}`;
}

function sortedPair(a: string, b: string): [string, string] {
  return a < b ? [a, b] : [b, a];
}

describe.skipIf(!hasEmulator)("Family Messaging Firestore Rules (Firebase Emulator)", () => {
  let testEnv: RulesTestEnvironment;

  const familyId = "fam-msg";
  const ownerUid = "uid-owner";
  const guardianUid = "uid-guardian";
  const adultUid = "uid-adult";
  const teenUid = "uid-teen";
  const child1Uid = "uid-child1";
  const child2Uid = "uid-child2";
  const removedUid = "uid-removed";
  const outsiderUid = "uid-outsider";

  const ownerMemberId = "m-owner";
  const guardianMemberId = "m-guardian";
  const adultMemberId = "m-adult";
  const teenMemberId = "m-teen";
  const child1MemberId = "m-child1";
  const child2MemberId = "m-child2";
  const removedMemberId = "m-removed";

  const authed = (uid: string) =>
    testEnv.authenticatedContext(uid, { email_verified: true }).firestore();

  const threadPath = (threadId: string) => `families/${familyId}/threads/${threadId}`;
  const messagePath = (threadId: string, msgId: string) =>
    `families/${familyId}/threads/${threadId}/messages/${msgId}`;
  const readPath = (threadId: string, memberId: string) =>
    `families/${familyId}/threads/${threadId}/reads/${memberId}`;
  const rateLimitPath = (memberId: string) => `families/${familyId}/messageRateLimits/${memberId}`;
  const prefPath = (memberId: string, threadId: string) =>
    `families/${familyId}/threadPrefs/${memberId}_${threadId}`;

  async function seedFamilyThread(lastMessage: Record<string, unknown> | null = null) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const past = Timestamp.fromDate(new Date(Date.now() - 60_000));
      await setDoc(doc(db, threadPath("family")), {
        id: "family",
        family_id: familyId,
        type: "family",
        last_message: lastMessage,
        created_at: past,
        updated_at: past,
      });
    });
  }

  async function seedDirectThread(a: string, b: string) {
    const id = makeDirectThreadId(a, b);
    const pair = sortedPair(a, b);
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const past = Timestamp.fromDate(new Date(Date.now() - 60_000));
      await setDoc(doc(db, threadPath(id)), {
        id,
        family_id: familyId,
        type: "direct",
        member_ids: pair,
        last_message: null,
        created_at: past,
        updated_at: past,
      });
    });
    return id;
  }

  async function seedMessage(
    threadId: string,
    msgId: string,
    senderId: string,
    overrides: Record<string, unknown> = {},
  ) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const past = Timestamp.fromDate(new Date(Date.now() - 60_000));
      await setDoc(doc(db, messagePath(threadId, msgId)), {
        id: msgId,
        thread_id: threadId,
        sender_id: senderId,
        kind: "text",
        text: "Hello family",
        reactions: {},
        deleted: false,
        created_at: past,
        ...overrides,
      });
    });
  }

  async function seedRateLimit(
    memberId: string,
    opts: {
      count: number;
      windowStart: Timestamp;
      lastSentAgoMs: number;
      lastMessageId?: string;
    },
  ) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const nowMs = Date.now();
      await setDoc(doc(db, rateLimitPath(memberId)), {
        memberId,
        windowStart: opts.windowStart,
        count: opts.count,
        lastMessageId: opts.lastMessageId ?? "prev-msg",
        lastSentAt: Timestamp.fromMillis(nowMs - opts.lastSentAgoMs),
        updatedAt: Timestamp.fromMillis(nowMs - opts.lastSentAgoMs),
      });
    });
  }

  function buildSendBatch(
    db: ReturnType<typeof authed>,
    params: {
      threadId: string;
      messageId: string;
      senderId: string;
      kind?: "text" | "sticker";
      text?: string;
      sticker?: string;
      replyTo?: { id: string; sender_id: string; preview: string } | null;
      preview?: string;
      createThread?: { type: "family" } | { type: "direct"; memberIds: [string, string] };
      rateLimitMode:
        | { mode: "create" }
        | { mode: "increment"; count: number; windowStart: Timestamp }
        | { mode: "reset" };
    },
  ) {
    const kind = params.kind ?? "text";
    const text = params.text ?? (kind === "text" ? "Hello there" : "");
    const preview = params.preview ?? (kind === "text" ? text.slice(0, 80) : "");
    const batch = writeBatch(db);

    const lastMessage = {
      id: params.messageId,
      sender_id: params.senderId,
      kind,
      preview,
      at: serverTimestamp(),
    };

    if (params.createThread) {
      const base = {
        id: params.threadId,
        family_id: familyId,
        type: params.createThread.type,
        last_message: lastMessage,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      };
      batch.set(
        doc(db, threadPath(params.threadId)),
        params.createThread.type === "direct"
          ? { ...base, member_ids: params.createThread.memberIds }
          : base,
      );
    } else {
      batch.update(doc(db, threadPath(params.threadId)), {
        last_message: lastMessage,
        updated_at: serverTimestamp(),
      });
    }

    const msgPayload: Record<string, unknown> = {
      id: params.messageId,
      thread_id: params.threadId,
      sender_id: params.senderId,
      kind,
      text,
      reactions: {},
      deleted: false,
      created_at: serverTimestamp(),
    };
    if (params.sticker !== undefined) {
      msgPayload["sticker"] = params.sticker;
    }
    if (params.replyTo !== undefined) {
      msgPayload["reply_to"] = params.replyTo;
    }
    batch.set(doc(db, messagePath(params.threadId, params.messageId)), msgPayload);

    const rlRef = doc(db, rateLimitPath(params.senderId));
    if (params.rateLimitMode.mode === "create") {
      batch.set(rlRef, {
        memberId: params.senderId,
        windowStart: serverTimestamp(),
        count: 1,
        lastMessageId: params.messageId,
        lastSentAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (params.rateLimitMode.mode === "increment") {
      batch.update(rlRef, {
        windowStart: params.rateLimitMode.windowStart,
        count: params.rateLimitMode.count,
        lastMessageId: params.messageId,
        lastSentAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.update(rlRef, {
        windowStart: serverTimestamp(),
        count: 1,
        lastMessageId: params.messageId,
        lastSentAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return batch;
  }

  beforeAll(async () => {
    const rules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
    const [host, portStr] = (process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080").split(":");
    testEnv = await initializeTestEnvironment({
      projectId: "ailem-messages-rules-test",
      firestore: {
        rules,
        host: host || "127.0.0.1",
        port: Number(portStr || 8080),
      },
    });
  });

  afterAll(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = Timestamp.fromDate(new Date("2026-12-12T10:00:00Z"));

      const roster: Array<
        [string, string, "owner" | "adult" | "teen" | "child", "active" | "removed", string]
      > = [
        [ownerUid, ownerMemberId, "owner", "active", "Farid"],
        [guardianUid, guardianMemberId, "adult", "active", "Leyla"],
        [adultUid, adultMemberId, "adult", "active", "Tural"],
        [teenUid, teenMemberId, "teen", "active", "Nigar"],
        [child1Uid, child1MemberId, "child", "active", "Ayan"],
        [child2Uid, child2MemberId, "child", "active", "Murad"],
        [removedUid, removedMemberId, "adult", "removed", "Old Member"],
      ];

      for (const [uid, memberId, role, status, displayName] of roster) {
        await setDoc(doc(db, `families/${familyId}/memberByUid/${uid}`), {
          user_id: uid,
          family_id: familyId,
          member_id: memberId,
          role,
          status,
          updated_at: now,
        });

        await setDoc(doc(db, `families/${familyId}/members/${memberId}`), {
          id: memberId,
          family_id: familyId,
          user_id: uid,
          display_name: displayName,
          role,
          status,
          relationship: null,
          joined_at: now,
          created_at: now,
          updated_at: now,
        });
      }

      // Guardian assignment: guardianMemberId is assigned guardian of child1MemberId only
      await setDoc(
        doc(db, `families/${familyId}/guardians/${guardianMemberId}_${child1MemberId}`),
        {
          id: `${guardianMemberId}_${child1MemberId}`,
          family_id: familyId,
          guardian_member_id: guardianMemberId,
          child_member_id: child1MemberId,
          assigned_by: ownerUid,
          created_at: now,
        },
      );
    });
  });

  // ---- 1. Family thread creation & shape ----

  it("1. allows creating the family thread once with exact shape and denies a second create", async () => {
    const ownerDb = authed(ownerUid);
    await assertSucceeds(
      setDoc(doc(ownerDb, threadPath("family")), {
        id: "family",
        family_id: familyId,
        type: "family",
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    // Second create attempt hits update rule (requires coupled non-null last_message) -> denied
    await assertFails(
      setDoc(doc(ownerDb, threadPath("family")), {
        id: "family",
        family_id: familyId,
        type: "family",
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("2. denies family thread with wrong id or member_ids field", async () => {
    const ownerDb = authed(ownerUid);
    await assertFails(
      setDoc(doc(ownerDb, threadPath("family2")), {
        id: "family2",
        family_id: familyId,
        type: "family",
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    await assertFails(
      setDoc(doc(ownerDb, threadPath("family")), {
        id: "family",
        family_id: familyId,
        type: "family",
        member_ids: [ownerMemberId, adultMemberId],
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );
  });

  // ---- 2. Direct thread rules & canDirectMessage matrix ----

  it("3. allows direct thread creation for adult-adult, adult-child, child-adult, teen-adult, and teen-child (teen sends)", async () => {
    // adult -> adult
    const adultDb = authed(adultUid);
    const idAA = makeDirectThreadId(adultMemberId, ownerMemberId);
    await assertSucceeds(
      setDoc(doc(adultDb, threadPath(idAA)), {
        id: idAA,
        family_id: familyId,
        type: "direct",
        member_ids: sortedPair(adultMemberId, ownerMemberId),
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    // adult -> child
    const idAC = makeDirectThreadId(adultMemberId, child1MemberId);
    await assertSucceeds(
      setDoc(doc(adultDb, threadPath(idAC)), {
        id: idAC,
        family_id: familyId,
        type: "direct",
        member_ids: sortedPair(adultMemberId, child1MemberId),
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    // child -> adult (owner or adult)
    const child1Db = authed(child1Uid);
    const idCA = makeDirectThreadId(child1MemberId, ownerMemberId);
    await assertSucceeds(
      setDoc(doc(child1Db, threadPath(idCA)), {
        id: idCA,
        family_id: familyId,
        type: "direct",
        member_ids: sortedPair(child1MemberId, ownerMemberId),
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    // teen -> adult
    const teenDb = authed(teenUid);
    const idTA = makeDirectThreadId(teenMemberId, adultMemberId);
    await assertSucceeds(
      setDoc(doc(teenDb, threadPath(idTA)), {
        id: idTA,
        family_id: familyId,
        type: "direct",
        member_ids: sortedPair(teenMemberId, adultMemberId),
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    // teen -> child (teen creates and sends)
    const idTC = makeDirectThreadId(teenMemberId, child1MemberId);
    const batch = buildSendBatch(teenDb, {
      threadId: idTC,
      messageId: "msg-tc-1",
      senderId: teenMemberId,
      text: "Hey little sis",
      createThread: { type: "direct", memberIds: sortedPair(teenMemberId, child1MemberId) },
      rateLimitMode: { mode: "create" },
    });
    await assertSucceeds(batch.commit());
  });

  it("4. denies direct thread creation for child-child, child-teen (child sends), unsorted member_ids, wrong id, non-member, or removed member", async () => {
    const child1Db = authed(child1Uid);

    // child -> child denied
    const idCC = makeDirectThreadId(child1MemberId, child2MemberId);
    await assertFails(
      setDoc(doc(child1Db, threadPath(idCC)), {
        id: idCC,
        family_id: familyId,
        type: "direct",
        member_ids: sortedPair(child1MemberId, child2MemberId),
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    // child -> teen denied (create)
    const idCT = makeDirectThreadId(child1MemberId, teenMemberId);
    await assertFails(
      setDoc(doc(child1Db, threadPath(idCT)), {
        id: idCT,
        family_id: familyId,
        type: "direct",
        member_ids: sortedPair(child1MemberId, teenMemberId),
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    // Even if teen already opened the teen-child thread, child CANNOT send into it
    await seedDirectThread(teenMemberId, child1MemberId);
    const childReplyBatch = buildSendBatch(child1Db, {
      threadId: idCT,
      messageId: "msg-ct-denied",
      senderId: child1MemberId,
      text: "Trying to reply",
      rateLimitMode: { mode: "create" },
    });
    await assertFails(childReplyBatch.commit());

    // Unsorted member_ids denied
    const adultDb = authed(adultUid);
    const [smaller, larger] = sortedPair(adultMemberId, ownerMemberId);
    await assertFails(
      setDoc(doc(adultDb, threadPath(`dm_${larger}_${smaller}`)), {
        id: `dm_${larger}_${smaller}`,
        family_id: familyId,
        type: "direct",
        member_ids: [larger, smaller],
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    // Wrong threadId with sorted member_ids denied
    await assertFails(
      setDoc(doc(adultDb, threadPath("dm_wrong_id")), {
        id: "dm_wrong_id",
        family_id: familyId,
        type: "direct",
        member_ids: [smaller, larger],
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    // Direct thread with non-existent member denied
    const idGhost = makeDirectThreadId(adultMemberId, "m-nonexistent");
    await assertFails(
      setDoc(doc(adultDb, threadPath(idGhost)), {
        id: idGhost,
        family_id: familyId,
        type: "direct",
        member_ids: sortedPair(adultMemberId, "m-nonexistent"),
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );

    // Direct thread with removed member denied
    const idRemoved = makeDirectThreadId(adultMemberId, removedMemberId);
    await assertFails(
      setDoc(doc(adultDb, threadPath(idRemoved)), {
        id: idRemoved,
        family_id: familyId,
        type: "direct",
        member_ids: sortedPair(adultMemberId, removedMemberId),
        last_message: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      }),
    );
  });

  // ---- 3. Outsider denied everywhere ----

  it("5. denies an outsider across threads, messages, reads, messageRateLimits, and threadPrefs", async () => {
    await seedFamilyThread();
    await seedMessage("family", "m1", ownerMemberId);

    const outsiderDb = authed(outsiderUid);
    await assertFails(getDoc(doc(outsiderDb, threadPath("family"))));
    await assertFails(
      getDocs(
        query(
          collection(outsiderDb, `families/${familyId}/threads`),
          where("type", "==", "family"),
        ),
      ),
    );
    await assertFails(getDoc(doc(outsiderDb, messagePath("family", "m1"))));
    await assertFails(
      getDocs(collection(outsiderDb, `families/${familyId}/threads/family/messages`)),
    );
    await assertFails(getDocs(collection(outsiderDb, `families/${familyId}/threads/family/reads`)));
    await assertFails(getDoc(doc(outsiderDb, rateLimitPath(ownerMemberId))));
    await assertFails(getDoc(doc(outsiderDb, prefPath(ownerMemberId, "family"))));
    await assertFails(
      setDoc(doc(outsiderDb, prefPath("outsider", "family")), {
        member_id: "outsider",
        thread_id: "family",
        pinned: true,
        muted: false,
        updated_at: serverTimestamp(),
      }),
    );
  });

  // ---- 4. Non-participant isolation & query compliance ----

  it("6. blocks non-participants from reading another direct thread, its messages, or its reads, while allowing participant queries", async () => {
    await seedFamilyThread();
    const dmId = await seedDirectThread(ownerMemberId, guardianMemberId);
    await seedMessage(dmId, "dm-m1", ownerMemberId);

    const adultDb = authed(adultUid);
    const ownerDb = authed(ownerUid);

    // Non-participant cannot get direct thread, messages, or reads
    await assertFails(getDoc(doc(adultDb, threadPath(dmId))));
    await assertFails(getDoc(doc(adultDb, messagePath(dmId, "dm-m1"))));
    await assertFails(
      getDocs(collection(adultDb, `families/${familyId}/threads/${dmId}/messages`)),
    );
    await assertFails(getDocs(collection(adultDb, `families/${familyId}/threads/${dmId}/reads`)));

    // Unfiltered threads list is denied for any member
    await assertFails(getDocs(collection(adultDb, `families/${familyId}/threads`)));

    // Querying another member's direct threads is denied
    await assertFails(
      getDocs(
        query(
          collection(adultDb, `families/${familyId}/threads`),
          where("member_ids", "array-contains", ownerMemberId),
        ),
      ),
    );

    // Participant CAN get family thread, get own direct thread, and list own direct threads
    await assertSucceeds(getDoc(doc(ownerDb, threadPath("family"))));
    await assertSucceeds(getDoc(doc(ownerDb, threadPath(dmId))));
    await assertSucceeds(
      getDocs(
        query(
          collection(ownerDb, `families/${familyId}/threads`),
          where("member_ids", "array-contains", ownerMemberId),
        ),
      ),
    );
    await assertSucceeds(
      getDocs(collection(ownerDb, `families/${familyId}/threads/${dmId}/messages`)),
    );
  });

  // ---- 5. Message create & atomic coupling ----

  it("7. allows creating text (with optional reply_to) and sticker messages when coupled with thread and rate limit", async () => {
    await seedFamilyThread();
    const ownerDb = authed(ownerUid);

    const textBatch = buildSendBatch(ownerDb, {
      threadId: "family",
      messageId: "msg-1",
      senderId: ownerMemberId,
      kind: "text",
      text: "Dinner at 7!",
      replyTo: { id: "old-msg", sender_id: guardianMemberId, preview: "What time?" },
      rateLimitMode: { mode: "create" },
    });
    await assertSucceeds(textBatch.commit());

    // Advance rate limit window past 700ms so second send succeeds
    const windowStart = Timestamp.fromMillis(Date.now() - 10_000);
    await seedRateLimit(ownerMemberId, {
      count: 1,
      windowStart,
      lastSentAgoMs: 2_000,
      lastMessageId: "msg-1",
    });

    const stickerBatch = buildSendBatch(ownerDb, {
      threadId: "family",
      messageId: "msg-2",
      senderId: ownerMemberId,
      kind: "sticker",
      text: "",
      sticker: "heart",
      preview: "",
      rateLimitMode: { mode: "increment", count: 2, windowStart },
    });
    await assertSucceeds(stickerBatch.commit());
  });

  it("8. denies message create without thread coupling, without rate-limit coupling, or with invalid fields", async () => {
    await seedFamilyThread();
    const ownerDb = authed(ownerUid);

    // Missing thread update (message + rate limit only)
    const noThreadBatch = writeBatch(ownerDb);
    noThreadBatch.set(doc(ownerDb, messagePath("family", "msg-no-thread")), {
      id: "msg-no-thread",
      thread_id: "family",
      sender_id: ownerMemberId,
      kind: "text",
      text: "Uncoupled",
      reactions: {},
      deleted: false,
      created_at: serverTimestamp(),
    });
    noThreadBatch.set(doc(ownerDb, rateLimitPath(ownerMemberId)), {
      memberId: ownerMemberId,
      windowStart: serverTimestamp(),
      count: 1,
      lastMessageId: "msg-no-thread",
      lastSentAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await assertFails(noThreadBatch.commit());

    // Missing rate limit update (message + thread only)
    const noRlBatch = writeBatch(ownerDb);
    noRlBatch.update(doc(ownerDb, threadPath("family")), {
      last_message: {
        id: "msg-no-rl",
        sender_id: ownerMemberId,
        kind: "text",
        preview: "No rl",
        at: serverTimestamp(),
      },
      updated_at: serverTimestamp(),
    });
    noRlBatch.set(doc(ownerDb, messagePath("family", "msg-no-rl")), {
      id: "msg-no-rl",
      thread_id: "family",
      sender_id: ownerMemberId,
      kind: "text",
      text: "No rl",
      reactions: {},
      deleted: false,
      created_at: serverTimestamp(),
    });
    await assertFails(noRlBatch.commit());

    // Wrong sender_id
    const wrongSender = buildSendBatch(ownerDb, {
      threadId: "family",
      messageId: "msg-bad-sender",
      senderId: adultMemberId,
      text: "Spoofed",
      rateLimitMode: { mode: "create" },
    });
    await assertFails(wrongSender.commit());

    // Text length 0 denied
    const emptyText = buildSendBatch(ownerDb, {
      threadId: "family",
      messageId: "msg-empty",
      senderId: ownerMemberId,
      kind: "text",
      text: "",
      rateLimitMode: { mode: "create" },
    });
    await assertFails(emptyText.commit());

    // Text length 2001 denied
    const tooLongText = buildSendBatch(ownerDb, {
      threadId: "family",
      messageId: "msg-2001",
      senderId: ownerMemberId,
      kind: "text",
      text: "a".repeat(2001),
      rateLimitMode: { mode: "create" },
    });
    await assertFails(tooLongText.commit());

    // Unknown sticker denied
    const badSticker = buildSendBatch(ownerDb, {
      threadId: "family",
      messageId: "msg-bad-sticker",
      senderId: ownerMemberId,
      kind: "sticker",
      text: "",
      sticker: "unicorn_not_allowed",
      rateLimitMode: { mode: "create" },
    });
    await assertFails(badSticker.commit());

    // Non-empty text on sticker denied
    const stickerWithText = buildSendBatch(ownerDb, {
      threadId: "family",
      messageId: "msg-sticker-text",
      senderId: ownerMemberId,
      kind: "sticker",
      text: "Should be empty",
      sticker: "heart",
      rateLimitMode: { mode: "create" },
    });
    await assertFails(stickerWithText.commit());

    // Invalid kind denied (e.g., "image")
    const badKindBatch = writeBatch(ownerDb);
    badKindBatch.update(doc(ownerDb, threadPath("family")), {
      last_message: {
        id: "msg-bad-kind",
        sender_id: ownerMemberId,
        kind: "image",
        preview: "",
        at: serverTimestamp(),
      },
      updated_at: serverTimestamp(),
    });
    badKindBatch.set(doc(ownerDb, messagePath("family", "msg-bad-kind")), {
      id: "msg-bad-kind",
      thread_id: "family",
      sender_id: ownerMemberId,
      kind: "image",
      text: "nope",
      reactions: {},
      deleted: false,
      created_at: serverTimestamp(),
    });
    badKindBatch.set(doc(ownerDb, rateLimitPath(ownerMemberId)), {
      memberId: ownerMemberId,
      windowStart: serverTimestamp(),
      count: 1,
      lastMessageId: "msg-bad-kind",
      lastSentAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await assertFails(badKindBatch.commit());
  });

  // ---- 6. Rate limits (500/24h, 700ms spacing, window reset, privacy) ----

  it("9. enforces 500/24h rate limit, 700ms spacing, 24h reset, and rate-limit doc privacy", async () => {
    await seedFamilyThread();
    const ownerDb = authed(ownerUid);
    const adultDb = authed(adultUid);

    // 501st message inside 24h window -> denied
    const activeWindow = Timestamp.fromMillis(Date.now() - 60_000);
    await seedRateLimit(ownerMemberId, {
      count: 500,
      windowStart: activeWindow,
      lastSentAgoMs: 5_000,
      lastMessageId: "msg-500",
    });
    const overLimitBatch = buildSendBatch(ownerDb, {
      threadId: "family",
      messageId: "msg-501",
      senderId: ownerMemberId,
      text: "501st message",
      rateLimitMode: { mode: "increment", count: 501, windowStart: activeWindow },
    });
    await assertFails(overLimitBatch.commit());

    // Second message within 700ms -> denied (lastSentAt only 100ms ago)
    await seedRateLimit(ownerMemberId, {
      count: 5,
      windowStart: activeWindow,
      lastSentAgoMs: 100,
      lastMessageId: "msg-recent",
    });
    const tooFastBatch = buildSendBatch(ownerDb, {
      threadId: "family",
      messageId: "msg-fast",
      senderId: ownerMemberId,
      text: "Too fast",
      rateLimitMode: { mode: "increment", count: 6, windowStart: activeWindow },
    });
    await assertFails(tooFastBatch.commit());

    // After >= 24h, window resets to count 1 -> allowed
    await seedRateLimit(ownerMemberId, {
      count: 500,
      windowStart: Timestamp.fromMillis(Date.now() - 25 * 60 * 60 * 1000),
      lastSentAgoMs: 60_000,
      lastMessageId: "msg-yesterday",
    });
    const resetBatch = buildSendBatch(ownerDb, {
      threadId: "family",
      messageId: "msg-new-day",
      senderId: ownerMemberId,
      text: "Fresh 24h window",
      rateLimitMode: { mode: "reset" },
    });
    await assertSucceeds(resetBatch.commit());

    // Own rate limit readable; another member cannot read, list, write, or delete it
    await assertSucceeds(getDoc(doc(ownerDb, rateLimitPath(ownerMemberId))));
    await assertFails(getDoc(doc(adultDb, rateLimitPath(ownerMemberId))));
    await assertFails(getDocs(collection(ownerDb, `families/${familyId}/messageRateLimits`)));
    await assertFails(deleteDoc(doc(ownerDb, rateLimitPath(ownerMemberId))));
  });

  // ---- 7. Reactions ----

  it("10. allows adding, changing, and removing own reaction, and denies tampering with others, unknown keys, or text edits", async () => {
    await seedFamilyThread();
    await seedMessage("family", "msg-react", ownerMemberId, {
      reactions: { [guardianMemberId]: "hug" },
    });

    const adultDb = authed(adultUid);
    const msgRef = doc(adultDb, messagePath("family", "msg-react"));

    // Add own reaction
    await assertSucceeds(
      updateDoc(msgRef, {
        [`reactions.${adultMemberId}`]: "heart",
      }),
    );

    // Change own reaction
    await assertSucceeds(
      updateDoc(msgRef, {
        [`reactions.${adultMemberId}`]: "celebrate",
      }),
    );

    // Remove own reaction
    await assertSucceeds(
      updateDoc(msgRef, {
        [`reactions.${adultMemberId}`]: deleteField(),
      }),
    );

    // Changing another member's reaction denied
    await assertFails(
      updateDoc(msgRef, {
        [`reactions.${guardianMemberId}`]: "boo",
      }),
    );

    // Unknown reaction key denied
    await assertFails(
      updateDoc(msgRef, {
        [`reactions.${adultMemberId}`]: "rocket",
      }),
    );

    // Editing text along with reaction denied
    await assertFails(
      updateDoc(msgRef, {
        text: "Tampered text",
        [`reactions.${adultMemberId}`]: "heart",
      }),
    );

    // Reacting to a deleted message denied
    await seedMessage("family", "msg-del-react", ownerMemberId, {
      text: "",
      deleted: true,
      deleted_at: Timestamp.now(),
      deleted_by: ownerMemberId,
    });
    await assertFails(
      updateDoc(doc(adultDb, messagePath("family", "msg-del-react")), {
        [`reactions.${adultMemberId}`]: "heart",
      }),
    );
  });

  // ---- 8. Soft delete & hard delete ----

  it("11. enforces soft delete permissions (sender, owner/guardian of child in family thread only) and denies hard delete", async () => {
    await seedFamilyThread();
    await seedMessage("family", "msg-adult", adultMemberId);
    await seedMessage("family", "msg-child-1", child1MemberId);
    await seedMessage("family", "msg-child-2", child1MemberId);
    await seedMessage("family", "msg-child-sticker", child1MemberId, {
      kind: "sticker",
      text: "",
      sticker: "wave",
    });

    const dmOwnerChild = await seedDirectThread(ownerMemberId, child1MemberId);
    await seedMessage(dmOwnerChild, "msg-dm-child", child1MemberId);

    const ownerDb = authed(ownerUid);
    const guardianDb = authed(guardianUid);
    const adultDb = authed(adultUid);

    const softDeletePayload = (by: string) => ({
      deleted: true,
      text: "",
      sticker: null,
      deleted_at: serverTimestamp(),
      deleted_by: by,
    });

    // Non-privileged adult cannot soft-delete child's message in family thread
    await assertFails(
      updateDoc(
        doc(adultDb, messagePath("family", "msg-child-1")),
        softDeletePayload(adultMemberId),
      ),
    );

    // Owner cannot soft-delete another adult's message
    await assertFails(
      updateDoc(doc(ownerDb, messagePath("family", "msg-adult")), softDeletePayload(ownerMemberId)),
    );

    // Sender CAN soft-delete own message
    await assertSucceeds(
      updateDoc(doc(adultDb, messagePath("family", "msg-adult")), softDeletePayload(adultMemberId)),
    );

    // Owner CAN soft-delete child's message in family thread
    await assertSucceeds(
      updateDoc(
        doc(ownerDb, messagePath("family", "msg-child-1")),
        softDeletePayload(ownerMemberId),
      ),
    );

    // Assigned guardian CAN soft-delete child1's text and sticker messages in family thread
    await assertSucceeds(
      updateDoc(
        doc(guardianDb, messagePath("family", "msg-child-2")),
        softDeletePayload(guardianMemberId),
      ),
    );
    await assertSucceeds(
      updateDoc(
        doc(guardianDb, messagePath("family", "msg-child-sticker")),
        softDeletePayload(guardianMemberId),
      ),
    );

    // Owner CANNOT soft-delete child's message in a DIRECT thread (only sender may)
    await assertFails(
      updateDoc(
        doc(ownerDb, messagePath(dmOwnerChild, "msg-dm-child")),
        softDeletePayload(ownerMemberId),
      ),
    );

    // Hard delete always denied (even for owner)
    await assertFails(deleteDoc(doc(ownerDb, messagePath("family", "msg-adult"))));
    await assertFails(deleteDoc(doc(ownerDb, threadPath("family"))));
  });

  // ---- 9. Read watermarks ----

  it("12. allows participants to read reads docs and update only their own monotonically, denying others and deletes", async () => {
    await seedFamilyThread();
    const dmId = await seedDirectThread(ownerMemberId, guardianMemberId);

    const ownerDb = authed(ownerUid);
    const guardianDb = authed(guardianUid);
    const adultDb = authed(adultUid);

    // Owner creates own read doc
    await assertSucceeds(
      setDoc(doc(ownerDb, readPath(dmId, ownerMemberId)), {
        member_id: ownerMemberId,
        last_read_at: serverTimestamp(),
        last_read_message_id: "msg-1",
      }),
    );

    // Other participant (guardian) can read it
    await assertSucceeds(getDoc(doc(guardianDb, readPath(dmId, ownerMemberId))));
    await assertSucceeds(
      getDocs(collection(guardianDb, `families/${familyId}/threads/${dmId}/reads`)),
    );

    // Guardian cannot overwrite owner's read doc
    await assertFails(
      updateDoc(doc(guardianDb, readPath(dmId, ownerMemberId)), {
        last_read_at: serverTimestamp(),
        last_read_message_id: "msg-2",
      }),
    );

    // Non-participant (adult) cannot read or write read doc in direct thread
    await assertFails(getDoc(doc(adultDb, readPath(dmId, ownerMemberId))));
    await assertFails(
      setDoc(doc(adultDb, readPath(dmId, adultMemberId)), {
        member_id: adultMemberId,
        last_read_at: serverTimestamp(),
        last_read_message_id: null,
      }),
    );

    // Owner can update own read doc with serverTimestamp, but cannot delete it
    await assertSucceeds(
      updateDoc(doc(ownerDb, readPath(dmId, ownerMemberId)), {
        last_read_at: serverTimestamp(),
        last_read_message_id: "msg-2",
      }),
    );
    await assertFails(deleteDoc(doc(ownerDb, readPath(dmId, ownerMemberId))));
  });

  // ---- 10. Thread preferences ----

  it("13. allows only the owning member to read, create, and update threadPrefs, denying others and deletes", async () => {
    const ownerDb = authed(ownerUid);
    const adultDb = authed(adultUid);
    const pRef = doc(ownerDb, prefPath(ownerMemberId, "family"));

    // Reading non-existent own pref succeeds (returns !exists)
    await assertSucceeds(getDoc(pRef));

    // Create own pref
    await assertSucceeds(
      setDoc(pRef, {
        member_id: ownerMemberId,
        thread_id: "family",
        pinned: true,
        muted: false,
        updated_at: serverTimestamp(),
      }),
    );

    // Update own pref
    await assertSucceeds(
      updateDoc(pRef, {
        pinned: false,
        muted: true,
        updated_at: serverTimestamp(),
      }),
    );

    // List own prefs succeeds
    await assertSucceeds(
      getDocs(
        query(
          collection(ownerDb, `families/${familyId}/threadPrefs`),
          where("member_id", "==", ownerMemberId),
        ),
      ),
    );

    // Another member cannot get, list, create, or update owner's pref
    await assertFails(getDoc(doc(adultDb, prefPath(ownerMemberId, "family"))));
    await assertFails(
      getDocs(
        query(
          collection(adultDb, `families/${familyId}/threadPrefs`),
          where("member_id", "==", ownerMemberId),
        ),
      ),
    );
    await assertFails(
      updateDoc(doc(adultDb, prefPath(ownerMemberId, "family")), {
        muted: false,
        updated_at: serverTimestamp(),
      }),
    );

    // Hard delete denied
    await assertFails(deleteDoc(pRef));
  });

  // ---- 11. Existing collections untouched smoke test ----

  it("14. keeps existing member documents and rules working unchanged", async () => {
    const adultDb = authed(adultUid);
    await assertSucceeds(
      updateDoc(doc(adultDb, `families/${familyId}/members/${adultMemberId}`), {
        display_name: "Tural Updated",
        updated_at: serverTimestamp(),
      }),
    );
  });
});
