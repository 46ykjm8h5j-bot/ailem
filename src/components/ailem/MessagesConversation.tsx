import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BellOff,
  Calendar,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  FileText,
  Lock,
  MapPin,
  Mic,
  MoreHorizontal,
  MoreVertical,
  Pause,
  Play,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unlock,
  Users,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import {
  Avatar,
  Button,
  IconButton,
  SegmentedControl,
  Surface,
} from "@/components/ailem/primitives";
import {
  AttachSheet,
  GroupInfoSheet,
  MessageActionSheet,
  MessageDeleteSheet,
  MessageEditSheet,
  MessageInfoSheet,
  REACTION_META,
} from "@/components/ailem/MessagesSheets";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import {
  applyMessageEdit,
  createPreviewTextMessage,
  deleteMessagePreview,
  findSearchMatchIds,
  formatVoiceDuration,
  groupMessagesWithSeparators,
  nextVoiceSpeed,
  stepSearchMatchIndex,
  toggleMessageReaction,
  type ChatDayGroup,
  type ChatMessageItem,
  type ChatPreviewRole,
  type ChatReactionKind,
  type ChatThreadFlags,
  type EventRsvpChoice,
  type VoicePlaybackSpeed,
} from "@/lib/messagesPreview";
import { previewRoles } from "@/lib/previewRoles";
import * as sample from "@/lib/sampleData";
import type { SampleChatMessage, SampleChatThread } from "@/lib/sampleData";
import { cn } from "@/lib/utils";

const DAY_KEYS: Record<ChatDayGroup, keyof Dict> = {
  today: "chat.day.today",
  yesterday: "chat.day.yesterday",
  earlier: "chat.day.earlier",
};

function resolveSampleMessage(
  raw: SampleChatMessage,
  t: (k: keyof Dict) => string,
  lang: "az" | "en" | "ru" | "tr",
): ChatMessageItem {
  const baseText = raw.rawText ?? (raw.textKey ? t(raw.textKey) : "");
  const translated = raw.translationsByLang?.[lang];
  return {
    id: raw.id,
    chatId: raw.chatId,
    senderId: raw.senderId,
    kind: raw.kind,
    day: raw.day,
    time: raw.time,
    text: baseText,
    ...(translated ? { mixedLangTranslation: translated } : {}),
    ...(raw.replyToId ? { replyToId: raw.replyToId } : {}),
    ...(raw.status ? { status: raw.status } : {}),
    ...(raw.edited ? { edited: raw.edited } : {}),
    ...(raw.deleted ? { deleted: raw.deleted } : {}),
    reactions: raw.reactions,
    ...(raw.voiceDurationSec !== undefined ? { voiceDurationSec: raw.voiceDurationSec } : {}),
    ...(raw.voiceHeights ? { voiceHeights: raw.voiceHeights } : {}),
    ...(raw.fileNameKey ? { fileName: t(raw.fileNameKey) } : {}),
    ...(raw.fileMetaKey ? { fileMeta: t(raw.fileMetaKey) } : {}),
    ...(raw.locationTitleKey ? { locationTitle: t(raw.locationTitleKey) } : {}),
    ...(raw.locationSubKey ? { locationSub: t(raw.locationSubKey) } : {}),
    ...(raw.eventTitleKey ? { eventTitle: t(raw.eventTitleKey) } : {}),
    ...(raw.eventTimeKey ? { eventTime: t(raw.eventTimeKey) } : {}),
    ...(raw.rsvp !== undefined ? { rsvp: raw.rsvp } : {}),
    ...(raw.seenByNames ? { seenByNames: raw.seenByNames } : {}),
    ...(raw.photoTitleKey ? { photoTitle: t(raw.photoTitleKey) } : {}),
  };
}

