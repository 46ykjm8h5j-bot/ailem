import { STICKER_SVG } from "@/features/stickers/ailemStickers";
import type { MessageReactionKey, ThreadMessageKind } from "@/integrations/firebase/types";
import type { ChatReactionCount } from "@/lib/messagesPreview";
import type { RoleType } from "@/features/profile/types";
import {
  MESSAGE_PREVIEW_MAX_LENGTH,
  MESSAGE_RATE_LIMIT_COOLDOWN_MS,
  MESSAGE_RATE_LIMIT_MAX_PER_24H,
  MESSAGE_RATE_LIMIT_WINDOW_MS,
  MESSAGE_TEXT_MAX_LENGTH,
  RealMessagingError,
  VALID_MESSAGE_REACTIONS,
  type CanDirectMessageMember,
  type RealChatMessage,
  type RealMessageReplyTo,
  type RealMessageThread,
  type RealThreadPref,
  type RealThreadRead,
} from "./types";

const VALID_REACTION_SET: ReadonlySet<string> = new Set(VALID_MESSAGE_REACTIONS);
const VALID_STICKER_SET: ReadonlySet<string> = new Set(Object.keys(STICKER_SVG));
const VALID_ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

export function isValidMessagingId(id: unknown): id is string {
  return typeof id === "string" && VALID_ID_REGEX.test(id);
}

export function isValidReactionKey(val: unknown): val is MessageReactionKey {
  return typeof val === "string" && VALID_REACTION_SET.has(val);
}

export function isValidMessagingStickerKey(val: unknown): val is string {
  return typeof val === "string" && VALID_STICKER_SET.has(val);
}

/**
 * Deterministic direct-thread ID matching firestore.rules:
 * `dm_<smallerMemberId>_<largerMemberId>` with lexicographically sorted member IDs.
 */
export function makeDirectThreadId(memberA: string, memberB: string): string {
  if (!isValidMessagingId(memberA) || !isValidMessagingId(memberB) || memberA === memberB) {
    throw new RealMessagingError("direct_message_not_allowed");
  }
  const [first, second] = sortDirectMemberPair(memberA, memberB);
  return `dm_${first}_${second}`;
}

export function sortDirectMemberPair(memberA: string, memberB: string): [string, string] {
  return memberA < memberB ? [memberA, memberB] : [memberB, memberA];
}

export function parseDirectThreadPartner(
  thread: Pick<RealMessageThread, "id" | "type" | "memberIds">,
  myMemberId: string,
): string | null {
  if (thread.type !== "direct") return null;
  if (thread.memberIds.length === 2) {
    const [a, b] = thread.memberIds;
    if (a === myMemberId) return b ?? null;
    if (b === myMemberId) return a ?? null;
  }
  return null;
}

/**
 * Mirrors firestore.rules `canDirectMessage(familyId, fromMemberId, toMemberId)` exactly:
 * - Both members must be active and distinct.
 * - owner / adult / teen may direct-message any active member.
 * - child may direct-message only active owner or adult (never another child or teen).
 */
export function canDirectMessage(
  fromMember: CanDirectMessageMember | null | undefined,
  toMember: CanDirectMessageMember | null | undefined,
): boolean {
  if (!fromMember || !toMember) return false;
  if (fromMember.id === toMember.id) return false;
  if (fromMember.status !== "active" || toMember.status !== "active") return false;
  if (fromMember.role === "owner" || fromMember.role === "adult" || fromMember.role === "teen") {
    return true;
  }
  if (fromMember.role === "child") {
    return toMember.role === "owner" || toMember.role === "adult";
  }
  return false;
}

/**
 * Mirrors firestore.rules `isValidSoftDeleteUpdate`:
 * - Sender may soft-delete their own message in any thread.
 * - Family owner or assigned guardian of a child may soft-delete that child's message
 *   in the "family" thread ONLY.
 */
export function canSoftDeleteMessage(params: {
  viewerMemberId: string;
  viewerRole: RoleType;
  guardianChildIds?: readonly string[];
  threadId: string;
  senderId: string;
  senderRole?: RoleType | null;
}): boolean {
  const {
    viewerMemberId,
    viewerRole,
    guardianChildIds = [],
    threadId,
    senderId,
    senderRole,
  } = params;
  if (viewerMemberId === senderId) return true;
  if (threadId !== "family") return false;
  if (senderRole !== "child") return false;
  if (viewerRole === "owner") return true;
  return guardianChildIds.includes(senderId);
}

