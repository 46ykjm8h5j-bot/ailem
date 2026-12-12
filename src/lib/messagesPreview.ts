export type ChatPreviewRole = "adult" | "teen" | "child";
export type ChatDayGroup = "today" | "yesterday" | "earlier";
export type ChatMessageStatus = "sent" | "delivered" | "seen";
export type ChatReactionKind =
  "heart" | "hug" | "thank_you" | "well_done" | "celebrate" | "boo" | "laugh" | "wow" | "thumbs";
export type VoicePlaybackSpeed = 1 | 1.5 | 2;
export type EventRsvpChoice = "yes" | "maybe" | "no";

export type ChatMessageKind =
  | "text"
  | "long_text"
  | "reply"
  | "photo"
  | "voice"
  | "file"
  | "location"
  | "event"
  | "system"
  | "sticker";

export interface ChatReactionCount {
  kind: ChatReactionKind;
  count: number;
  reactedByMe: boolean;
}

export interface ChatMessageItem {
  id: string;
  chatId: string;
  senderId: string;
  kind: ChatMessageKind;
  day: ChatDayGroup;
  time: string;
  text: string;
  mixedLangTranslation?: string;
  replyToId?: string;
  status?: ChatStatusOrEmpty;
  edited?: boolean;
  deleted?: boolean;
  reactions: ChatReactionCount[];
  voiceDurationSec?: number;
  voiceHeights?: number[];
  fileName?: string;
  fileMeta?: string;
  locationTitle?: string;
  locationSub?: string;
  eventTitle?: string;
  eventTime?: string;
  rsvp?: EventRsvpChoice | null;
  seenByNames?: string[];
  photoTitle?: string;
  photoUrl?: string;
  stickerName?: string;
}

type ChatStatusOrEmpty = ChatMessageStatus | undefined;

export interface ChatThreadFlags {
  pinned: boolean;
  muted: boolean;
  archived: boolean;
  unreadCount: number;
}

export type ChatThreadFlagsMap = Record<string, ChatThreadFlags>;

export interface ChatThreadMeta {
  id: string;
  isGroup: boolean;
  elderFriendly?: boolean;
  memberIds: string[];
  initialPinned: boolean;
  initialMuted: boolean;
  initialUnreadCount: number;
  lastPreviewKind: "text" | "voice" | "photo" | "event";
  lastTime: string;
}

export interface GroupedChatRow {
  type: "day" | "message";
  key: string;
  day?: ChatDayGroup;
  message?: ChatMessageItem;
  isFirstInGroup?: boolean;
  isLastInGroup?: boolean;
}

export const CHAT_SWIPE_THRESHOLD = 72;
export const CHAT_REACTION_KINDS: ChatReactionKind[] = ["heart", "laugh", "wow", "thumbs"];

export function createInitialThreadFlags(threads: readonly ChatThreadMeta[]): ChatThreadFlagsMap {
  const map: ChatThreadFlagsMap = {};
  for (const thread of threads) {
    map[thread.id] = {
      pinned: thread.initialPinned,
      muted: thread.initialMuted,
      archived: false,
      unreadCount: thread.initialUnreadCount,
    };
  }
  return map;
}

export function filterAndSortThreads<T extends ChatThreadMeta>(
  threads: readonly T[],
  flagsMap: ChatThreadFlagsMap,
  query: string,
  showArchived: boolean,
  getSearchText: (thread: T) => string,
): T[] {
  const needle = query.trim().toLowerCase();
  const visible = threads.filter((thread) => {
    const flags = flagsMap[thread.id];
    if (!flags) return false;
    if (showArchived ? !flags.archived : flags.archived) return false;
    if (!needle) return true;
    return getSearchText(thread).toLowerCase().includes(needle);
  });

  return [...visible].sort((a, b) => {
    const aPinned = Boolean(flagsMap[a.id]?.pinned);
    const bPinned = Boolean(flagsMap[b.id]?.pinned);
    if (aPinned !== bPinned) return aPinned ? -1 : 1;
    return 0;
  });
}

export function toggleThreadFlag(
  flagsMap: ChatThreadFlagsMap,
  chatId: string,
  field: "pinned" | "muted" | "archived",
): ChatThreadFlagsMap {
  const cur = flagsMap[chatId];
  if (!cur) return flagsMap;
  return {
    ...flagsMap,
    [chatId]: {
      ...cur,
      [field]: !cur[field],
    },
  };
}

