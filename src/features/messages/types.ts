import type {
  MessageReactionKey,
  MessageThreadType,
  ThreadMessageKind,
} from "@/integrations/firebase/types";
import type { ChatReactionCount } from "@/lib/messagesPreview";
import type { RoleType } from "@/features/profile/types";

export const MESSAGE_TEXT_MAX_LENGTH = 2000;
export const MESSAGE_PREVIEW_MAX_LENGTH = 80;
export const MESSAGE_RATE_LIMIT_MAX_PER_24H = 500;
export const MESSAGE_RATE_LIMIT_COOLDOWN_MS = 700;
export const MESSAGE_RATE_LIMIT_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MESSAGE_PAGE_SIZE = 40;

export const VALID_MESSAGE_REACTIONS: readonly MessageReactionKey[] = [
  "heart",
  "hug",
  "thank_you",
  "well_done",
  "celebrate",
  "boo",
] as const;

export type RealMessagingErrorCode =
  | "unauthenticated"
  | "direct_message_not_allowed"
  | "unsupported_kind"
  | "empty_message"
  | "message_too_long"
  | "invalid_sticker"
  | "invalid_reaction"
  | "rate_limit_cooldown"
  | "rate_limit_daily"
  | "delete_not_allowed"
  | "permission_denied"
  | "network_error";

export class RealMessagingError extends Error {
  readonly code: RealMessagingErrorCode;
  readonly retryAfterMs?: number | undefined;

  constructor(code: RealMessagingErrorCode, opts?: { message?: string; retryAfterMs?: number }) {
    super(opts?.message ?? code);
    this.name = "RealMessagingError";
    this.code = code;
    if (opts?.retryAfterMs !== undefined) {
      this.retryAfterMs = opts.retryAfterMs;
    }
  }
}

export interface CanDirectMessageMember {
  id: string;
  role: RoleType;
  status: "invited" | "active" | "removed" | string;
}

export interface RealThreadLastMessage {
  id: string;
  senderId: string;
  kind: ThreadMessageKind;
  preview: string;
  at: string;
}

export interface RealMessageThread {
  id: string;
  familyId: string;
  type: MessageThreadType;
  memberIds: string[];
  lastMessage: RealThreadLastMessage | null;
  createdAt: string;
  updatedAt: string;
}

export interface RealMessageReplyTo {
  id: string;
  senderId: string;
  preview: string;
}

export interface RealChatMessage {
  id: string;
  threadId: string;
  senderId: string;
  kind: ThreadMessageKind;
  text: string;
  sticker: string | null;
  replyTo: RealMessageReplyTo | null;
  reactionsByMember: Record<string, MessageReactionKey>;
  reactions: ChatReactionCount[];
  deleted: boolean;
  deletedAt: string | null;
  deletedBy: string | null;
  createdAt: string;
  pending?: boolean;
}

export interface RealThreadRead {
  memberId: string;
  lastReadAt: string;
  lastReadMessageId: string | null;
}

export interface RealThreadPref {
  memberId: string;
  threadId: string;
  pinned: boolean;
  muted: boolean;
  updatedAt: string;
}

export interface RealSendMessageInput {
  kind: ThreadMessageKind;
  text?: string;
  sticker?: string;
  replyTo?: RealMessageReplyTo | null;
}

export interface RealMessagesPage {
  messages: RealChatMessage[];
  oldestCursor: unknown | null;
  hasMore: boolean;
}

export interface RealMessageRepository {
  ensureFamilyThread(): Promise<RealMessageThread>;
  ensureDirectThread(otherMemberId: string): Promise<RealMessageThread>;
  listThreads(): Promise<RealMessageThread[]>;
  subscribeThreads(
    onThreads: (threads: RealMessageThread[]) => void,
    onError?: (err: Error) => void,
  ): () => void;
  listMessages(threadId: string, pageSize?: number): Promise<RealMessagesPage>;
  loadOlderMessages(
    threadId: string,
    cursor: unknown,
    pageSize?: number,
  ): Promise<RealMessagesPage>;
  subscribeMessages(
    threadId: string,
    onPage: (page: RealMessagesPage) => void,
    onError?: (err: Error) => void,
    pageSize?: number,
  ): () => void;
  sendMessage(threadId: string, input: RealSendMessageInput): Promise<RealChatMessage>;
  toggleReaction(
    threadId: string,
    messageId: string,
    reaction: MessageReactionKey,
    currentMyReaction?: MessageReactionKey | null,
  ): Promise<void>;
  softDeleteMessage(
    threadId: string,
    messageId: string,
    meta?: { senderId?: string; senderRole?: RoleType },
  ): Promise<void>;
  markRead(threadId: string, lastReadMessageId: string | null): Promise<void>;
  subscribeReads(
    threadId: string,
    onReads: (reads: Record<string, RealThreadRead>) => void,
    onError?: (err: Error) => void,
  ): () => void;
  listThreadPrefs(): Promise<Record<string, RealThreadPref>>;
  subscribeThreadPrefs(
    onPrefs: (prefs: Record<string, RealThreadPref>) => void,
    onError?: (err: Error) => void,
  ): () => void;
  setThreadPref(
    threadId: string,
    patch: { pinned?: boolean; muted?: boolean },
  ): Promise<RealThreadPref>;
}
