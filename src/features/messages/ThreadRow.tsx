import { useRef, useState } from "react";
import {
  Archive,
  BellOff,
  Calendar,
  Image as ImageIcon,
  Mic,
  MoreHorizontal,
  Pin,
} from "lucide-react";
import { Avatar } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import { CHAT_SWIPE_THRESHOLD } from "@/lib/messagesPreview";
import * as sample from "@/lib/sampleData";
import type { SampleChatThread } from "@/lib/sampleData";
import { cn } from "@/lib/utils";

interface ThreadRowProps {
  thread: SampleChatThread;
  flags: {
    pinned: boolean;
    muted: boolean;
    archived: boolean;
    unreadCount: number;
  };
  onOpen: () => void;
  onPin: () => void;
  onMute: () => void;
  onArchive: () => void;
  onOpenActions: () => void;
}

export function ThreadRow({
  thread,
  flags,
  onOpen,
  onPin,
  onMute,
  onArchive,
  onOpenActions,
}: ThreadRowProps) {
  const { t } = useT();
  const title = thread.titleKey ? t(thread.titleKey) : (thread.fixedTitle ?? "");
  const previewText = thread.lastPreviewKey ? t(thread.lastPreviewKey) : "";
  const members = thread.memberIds
    .map((id) => sample.chatMemberById(id))
    .filter((m): m is NonNullable<typeof m> => Boolean(m));

  const [dragX, setDragX] = useState(0);
  const swipeRevealed = dragX <= -CHAT_SWIPE_THRESHOLD;
  const startXRef = useRef<number | null>(null);
  const movedRef = useRef(false);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  return (
    <div
      data-testid={`chat-row-${thread.id}`}
      className="relative overflow-hidden rounded-3xl bg-white shadow-soft transition-all hover:shadow-md"
    >
      {/* Revealed quick action strip on swipe */}
      {swipeRevealed && (
        <div className="flex items-center justify-end gap-1.5 border-b border-hairline bg-surface px-3 py-2">
          <button
            type="button"
            onClick={() => {
              setDragX(0);
              onPin();
            }}
            className="pressable inline-flex min-h-9 items-center gap-1 rounded-full bg-white px-3 text-xs font-semibold text-ink shadow-soft"
          >
            <Pin className="size-3.5" aria-hidden />
            <span>{flags.pinned ? t("chat.act.unpin") : t("chat.act.pin")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setDragX(0);
              onMute();
            }}
            className="pressable inline-flex min-h-9 items-center gap-1 rounded-full bg-white px-3 text-xs font-semibold text-ink shadow-soft"
          >
            <BellOff className="size-3.5" aria-hidden />
            <span>{flags.muted ? t("chat.act.unmute") : t("chat.act.mute")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setDragX(0);
              onArchive();
            }}
            className="pressable inline-flex min-h-9 items-center gap-1 rounded-full bg-pastel-peach px-3 text-xs font-semibold text-ink shadow-soft"
          >
            <Archive className="size-3.5" aria-hidden />
            <span>{flags.archived ? t("chat.act.unarchive") : t("chat.act.archive")}</span>
          </button>
        </div>
      )}

      <div
        onPointerDown={(e) => {
          startXRef.current = e.clientX;
          movedRef.current = false;
          clearTimer();
          longPressTimerRef.current = setTimeout(() => {
            movedRef.current = true;
            onOpenActions();
          }, 480);
        }}
        onPointerMove={(e) => {
          if (startXRef.current === null) return;
          const dx = e.clientX - startXRef.current;
          if (Math.abs(dx) > 8) {
            clearTimer();
            movedRef.current = true;
          }
          if (dx < 0) {
            setDragX(Math.max(-120, dx));
          } else if (dx > 16 && dragX < 0) {
            setDragX(0);
          }
        }}
        onPointerUp={() => {
          clearTimer();
          if (dragX < -CHAT_SWIPE_THRESHOLD) {
            setDragX(-CHAT_SWIPE_THRESHOLD);
          } else {
            setDragX(0);
          }
          startXRef.current = null;
        }}
        onPointerCancel={() => {
          clearTimer();
          startXRef.current = null;
          setDragX(0);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onOpenActions();
        }}
        className="flex min-h-[78px] items-center gap-2 px-3.5 py-3"
      >
        <button
          type="button"
          data-testid={`chat-open-${thread.id}`}
          onClick={() => {
            if (movedRef.current) {
              movedRef.current = false;
              return;
            }
            onOpen();
          }}
          className="pressable flex min-w-0 flex-1 items-center gap-3.5 text-left"
        >
          {/* Avatar (52px with gradient ring; stacked for group chats) */}
          {thread.isGroup ? (
            <div className="relative flex size-[52px] shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-mint to-forest/20 p-[2px]">
              <span className="absolute left-1 top-1">
                <Avatar
                  initials={members[0]?.initials ?? "F"}
                  tone={members[0]?.tone ?? "mint"}
                  size={32}
                />
              </span>
              <span className="absolute bottom-1 right-1">
                <Avatar
                  initials={members[1]?.initials ?? "R"}
                  tone={members[1]?.tone ?? "blue"}
                  size={28}
                />
              </span>
            </div>
          ) : (
            <div className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-mint via-forest/15 to-[#5bbe7a]/30 p-[2px]">
              <Avatar
                initials={members[1]?.initials ?? title.slice(0, 1)}
                tone={members[1]?.tone ?? "mint"}
                size={48}
              />
            </div>
          )}

          {/* Middle content */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={cn(
                    "truncate font-bold tracking-tight text-ink",
                    thread.elderFriendly ? "text-[17px]" : "text-[15.5px]",
                  )}
                >
                  {title}
                </span>
                {flags.pinned && (
                  <Pin className="size-3.5 shrink-0 text-forest" aria-label={t("chat.pinned")} />
                )}
                {flags.muted && (
                  <BellOff
                    className="size-3.5 shrink-0 text-muted-foreground"
                    aria-label={t("chat.muted")}
                  />
                )}
              </div>
              <span className="shrink-0 text-xs font-medium text-muted-foreground">
                {thread.lastTimeKey ? t(thread.lastTimeKey) : thread.lastTime}
              </span>
            </div>

            <div className="mt-0.5 flex items-center justify-between gap-2">
              <p
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-1.5 truncate text-muted-foreground",
                  thread.elderFriendly ? "text-[14.5px] font-medium text-ink/80" : "text-sm",
                )}
              >
                {thread.lastPreviewKind === "voice" && (
                  <Mic className="size-3.5 shrink-0 text-forest" aria-hidden />
                )}
                {thread.lastPreviewKind === "photo" && (
                  <ImageIcon className="size-3.5 shrink-0 text-forest" aria-hidden />
                )}
                {thread.lastPreviewKind === "event" && (
                  <Calendar className="size-3.5 shrink-0 text-forest" aria-hidden />
                )}
                <span className="truncate">{previewText}</span>
              </p>

              {flags.unreadCount > 0 && (
                <span
                  aria-label={`${flags.unreadCount} ${t("chat.unreadLabel")}`}
                  className="inline-flex min-w-6 shrink-0 items-center justify-center rounded-full bg-forest px-2 py-0.5 text-xs font-bold text-white shadow-soft"
                >
                  {flags.unreadCount}
                </span>
              )}
            </div>

            {thread.elderFriendly && (
              <p className="mt-1 text-xs font-semibold text-forest">{t("chat.elderHint")}</p>
            )}
          </div>
        </button>

        {/* Discrete accessible menu button for Pin / Mute / Archive */}
        <button
          type="button"
          aria-label={`${title} — ${t("chat.act.actions")}`}
          onClick={onOpenActions}
          className="pressable inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground hover:text-ink focus:outline-none"
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}