export function markThreadRead(flagsMap: ChatThreadFlagsMap, chatId: string): ChatThreadFlagsMap {
  const cur = flagsMap[chatId];
  if (!cur || cur.unreadCount === 0) return flagsMap;
  return {
    ...flagsMap,
    [chatId]: {
      ...cur,
      unreadCount: 0,
    },
  };
}

export function toggleMessageReaction(
  reactions: readonly ChatReactionCount[],
  kind: ChatReactionKind,
): ChatReactionCount[] {
  const existing = reactions.find((r) => r.kind === kind);
  if (!existing) {
    return [...reactions, { kind, count: 1, reactedByMe: true }];
  }
  const nextCount = existing.reactedByMe ? existing.count - 1 : existing.count + 1;
  if (nextCount <= 0) {
    return reactions.filter((r) => r.kind !== kind);
  }
  return reactions.map((r) =>
    r.kind === kind ? { ...r, count: nextCount, reactedByMe: !r.reactedByMe } : r,
  );
}

export function findSearchMatchIds(messages: readonly ChatMessageItem[], query: string): string[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const matches: string[] = [];
  for (const msg of messages) {
    if (msg.deleted) continue;
    const hay = [msg.text, msg.fileName, msg.eventTitle, msg.locationTitle]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (hay.includes(needle)) {
      matches.push(msg.id);
    }
  }
  return matches;
}

export function stepSearchMatchIndex(
  currentIndex: number,
  total: number,
  direction: "next" | "prev",
): number {
  if (total <= 0) return 0;
  if (direction === "next") return (currentIndex + 1) % total;
  return (currentIndex - 1 + total) % total;
}

export function nextVoiceSpeed(current: VoicePlaybackSpeed): VoicePlaybackSpeed {
  if (current === 1) return 1.5;
  if (current === 1.5) return 2;
  return 1;
}

export function formatVoiceDuration(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs < 10 ? "0" : ""}${secs}`;
}

export function groupMessagesWithSeparators(
  messages: readonly ChatMessageItem[],
): GroupedChatRow[] {
  const rows: GroupedChatRow[] = [];
  let lastDay: ChatDayGroup | null = null;

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    if (!msg) continue;
    if (msg.day !== lastDay) {
      rows.push({
        type: "day",
        key: `day-${msg.day}-${i}`,
        day: msg.day,
      });
      lastDay = msg.day;
    }

    if (msg.kind === "system") {
      rows.push({
        type: "message",
        key: msg.id,
        message: msg,
        isFirstInGroup: true,
        isLastInGroup: true,
      });
      continue;
    }

    const prev = i > 0 ? messages[i - 1] : undefined;
    const next = i + 1 < messages.length ? messages[i + 1] : undefined;

    const sameAsPrev =
      Boolean(prev) &&
      prev?.day === msg.day &&
      prev?.kind !== "system" &&
      prev?.senderId === msg.senderId;
    const sameAsNext =
      Boolean(next) &&
      next?.day === msg.day &&
      next?.kind !== "system" &&
      next?.senderId === msg.senderId;

    rows.push({
      type: "message",
      key: msg.id,
      message: msg,
      isFirstInGroup: !sameAsPrev,
      isLastInGroup: !sameAsNext,
    });
  }

  return rows;
}

export function applyMessageEdit(
  messages: readonly ChatMessageItem[],
  messageId: string,
  newText: string,
  currentUserId: string,
): ChatMessageItem[] {
  const trimmed = newText.trim();
  if (!trimmed) return [...messages];
  return messages.map((msg) =>
    msg.id === messageId && msg.senderId === currentUserId && !msg.deleted
      ? { ...msg, text: trimmed, edited: true }
      : msg,
  );
}

export function deleteMessagePreview(
  messages: readonly ChatMessageItem[],
  messageId: string,
  currentUserId: string,
): ChatMessageItem[] {
  return messages.map((msg) =>
    msg.id === messageId && msg.senderId === currentUserId
      ? { ...msg, deleted: true, reactions: [] }
      : msg,
  );
}

export function createPreviewTextMessage(
  chatId: string,
  senderId: string,
  text: string,
  replyToId?: string,
): ChatMessageItem {
  return {
    id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    chatId,
    senderId,
    kind: replyToId ? "reply" : "text",
    day: "today",
    time: "Now",
    text: text.trim(),
    ...(replyToId ? { replyToId } : {}),
    status: "sent",
    reactions: [],
  };
}
