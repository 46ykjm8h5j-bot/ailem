import {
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
  type DocumentData,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase/firestore";
import * as firebaseMod from "@/integrations/firebase/firebase";
import type { OperationType } from "@/integrations/firebase/firebase";
import type { MemberRow, MessageReactionKey } from "@/integrations/firebase/types";
import type { RoleType } from "@/features/profile/types";
import {
  aggregateReactions,
  buildMessagePreview,
  canDirectMessage,
  canSoftDeleteMessage,
  computeRateLimitTransition,
  isValidMessagingStickerKey,
  isValidReactionKey,
  makeDirectThreadId,
  normalizeReplyTo,
  sanitizeMessageText,
  sortDirectMemberPair,
  sortThreadsForDisplay,
  type RateLimitSnapshotState,
} from "./messagingLogic";
import {
  MESSAGE_PAGE_SIZE,
  RealMessagingError,
  type RealChatMessage,
  type RealMessageRepository,
  type RealMessagesPage,
  type RealMessageThread,
  type RealSendMessageInput,
  type RealThreadPref,
  type RealThreadRead,
} from "./types";

export interface FirebaseMessageRepositoryOptions {
  familyId: string;
  memberId: string;
  memberRole: RoleType;
  members: readonly MemberRow[];
  guardianChildIds?: readonly string[];
  db?: Firestore;
  now?: () => number;
  generateId?: () => string;
}

function defaultGenerateMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `msg_${crypto.randomUUID().replace(/-/g, "")}`;
  }
  return `msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

type OpKind = "create" | "update" | "delete" | "list" | "get" | "write";

function reportFirestoreError(err: unknown, op: OpKind, path: string): void {
  if (typeof firebaseMod.handleFirestoreError === "function") {
    firebaseMod.handleFirestoreError(err, op as OperationType, path);
  }
}

function toTimestampMs(val: unknown): number | null {
  const iso = firebaseMod.tsToIso(val);
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

function mapFirestoreError(err: unknown): RealMessagingError {
  if (err instanceof RealMessagingError) return err;
  const code =
    err && typeof err === "object" && "code" in err ? String((err as { code: unknown }).code) : "";
  if (code === "permission-denied") {
    return new RealMessagingError("permission_denied", {
      message: err instanceof Error ? err.message : "permission-denied",
    });
  }
  return new RealMessagingError("network_error", {
    message: err instanceof Error ? err.message : String(err),
  });
}

function safeHandleSnapshotError(
  err: unknown,
  op: OpKind,
  path: string,
  onError?: (err: Error) => void,
): void {
  try {
    if (typeof firebaseMod.handleFirestoreError === "function") {
      firebaseMod.handleFirestoreError(err, op as OperationType, path);
    }
  } catch {
    // handleFirestoreError logs structured info; forward mapped error to caller below
  }
  onError?.(mapFirestoreError(err));
}

function parseThreadDoc(id: string, raw: DocumentData, familyId: string): RealMessageThread {
  const type = raw["type"] === "direct" ? "direct" : "family";
  const rawLast = raw["last_message"] as Record<string, unknown> | null | undefined;
  const lastMessage =
    rawLast && typeof rawLast === "object" && typeof rawLast["id"] === "string"
      ? {
          id: rawLast["id"],
          senderId: typeof rawLast["sender_id"] === "string" ? rawLast["sender_id"] : "",
          kind: rawLast["kind"] === "sticker" ? ("sticker" as const) : ("text" as const),
          preview: typeof rawLast["preview"] === "string" ? rawLast["preview"] : "",
          at: firebaseMod.tsToIsoRequired(rawLast["at"]),
        }
      : null;

  return {
    id,
    familyId: typeof raw["family_id"] === "string" ? raw["family_id"] : familyId,
    type,
    memberIds: Array.isArray(raw["member_ids"])
      ? raw["member_ids"].filter((v): v is string => typeof v === "string")
      : [],
    lastMessage,
    createdAt: firebaseMod.tsToIsoRequired(raw["created_at"]),
    updatedAt: firebaseMod.tsToIsoRequired(raw["updated_at"]),
  };
}

function parseMessageDoc(
  id: string,
  threadId: string,
  raw: DocumentData,
  myMemberId: string,
  nowMs: number,
): RealChatMessage {
  const createdIso = firebaseMod.tsToIso(raw["created_at"]);
  const rawReply = raw["reply_to"] as Record<string, unknown> | null | undefined;
  const replyTo =
    rawReply &&
    typeof rawReply === "object" &&
    typeof rawReply["id"] === "string" &&
    typeof rawReply["sender_id"] === "string"
      ? {
          id: rawReply["id"],
          senderId: rawReply["sender_id"],
          preview: typeof rawReply["preview"] === "string" ? rawReply["preview"] : "",
        }
      : null;

  const { reactionsByMember, reactions } = aggregateReactions(
    raw["reactions"] as Record<string, unknown> | undefined,
    myMemberId,
  );

  const deleted = raw["deleted"] === true;

  return {
    id,
    threadId: typeof raw["thread_id"] === "string" ? raw["thread_id"] : threadId,
    senderId: typeof raw["sender_id"] === "string" ? raw["sender_id"] : "",
    kind: raw["kind"] === "sticker" ? "sticker" : "text",
    text: deleted ? "" : typeof raw["text"] === "string" ? raw["text"] : "",
    sticker: deleted ? null : typeof raw["sticker"] === "string" ? raw["sticker"] : null,
    replyTo,
    reactionsByMember,
    reactions,
    deleted,
    deletedAt: deleted ? firebaseMod.tsToIso(raw["deleted_at"]) : null,
    deletedBy: deleted && typeof raw["deleted_by"] === "string" ? raw["deleted_by"] : null,
    createdAt: createdIso ?? new Date(nowMs).toISOString(),
    pending: createdIso === null,
  };
}

function parseReadDoc(memberId: string, raw: DocumentData): RealThreadRead {
  return {
    memberId: typeof raw["member_id"] === "string" ? raw["member_id"] : memberId,
    lastReadAt: firebaseMod.tsToIsoRequired(raw["last_read_at"]),
    lastReadMessageId:
      typeof raw["last_read_message_id"] === "string" ? raw["last_read_message_id"] : null,
  };
}

function parseThreadPrefDoc(raw: DocumentData): RealThreadPref | null {
  if (typeof raw["member_id"] !== "string" || typeof raw["thread_id"] !== "string") {
    return null;
  }
  return {
    memberId: raw["member_id"],
    threadId: raw["thread_id"],
    pinned: raw["pinned"] === true,
    muted: raw["muted"] === true,
    updatedAt: firebaseMod.tsToIsoRequired(raw["updated_at"]),
  };
}

/**
 * Sample-free Firestore-backed family messaging repository.
 * Strictly aligned with `firestore.rules` (atomic batch coupling, rate limits,
 * child direct-message safety, soft deletes, monotonic read watermarks, and private prefs).
 */
export class FirebaseMessageRepository implements RealMessageRepository {
  private readonly familyId: string;
  private readonly memberId: string;
  private readonly memberRole: RoleType;
  private membersById: Map<string, MemberRow>;
  private guardianChildIds: readonly string[];
  private readonly db: Firestore;
  private readonly now: () => number;
  private readonly generateId: () => string;

  private readonly knownExistingThreads = new Set<string>();
  private readonly lastMarkedReadByThread = new Map<string, string | null>();
  private readonly cachedPrefs = new Map<string, RealThreadPref>();

  constructor(options: FirebaseMessageRepositoryOptions) {
    this.familyId = options.familyId;
    this.memberId = options.memberId;
    this.memberRole = options.memberRole;
    this.membersById = new Map(options.members.map((m) => [m.id, m]));
    this.guardianChildIds = options.guardianChildIds ?? [];
    this.db = options.db ?? firebaseMod.db;
    this.now = options.now ?? (() => Date.now());
    this.generateId = options.generateId ?? defaultGenerateMessageId;
  }

  updateContext(members: readonly MemberRow[], guardianChildIds: readonly string[]): void {
    this.membersById = new Map(members.map((m) => [m.id, m]));
    this.guardianChildIds = guardianChildIds;
  }

  private threadRef(threadId: string) {
    return doc(this.db, "families", this.familyId, "threads", threadId);
  }

  private threadsCol() {
    return collection(this.db, "families", this.familyId, "threads");
  }

  private messagesCol(threadId: string) {
    return collection(this.db, "families", this.familyId, "threads", threadId, "messages");
  }

  private messageRef(threadId: string, messageId: string) {
    return doc(this.db, "families", this.familyId, "threads", threadId, "messages", messageId);
  }

  private readsCol(threadId: string) {
    return collection(this.db, "families", this.familyId, "threads", threadId, "reads");
  }

  private myReadRef(threadId: string) {
    return doc(this.db, "families", this.familyId, "threads", threadId, "reads", this.memberId);
  }

  private myRateLimitRef() {
    return doc(this.db, "families", this.familyId, "messageRateLimits", this.memberId);
  }

  private threadPrefsCol() {
    return collection(this.db, "families", this.familyId, "threadPrefs");
  }

  private myThreadPrefRef(threadId: string) {
    return doc(this.db, "families", this.familyId, "threadPrefs", `${this.memberId}_${threadId}`);
  }

  private getMyMember(): MemberRow {
    const existing = this.membersById.get(this.memberId);
    if (existing) return existing;
    return {
      id: this.memberId,
      family_id: this.familyId,
      user_id: null,
      display_name: "",
      role: this.memberRole,
      status: "active",
      relationship: null,
      joined_at: null,
      created_at: "",
      updated_at: "",
    };
  }

  private resolveDirectPartnerFromThreadId(threadId: string): MemberRow | null {
    if (threadId === "family" || !threadId.startsWith("dm_")) return null;
    for (const member of this.membersById.values()) {
      if (member.id === this.memberId) continue;
      if (makeDirectThreadId(this.memberId, member.id) === threadId) {
        return member;
      }
    }
    return null;
  }

  async ensureFamilyThread(): Promise<RealMessageThread> {
    const ref = this.threadRef("family");
    const path = `families/${this.familyId}/threads/family`;
    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        this.knownExistingThreads.add("family");
        return parseThreadDoc("family", snap.data(), this.familyId);
      }

      const nowIso = new Date(this.now()).toISOString();
      try {
        await setDoc(ref, {
          id: "family",
          family_id: this.familyId,
          type: "family",
          last_message: null,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
        this.knownExistingThreads.add("family");
        return {
          id: "family",
          familyId: this.familyId,
          type: "family",
          memberIds: [],
          lastMessage: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      } catch (createErr) {
        // Race: another family member created "family" simultaneously; re-read it.
        const retrySnap = await getDoc(ref);
        if (retrySnap.exists()) {
          this.knownExistingThreads.add("family");
          return parseThreadDoc("family", retrySnap.data(), this.familyId);
        }
        throw createErr;
      }
    } catch (err) {
      reportFirestoreError(err, "write", path);
      throw mapFirestoreError(err);
    }
  }

  async ensureDirectThread(otherMemberId: string): Promise<RealMessageThread> {
    const me = this.getMyMember();
    const other = this.membersById.get(otherMemberId);
    if (!canDirectMessage(me, other)) {
      throw new RealMessagingError("direct_message_not_allowed");
    }

    const threadId = makeDirectThreadId(this.memberId, otherMemberId);
    const memberIds = sortDirectMemberPair(this.memberId, otherMemberId);
    const ref = this.threadRef(threadId);
    const path = `families/${this.familyId}/threads/${threadId}`;

    try {
      const snap = await getDoc(ref);
      if (snap.exists()) {
        this.knownExistingThreads.add(threadId);
        return parseThreadDoc(threadId, snap.data(), this.familyId);
      }

      const nowIso = new Date(this.now()).toISOString();
      try {
        await setDoc(ref, {
          id: threadId,
          family_id: this.familyId,
          type: "direct",
          member_ids: memberIds,
          last_message: null,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
        this.knownExistingThreads.add(threadId);
        return {
          id: threadId,
          familyId: this.familyId,
          type: "direct",
          memberIds: [...memberIds],
          lastMessage: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      } catch (createErr) {
        const retrySnap = await getDoc(ref);
        if (retrySnap.exists()) {
          this.knownExistingThreads.add(threadId);
          return parseThreadDoc(threadId, retrySnap.data(), this.familyId);
        }
        throw createErr;
      }
    } catch (err) {
      reportFirestoreError(err, "write", path);
      throw mapFirestoreError(err);
    }
  }

  async listThreads(): Promise<RealMessageThread[]> {
    const familyPath = `families/${this.familyId}/threads/family`;
    const listPath = `families/${this.familyId}/threads`;
    try {
      const [familySnap, directSnaps] = await Promise.all([
        getDoc(this.threadRef("family")),
        getDocs(
          query(this.threadsCol(), where("member_ids", "array-contains", this.memberId), limit(50)),
        ),
      ]);

      const threads: RealMessageThread[] = [];
      if (familySnap.exists()) {
        this.knownExistingThreads.add("family");
        threads.push(parseThreadDoc("family", familySnap.data(), this.familyId));
      }
      for (const d of directSnaps.docs) {
        this.knownExistingThreads.add(d.id);
        threads.push(parseThreadDoc(d.id, d.data(), this.familyId));
      }

      return sortThreadsForDisplay(threads, Object.fromEntries(this.cachedPrefs));
    } catch (err) {
      reportFirestoreError(err, "list", `${familyPath} | ${listPath}`);
      throw mapFirestoreError(err);
    }
  }

  subscribeThreads(
    onThreads: (threads: RealMessageThread[]) => void,
    onError?: (err: Error) => void,
  ): () => void {
    let familyThread: RealMessageThread | null = null;
    let directThreads: RealMessageThread[] = [];

    const emit = () => {
      const combined = familyThread ? [familyThread, ...directThreads] : [...directThreads];
      onThreads(sortThreadsForDisplay(combined, Object.fromEntries(this.cachedPrefs)));
    };

    let unsubFamily: () => void = () => {};
    let unsubDirect: () => void = () => {};

    try {
      unsubFamily = onSnapshot(
        this.threadRef("family"),
        (snap) => {
          if (snap.exists()) {
            this.knownExistingThreads.add("family");
            familyThread = parseThreadDoc("family", snap.data(), this.familyId);
          } else {
            familyThread = null;
          }
          emit();
        },
        (err) => {
          safeHandleSnapshotError(err, "get", `families/${this.familyId}/threads/family`, onError);
        },
      );

      const directQuery = query(
        this.threadsCol(),
        where("member_ids", "array-contains", this.memberId),
        limit(50),
      );
      unsubDirect = onSnapshot(
        directQuery,
        (snap) => {
          directThreads = snap.docs.map((d) => {
            this.knownExistingThreads.add(d.id);
            return parseThreadDoc(d.id, d.data(), this.familyId);
          });
          emit();
        },
        (err) => {
          safeHandleSnapshotError(err, "list", `families/${this.familyId}/threads`, onError);
        },
      );
    } catch (err) {
      unsubFamily();
      unsubDirect();
      safeHandleSnapshotError(err, "list", `families/${this.familyId}/threads`, onError);
      return () => {};
    }

    return () => {
      unsubFamily();
      unsubDirect();
    };
  }

  async listMessages(
    threadId: string,
    pageSize: number = MESSAGE_PAGE_SIZE,
  ): Promise<RealMessagesPage> {
    const path = `families/${this.familyId}/threads/${threadId}/messages`;
    try {
      const snap = await getDocs(
        query(this.messagesCol(threadId), orderBy("created_at", "desc"), limit(pageSize)),
      );
      return this.toMessagesPage(threadId, snap.docs, pageSize);
    } catch (err) {
      reportFirestoreError(err, "list", path);
      throw mapFirestoreError(err);
    }
  }

  async loadOlderMessages(
    threadId: string,
    cursor: unknown,
    pageSize: number = MESSAGE_PAGE_SIZE,
  ): Promise<RealMessagesPage> {
    if (!cursor) {
      return { messages: [], oldestCursor: null, hasMore: false };
    }
    const path = `families/${this.familyId}/threads/${threadId}/messages`;
    try {
      const snap = await getDocs(
        query(
          this.messagesCol(threadId),
          orderBy("created_at", "desc"),
          startAfter(cursor as QueryDocumentSnapshot<DocumentData>),
          limit(pageSize),
        ),
      );
      return this.toMessagesPage(threadId, snap.docs, pageSize);
    } catch (err) {
      reportFirestoreError(err, "list", path);
      throw mapFirestoreError(err);
    }
  }

  subscribeMessages(
    threadId: string,
    onPage: (page: RealMessagesPage) => void,
    onError?: (err: Error) => void,
    pageSize: number = MESSAGE_PAGE_SIZE,
  ): () => void {
    try {
      const q = query(this.messagesCol(threadId), orderBy("created_at", "desc"), limit(pageSize));
      return onSnapshot(
        q,
        (snap) => {
          onPage(this.toMessagesPage(threadId, snap.docs, pageSize));
        },
        (err) => {
          safeHandleSnapshotError(
            err,
            "list",
            `families/${this.familyId}/threads/${threadId}/messages`,
            onError,
          );
        },
      );
    } catch (err) {
      safeHandleSnapshotError(
        err,
        "list",
        `families/${this.familyId}/threads/${threadId}/messages`,
        onError,
      );
      return () => {};
    }
  }

  private toMessagesPage(
    threadId: string,
    docsDesc: readonly QueryDocumentSnapshot<DocumentData>[],
    pageSize: number,
  ): RealMessagesPage {
    const nowMs = this.now();
    const oldestCursor = docsDesc.length > 0 ? (docsDesc[docsDesc.length - 1] ?? null) : null;
    const messages = [...docsDesc]
      .reverse()
      .map((d) => parseMessageDoc(d.id, threadId, d.data(), this.memberId, nowMs));
    return {
      messages,
      oldestCursor,
      hasMore: docsDesc.length >= pageSize,
    };
  }

  async sendMessage(threadId: string, input: RealSendMessageInput): Promise<RealChatMessage> {
    if (input.kind !== "text" && input.kind !== "sticker") {
      throw new RealMessagingError("unsupported_kind");
    }

    let text = "";
    let sticker: string | null = null;
    if (input.kind === "text") {
      text = sanitizeMessageText(input.text);
    } else {
      if (!isValidMessagingStickerKey(input.sticker)) {
        throw new RealMessagingError("invalid_sticker");
      }
      sticker = input.sticker;
    }

    let directMemberPair: [string, string] | null = null;
    if (threadId !== "family") {
      const partner = this.resolveDirectPartnerFromThreadId(threadId);
      if (!canDirectMessage(this.getMyMember(), partner)) {
        throw new RealMessagingError("direct_message_not_allowed");
      }
      directMemberPair = sortDirectMemberPair(this.memberId, partner!.id);
    }

    const messageId = this.generateId();
    const nowMs = this.now();
    const preview = buildMessagePreview(input.kind, text);
    const normalizedReplyTo = normalizeReplyTo(input.replyTo);
    const path = `families/${this.familyId}/threads/${threadId}/messages/${messageId}`;

    try {
      const [rlSnap, threadSnap] = await Promise.all([
        getDoc(this.myRateLimitRef()),
        this.knownExistingThreads.has(threadId)
          ? Promise.resolve(null)
          : getDoc(this.threadRef(threadId)),
      ]);

      let existingRateLimit: RateLimitSnapshotState | null = null;
      if (rlSnap.exists()) {
        const rlData = rlSnap.data();
        const windowStartMs = toTimestampMs(rlData["windowStart"]) ?? 0;
        const lastSentAtMs = toTimestampMs(rlData["lastSentAt"]) ?? 0;
        const count = typeof rlData["count"] === "number" ? rlData["count"] : 0;
        const lastMessageId =
          typeof rlData["lastMessageId"] === "string" ? rlData["lastMessageId"] : "";
        existingRateLimit = {
          windowStartMs,
          windowStartRaw: rlData["windowStart"],
          count,
          lastSentAtMs,
          lastMessageId,
        };
      }

      const rlTransition = computeRateLimitTransition({
        existing: existingRateLimit,
        nowMs,
        nextMessageId: messageId,
      });

      const threadExists = this.knownExistingThreads.has(threadId) || Boolean(threadSnap?.exists());

      const batch = writeBatch(this.db);

      const lastMessagePayload = {
        id: messageId,
        sender_id: this.memberId,
        kind: input.kind,
        preview,
        at: serverTimestamp(),
      };

      if (threadExists) {
        batch.update(this.threadRef(threadId), {
          last_message: lastMessagePayload,
          updated_at: serverTimestamp(),
        });
      } else if (threadId === "family") {
        batch.set(this.threadRef("family"), {
          id: "family",
          family_id: this.familyId,
          type: "family",
          last_message: lastMessagePayload,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      } else {
        batch.set(this.threadRef(threadId), {
          id: threadId,
          family_id: this.familyId,
          type: "direct",
          member_ids: directMemberPair,
          last_message: lastMessagePayload,
          created_at: serverTimestamp(),
          updated_at: serverTimestamp(),
        });
      }

      const messageDocPayload: Record<string, unknown> = {
        id: messageId,
        thread_id: threadId,
        sender_id: this.memberId,
        kind: input.kind,
        text,
        reactions: {},
        deleted: false,
        created_at: serverTimestamp(),
      };
      if (input.kind === "sticker" && sticker) {
        messageDocPayload["sticker"] = sticker;
      }
      if (normalizedReplyTo) {
        messageDocPayload["reply_to"] = normalizedReplyTo;
      }
      batch.set(this.messageRef(threadId, messageId), messageDocPayload);

      if (rlTransition.mode === "create") {
        batch.set(this.myRateLimitRef(), {
          memberId: this.memberId,
          windowStart: serverTimestamp(),
          count: 1,
          lastMessageId: messageId,
          lastSentAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else if (rlTransition.mode === "reset") {
        batch.update(this.myRateLimitRef(), {
          windowStart: serverTimestamp(),
          count: 1,
          lastMessageId: messageId,
          lastSentAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.update(this.myRateLimitRef(), {
          windowStart: rlTransition.preserveWindowStartRaw,
          count: rlTransition.count,
          lastMessageId: messageId,
          lastSentAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      this.knownExistingThreads.add(threadId);

      return {
        id: messageId,
        threadId,
        senderId: this.memberId,
        kind: input.kind,
        text,
        sticker,
        replyTo: normalizedReplyTo
          ? {
              id: normalizedReplyTo.id,
              senderId: normalizedReplyTo.sender_id,
              preview: normalizedReplyTo.preview,
            }
          : null,
        reactionsByMember: {},
        reactions: [],
        deleted: false,
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(nowMs).toISOString(),
      };
    } catch (err) {
      if (err instanceof RealMessagingError) throw err;
      reportFirestoreError(err, "create", path);
      throw mapFirestoreError(err);
    }
  }

  async toggleReaction(
    threadId: string,
    messageId: string,
    reaction: MessageReactionKey,
    currentMyReaction?: MessageReactionKey | null,
  ): Promise<void> {
    if (!isValidReactionKey(reaction)) {
      throw new RealMessagingError("invalid_reaction");
    }

    const ref = this.messageRef(threadId, messageId);
    const path = `families/${this.familyId}/threads/${threadId}/messages/${messageId}`;

    try {
      let existingMine = currentMyReaction;
      if (existingMine === undefined) {
        const snap = await getDoc(ref);
        if (!snap.exists()) return;
        const data = snap.data();
        if (data["deleted"] === true) return;
        const rawMap = data["reactions"] as Record<string, unknown> | undefined;
        const val = rawMap?.[this.memberId];
        existingMine = isValidReactionKey(val) ? val : null;
      }

      const nextValue = existingMine === reaction ? deleteField() : reaction;
      await updateDoc(ref, {
        [`reactions.${this.memberId}`]: nextValue,
      });
    } catch (err) {
      if (err instanceof RealMessagingError) throw err;
      reportFirestoreError(err, "update", path);
      throw mapFirestoreError(err);
    }
  }

  async softDeleteMessage(
    threadId: string,
    messageId: string,
    meta?: { senderId?: string; senderRole?: RoleType },
  ): Promise<void> {
    if (meta?.senderId) {
      const senderRole = meta.senderRole ?? this.membersById.get(meta.senderId)?.role ?? null;
      if (
        !canSoftDeleteMessage({
          viewerMemberId: this.memberId,
          viewerRole: this.memberRole,
          guardianChildIds: this.guardianChildIds,
          threadId,
          senderId: meta.senderId,
          senderRole,
        })
      ) {
        throw new RealMessagingError("delete_not_allowed");
      }
    }

    const ref = this.messageRef(threadId, messageId);
    const path = `families/${this.familyId}/threads/${threadId}/messages/${messageId}`;
    try {
      await updateDoc(ref, {
        deleted: true,
        text: "",
        sticker: null,
        deleted_at: serverTimestamp(),
        deleted_by: this.memberId,
      });
    } catch (err) {
      if (err instanceof RealMessagingError) throw err;
      reportFirestoreError(err, "update", path);
      throw mapFirestoreError(err);
    }
  }

  async markRead(threadId: string, lastReadMessageId: string | null): Promise<void> {
    if (!this.knownExistingThreads.has(threadId)) {
      // Avoid denied writes on an uncreated thread; confirm existence first.
      const snap = await getDoc(this.threadRef(threadId));
      if (!snap.exists()) return;
      this.knownExistingThreads.add(threadId);
    }

    if (
      lastReadMessageId !== null &&
      this.lastMarkedReadByThread.get(threadId) === lastReadMessageId
    ) {
      return;
    }

    const path = `families/${this.familyId}/threads/${threadId}/reads/${this.memberId}`;
    try {
      await setDoc(this.myReadRef(threadId), {
        member_id: this.memberId,
        last_read_at: serverTimestamp(),
        last_read_message_id: lastReadMessageId,
      });
      this.lastMarkedReadByThread.set(threadId, lastReadMessageId);
    } catch (err) {
      reportFirestoreError(err, "write", path);
      throw mapFirestoreError(err);
    }
  }

  subscribeReads(
    threadId: string,
    onReads: (reads: Record<string, RealThreadRead>) => void,
    onError?: (err: Error) => void,
  ): () => void {
    try {
      const q = query(this.readsCol(threadId), limit(30));
      return onSnapshot(
        q,
        (snap) => {
          const next: Record<string, RealThreadRead> = {};
          for (const d of snap.docs) {
            const parsed = parseReadDoc(d.id, d.data());
            next[parsed.memberId] = parsed;
          }
          onReads(next);
        },
        (err) => {
          safeHandleSnapshotError(
            err,
            "list",
            `families/${this.familyId}/threads/${threadId}/reads`,
            onError,
          );
        },
      );
    } catch (err) {
      safeHandleSnapshotError(
        err,
        "list",
        `families/${this.familyId}/threads/${threadId}/reads`,
        onError,
      );
      return () => {};
    }
  }

  async listThreadPrefs(): Promise<Record<string, RealThreadPref>> {
    const path = `families/${this.familyId}/threadPrefs`;
    try {
      const snap = await getDocs(
        query(this.threadPrefsCol(), where("member_id", "==", this.memberId), limit(60)),
      );
      const next: Record<string, RealThreadPref> = {};
      for (const d of snap.docs) {
        const parsed = parseThreadPrefDoc(d.data());
        if (parsed) {
          next[parsed.threadId] = parsed;
          this.cachedPrefs.set(parsed.threadId, parsed);
        }
      }
      return next;
    } catch (err) {
      reportFirestoreError(err, "list", path);
      throw mapFirestoreError(err);
    }
  }

  subscribeThreadPrefs(
    onPrefs: (prefs: Record<string, RealThreadPref>) => void,
    onError?: (err: Error) => void,
  ): () => void {
    try {
      const q = query(this.threadPrefsCol(), where("member_id", "==", this.memberId), limit(60));
      return onSnapshot(
        q,
        (snap) => {
          const next: Record<string, RealThreadPref> = {};
          this.cachedPrefs.clear();
          for (const d of snap.docs) {
            const parsed = parseThreadPrefDoc(d.data());
            if (parsed) {
              next[parsed.threadId] = parsed;
              this.cachedPrefs.set(parsed.threadId, parsed);
            }
          }
          onPrefs(next);
        },
        (err) => {
          safeHandleSnapshotError(err, "list", `families/${this.familyId}/threadPrefs`, onError);
        },
      );
    } catch (err) {
      safeHandleSnapshotError(err, "list", `families/${this.familyId}/threadPrefs`, onError);
      return () => {};
    }
  }

  async setThreadPref(
    threadId: string,
    patch: { pinned?: boolean; muted?: boolean },
  ): Promise<RealThreadPref> {
    const prev = this.cachedPrefs.get(threadId);
    const nextPinned = patch.pinned ?? prev?.pinned ?? false;
    const nextMuted = patch.muted ?? prev?.muted ?? false;

    if (prev && prev.pinned === nextPinned && prev.muted === nextMuted) {
      return prev;
    }

    const path = `families/${this.familyId}/threadPrefs/${this.memberId}_${threadId}`;
    try {
      await setDoc(this.myThreadPrefRef(threadId), {
        member_id: this.memberId,
        thread_id: threadId,
        pinned: nextPinned,
        muted: nextMuted,
        updated_at: serverTimestamp(),
      });
      const updated: RealThreadPref = {
        memberId: this.memberId,
        threadId,
        pinned: nextPinned,
        muted: nextMuted,
        updatedAt: new Date(this.now()).toISOString(),
      };
      this.cachedPrefs.set(threadId, updated);
      return updated;
    } catch (err) {
      reportFirestoreError(err, "write", path);
      throw mapFirestoreError(err);
    }
  }
}
