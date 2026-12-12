import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  MoreVertical,
  Search,
  ShieldCheck,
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
} from "@/components/ailem/MessagesSheets";
import { previewRoles } from "@/lib/previewRoles";
import { Composer } from "@/features/messages/Composer";
import { MessageBubble } from "@/features/messages/MessageBubble";
import { PhotoViewer } from "@/features/messages/PhotoViewer";
import { StickerTray } from "@/features/messages/StickerTray";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import {
  applyMessageEdit,
  createPreviewTextMessage,
  deleteMessagePreview,
  findSearchMatchIds,
  groupMessagesWithSeparators,
  stepSearchMatchIndex,
  toggleMessageReaction,
  type ChatDayGroup,
  type ChatMessageItem,
  type ChatPreviewRole,
  type ChatReactionKind,
  type ChatThreadFlags,
  type EventRsvpChoice,
} from "@/lib/messagesPreview";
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

interface ConversationViewProps {
  thread: SampleChatThread;
  flags: ChatThreadFlags;
  role: ChatPreviewRole;
  reducedMotion: boolean;
  onChangeRole: (role: ChatPreviewRole) => void;
  onBack: () => void;
  onToggleMute: () => void;
  onOpenTransparency: () => void;
  onToast: (message: string) => void;
}

export function ConversationView({
  thread,
  flags,
  role,
  reducedMotion,
  onChangeRole,
  onBack,
  onToggleMute,
  onOpenTransparency,
  onToast,
}: ConversationViewProps) {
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

  const allMessages = useMemo(() => {
    return [...baseResolvedMessages, ...appendedMessages];
  }, [baseResolvedMessages, appendedMessages]);

  const groupedRows = useMemo(() => {
    return groupMessagesWithSeparators(allMessages);
  }, [allMessages]);

  // Composer draft & reply state
  const [draftText, setDraftText] = useState("");
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);

  // Sheets state
  const [attachOpen, setAttachOpen] = useState(false);
  const [stickerTrayOpen, setStickerTrayOpen] = useState(false);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [convMoreOpen, setConvMoreOpen] = useState(false);
  const [photoViewer, setPhotoViewer] = useState<{ open: boolean; title?: string; url?: string }>({
    open: false,
  });

  // Action / Edit / Delete / Info sheets
  const [actionMessage, setActionMessage] = useState<ChatMessageItem | null>(null);
  const [editMessage, setEditMessage] = useState<ChatMessageItem | null>(null);
  const [deleteMessage, setDeleteMessage] = useState<ChatMessageItem | null>(null);
  const [infoMessage, setInfoMessage] = useState<ChatMessageItem | null>(null);

  // Voice recording mock state
  const [voiceMockActive, setVoiceMockActive] = useState(false);
  const [voiceSec, setVoiceSec] = useState(0);

  // In-chat search state
  const [searchBarOpen, setSearchBarOpen] = useState(false);
  const [inChatSearchQuery, setInChatSearchQuery] = useState("");
  const [searchMatchIndex, setSearchMatchIndex] = useState(0);

  // Typing indicator demo
  const [isTyping, setIsTyping] = useState(false);

  // Scroll to bottom & New messages pill
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const [showNewPill, setShowNewPill] = useState(false);

  const searchMatches = useMemo(() => {
    return findSearchMatchIds(allMessages, inChatSearchQuery);
  }, [allMessages, inChatSearchQuery]);

  const currentMatchedId = searchMatches[searchMatchIndex];

  useEffect(() => {
    if (currentMatchedId) {
      const el = document.getElementById(`chat-msg-${currentMatchedId}`);
      el?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    }
  }, [currentMatchedId]);

  // Voice mock timer
  useEffect(() => {
    if (!voiceMockActive) return;
    setVoiceSec(0);
    const id = setInterval(() => setVoiceSec((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [voiceMockActive]);

  const scrollToBottom = useCallback((smooth = true) => {
    if (typeof bottomAnchorRef.current?.scrollIntoView === "function") {
      bottomAnchorRef.current.scrollIntoView({ behavior: smooth ? "smooth" : "auto" });
    }
    setShowNewPill(false);
  }, []);

  useEffect(() => {
    scrollToBottom(false);
  }, [thread.id, scrollToBottom]);

  const handleSendText = () => {
    const trimmed = draftText.trim();
    if (!trimmed) return;
    const newMsg = createPreviewTextMessage(
      thread.id,
      currentUserId,
      trimmed,
      replyTargetId ?? undefined,
    );
    setAppendedMessages((prev) => [...prev, newMsg]);
    setDraftText("");
    setReplyTargetId(null);
    onToast(t("chat.toast.preview"));
    setTimeout(() => scrollToBottom(true), 60);

    // Briefly simulate demo typing response in group
    if (thread.isGroup) {
      setTimeout(() => setIsTyping(true), 600);
      setTimeout(() => setIsTyping(false), 2400);
    }
  };

  const handleSendSticker = (stickerName: string) => {
    const now = new Date();
    const timeStr = `${now.getHours().toString().padStart(2, "0")}:${now
      .getMinutes()
      .toString()
      .padStart(2, "0")}`;

    const newMsg: ChatMessageItem = {
      id: `msg-sticker-${Date.now()}`,
      chatId: thread.id,
      senderId: currentUserId,
      kind: "sticker",
      day: "today",
      time: timeStr,
      text: stickerName,
      stickerName,
      status: "sent",
      reactions: [],
    };

    setAppendedMessages((prev) => [...prev, newMsg]);
    onToast(t("chat.toast.preview"));
    setTimeout(() => scrollToBottom(true), 60);
  };

  const handleReact = (messageId: string, kind: ChatReactionKind) => {
    const isAppended = appendedMessages.some((m) => m.id === messageId);
    if (isAppended) {
      setAppendedMessages((prev) =>
        prev.map((m) =>
          m.id === messageId ? { ...m, reactions: toggleMessageReaction(m.reactions, kind) } : m,
        ),
      );
    } else {
      setOverrides((prev) => {
        const cur =
          prev[messageId]?.reactions ??
          allMessages.find((m) => m.id === messageId)?.reactions ??
          [];
        return {
          ...prev,
          [messageId]: {
            ...prev[messageId],
            reactions: toggleMessageReaction(cur, kind),
          },
        };
      });
    }
    onToast(t("chat.toast.preview"));
  };

  const handleSaveEdit = (messageId: string, newText: string) => {
    const isAppended = appendedMessages.some((m) => m.id === messageId);
    if (isAppended) {
      setAppendedMessages((prev) => applyMessageEdit(prev, messageId, newText, currentUserId));
    } else {
      setOverrides((prev) => ({
        ...prev,
        [messageId]: {
          ...prev[messageId],
          text: newText.trim(),
          edited: true,
        },
      }));
    }
    setEditMessage(null);
    onToast(t("chat.toast.preview"));
  };

  const handleDelete = (messageId: string) => {
    const isAppended = appendedMessages.some((m) => m.id === messageId);
    if (isAppended) {
      setAppendedMessages((prev) => deleteMessagePreview(prev, messageId, currentUserId));
    } else {
      setOverrides((prev) => ({
        ...prev,
        [messageId]: {
          ...prev[messageId],
          deleted: true,
          reactions: [],
        },
      }));
    }
    setDeleteMessage(null);
    onToast(t("chat.toast.preview"));
  };

  const handleRsvp = (messageId: string, choice: EventRsvpChoice) => {
    setOverrides((prev) => ({
      ...prev,
      [messageId]: {
        ...prev[messageId],
        rsvp: choice,
      },
    }));
    onToast(t("chat.toast.preview"));
  };

  const handleTranslateMessage = (messageId: string) => {
    setTranslatedIds((prev) => ({ ...prev, [messageId]: !prev[messageId] }));
    setActionMessage(null);
  };

  const replyTargetMsg = allMessages.find((m) => m.id === replyTargetId) ?? null;
  const replyTargetSender = replyTargetMsg ? sample.chatMemberById(replyTargetMsg.senderId) : null;
  const replyTargetSenderName = replyTargetSender
    ? replyTargetSender.nameKey
      ? t(replyTargetSender.nameKey)
      : replyTargetSender.id
    : replyTargetMsg?.senderId === currentUserId
      ? t("chat.you")
      : "";

  const members = thread.memberIds
    .map((id) => sample.chatMemberById(id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  return (
    <div className="mx-auto flex h-full w-full max-w-lg flex-col bg-gradient-to-b from-mint/20 via-surface/40 to-surface/80">
      {/* 2026 Modern Top Bar */}
      <header className="shrink-0 border-b border-hairline/80 bg-white/85 px-3 py-2 pt-[max(0.6rem,env(safe-area-inset-top))] shadow-xs backdrop-blur-md">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-2">
            <IconButton icon={ArrowLeft} label={t("chat.backList")} onClick={onBack} />
            <button
              type="button"
              onClick={() => (thread.isGroup ? setGroupInfoOpen(true) : null)}
              className="pressable flex min-w-0 items-center gap-2.5 text-left focus:outline-none"
            >
              {/* Stacked or single avatar */}
              {thread.isGroup ? (
                <div className="relative flex size-10 shrink-0 items-center justify-center">
                  <span className="absolute left-0 top-0">
                    <Avatar
                      initials={members[0]?.initials ?? "F"}
                      tone={members[0]?.tone ?? "mint"}
                      size={26}
                    />
                  </span>
                  <span className="absolute bottom-0 right-0">
                    <Avatar
                      initials={members[1]?.initials ?? "R"}
                      tone={members[1]?.tone ?? "blue"}
                      size={24}
                    />
                  </span>
                </div>
              ) : (
                <Avatar
                  initials={members[1]?.initials ?? threadTitle.slice(0, 1)}
                  tone={members[1]?.tone ?? "mint"}
                  size={40}
                />
              )}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h2 className="truncate text-[16px] font-extrabold tracking-tight text-ink">
                    {threadTitle}
                  </h2>
                </div>
                {/* Honest status: NO fake online status, NO last seen */}
                <p className="truncate text-[11px] font-medium text-muted-foreground">
                  {thread.isGroup
                    ? `${t("chat.groupCount").replace("{n}", String(members.length))} · ${t("chat.groupNote")}`
                    : t("chat.directNote")}
                </p>
              </div>
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <IconButton
              icon={Search}
              label={t("chat.searchChat")}
              onClick={() => {
                setSearchBarOpen((v) => !v);
                if (searchBarOpen) setInChatSearchQuery("");
              }}
            />
            {thread.isGroup && (
              <IconButton
                icon={Users}
                label={t("chat.members")}
                onClick={() => setGroupInfoOpen(true)}
              />
            )}
            <IconButton
              icon={MoreVertical}
              label={t("chat.more")}
              onClick={() => setConvMoreOpen(true)}
            />
          </div>
        </div>

        {/* Collapsible in-chat search bar */}
        {searchBarOpen && (
          <div
            data-testid="in-chat-search-bar"
            className="mt-2 flex items-center gap-2 rounded-full border border-hairline bg-surface/90 px-3 py-1 text-xs shadow-xs"
          >
            <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            <input
              type="search"
              role="searchbox"
              value={inChatSearchQuery}
              onChange={(e) => {
                setInChatSearchQuery(e.target.value);
                setSearchMatchIndex(0);
              }}
              placeholder={t("chat.searchChatPlaceholder")}
              className="min-h-8 min-w-0 flex-1 bg-transparent text-xs text-ink placeholder:text-muted-foreground focus:outline-none"
            />
            {searchMatches.length > 0 && (
              <span
                data-testid="in-chat-search-count"
                className="shrink-0 text-[11px] font-bold text-forest"
              >
                {searchMatchIndex + 1} / {searchMatches.length}
              </span>
            )}
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                aria-label={t("chat.search.prev" as keyof Dict) || "Previous"}
                onClick={() =>
                  setSearchMatchIndex((i) => stepSearchMatchIndex(i, searchMatches.length, "prev"))
                }
                disabled={searchMatches.length === 0}
                className="pressable inline-flex size-7 items-center justify-center rounded-full text-ink hover:bg-white disabled:opacity-40"
              >
                <ChevronUp className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                aria-label={t("chat.search.next" as keyof Dict) || "Next"}
                onClick={() =>
                  setSearchMatchIndex((i) => stepSearchMatchIndex(i, searchMatches.length, "next"))
                }
                disabled={searchMatches.length === 0}
                className="pressable inline-flex size-7 items-center justify-center rounded-full text-ink hover:bg-white disabled:opacity-40"
              >
                <ChevronDown className="size-4" aria-hidden />
              </button>
              <button
                type="button"
                onClick={() => {
                  setSearchBarOpen(false);
                  setInChatSearchQuery("");
                }}
                className="pressable ml-1 inline-flex size-7 items-center justify-center rounded-full text-muted-foreground hover:bg-white hover:text-ink"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Child safety banner */}
      {role === "child" && (
        <div
          data-testid="child-safety-banner"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-hairline bg-mint/70 px-4 py-2 text-xs font-semibold text-forest"
        >
          <ShieldCheck className="size-4 shrink-0" aria-hidden />
          <span>{t("chat.childBanner")}</span>
        </div>
      )}

      {/* Message Stream */}
      <main
        ref={scrollAreaRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
          setShowNewPill(distFromBottom > 160);
        }}
        className="relative min-h-0 flex-1 overflow-y-auto px-4 py-3 overscroll-contain"
      >
        {groupedRows.map((row) => {
          if (row.type === "day" && row.day) {
            return (
              <div key={row.key} className="my-3 flex justify-center">
                <span className="rounded-full bg-surface/80 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground shadow-xs">
                  {t(DAY_KEYS[row.day])}
                </span>
              </div>
            );
          }

          if (row.type === "message" && row.message) {
            const msg = row.message;
            const isMine = msg.senderId === currentUserId;
            const replyTarget = msg.replyToId
              ? allMessages.find((m) => m.id === msg.replyToId)
              : null;
            const isTranslated = Boolean(translatedIds[msg.id]);

            return (
              <MessageBubble
                key={row.key}
                message={msg}
                isMine={isMine}
                isFirstInGroup={Boolean(row.isFirstInGroup)}
                isLastInGroup={Boolean(row.isLastInGroup)}
                isGroup={thread.isGroup}
                replyTargetMessage={replyTarget}
                onOpenPhoto={(title, url) => setPhotoViewer({ open: true, title, url })}
                onOpenActions={(m) => setActionMessage(m)}
                onReact={(kind) => handleReact(msg.id, kind)}
                onRsvp={(choice) => handleRsvp(msg.id, choice)}
                onOpenMap={() => onToast(t("chat.toast.preview"))}
                translatedText={msg.mixedLangTranslation}
                isTranslatedActive={isTranslated}
                onToggleShowOriginal={() => handleTranslateMessage(msg.id)}
              />
            );
          }

          return null;
        })}

        {/* Demo Typing Indicator */}
        {isTyping && (
          <div className="my-2 flex items-center gap-2 animate-in fade-in duration-200">
            <Avatar initials="R" tone="blue" size={28} />
            <div className="flex items-center gap-1.5 rounded-full border border-hairline/60 bg-white px-3.5 py-2 shadow-soft">
              <span className="size-2 animate-bounce rounded-full bg-forest/60 [animation-delay:-0.3s]" />
              <span className="size-2 animate-bounce rounded-full bg-forest/60 [animation-delay:-0.15s]" />
              <span className="size-2 animate-bounce rounded-full bg-forest/60" />
            </div>
          </div>
        )}

        <div ref={bottomAnchorRef} className="h-2" />
      </main>

      {/* Floating "New messages" jump pill */}
      {showNewPill && (
        <div className="pointer-events-none relative z-10 flex justify-center">
          <button
            type="button"
            data-testid="chat-new-messages-pill"
            onClick={() => scrollToBottom(true)}
            className="pointer-events-auto absolute -top-11 inline-flex items-center gap-1.5 rounded-full bg-forest px-3.5 py-1.5 text-xs font-bold text-white shadow-float transition-transform hover:scale-105 active:scale-95"
          >
            <span>{t("chat.newMessagesPill")}</span>
            <ArrowDown className="size-3.5 stroke-[2.5]" aria-hidden />
          </button>
        </div>
      )}

      {/* Voice recording mock bar */}
      {voiceMockActive && (
        <div
          data-testid="voice-recording-mock"
          className="border-t border-hairline bg-white/95 px-4 py-2.5 shadow-float backdrop-blur-md animate-in slide-in-from-bottom-2 duration-150"
        >
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="size-2.5 animate-pulse rounded-full bg-red-500" />
              <span className="text-xs font-bold text-red-600">
                {t("chat.voice.recording")} {Math.floor(voiceSec / 60)}:
                {(voiceSec % 60).toString().padStart(2, "0")}
              </span>
            </div>
            <p className="text-[11px] font-medium text-muted-foreground">
              {t("chat.voice.previewBanner")}
            </p>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setVoiceMockActive(false)}
                className="pressable rounded-full bg-surface px-3 py-1 text-xs font-semibold text-ink"
              >
                {t("chat.voice.slideCancel")}
              </button>
              <button
                type="button"
                aria-label={t("chat.voice.sendMock")}
                onClick={() => {
                  setVoiceMockActive(false);
                  onToast(t("chat.toast.preview"));
                }}
                className="pressable rounded-full bg-forest px-3.5 py-1 text-xs font-bold text-white shadow-soft"
              >
                {t("chat.voice.sendMock")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Composer Bottom Area */}
      <footer className="shrink-0 border-t border-hairline/60 bg-white/75 px-3 py-1.5 backdrop-blur-md">
        <Composer
          text={draftText}
          onChangeText={setDraftText}
          onSendText={handleSendText}
          onOpenAttach={() => setAttachOpen(true)}
          onOpenStickerTray={() => setStickerTrayOpen(true)}
          onStartVoiceMock={() => setVoiceMockActive(true)}
          replyToMessage={replyTargetMsg}
          onCancelReply={() => setReplyTargetId(null)}
          replySenderName={replyTargetSenderName}
          disabled={voiceMockActive}
        />
      </footer>

      {/* Sheets & Dialogs */}
      <AttachSheet
        open={attachOpen}
        onClose={() => setAttachOpen(false)}
        onSelect={() => {
          setAttachOpen(false);
          onToast(t("chat.toast.preview"));
        }}
      />

      <StickerTray
        open={stickerTrayOpen}
        onClose={() => setStickerTrayOpen(false)}
        onSelectSticker={handleSendSticker}
      />

      <PhotoViewer
        open={photoViewer.open}
        onClose={() => setPhotoViewer({ open: false })}
        title={photoViewer.title}
        photoUrl={photoViewer.url}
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

      <MessageActionSheet
        message={actionMessage}
        isOwn={actionMessage?.senderId === currentUserId}
        isGroup={thread.isGroup}
        role={role}
        onClose={() => setActionMessage(null)}
        onReact={(k) => {
          if (actionMessage) handleReact(actionMessage.id, k);
          setActionMessage(null);
        }}
        onReply={() => {
          if (actionMessage) setReplyTargetId(actionMessage.id);
          setActionMessage(null);
        }}
        onCopy={() => {
          if (actionMessage?.text) navigator.clipboard?.writeText(actionMessage.text);
          setActionMessage(null);
          onToast(t("chat.toast.preview"));
        }}
        onTranslate={() => {
          if (actionMessage) handleTranslateMessage(actionMessage.id);
        }}
        onEdit={() => {
          setEditMessage(actionMessage);
          setActionMessage(null);
        }}
        onDelete={() => {
          setDeleteMessage(actionMessage);
          setActionMessage(null);
        }}
        onInfo={() => {
          setInfoMessage(actionMessage);
          setActionMessage(null);
        }}
        onReport={() => {
          setActionMessage(null);
          onToast(t("chat.toast.reported"));
        }}
      />

      <MessageEditSheet
        message={editMessage}
        onClose={() => setEditMessage(null)}
        onSave={handleSaveEdit}
      />

      <MessageDeleteSheet
        message={deleteMessage}
        onClose={() => setDeleteMessage(null)}
        onConfirm={handleDelete}
      />

      <MessageInfoSheet message={infoMessage} onClose={() => setInfoMessage(null)} />

      {/* Conversation More Sheet */}
      <BottomSheet
        open={convMoreOpen}
        onClose={() => setConvMoreOpen(false)}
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
              onChange={(next) => {
                onChangeRole(next);
                setConvMoreOpen(false);
              }}
              options={previewRoles.map((r) => ({
                value: r,
                label: t(`ob.role.${r}`),
              }))}
            />
          </Surface>

          <div className="space-y-2">
            <Button
              variant="soft"
              onClick={() => {
                setConvMoreOpen(false);
                onToggleMute();
              }}
              className="w-full justify-start"
            >
              {flags.muted ? t("chat.act.unmute") : t("chat.act.mute")}
            </Button>
            <Button
              variant="soft"
              icon={ShieldCheck}
              onClick={() => {
                setConvMoreOpen(false);
                onOpenTransparency();
              }}
              className="w-full justify-start"
            >
              {t("chat.transparency.title")}
            </Button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