/**
 * Validates and trims plain-text message content (1..2000 chars).
 * Messages are always stored and rendered as plain text (never HTML).
 */
export function sanitizeMessageText(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (trimmed.length === 0) {
    throw new RealMessagingError("empty_message");
  }
  if (trimmed.length > MESSAGE_TEXT_MAX_LENGTH) {
    throw new RealMessagingError("message_too_long");
  }
  return trimmed;
}

/**
 * Builds a bounded <= 80-char single-line preview for `last_message.preview` and `reply_to.preview`.
 */
export function buildMessagePreview(kind: ThreadMessageKind, text: string): string {
  if (kind === "sticker") return "";
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (collapsed.length <= MESSAGE_PREVIEW_MAX_LENGTH) return collapsed;
  return `${collapsed.slice(0, MESSAGE_PREVIEW_MAX_LENGTH - 1)}…`;
}

export function normalizeReplyTo(
  replyTo: RealMessageReplyTo | null | undefined,
): { id: string; sender_id: string; preview: string } | null {
  if (!replyTo) return null;
  if (!isValidMessagingId(replyTo.id) || !isValidMessagingId(replyTo.senderId)) {
    return null;
  }
  const preview = replyTo.preview.replace(/\s+/g, " ").trim().slice(0, MESSAGE_PREVIEW_MAX_LENGTH);
  return {
    id: replyTo.id,
    sender_id: replyTo.senderId,
    preview,
  };
}

export interface RateLimitSnapshotState {
  windowStartMs: number;
  windowStartRaw: unknown;
  count: number;
  lastSentAtMs: number;
  lastMessageId: string;
}

export type RateLimitTransition =
  | { mode: "create"; count: 1 }
  | { mode: "reset"; count: 1 }
  | { mode: "increment"; count: number; preserveWindowStartRaw: unknown };

/**
 * Pure rate-limit state machine mirroring `firestore.rules` `messageRateLimits/{memberId}`:
 * - Enforces >= 700ms between consecutive sends.
 * - Rolling 24h window capped at 500 messages; resets count to 1 after >= 24h.
 */
export function computeRateLimitTransition(params: {
  existing: RateLimitSnapshotState | null;
  nowMs: number;
  nextMessageId: string;
}): RateLimitTransition {
  const { existing, nowMs, nextMessageId } = params;
  if (!existing) {
    return { mode: "create", count: 1 };
  }

  if (existing.lastMessageId === nextMessageId) {
    throw new RealMessagingError("rate_limit_cooldown", {
      retryAfterMs: MESSAGE_RATE_LIMIT_COOLDOWN_MS,
    });
  }

  const elapsedSinceLast = nowMs - existing.lastSentAtMs;
  if (elapsedSinceLast < MESSAGE_RATE_LIMIT_COOLDOWN_MS) {
    throw new RealMessagingError("rate_limit_cooldown", {
      retryAfterMs: Math.max(1, MESSAGE_RATE_LIMIT_COOLDOWN_MS - elapsedSinceLast),
    });
  }

  const elapsedWindow = nowMs - existing.windowStartMs;
  if (elapsedWindow >= MESSAGE_RATE_LIMIT_WINDOW_MS) {
    return { mode: "reset", count: 1 };
  }

  if (existing.count >= MESSAGE_RATE_LIMIT_MAX_PER_24H) {
    throw new RealMessagingError("rate_limit_daily");
  }

  return {
    mode: "increment",
    count: existing.count + 1,
    preserveWindowStartRaw: existing.windowStartRaw,
  };
}

/**
 * Converts Firestore `reactions: Record<memberId, reactionKey>` into UI `ChatReactionCount[]`
 * ordered consistently by `VALID_MESSAGE_REACTIONS`.
 */
export function aggregateReactions(
  rawReactions: Record<string, unknown> | null | undefined,
  myMemberId: string,
): {
  reactionsByMember: Record<string, MessageReactionKey>;
  reactions: ChatReactionCount[];
} {
  const reactionsByMember: Record<string, MessageReactionKey> = {};
  const counts = new Map<MessageReactionKey, { count: number; reactedByMe: boolean }>();

  if (rawReactions && typeof rawReactions === "object") {
    for (const [memberId, val] of Object.entries(rawReactions)) {
      if (!isValidReactionKey(val)) continue;
      reactionsByMember[memberId] = val;
      const cur = counts.get(val) ?? { count: 0, reactedByMe: false };
      cur.count += 1;
      if (memberId === myMemberId) cur.reactedByMe = true;
      counts.set(val, cur);
    }
  }

  const reactions: ChatReactionCount[] = [];
  for (const key of VALID_MESSAGE_REACTIONS) {
    const entry = counts.get(key);
    if (entry && entry.count > 0) {
      reactions.push({ kind: key, count: entry.count, reactedByMe: entry.reactedByMe });
    }
  }

  return { reactionsByMember, reactions };
}