export function MessagesConversation({
  thread,
  flags,
  role,
  reducedMotion,
  onChangeRole,
  onBack,
  onToggleMute,
  onOpenTransparency,
  onToast,
}: {
  thread: SampleChatThread;
  flags: ChatThreadFlags;
  role: ChatPreviewRole;
  reducedMotion: boolean;
  onChangeRole: (role: ChatPreviewRole) => void;
  onBack: () => void;
  onToggleMute: () => void;
  onOpenTransparency: () => void;
  onToast: (message: string) => void;
}) {
  const { t, lang } = useT();
  const currentUserId = role === "child" ? "ali" : "leyla";
  const threadTitle = thread.titleKey ? t(thread.titleKey) : (thread.fixedTitle ?? "");

  const [overrides, setOverrides] = useState<
    Record<
      string,
      {
        text?: string;
        edited?: boolean;
        deleted?: boolean;
        reactions?: ChatMessageItem["reactions"];
        rsvp?: EventRsvpChoice | null;
      }
    >
  >({});
  const [appendedMessages, setAppendedMessages] = useState<ChatMessageItem[]>([]);
  const [translatedIds, setTranslatedIds] = useState<Record<string, boolean>>({});

  const baseResolvedMessages = useMemo(() => {
    const rawList = sample.chatMessagesByThread[thread.id] ?? [];
    return rawList.map((raw) => {
      const base = resolveSampleMessage(raw, t, lang);
      const ov = overrides[raw.id];
      if (!ov) return base;
      return {
        ...base,
        ...(ov.text !== undefined ? { text: ov.text } : {}),
        ...(ov.edited !== undefined ? { edited: ov.edited } : {}),
        ...(ov.deleted !== undefined ? { deleted: ov.deleted } : {}),
        ...(ov.reactions !== undefined ? { reactions: ov.reactions } : {}),
        ...(ov.rsvp !== undefined ? { rsvp: ov.rsvp } : {}),
      };
    });
  }, [thread.id, t, lang, overrides]);

  const messages = useMemo(
    () => [...baseResolvedMessages, ...appendedMessages],
    [baseResolvedMessages, appendedMessages],
  );

  const groupedRows = useMemo(() => groupMessagesWithSeparators(messages), [messages]);
  const messageMap = useMemo(() => {
    const map = new globalThis.Map<string, ChatMessageItem>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  // Search state
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [matchCursor, setMatchCursor] = useState(0);

  const searchMatchIds = useMemo(
    () => (searchOpen ? findSearchMatchIds(messages, searchQuery) : []),
    [messages, searchOpen, searchQuery],
  );
  const activeMatchId = searchMatchIds[matchCursor] ?? null;

  useEffect(() => {
    setMatchCursor(0);
  }, [searchQuery, searchOpen]);

  useEffect(() => {
    if (!activeMatchId) return;
    const el = document.getElementById(`chat-msg-${activeMatchId}`);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "center" });
    }
  }, [activeMatchId, reducedMotion]);

  // Sheets & Menus
  const [actionMessageId, setActionMessageId] = useState<string | null>(null);
  const [editMessageId, setEditMessageId] = useState<string | null>(null);
  const [deleteMessageId, setDeleteMessageId] = useState<string | null>(null);
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);
  const [attachOpen, setAttachOpen] = useState(false);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  // Composer & Voice Recording Mock
  const [draft, setDraft] = useState("");
  const [replyToId, setReplyToId] = useState<string | null>(null);
  const [recordingMock, setRecordingMock] = useState(false);
  const [recordingLocked, setRecordingLocked] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Voice Playback Preview State
  const [playingVoiceId, setPlayingVoiceId] = useState<string | null>(null);
  const [voiceSpeed, setVoiceSpeed] = useState<VoicePlaybackSpeed>(1);
  const [voiceElapsed, setVoiceElapsed] = useState<Record<string, number>>({});

  // Scroll to latest pill
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const [showLatestPill, setShowLatestPill] = useState(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!recordingMock) {
      setRecordingSec(0);
      setRecordingLocked(false);
      return;
    }
    const timer = window.setInterval(() => {
      setRecordingSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recordingMock]);

  useEffect(() => {
    if (!playingVoiceId) return;
    const msg = messageMap.get(playingVoiceId);
    const total = msg?.voiceDurationSec ?? 15;
    const stepMs = Math.round(1000 / voiceSpeed);
    const timer = window.setInterval(() => {
      setVoiceElapsed((prev) => {
        const cur = prev[playingVoiceId] ?? 0;
        if (cur + 1 >= total) {
          setPlayingVoiceId(null);
          return { ...prev, [playingVoiceId]: 0 };
        }
        return { ...prev, [playingVoiceId]: cur + 1 };
      });
    }, stepMs);
    return () => window.clearInterval(timer);
  }, [playingVoiceId, voiceSpeed, messageMap]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, [draft]);

  const scrollToLatest = () => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: reducedMotion ? "auto" : "smooth",
    });
    setShowLatestPill(false);
  };

  const handleScroll = () => {
    const scroller = scrollContainerRef.current;
    if (!scroller) return;
    const distanceFromBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight;
    setShowLatestPill(distanceFromBottom > 120);
  };

  const updateMessageById = (id: string, updater: (msg: ChatMessageItem) => ChatMessageItem) => {
    const inAppended = appendedMessages.some((m) => m.id === id);
    if (inAppended) {
      setAppendedMessages((prev) => prev.map((m) => (m.id === id ? updater(m) : m)));
      return;
    }
    const current = messageMap.get(id);
    if (!current) return;
    const updated = updater(current);
    setOverrides((prev) => ({
      ...prev,
      [id]: {
        ...prev[id],
        text: updated.text,
        edited: updated.edited,
        deleted: updated.deleted,
        reactions: updated.reactions,
        rsvp: updated.rsvp,
      },
    }));
  };

  const handleToggleReaction = (messageId: string, kind: ChatReactionKind) => {
    updateMessageById(messageId, (msg) => ({
      ...msg,
      reactions: toggleMessageReaction(msg.reactions, kind),
    }));
  };

  const handleSaveEdit = (messageId: string, nextText: string) => {
    const inAppended = appendedMessages.some((m) => m.id === messageId);
    if (inAppended) {
      setAppendedMessages((prev) => applyMessageEdit(prev, messageId, nextText, currentUserId));
    } else {
      const current = messageMap.get(messageId);
      if (current) {
        const res = applyMessageEdit([current], messageId, nextText, currentUserId)[0];
        if (res) {
          setOverrides((prev) => ({
            ...prev,
            [messageId]: { ...prev[messageId], text: res.text, edited: res.edited },
          }));
        }
      }
    }
    setEditMessageId(null);
    onToast(t("chat.toast.preview"));
  };

  const handleDeleteConfirm = (messageId: string) => {
    const inAppended = appendedMessages.some((m) => m.id === messageId);
    if (inAppended) {
      setAppendedMessages((prev) => deleteMessagePreview(prev, messageId, currentUserId));
    } else {
      const current = messageMap.get(messageId);
      if (current) {
        const res = deleteMessagePreview([current], messageId, currentUserId)[0];
        if (res) {
          setOverrides((prev) => ({
            ...prev,
            [messageId]: { ...prev[messageId], deleted: true, reactions: [] },
          }));
        }
      }
    }
    setDeleteMessageId(null);
    onToast(t("chat.toast.preview"));
  };

  const handleSendText = () => {
    const trimmed = draft.trim();
    if (!trimmed) return;
    const created = createPreviewTextMessage(
      thread.id,
      currentUserId,
      trimmed,
      replyToId ?? undefined,
    );
    created.time = "14:30";
    setAppendedMessages((prev) => [...prev, created]);
    setDraft("");
    setReplyToId(null);
    onToast(t("chat.toast.preview"));
    window.setTimeout(scrollToLatest, 40);
  };

  const startLongPress = (id: string) => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      setActionMessageId(id);
    }, 450);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const activeActionMsg = actionMessageId ? (messageMap.get(actionMessageId) ?? null) : null;
  const activeEditMsg = editMessageId ? (messageMap.get(editMessageId) ?? null) : null;
  const activeDeleteMsg = deleteMessageId ? (messageMap.get(deleteMessageId) ?? null) : null;
  const activeInfoMsg = infoMessageId ? (messageMap.get(infoMessageId) ?? null) : null;
  const replyingMsg = replyToId ? (messageMap.get(replyToId) ?? null) : null;

  const senderDisplayName = (senderId: string) => {
    if (senderId === currentUserId) return t("chat.you");
    const m = sample.chatMemberById(senderId);
    if (!m) return senderId;
    return m.fixedName ?? (m.nameKey ? t(m.nameKey) : m.id);
  };

  const membersList = thread.memberIds
    .map((id) => sample.chatMemberById(id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  return (
    <div
      className="mx-auto flex h-full w-full max-w-lg flex-col"
      style={{ paddingBottom: "var(--keyboard-offset, 0px)" }}
    >
      {/* Top Bar — NO online/presence indicators */}
      <header className="flex shrink-0 items-center justify-between gap-1.5 border-b border-hairline bg-white/80 px-2.5 pb-2.5 pt-[max(0.85rem,env(safe-area-inset-top))] backdrop-blur-md">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <IconButton icon={ArrowLeft} label={t("chat.backList")} onClick={onBack} />
          {thread.isGroup ? (
            <div className="relative flex h-10 w-10 shrink-0 items-center">
              {membersList.slice(0, 2).map((m, idx) => (
                <span key={m.id} className={cn("inline-flex", idx === 1 && "-ml-3.5 mt-2")}>
                  <Avatar initials={m.initials} tone={m.tone} size={28} />
                </span>
              ))}
            </div>
          ) : (
            <Avatar
              initials={membersList[1]?.initials ?? threadTitle.slice(0, 1)}
              tone={membersList[1]?.tone ?? "mint"}
              size={40}
            />
          )}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h1 className="truncate text-[16px] font-extrabold text-ink">{threadTitle}</h1>
              {flags.muted && (
                <BellOff
                  className="size-3.5 shrink-0 text-muted-foreground"
                  aria-label={t("chat.muted")}
                />
              )}
            </div>
            <p className="flex items-center gap-1.5 truncate text-xs font-medium text-muted-foreground">
              <span className="truncate">
                {thread.isGroup
                  ? t("chat.groupCount").replaceAll("{n}", String(membersList.length))
                  : t("chat.directNote")}
              </span>
              <span className="shrink-0 rounded-full bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                {t("sample.label")}
              </span>
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {thread.isGroup && (
            <IconButton
              icon={Users}
              label={t("chat.members")}
              onClick={() => setGroupInfoOpen(true)}
            />
          )}
          <IconButton
            icon={Search}
            label={t("chat.searchChat")}
            onClick={() => setSearchOpen((prev) => !prev)}
          />
          <IconButton
            icon={MoreVertical}
            label={t("chat.more")}
            onClick={() => setMoreMenuOpen(true)}
          />
        </div>
      </header>

      {/* Child Safety Banner */}
      {role === "child" && (
        <div
          data-testid="child-safety-banner"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-hairline bg-mint/70 px-4 py-2 text-xs font-semibold text-forest"
        >
          <ShieldCheck className="size-4 shrink-0" strokeWidth={1.9} aria-hidden />
          <span>{t("chat.childBanner")}</span>
        </div>
      )}

      {/* Elder-friendly Banner for Grandma */}
      {thread.elderFriendly && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-hairline bg-pastel-blue/50 px-4 py-2 text-xs font-semibold text-ink">
          <span>{t("chat.elderHint")}</span>
          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-forest">
            {t("chat.elderBadge")}
          </span>
        </div>
      )}

      {/* In-chat Search Bar */}
      {searchOpen && (
        <div
          data-testid="in-chat-search-bar"
          className="flex shrink-0 items-center gap-1.5 border-b border-hairline bg-white/95 px-3 py-2"
        >
          <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t("chat.searchChatPlaceholder")}
            aria-label={t("chat.searchChat")}
            className="min-h-9 min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted-foreground focus:outline-none"
          />
          <span
            data-testid="in-chat-search-count"
            className="shrink-0 rounded-full bg-surface px-2.5 py-1 text-xs font-semibold text-ink"
          >
            {searchMatchIds.length > 0
              ? `${matchCursor + 1} / ${searchMatchIds.length}`
              : t("chat.search.none")}
          </span>
          <button
            type="button"
            aria-label={t("chat.search.prev")}
            disabled={searchMatchIds.length === 0}
            onClick={() =>
              setMatchCursor((c) => stepSearchMatchIndex(c, searchMatchIds.length, "prev"))
            }
            className="pressable inline-flex size-9 items-center justify-center rounded-full bg-surface text-ink disabled:opacity-40"
          >
            <ChevronUp className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label={t("chat.search.next")}
            disabled={searchMatchIds.length === 0}
            onClick={() =>
              setMatchCursor((c) => stepSearchMatchIndex(c, searchMatchIds.length, "next"))
            }
            className="pressable inline-flex size-9 items-center justify-center rounded-full bg-surface text-ink disabled:opacity-40"
          >
            <ChevronDown className="size-4" aria-hidden />
          </button>
          <button
            type="button"
            aria-label={t("chat.search.close")}
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery("");
            }}
            className="pressable inline-flex size-9 items-center justify-center rounded-full bg-surface text-ink"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      )}

      {/* Message Timeline */}
      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          data-testid="chat-timeline"
          className="h-full space-y-1.5 overflow-y-auto px-4 pb-6 pt-3 overscroll-contain"
        >
          {groupedRows.map((row) => {
            if (row.type === "day" && row.day) {
              return (
                <div key={row.key} className="flex justify-center py-2">
                  <span className="rounded-full bg-surface/90 px-3 py-1 text-[11px] font-semibold text-muted-foreground shadow-soft">
                    {t(DAY_KEYS[row.day])}
                  </span>
                </div>
              );
            }

            const msg = row.message;
            if (!msg) return null;

            if (msg.kind === "system") {
              return (
                <div
                  key={msg.id}
                  id={`chat-msg-${msg.id}`}
                  data-message-kind="system"
                  className="flex justify-center py-1.5"
                >
                  <span className="rounded-full bg-white/85 px-3.5 py-1 text-xs font-medium text-muted-foreground shadow-soft">
                    {msg.text}
                  </span>
                </div>
              );
            }

            const isOwn = msg.senderId === currentUserId;
            const sender = sample.chatMemberById(msg.senderId);
            const isMatched = searchMatchIds.includes(msg.id);
            const isActiveMatch = activeMatchId === msg.id;
            const showTranslation = Boolean(translatedIds[msg.id]);
            const quotedMsg = msg.replyToId ? messageMap.get(msg.replyToId) : undefined;
            const translatedText =
              msg.mixedLangTranslation ?? `${t("chat.fallbackTranslatedPrefix")}${msg.text}`;

            const statusLabel =
              msg.status === "seen"
                ? t("chat.status.seen")
                : msg.status === "delivered"
                  ? t("chat.status.delivered")
                  : t("chat.status.sent");

            return (
              <div
                key={msg.id}
                id={`chat-msg-${msg.id}`}
                data-message-kind={msg.kind}
                className={cn(
                  "flex items-end gap-2",
                  isOwn ? "justify-end" : "justify-start",
                  row.isFirstInGroup ? "mt-2" : "mt-0.5",
                )}
              >
                {!isOwn && (
                  <div className="w-8 shrink-0">
                    {row.isLastInGroup && (
                      <Avatar
                        initials={sender?.initials ?? "?"}
                        tone={sender?.tone ?? "blue"}
                        size={32}
                      />
                    )}
                  </div>
                )}

                <div
                  className={cn(
                    "flex min-w-0 flex-col",
                    isOwn ? "max-w-[88%] items-end" : "max-w-[calc(100%-40px)] items-start",
                  )}
                >
                  {!isOwn && row.isFirstInGroup && thread.isGroup && (
                    <span className="mb-1 ml-2 text-[11px] font-bold text-forest">
                      {senderDisplayName(msg.senderId)}
                    </span>
                  )}

                  <div
                    className={cn(
                      "group relative flex max-w-full min-w-0 items-center gap-1.5",
                      isOwn ? "flex-row-reverse" : "flex-row",
                    )}
                  >
                    <div
                      onPointerDown={() => startLongPress(msg.id)}
                      onPointerUp={cancelLongPress}
                      onPointerCancel={cancelLongPress}
                      onPointerLeave={cancelLongPress}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setActionMessageId(msg.id);
                      }}
                      className={cn(
                        "chat-bubble-pop relative min-w-0 rounded-[22px] px-3.5 py-2.5 transition-shadow",
                        msg.deleted ? "max-w-full" : "max-w-[calc(100%-42px)]",
                        isOwn
                          ? "bg-mint text-ink ring-1 ring-forest/15"
                          : "bg-white text-ink shadow-soft",
                        row.isLastInGroup && (isOwn ? "rounded-br-[6px]" : "rounded-bl-[6px]"),
                        isActiveMatch && "ring-2 ring-forest",
                        isMatched && !isActiveMatch && "ring-1 ring-forest/50",
                        thread.elderFriendly && "px-4 py-3 text-[16px]",
                      )}
                    >
                      {msg.deleted ? (
                        <p className="text-sm italic text-muted-foreground">
                          {t("chat.deletedText")}
                        </p>
                      ) : (
                        <>
                          {/* Reply-to quote */}
                          {msg.kind === "reply" && quotedMsg && (
                            <div className="mb-2 rounded-xl border-l-[3px] border-forest bg-surface/85 px-2.5 py-1.5 text-xs">
                              <p className="font-bold text-forest">
                                {senderDisplayName(quotedMsg.senderId)}
                              </p>
                              <p className="line-clamp-2 text-muted-foreground">{quotedMsg.text}</p>
                            </div>
                          )}

                          {/* Photo message (CSS gradients + SVG, zero real photos) */}
                          {msg.kind === "photo" && (
                            <div className="mb-2 overflow-hidden rounded-2xl border border-hairline">
                              <div
                                className="relative flex h-36 w-52 max-w-full flex-col justify-between p-3"
                                style={{
                                  background:
                                    "linear-gradient(135deg, var(--pastel-blue) 0%, var(--mint) 55%, var(--pastel-peach) 100%)",
                                }}
                              >
                                <span className="self-start rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-semibold text-forest">
                                  {t("sample.label")}
                                </span>
                                <svg viewBox="0 0 220 72" className="w-full" aria-hidden>
                                  <path
                                    d="M0 58 Q55 34 115 48 T220 42 L220 72 L0 72 Z"
                                    fill="var(--forest)"
                                    fillOpacity="0.22"
                                  />
                                  <circle
                                    cx="176"
                                    cy="20"
                                    r="12"
                                    fill="var(--white)"
                                    fillOpacity="0.7"
                                  />
                                </svg>
                                <p className="text-xs font-bold text-forest">
                                  {msg.photoTitle ?? t("chat.type.photo")}
                                </p>
                              </div>
                            </div>
                          )}

                          {/* Voice message */}
                          {msg.kind === "voice" && (
                            <VoiceMessageCard
                              playing={playingVoiceId === msg.id}
                              elapsedSec={voiceElapsed[msg.id] ?? 0}
                              totalSec={msg.voiceDurationSec ?? 15}
                              heights={msg.voiceHeights ?? [35, 65, 45, 80, 55, 70, 40, 60]}
                              speed={voiceSpeed}
                              reducedMotion={reducedMotion}
                              onTogglePlay={() =>
                                setPlayingVoiceId((cur) => (cur === msg.id ? null : msg.id))
                              }
                              onToggleSpeed={() => setVoiceSpeed((cur) => nextVoiceSpeed(cur))}
                            />
                          )}

                          {/* File attachment card */}
                          {msg.kind === "file" && (
                            <button
                              type="button"
                              onClick={() => onToast(t("chat.toast.preview"))}
                              className="pressable mb-2 flex w-full items-center gap-3 rounded-2xl bg-surface p-2.5 text-left"
                            >
                              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-forest shadow-soft">
                                <FileText className="size-5" aria-hidden />
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-bold text-ink">
                                  {msg.fileName}
                                </span>
                                <span className="block truncate text-xs text-muted-foreground">
                                  {msg.fileMeta}
                                </span>
                              </span>
                            </button>
                          )}

                          {/* Shared location card (static CSS/SVG preview) */}
                          {msg.kind === "location" && (
                            <div className="mb-2 overflow-hidden rounded-2xl border border-hairline bg-surface">
                              <div
                                className="relative flex h-24 w-full items-center justify-center"
                                style={{
                                  background:
                                    "radial-gradient(circle at 50% 48%, var(--mint) 0%, var(--map-land) 65%, var(--map-water) 100%)",
                                }}
                              >
                                <span
                                  className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 bg-white/80"
                                  aria-hidden
                                />
                                <span
                                  className="absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 bg-white/75"
                                  aria-hidden
                                />
                                <span className="relative inline-flex size-9 items-center justify-center rounded-full bg-forest text-white shadow-soft">
                                  <MapPin className="size-4" aria-hidden />
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 p-2.5">
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-bold text-ink">
                                    {msg.locationTitle}
                                  </p>
                                  <p className="truncate text-[11px] text-muted-foreground">
                                    {msg.locationSub}
                                  </p>
                                </div>
                                <Button
                                  variant="soft"
                                  onClick={() => onToast(t("chat.toast.preview"))}
                                  className="min-h-9 shrink-0 px-3 text-xs"
                                >
                                  {t("chat.openOnMap")}
                                </Button>
                              </div>
                            </div>
                          )}

                          {/* Event card with Yes / Maybe / No */}
                          {msg.kind === "event" && (
                            <div className="mb-2 rounded-2xl border border-hairline bg-white/90 p-3">
                              <div className="flex items-start gap-2.5">
                                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-pastel-blue text-ink">
                                  <Calendar className="size-4" aria-hidden />
                                </span>
                                <div className="min-w-0 flex-1">
                                  <p className="text-sm font-bold text-ink">{msg.eventTitle}</p>
                                  <p className="text-xs text-muted-foreground">{msg.eventTime}</p>
                                </div>
                              </div>
                              <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {(["yes", "maybe", "no"] as const).map((choice) => {
                                  const selected = msg.rsvp === choice;
                                  return (
                                    <button
                                      key={choice}
                                      type="button"
                                      onClick={() => {
                                        updateMessageById(msg.id, (cur) => ({
                                          ...cur,
                                          rsvp: choice,
                                        }));
                                        onToast(t("chat.toast.preview"));
                                      }}
                                      className={cn(
                                        "pressable min-h-9 rounded-full px-3 text-xs font-semibold",
                                        selected ? "bg-forest text-white" : "bg-surface text-ink",
                                      )}
                                    >
                                      {t(`chat.rsvp.${choice}`)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {/* Message body text (hidden for voice-only when equal to label) */}
                          {msg.kind !== "voice" && (
                            <p
                              className={cn(
                                "whitespace-pre-wrap break-words leading-relaxed",
                                thread.elderFriendly ? "text-[16px]" : "text-[14.5px]",
                              )}
                            >
                              {showTranslation ? translatedText : msg.text}
                            </p>
                          )}

                          {/* Inline Translation block */}
                          {showTranslation && (
                            <div className="mt-2 rounded-xl bg-surface/90 px-2.5 py-2 text-xs">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-forest">
                                  {t("chat.translatedBadge")}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTranslatedIds((prev) => ({
                                      ...prev,
                                      [msg.id]: false,
                                    }))
                                  }
                                  className="font-semibold text-forest underline"
                                >
                                  {t("chat.showOriginal")}
                                </button>
                              </div>
                              <p className="mt-1 flex items-center gap-1 text-[11px] text-muted-foreground">
                                <Sparkles className="size-3 shrink-0" aria-hidden />
                                <span>{t("chat.aylaTranslationNote")}</span>
                              </p>
                            </div>
                          )}
                        </>
                      )}

                      {/* Footer metadata row: Edited + Time + Accessible Status */}
                      <div className="mt-1 flex flex-wrap items-center justify-end gap-1.5 text-[11px] text-muted-foreground">
                        {msg.edited && !msg.deleted && (
                          <span className="font-medium">{t("chat.edited")}</span>
                        )}
                        <span>{msg.time}</span>
                        {isOwn && msg.status && (
                          <span
                            className={cn(
                              "inline-flex items-center gap-0.5 font-medium",
                              msg.status === "seen" ? "text-forest" : "text-muted-foreground",
                            )}
                          >
                            {msg.status === "sent" ? (
                              <Check className="size-3.5" aria-hidden />
                            ) : (
                              <CheckCheck className="size-3.5" aria-hidden />
                            )}
                            <span>{statusLabel}</span>
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Accessible discrete action menu trigger */}
                    {!msg.deleted && (
                      <button
                        type="button"
                        aria-label={t("chat.msg.menu")}
                        data-testid={`msg-menu-btn-${msg.id}`}
                        onClick={() => setActionMessageId(msg.id)}
                        className="pressable inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-white/80 text-muted-foreground shadow-soft hover:text-ink"
                      >
                        <MoreHorizontal className="size-4" aria-hidden />
                      </button>
                    )}
                  </div>

                  {/* Reaction chips under bubble */}
                  {msg.reactions.length > 0 && !msg.deleted && (
                    <div className="mt-1 flex flex-wrap gap-1 px-1">
                      {msg.reactions.map((reaction) => {
                        const meta = REACTION_META[reaction.kind];
                        const Icon = meta.icon;
                        return (
                          <button
                            key={reaction.kind}
                            type="button"
                            onClick={() => handleToggleReaction(msg.id, reaction.kind)}
                            aria-label={`${t(meta.labelKey)} (${reaction.count})`}
                            className={cn(
                              "chat-reaction-pop pressable inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold shadow-soft",
                              reaction.reactedByMe
                                ? "bg-mint text-forest ring-1 ring-forest/25"
                                : "bg-white text-ink",
                            )}
                          >
                            <Icon className="size-3.5" strokeWidth={2} aria-hidden />
                            <span>{reaction.count}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Scroll to latest "New messages" pill */}
        {showLatestPill && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <Button
              variant="soft"
              icon={ArrowDown}
              onClick={scrollToLatest}
              className="pointer-events-auto min-h-10 bg-white text-xs text-forest shadow-float ring-1 ring-forest/15"
            >
              {t("chat.newMessagesPill")}
            </Button>
          </div>
        )}
      </div>

      {/* Floating Pill Composer */}
      <footer className="shrink-0 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2">
        {replyingMsg && (
          <div className="mb-2 flex items-center justify-between gap-2 rounded-2xl bg-white px-3.5 py-2 shadow-soft">
            <div className="min-w-0 flex-1 border-l-2 border-forest pl-2.5">
              <p className="text-xs font-bold text-forest">
                {t("chat.replyingTo").replaceAll("{name}", senderDisplayName(replyingMsg.senderId))}
              </p>
              <p className="truncate text-xs text-muted-foreground">{replyingMsg.text}</p>
            </div>
            <button
              type="button"
              aria-label={t("chat.cancelReply")}
              onClick={() => setReplyToId(null)}
              className="pressable inline-flex size-9 items-center justify-center rounded-full bg-surface text-ink"
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        )}

        {recordingMock ? (
          <div
            data-testid="voice-recording-mock"
            className="rounded-[26px] bg-white px-3.5 py-2.5 shadow-float ring-1 ring-forest/15"
          >
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] font-semibold text-forest">
              <span>{t("chat.voice.previewBanner")}</span>
              <span className="rounded-full bg-surface px-2 py-0.5 text-muted-foreground">
                {t("design.preview")}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "size-2.5 rounded-full bg-danger",
                    !reducedMotion && "animate-pulse",
                  )}
                  aria-hidden
                />
                <span className="text-sm font-bold tabular-nums text-ink">
                  {formatVoiceDuration(recordingSec)}
                </span>
                <span className="text-xs text-muted-foreground">{t("chat.voice.recording")}</span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setRecordingMock(false)}
                  className="pressable inline-flex min-h-10 items-center gap-1 rounded-full bg-surface px-3 text-xs font-semibold text-danger"
                >
                  <Trash2 className="size-3.5" aria-hidden />
                  <span>{t("chat.voice.slideCancel")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setRecordingLocked((v) => !v)}
                  aria-label={t("chat.voice.lock")}
                  className={cn(
                    "pressable inline-flex size-10 items-center justify-center rounded-full text-xs font-semibold",
                    recordingLocked ? "bg-mint text-forest" : "bg-surface text-ink",
                  )}
                >
                  {recordingLocked ? (
                    <Lock className="size-4" aria-hidden />
                  ) : (
                    <Unlock className="size-4" aria-hidden />
                  )}
                </button>
                <button
                  type="button"
                  aria-label={t("chat.voice.sendMock")}
                  onClick={() => {
                    setRecordingMock(false);
                    onToast(t("chat.toast.preview"));
                  }}
                  className="pressable inline-flex size-10 items-center justify-center rounded-full bg-forest text-white"
                >
                  <ArrowUp className="size-4" aria-hidden />
                </button>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex items-end gap-2 rounded-[28px] bg-white p-1.5 shadow-float">
            <IconButton
              icon={Plus}
              label={t("chat.composer.attach")}
              onClick={() => setAttachOpen(true)}
              className="bg-surface shadow-none"
            />
            <textarea
              ref={textareaRef}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSendText();
                }
              }}
              placeholder={t("chat.composer.placeholder")}
              aria-label={t("chat.composer.placeholder")}
              className="max-h-[120px] min-h-11 flex-1 resize-none bg-transparent py-2.5 text-[15px] text-ink placeholder:text-muted-foreground focus:outline-none"
            />
            {draft.trim().length > 0 ? (
              <IconButton
                icon={ArrowUp}
                label={t("chat.composer.send")}
                onClick={handleSendText}
                className="bg-forest text-white shadow-none"
              />
            ) : (
              <IconButton
                icon={Mic}
                label={t("chat.composer.mic")}
                onClick={() => setRecordingMock(true)}
                className="bg-mint text-forest shadow-none"
              />
            )}
          </div>
        )}
      </footer>

      {/* Sheets */}
      <MessageActionSheet
        message={activeActionMsg}
        isOwn={activeActionMsg?.senderId === currentUserId}
        isGroup={thread.isGroup}
        role={role}
        onClose={() => setActionMessageId(null)}
        onReact={(kind) => {
          if (activeActionMsg) handleToggleReaction(activeActionMsg.id, kind);
          setActionMessageId(null);
        }}
        onReply={() => {
          if (activeActionMsg) setReplyToId(activeActionMsg.id);
          setActionMessageId(null);
        }}
        onCopy={() => {
          if (
            activeActionMsg &&
            typeof navigator !== "undefined" &&
            navigator.clipboard?.writeText
          ) {
            void navigator.clipboard.writeText(activeActionMsg.text).catch(() => {});
          }
          setActionMessageId(null);
          onToast(t("chat.toast.copied"));
        }}
        onTranslate={() => {
          if (activeActionMsg) {
            setTranslatedIds((prev) => ({ ...prev, [activeActionMsg.id]: true }));
          }
          setActionMessageId(null);
        }}
        onEdit={() => {
          if (activeActionMsg) setEditMessageId(activeActionMsg.id);
          setActionMessageId(null);
        }}
        onDelete={() => {
          if (activeActionMsg) setDeleteMessageId(activeActionMsg.id);
          setActionMessageId(null);
        }}
        onInfo={() => {
          if (activeActionMsg) setInfoMessageId(activeActionMsg.id);
          setActionMessageId(null);
        }}
        onReport={() => {
          setActionMessageId(null);
          onToast(t("chat.toast.reported"));
        }}
      />

      <MessageEditSheet
        message={activeEditMsg}
        onClose={() => setEditMessageId(null)}
        onSave={handleSaveEdit}
      />

      <MessageDeleteSheet
        message={activeDeleteMsg}
        onClose={() => setDeleteMessageId(null)}
        onConfirm={handleDeleteConfirm}
      />

      <MessageInfoSheet message={activeInfoMsg} onClose={() => setInfoMessageId(null)} />

      <AttachSheet
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        onPickPreview={() => {
          setAttachOpen(false);
          onToast(t("chat.toast.preview"));
        }}
      />

      <GroupInfoSheet
        open={groupInfoOpen}
        thread={thread.isGroup ? thread : null}
        flags={flags}
        onClose={() => setGroupInfoOpen(false)}
        onToggleMute={onToggleMute}
        onLeaveConfirmed={() => {
          setGroupInfoOpen(false);
          onToast(t("chat.toast.preview"));
          onBack();
        }}
      />

      {/* Conversation More Menu Sheet */}
      <BottomSheet
        open={moreMenuOpen}
        onClose={() => setMoreMenuOpen(false)}
        label={t("chat.more")}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold text-ink">{t("chat.more")}</h2>
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {t("design.preview")}
            </span>
          </div>

          <Surface className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {t("chat.previewRole")}
            </p>
            <SegmentedControl
              value={role}
              onChange={onChangeRole}
              options={previewRoles.map((r) => ({ value: r, label: t(`ob.role.${r}`) }))}
            />
          </Surface>

          <div className="space-y-2">
            {thread.isGroup && (
              <Button
                variant="soft"
                icon={Users}
                onClick={() => {
                  setMoreMenuOpen(false);
                  setGroupInfoOpen(true);
                }}
                className="w-full justify-start"
              >
                {t("chat.groupInfo.title")}
              </Button>
            )}
            <Button
              variant="soft"
              icon={ShieldCheck}
              onClick={() => {
                setMoreMenuOpen(false);
                onOpenTransparency();
              }}
              className="w-full justify-start"
            >
              {t("chat.transparency.title")}
            </Button>
            <Button
              variant="soft"
              icon={SlidersHorizontal}
              onClick={() => {
                setMoreMenuOpen(false);
                setSearchOpen(true);
              }}
              className="w-full justify-start"
            >
              {t("chat.searchChat")}
            </Button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}

function VoiceMessageCard({
  playing,
  elapsedSec,
  totalSec,
  heights,
  speed,
  reducedMotion,
  onTogglePlay,
  onToggleSpeed,
}: {
  playing: boolean;
  elapsedSec: number;
  totalSec: number;
  heights: number[];
  speed: VoicePlaybackSpeed;
  reducedMotion: boolean;
  onTogglePlay: () => void;
  onToggleSpeed: () => void;
}) {
  const { t } = useT();
  const displaySec = playing && elapsedSec > 0 ? elapsedSec : totalSec;

  return (
    <div className="flex w-56 max-w-full min-w-0 items-center gap-2.5 py-0.5">
      <button
        type="button"
        onClick={onTogglePlay}
        aria-label={playing ? t("chat.voice.pause") : t("chat.voice.play")}
        className="pressable inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-forest text-white"
      >
        {playing ? (
          <Pause className="size-4" aria-hidden />
        ) : (
          <Play className="size-4 translate-x-0.5" aria-hidden />
        )}
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex h-7 items-center gap-[3px]" aria-hidden>
          {heights.map((h, i) => {
            const activeBar =
              playing && totalSec > 0
                ? i / heights.length <= Math.max(0.08, elapsedSec / totalSec)
                : false;
            return (
              <span
                key={i}
                className={cn(
                  "w-[3px] rounded-full transition-colors",
                  activeBar ? "bg-forest" : "bg-forest/35",
                  playing && !reducedMotion && "chat-wave-playing",
                )}
                style={{
                  height: `${Math.max(24, h)}%`,
                  animationDelay: playing && !reducedMotion ? `${(i % 5) * 90}ms` : undefined,
                }}
              />
            );
          })}
        </div>
        <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
          {formatVoiceDuration(displaySec)} · {t("chat.type.voice")}
        </span>
      </div>

      <button
        type="button"
        onClick={onToggleSpeed}
        aria-label={t("chat.voice.speed")}
        className="pressable inline-flex min-h-9 min-w-10 shrink-0 items-center justify-center rounded-full bg-surface px-2 text-xs font-bold text-ink"
      >
        {speed}x
      </button>
    </div>
  );
}
