import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Pin,
  PinOff,
  Reply,
  Send,
  ShieldAlert,
  Smile,
  Trash2,
  X,
} from "lucide-react";
import { IconButton } from "@/components/ailem/primitives";
import { ReactionBar } from "@/features/messages/ReactionBar";
import { RealStickerSheet, type StickerKey } from "@/features/messages/RealStickerSheet";
import {
  buildMessagePreview,
  canSoftDeleteMessage,
  computeSeenByMemberIds,
  isValidReactionKey,
  mergeMessagesChronologically,
} from "@/features/messages/messagingLogic";
import {
  MESSAGE_TEXT_MAX_LENGTH,
  RealMessagingError,
  type RealChatMessage,
  type RealMessageReplyTo,
  type RealMessageRepository,
  type RealThreadPref,
  type RealThreadRead,
} from "@/features/messages/types";
import { MemberAvatar } from "@/features/profile/MemberAvatar";
import type { AvatarData, MapColor, RoleType } from "@/features/profile/types";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import type { MemberRow, MessageReactionKey } from "@/integrations/firebase/types";
import { cn } from "@/lib/utils";

export interface ConversationAvatarInfo {
  name: string;
  avatar: AvatarData;
  mapColor: MapColor;
  familyId?: string | undefined;
  memberId?: string | undefined;
}

function AvatarBadge({ info, size }: { info: ConversationAvatarInfo; size: number }) {
  return (
    <MemberAvatar
      name={info.name}
      avatar={info.avatar}
      mapColor={info.mapColor}
      size={size}
      {...(info.familyId ? { familyId: info.familyId } : {})}
      {...(info.memberId ? { memberId: info.memberId } : {})}
    />
  );
}

export interface RealConversationViewProps {
  threadId: string;
  isGroup: boolean;
  title: string;
  subtitle: string;
  avatar: ConversationAvatarInfo;
  groupAvatars?: ConversationAvatarInfo[];
  myMemberId: string;
  myRole: RoleType;
  guardianChildIds: readonly string[];
  membersById: Record<string, MemberRow>;
  avatarByMemberId: Record<string, ConversationAvatarInfo>;
  canSend: boolean;
  pref?: RealThreadPref;
  repository: RealMessageRepository;
  onBack: () => void;
  onClose: () => void;
  onMarkedRead?: (threadId: string, read: RealThreadRead) => void;
}

const HTTP_URL_REGEX = /https?:\/\/[^\s<>"'`]+/gi;
const TRAILING_PUNCT_REGEX = /[.,!?;:)\]]+$/;

/**
 * Renders message text strictly as plain text nodes (never HTML), turning only valid
 * http:// or https:// URLs into safe external links with rel="noopener noreferrer".
 */
function renderPlainTextWithSafeLinks(text: string, isMe: boolean): ReactNode {
  const parts: ReactNode[] = [];
  let lastIndex = 0;
  HTTP_URL_REGEX.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = HTTP_URL_REGEX.exec(text)) !== null) {
    const start = match.index;
    const rawCandidate = match[0];
    if (start > lastIndex) {
      parts.push(text.slice(lastIndex, start));
    }

    const trimmedPunct = rawCandidate.replace(TRAILING_PUNCT_REGEX, "");
    const trailing = rawCandidate.slice(trimmedPunct.length);

    let validHref: string | null = null;
    try {
      const parsed = new URL(trimmedPunct);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        validHref = parsed.href;
      }
    } catch {
      validHref = null;
    }

    if (validHref) {
      parts.push(
        <a
          key={`${start}-${validHref}`}
          href={validHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={(e) => e.stopPropagation()}
          className={cn(
            "break-all underline underline-offset-2",
            isMe ? "text-white/95" : "text-forest",
          )}
        >
          {trimmedPunct}
        </a>,
      );
      if (trailing) parts.push(trailing);
    } else {
      parts.push(rawCandidate);
    }

    lastIndex = start + rawCandidate.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }

  return parts.length > 0 ? parts : text;
}

function formatMessageTime(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(d);
  } catch {
    return "";
  }
}

function dayKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatDayLabel(
  iso: string,
  locale: string,
  todayLabel: string,
  yesterdayLabel: string,
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const targetKey = dayKey(iso);
  const todayKey = dayKey(now.toISOString());
  const yest = new Date(now);
  yest.setDate(yest.getDate() - 1);
  const yestKey = dayKey(yest.toISOString());
  if (targetKey === todayKey) return todayLabel;
  if (targetKey === yestKey) return yesterdayLabel;
  try {
    return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(d);
  } catch {
    return targetKey;
  }
}

function firstName(displayName: string | undefined): string {
  if (!displayName) return "";
  return displayName.trim().split(/\s+/)[0] ?? displayName;
}

export function RealConversationView({
  threadId,
  isGroup,
  title,
  subtitle,
  avatar,
  groupAvatars,
  myMemberId,
  myRole,
  guardianChildIds,
  membersById,
  avatarByMemberId,
  canSend,
  pref,
  repository,
  onBack,
  onClose,
  onMarkedRead,
}: RealConversationViewProps) {
  const { t, lang } = useT();

  const [liveMessages, setLiveMessages] = useState<RealChatMessage[]>([]);
  const [olderMessages, setOlderMessages] = useState<RealChatMessage[]>([]);
  const [oldestCursor, setOldestCursor] = useState<unknown>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [readsByMember, setReadsByMember] = useState<Record<string, RealThreadRead>>({});

  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [replyTarget, setReplyTarget] = useState<RealMessageReplyTo | null>(null);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [selectedMsgId, setSelectedMsgId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [prefBusy, setPrefBusy] = useState(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const prevTailIdRef = useRef<string | null>(null);
  const hasLoadedOlderRef = useRef(false);

  // Reset per-thread state when switching conversations
  useEffect(() => {
    setLiveMessages([]);
    setOlderMessages([]);
    setOldestCursor(null);
    setHasMore(false);
    setLoadingInitial(true);
    setLoadingOlder(false);
    setReadsByMember({});
    setReplyTarget(null);
    setSelectedMsgId(null);
    setConfirmDeleteId(null);
    setErrorText(null);
    prevTailIdRef.current = null;
    hasLoadedOlderRef.current = false;
  }, [threadId]);

  const mapErrorToMessage = useCallback(
    (err: unknown): string => {
      if (err instanceof RealMessagingError) {
        switch (err.code) {
          case "rate_limit_cooldown":
            return t("real.messages.errorCooldown");
          case "rate_limit_daily":
            return t("real.messages.errorDailyLimit");
          case "message_too_long":
            return t("real.messages.errorTooLong");
          case "permission_denied":
          case "direct_message_not_allowed":
          case "delete_not_allowed":
            return t("real.messages.errorPermission");
          default:
            return t("real.messages.errorGeneric");
        }
      }
      return t("real.messages.errorGeneric");
    },
    [t],
  );

  // Live subscription to latest page of messages + read watermarks
  useEffect(() => {
    let alive = true;
    const unsubMsgs = repository.subscribeMessages(
      threadId,
      (page) => {
        if (!alive) return;
        setLiveMessages(page.messages);
        if (!hasLoadedOlderRef.current) {
          setOldestCursor(page.oldestCursor);
          setHasMore(page.hasMore);
        }
        setLoadingInitial(false);
      },
      (err) => {
        if (!alive) return;
        setLoadingInitial(false);
        setErrorText(mapErrorToMessage(err));
      },
    );

    const unsubReads = repository.subscribeReads(threadId, (reads) => {
      if (!alive) return;
      setReadsByMember(reads);
    });

    return () => {
      alive = false;
      unsubMsgs();
      unsubReads();
    };
  }, [repository, threadId, mapErrorToMessage]);

  const messages = useMemo(
    () => mergeMessagesChronologically(olderMessages, liveMessages),
    [olderMessages, liveMessages],
  );

  // Scroll to bottom when new latest message arrives; mark read when viewing messages from others
  const tailMessage = messages.length > 0 ? messages[messages.length - 1]! : null;
  const tailMessageId = tailMessage?.id ?? null;

  useEffect(() => {
    if (!tailMessage) return;
    if (prevTailIdRef.current !== tailMessage.id) {
      prevTailIdRef.current = tailMessage.id;
      bottomRef.current?.scrollIntoView({ behavior: "smooth" });
    }
    if (!tailMessage.pending) {
      void repository
        .markRead(threadId, tailMessage.id)
        .then(() => {
          onMarkedRead?.(threadId, {
            memberId: myMemberId,
            lastReadAt: new Date().toISOString(),
            lastReadMessageId: tailMessage.id,
          });
        })
        .catch(() => {
          // Best-effort read watermark; never disrupt reading
        });
    }
  }, [tailMessage, tailMessageId, repository, threadId, myMemberId, onMarkedRead]);

  const handleLoadOlder = async () => {
    if (!oldestCursor || loadingOlder) return;
    setLoadingOlder(true);
    setErrorText(null);
    try {
      const page = await repository.loadOlderMessages(threadId, oldestCursor);
      hasLoadedOlderRef.current = true;
      setOlderMessages((prev) => mergeMessagesChronologically(page.messages, prev));
      setOldestCursor(page.oldestCursor);
      setHasMore(page.hasMore);
    } catch (err) {
      setErrorText(mapErrorToMessage(err));
    } finally {
      setLoadingOlder(false);
    }
  };

  const handleSendText = async () => {
    if (!canSend || sending) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    setSending(true);
    setErrorText(null);
    try {
      await repository.sendMessage(threadId, {
        kind: "text",
        text: trimmed,
        replyTo: replyTarget,
      });
      setDraft("");
      setReplyTarget(null);
    } catch (err) {
      setErrorText(mapErrorToMessage(err));
    } finally {
      setSending(false);
    }
  };

  const handleSendSticker = async (sticker: StickerKey) => {
    if (!canSend || sending) return;
    setSending(true);
    setErrorText(null);
    try {
      await repository.sendMessage(threadId, {
        kind: "sticker",
        sticker,
        replyTo: replyTarget,
      });
      setReplyTarget(null);
    } catch (err) {
      setErrorText(mapErrorToMessage(err));
    } finally {
      setSending(false);
    }
  };

  const handleToggleReaction = async (msg: RealChatMessage, kind: MessageReactionKey) => {
    setErrorText(null);
    const currentMine = msg.reactionsByMember[myMemberId] ?? null;
    try {
      await repository.toggleReaction(threadId, msg.id, kind, currentMine);
    } catch (err) {
      setErrorText(mapErrorToMessage(err));
    }
  };

  const handleSoftDelete = async (msg: RealChatMessage) => {
    setErrorText(null);
    const senderRole = membersById[msg.senderId]?.role;
    try {
      await repository.softDeleteMessage(threadId, msg.id, {
        senderId: msg.senderId,
        ...(senderRole ? { senderRole } : {}),
      });
      setConfirmDeleteId(null);
      setSelectedMsgId(null);
    } catch (err) {
      setErrorText(mapErrorToMessage(err));
    }
  };

  const handleTogglePin = async () => {
    if (prefBusy) return;
    setPrefBusy(true);
    try {
      await repository.setThreadPref(threadId, { pinned: !(pref?.pinned ?? false) });
    } catch (err) {
      setErrorText(mapErrorToMessage(err));
    } finally {
      setPrefBusy(false);
    }
  };

  const handleToggleMute = async () => {
    if (prefBusy) return;
    setPrefBusy(true);
    try {
      await repository.setThreadPref(threadId, { muted: !(pref?.muted ?? false) });
    } catch (err) {
      setErrorText(mapErrorToMessage(err));
    } finally {
      setPrefBusy(false);
    }
  };

  // Compute honest Seen indicator for my latest non-deleted message
  const lastOwnMessage = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const m = messages[i]!;
      if (m.senderId === myMemberId && !m.deleted) return m;
    }
    return null;
  }, [messages, myMemberId]);

  const seenByNames = useMemo(() => {
    if (!lastOwnMessage) return [];
    const ids = computeSeenByMemberIds(lastOwnMessage.createdAt, myMemberId, readsByMember);
    return ids.map((id) => firstName(membersById[id]?.display_name)).filter((n) => n.length > 0);
  }, [lastOwnMessage, myMemberId, readsByMember, membersById]);

  const isPinned = Boolean(pref?.pinned);
  const isMuted = Boolean(pref?.muted);

  return (
    <div
      data-testid="real-messages-conversation"
      className="flex h-full min-h-0 flex-1 flex-col bg-page-top"
    >
      {/* Conversation header */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline/70 bg-card/95 px-3 py-3 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2.5">
          <IconButton
            icon={ArrowLeft}
            label={t("m2.back")}
            onClick={onBack}
            className="size-10 bg-tint/60 text-ink shadow-none"
          />

          {isGroup && groupAvatars && groupAvatars.length > 1 ? (
            <div className="relative flex size-10 shrink-0 items-center justify-center">
              <div className="absolute left-0 top-0 rounded-full ring-2 ring-card">
                <AvatarBadge info={groupAvatars[0]!} size={26} />
              </div>
              <div className="absolute bottom-0 right-0 rounded-full ring-2 ring-card">
                <AvatarBadge info={groupAvatars[1]!} size={26} />
              </div>
            </div>
          ) : (
            <AvatarBadge info={avatar} size={38} />
          )}

          <div className="min-w-0">
            <h2 className="truncate text-[16px] font-semibold leading-tight text-ink">{title}</h2>
            <p className="truncate text-[11px] text-muted-foreground">{subtitle}</p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            icon={isPinned ? PinOff : Pin}
            label={isPinned ? t("real.messages.unpin") : t("real.messages.pin")}
            data-testid="real-thread-pin-btn"
            aria-pressed={isPinned}
            onClick={() => void handleTogglePin()}
            disabled={prefBusy}
            className={cn(
              "size-9 shadow-none",
              isPinned ? "bg-forest/15 text-forest" : "bg-tint/60 text-muted-foreground",
            )}
          />
          <IconButton
            icon={isMuted ? BellOff : Bell}
            label={isMuted ? t("real.messages.unmute") : t("real.messages.mute")}
            data-testid="real-thread-mute-btn"
            aria-pressed={isMuted}
            onClick={() => void handleToggleMute()}
            disabled={prefBusy}
            className={cn(
              "size-9 shadow-none",
              isMuted ? "bg-amber-100 text-amber-800" : "bg-tint/60 text-muted-foreground",
            )}
          />
          <IconButton
            icon={X}
            label={t("sheet.close")}
            onClick={onClose}
            className="size-9 bg-tint/60 text-muted-foreground shadow-none"
          />
        </div>
      </div>

      {/* Inline error banner */}
      {errorText && (
        <div
          role="alert"
          data-testid="real-messages-error"
          className="mx-3 mt-2 flex items-center justify-between gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-[12px] font-medium text-rose-800"
        >
          <span>{errorText}</span>
          <button
            type="button"
            aria-label={t("sheet.close")}
            onClick={() => setErrorText(null)}
            className="rounded-full p-1 hover:bg-rose-100"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}

      {/* Messages scroll area */}
      <div
        className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-3.5 py-3"
        onClick={() => {
          if (selectedMsgId) {
            setSelectedMsgId(null);
            setConfirmDeleteId(null);
          }
        }}
      >
        {hasMore && (
          <div className="flex justify-center pb-1">
            <button
              type="button"
              data-testid="real-messages-load-older"
              disabled={loadingOlder}
              onClick={() => void handleLoadOlder()}
              className="pressable rounded-full border border-hairline bg-card px-4 py-1.5 text-[12px] font-medium text-forest shadow-sm disabled:opacity-60"
            >
              {loadingOlder ? t("real.messages.loadingOlder") : t("real.messages.loadOlder")}
            </button>
          </div>
        )}

        {loadingInitial && messages.length === 0 ? (
          <div className="flex flex-1 items-center justify-center py-12 text-[13px] text-muted-foreground">
            {t("real.messages.loading")}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-6 py-10 text-center">
            <div className="mb-3 flex size-16 items-center justify-center rounded-full bg-tint">
              <Sticker name="wave" size={38} />
            </div>
            <h3 className="text-[16px] font-semibold text-ink">{t("real.messages.emptyTitle")}</h3>
            <p className="mt-1.5 max-w-[270px] text-[13px] leading-relaxed text-muted-foreground">
              {t("real.messages.emptyBody").replace("{name}", title)}
            </p>
          </div>
        ) : (
          messages.map((msg, idx) => {
            const isMe = msg.senderId === myMemberId;
            const prev = idx > 0 ? messages[idx - 1]! : null;
            const showDayDivider = !prev || dayKey(prev.createdAt) !== dayKey(msg.createdAt);
            const senderRow = membersById[msg.senderId];
            const senderAvatar = avatarByMemberId[msg.senderId];
            const showSenderHeader = isGroup && !isMe && (!prev || prev.senderId !== msg.senderId);
            const isSelected = selectedMsgId === msg.id && !msg.deleted;
            const allowDelete =
              !msg.deleted &&
              canSoftDeleteMessage({
                viewerMemberId: myMemberId,
                viewerRole: myRole,
                guardianChildIds,
                threadId,
                senderId: msg.senderId,
                senderRole: senderRow?.role ?? null,
              });
            const isLastOwn = lastOwnMessage?.id === msg.id;

            return (
              <Fragment key={msg.id}>
                {showDayDivider && (
                  <div className="my-2 flex justify-center">
                    <span className="rounded-full bg-card/85 px-3 py-0.5 text-[11px] font-medium text-muted-foreground shadow-sm">
                      {formatDayLabel(
                        msg.createdAt,
                        lang,
                        t("real.messages.today"),
                        t("real.messages.yesterday"),
                      )}
                    </span>
                  </div>
                )}

                <div
                  data-testid={`real-msg-${msg.id}`}
                  className={cn("flex flex-col", isMe ? "items-end" : "items-start")}
                >
                  {showSenderHeader && (
                    <span className="mb-0.5 ml-10 text-[11px] font-medium text-muted-foreground">
                      {firstName(senderRow?.display_name)}
                    </span>
                  )}

                  <div
                    className={cn("flex max-w-[85%] items-end gap-2", isMe && "flex-row-reverse")}
                  >
                    {isGroup && !isMe && (
                      <div className="w-7 shrink-0">
                        {senderAvatar && showSenderHeader ? (
                          <AvatarBadge info={senderAvatar} size={28} />
                        ) : null}
                      </div>
                    )}

                    <div className="flex min-w-0 flex-col">
                      <div
                        role={msg.deleted ? undefined : "button"}
                        tabIndex={msg.deleted ? undefined : 0}
                        onClick={(e) => {
                          if (msg.deleted) return;
                          e.stopPropagation();
                          setSelectedMsgId((cur) => (cur === msg.id ? null : msg.id));
                          setConfirmDeleteId(null);
                        }}
                        onKeyDown={(e) => {
                          if (msg.deleted) return;
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            e.stopPropagation();
                            setSelectedMsgId((cur) => (cur === msg.id ? null : msg.id));
                            setConfirmDeleteId(null);
                          }
                        }}
                        className={cn(
                          "rounded-[20px] px-3.5 py-2 text-[14px] leading-snug transition-colors",
                          msg.deleted
                            ? "border border-hairline/70 bg-card/60 italic text-muted-foreground"
                            : msg.kind === "sticker"
                              ? "bg-transparent px-1 py-1"
                              : isMe
                                ? "rounded-br-[6px] bg-forest text-white shadow-sm"
                                : "rounded-bl-[6px] border border-hairline/60 bg-card text-ink shadow-sm",
                        )}
                      >
                        {/* Quoted reply snippet */}
                        {!msg.deleted && msg.replyTo && (
                          <div
                            className={cn(
                              "mb-1.5 rounded-xl border-l-2 px-2.5 py-1 text-[11px]",
                              isMe
                                ? "border-white/60 bg-white/15 text-white/90"
                                : "border-forest/60 bg-tint/70 text-muted-foreground",
                            )}
                          >
                            <div className="font-semibold">
                              {firstName(membersById[msg.replyTo.senderId]?.display_name)}
                            </div>
                            <div className="truncate">
                              {msg.replyTo.preview || t("real.messages.stickerLabel")}
                            </div>
                          </div>
                        )}

                        {msg.deleted ? (
                          <span data-testid={`real-msg-deleted-${msg.id}`}>
                            {t("real.messages.deleted")}
                          </span>
                        ) : msg.kind === "sticker" && msg.sticker ? (
                          <div className="flex items-center justify-center p-1">
                            <Sticker name={msg.sticker} size={76} />
                          </div>
                        ) : (
                          <p className="whitespace-pre-wrap break-words">
                            {renderPlainTextWithSafeLinks(msg.text, isMe)}
                          </p>
                        )}
                      </div>

                      {/* Timestamp & delivery/seen row */}
                      <div
                        className={cn(
                          "mt-0.5 flex items-center gap-1 px-1 text-[10px] text-muted-foreground",
                          isMe ? "justify-end" : "justify-start",
                        )}
                      >
                        <span>{formatMessageTime(msg.createdAt, lang)}</span>
                        {isMe && !msg.deleted && (
                          <span className="inline-flex items-center">
                            {isLastOwn && seenByNames.length > 0 ? (
                              <CheckCheck className="size-3 text-forest" aria-hidden />
                            ) : (
                              <Check className="size-3 text-muted-foreground/70" aria-hidden />
                            )}
                          </span>
                        )}
                      </div>

                      {/* Reaction chips */}
                      {!msg.deleted && msg.reactions.length > 0 && (
                        <div
                          className={cn(
                            "mt-1 flex flex-wrap gap-1",
                            isMe ? "justify-end" : "justify-start",
                          )}
                        >
                          {msg.reactions.map((r) => (
                            <button
                              key={r.kind}
                              type="button"
                              data-testid={`real-msg-reaction-${msg.id}-${r.kind}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isValidReactionKey(r.kind)) {
                                  void handleToggleReaction(msg, r.kind);
                                }
                              }}
                              className={cn(
                                "pressable inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium shadow-xs",
                                r.reactedByMe
                                  ? "border-forest/50 bg-mint/70 text-forest"
                                  : "border-hairline bg-card text-ink",
                              )}
                            >
                              <Sticker name={r.kind} size={15} />
                              <span>{r.count}</span>
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Inline action bar (reactions, reply, conditional soft-delete) */}
                      {isSelected && (
                        <div
                          data-testid={`real-msg-actions-${msg.id}`}
                          onClick={(e) => e.stopPropagation()}
                          className={cn(
                            "mt-1.5 flex flex-col gap-1.5",
                            isMe ? "items-end" : "items-start",
                          )}
                        >
                          <ReactionBar
                            onSelect={(kind) => {
                              if (isValidReactionKey(kind)) {
                                void handleToggleReaction(msg, kind);
                              }
                              setSelectedMsgId(null);
                            }}
                          />
                          <div className="flex items-center gap-1.5">
                            {canSend && (
                              <button
                                type="button"
                                data-testid={`real-msg-reply-btn-${msg.id}`}
                                onClick={() => {
                                  setReplyTarget({
                                    id: msg.id,
                                    senderId: msg.senderId,
                                    preview: buildMessagePreview(msg.kind, msg.text),
                                  });
                                  setSelectedMsgId(null);
                                }}
                                className="pressable inline-flex items-center gap-1 rounded-full border border-hairline bg-card px-2.5 py-1 text-[11px] font-medium text-ink shadow-xs"
                              >
                                <Reply className="size-3.5" />
                                <span>{t("real.messages.replyBtn")}</span>
                              </button>
                            )}

                            {allowDelete &&
                              (confirmDeleteId === msg.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    data-testid={`real-msg-delete-confirm-${msg.id}`}
                                    onClick={() => void handleSoftDelete(msg)}
                                    className="pressable rounded-full bg-rose-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs"
                                  >
                                    {t("real.messages.deleteConfirm")}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="pressable rounded-full border border-hairline bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground"
                                  >
                                    {t("real.messages.deleteCancel")}
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  data-testid={`real-msg-delete-btn-${msg.id}`}
                                  onClick={() => setConfirmDeleteId(msg.id)}
                                  className="pressable inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-1 text-[11px] font-medium text-rose-700"
                                >
                                  <Trash2 className="size-3.5" />
                                  <span>{t("real.messages.deleteBtn")}</span>
                                </button>
                              ))}
                          </div>
                        </div>
                      )}

                      {/* Honest Seen caption under my latest message */}
                      {isLastOwn && seenByNames.length > 0 && (
                        <div
                          data-testid="real-messages-seen-indicator"
                          className="mt-0.5 px-1 text-right text-[10px] font-medium text-forest"
                        >
                          {isGroup
                            ? t("real.messages.seenBy").replace("{names}", seenByNames.join(", "))
                            : t("real.messages.seen")}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </Fragment>
            );
          })
        )}

        <div ref={bottomRef} />
      </div>

      {/* Composer or child read-only safety banner */}
      {canSend ? (
        <div className="shrink-0 border-t border-hairline/70 bg-card px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2.5">
          {replyTarget && (
            <div
              data-testid="real-messages-reply-banner"
              className="mb-2 flex items-center justify-between gap-2 rounded-2xl bg-tint/70 px-3 py-1.5 text-[12px]"
            >
              <div className="min-w-0">
                <div className="font-semibold text-forest">
                  {t("real.messages.replyingTo").replace(
                    "{name}",
                    firstName(membersById[replyTarget.senderId]?.display_name),
                  )}
                </div>
                <div className="truncate text-muted-foreground">
                  {replyTarget.preview || t("real.messages.stickerLabel")}
                </div>
              </div>
              <button
                type="button"
                aria-label={t("real.messages.cancelReply")}
                onClick={() => setReplyTarget(null)}
                className="rounded-full p-1 text-muted-foreground hover:bg-card"
              >
                <X className="size-4" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            <button
              type="button"
              data-testid="real-messages-sticker-btn"
              aria-label={t("real.messages.stickerBtnAria")}
              disabled={sending}
              onClick={() => setStickerOpen(true)}
              className="pressable flex size-10 shrink-0 items-center justify-center rounded-full bg-tint/70 text-ink transition-colors hover:bg-tint disabled:opacity-50"
            >
              <Smile className="size-5" strokeWidth={1.75} />
            </button>

            <textarea
              data-testid="real-messages-composer-input"
              rows={1}
              maxLength={MESSAGE_TEXT_MAX_LENGTH}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void handleSendText();
                }
              }}
              placeholder={t("real.messages.composerPlaceholder")}
              aria-label={t("real.messages.composerPlaceholder")}
              className="max-h-28 min-h-[40px] flex-1 resize-none rounded-2xl border border-hairline/80 bg-page-top/70 px-3.5 py-2 text-[14px] text-ink placeholder:text-muted-foreground focus:border-forest/50 focus:outline-none"
            />

            <button
              type="button"
              data-testid="real-messages-send-btn"
              aria-label={t("real.messages.sendAria")}
              disabled={sending || draft.trim().length === 0}
              onClick={() => void handleSendText()}
              className="pressable flex size-10 shrink-0 items-center justify-center rounded-full bg-forest text-white shadow-sm transition-opacity disabled:opacity-40"
            >
              <Send className="size-4" strokeWidth={2} />
            </button>
          </div>
        </div>
      ) : (
        <div
          data-testid="real-messages-readonly-banner"
          className="flex shrink-0 items-center gap-2.5 border-t border-hairline/70 bg-tint/50 px-4 py-3 text-[12px] text-muted-foreground"
        >
          <ShieldAlert className="size-4 shrink-0 text-forest" strokeWidth={1.8} />
          <span>{t("real.messages.childReplyBlocked")}</span>
        </div>
      )}

      <RealStickerSheet
        open={stickerOpen}
        onClose={() => setStickerOpen(false)}
        onSelect={(sticker) => void handleSendSticker(sticker)}
      />
    </div>
  );
}