/**
 * Returns true if the thread has a latest message from someone else newer than my read watermark.
 */
export function hasThreadUnread(
  thread: Pick<RealMessageThread, "lastMessage">,
  myRead: RealThreadRead | null | undefined,
  myMemberId: string,
): boolean {
  const last = thread.lastMessage;
  if (!last) return false;
  if (last.senderId === myMemberId) return false;
  if (!myRead) return true;
  if (myRead.lastReadMessageId && myRead.lastReadMessageId === last.id) return false;
  return Date.parse(last.at) > Date.parse(myRead.lastReadAt);
}

/**
 * Counts unread messages in a loaded message list (excluding my own and deleted messages).
 */
export function countUnreadMessages(
  messages: readonly RealChatMessage[],
  myRead: RealThreadRead | null | undefined,
  myMemberId: string,
): number {
  const readMs = myRead ? Date.parse(myRead.lastReadAt) : Number.NEGATIVE_INFINITY;
  let unread = 0;
  for (const msg of messages) {
    if (msg.senderId === myMemberId || msg.deleted) continue;
    if (myRead?.lastReadMessageId && msg.id === myRead.lastReadMessageId) continue;
    if (Date.parse(msg.createdAt) > readMs) {
      unread += 1;
    }
  }
  return unread;
}

/**
 * Computes member IDs (excluding sender) whose read watermark has reached or passed `messageCreatedAtIso`.
 */
export function computeSeenByMemberIds(
  messageCreatedAtIso: string,
  messageSenderId: string,
  readsByMember: Record<string, RealThreadRead>,
): string[] {
  const msgMs = Date.parse(messageCreatedAtIso);
  if (Number.isNaN(msgMs)) return [];
  const seen: string[] = [];
  for (const [memberId, readDoc] of Object.entries(readsByMember)) {
    if (memberId === messageSenderId) continue;
    const readMs = Date.parse(readDoc.lastReadAt);
    if (!Number.isNaN(readMs) && readMs >= msgMs) {
      seen.push(memberId);
    }
  }
  return seen.sort();
}

/**
 * Sorts threads for display: pinned first, then most recent activity descending,
 * with the "family" thread taking priority on ties.
 */
export function sortThreadsForDisplay(
  threads: readonly RealMessageThread[],
  prefsByThreadId: Record<string, RealThreadPref> = {},
): RealMessageThread[] {
  return [...threads].sort((a, b) => {
    const aPinned = Boolean(prefsByThreadId[a.id]?.pinned);
    const bPinned = Boolean(prefsByThreadId[b.id]?.pinned);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;

    const aTime = Date.parse(a.lastMessage?.at ?? a.updatedAt) || 0;
    const bTime = Date.parse(b.lastMessage?.at ?? b.updatedAt) || 0;
    if (aTime !== bTime) return bTime - aTime;

    if (a.id === "family" && b.id !== "family") return -1;
    if (b.id === "family" && a.id !== "family") return 1;
    return a.id.localeCompare(b.id);
  });
}

/**
 * Merges paginated older message chunks and the live tail into a single deduplicated
 * ascending chronological list (oldest -> newest). Live entries override older copies.
 */
export function mergeMessagesChronologically(
  olderMessages: readonly RealChatMessage[],
  liveWindow: readonly RealChatMessage[],
): RealChatMessage[] {
  const byId = new Map<string, RealChatMessage>();
  for (const msg of olderMessages) {
    byId.set(msg.id, msg);
  }
  for (const msg of liveWindow) {
    byId.set(msg.id, msg);
  }
  return Array.from(byId.values()).sort((a, b) => {
    const aMs = Date.parse(a.createdAt) || 0;
    const bMs = Date.parse(b.createdAt) || 0;
    if (aMs !== bMs) return aMs - bMs;
    return a.id.localeCompare(b.id);
  });
}
