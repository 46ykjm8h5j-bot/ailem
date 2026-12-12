import { useState } from "react";
import {
  Calendar,
  Check,
  CheckCheck,
  FileText,
  MapPin,
  MoreHorizontal,
  Sparkles,
} from "lucide-react";
import { Avatar } from "@/components/ailem/primitives";
import { ReactionBar } from "@/features/messages/ReactionBar";
import { VoiceNote } from "@/features/messages/VoiceNote";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import type { ChatMessageItem, ChatReactionKind, EventRsvpChoice } from "@/lib/messagesPreview";
import * as sample from "@/lib/sampleData";
import { cn } from "@/lib/utils";

interface MessageBubbleProps {
  message: ChatMessageItem;
  isMine: boolean;
  isFirstInGroup: boolean;
  isLastInGroup: boolean;
  isGroup: boolean;
  replyTargetMessage?: ChatMessageItem | null;
  onOpenPhoto: (photoTitle?: string, photoUrl?: string) => void;
  onOpenActions: (message: ChatMessageItem) => void;
  onReact: (kind: ChatReactionKind) => void;
  onRsvp?: (choice: EventRsvpChoice) => void;
  onOpenMap?: () => void;
  translatedText?: string | null;
  onToggleShowOriginal?: () => void;
  isTranslatedActive?: boolean;
}

// Warm, accessible sender name tone mapping without any purple
const SENDER_TONE_CLASS: Record<string, string> = {
  leyla: "text-forest",
  rashad: "text-sky-700",
  ali: "text-amber-700",
  grandma: "text-emerald-700",
};

export function MessageBubble({
  message,
  isMine,
  isFirstInGroup,
  isLastInGroup,
  isGroup,
  replyTargetMessage,
  onOpenPhoto,
  onOpenActions,
  onReact,
  onRsvp,
  onOpenMap,
  translatedText,
  onToggleShowOriginal,
  isTranslatedActive = false,
}: MessageBubbleProps) {
  const { t } = useT();
  const [showQuickReactions, setShowQuickReactions] = useState(false);

  const sender = sample.chatMemberById(message.senderId);
  const senderName = sender ? t(sender.nameKey) : message.senderId;
  const senderToneClass = SENDER_TONE_CLASS[message.senderId] ?? "text-forest";

  // System message rendered centered as a quiet pill
  if (message.kind === "system") {
    return (
      <div
        data-testid={`chat-msg-${message.id}`}
        data-message-kind="system"
        className="my-3 flex justify-center px-4"
      >
        <span className="rounded-full bg-surface/80 px-3.5 py-1 text-center text-xs font-medium text-muted-foreground shadow-xs">
          {message.text}
        </span>
      </div>
    );
  }

  // Pure sticker message: NO bubble background, 96px sticker
  const isSticker = message.kind === "sticker" || Boolean(message.stickerName);

  return (
    <div
      id={`chat-msg-${message.id}`}
      data-testid={`chat-msg-${message.id}`}
      data-message-kind={message.kind}
      className={cn(
        "group relative flex w-full flex-col",
        isMine ? "items-end" : "items-start",
        isFirstInGroup ? "mt-2.5" : "mt-0.5",
      )}
    >
      {/* Sender name in group conversations */}
      {!isMine && isGroup && isFirstInGroup && (
        <span className={cn("mb-1 ml-11 text-[12px] font-bold tracking-tight", senderToneClass)}>
          {senderName}
        </span>
      )}

      <div
        className={cn(
          "flex max-w-[84%] items-end gap-1.5 sm:max-w-[75%]",
          isMine ? "flex-row-reverse" : "flex-row",
        )}
      >
        {/* Avatar on left for other members */}
        {!isMine && (
          <div className="size-8 shrink-0">
            {isLastInGroup && isGroup ? (
              <Avatar initials={sender?.initials ?? "U"} tone={sender?.tone ?? "mint"} size={32} />
            ) : (
              <div className="size-8" />
            )}
          </div>
        )}

        {/* Bubble or Sticker Card */}
        <div className="relative flex flex-col">
          {isSticker ? (
            /* Sticker without bubble border */
            <div className="flex flex-col items-center p-1">
              <Sticker name={message.stickerName || message.text || "heart"} size={96} />
              <div
                className={cn(
                  "mt-1 flex items-center gap-1 text-[11px] font-medium text-muted-foreground",
                  isMine ? "justify-end" : "justify-start",
                )}
              >
                <span>{message.time}</span>
                {/* Receipts honesty rule: only render if status is explicitly present */}
                {isMine && message.status && <ReceiptStatusIcon status={message.status} />}
              </div>
            </div>
          ) : (
            /* Standard Bubble */
            <div
              className={cn(
                "relative overflow-hidden px-3.5 py-2.5 shadow-soft transition-all",
                isMine
                  ? "bg-gradient-to-br from-[#2e6b3a] to-[#24572f] text-white"
                  : "border border-hairline/60 bg-white text-ink",
                // 20px radius with 6px corner tail on the last bubble in the sender group
                isMine
                  ? isLastInGroup
                    ? "rounded-3xl rounded-br-md"
                    : "rounded-3xl"
                  : isLastInGroup
                    ? "rounded-3xl rounded-bl-md"
                    : "rounded-3xl",
              )}
            >
              {/* Quoted reply snippet */}
              {message.replyToId && (
                <div
                  className={cn(
                    "mb-2 rounded-xl p-2 text-xs",
                    isMine
                      ? "border-l-2 border-white/60 bg-white/15 text-white/90"
                      : "border-l-2 border-forest bg-surface text-ink",
                  )}
                >
                  <span className="font-bold">
                    {replyTargetMessage?.senderId
                      ? sample.chatMemberById(replyTargetMessage.senderId)?.nameKey
                        ? t(sample.chatMemberById(replyTargetMessage.senderId)!.nameKey)
                        : replyTargetMessage.senderId
                      : t("chat.reply")}
                  </span>
                  <p className="line-clamp-2 truncate text-[11px] opacity-80">
                    {replyTargetMessage?.text ||
                      replyTargetMessage?.fileName ||
                      t("chat.sample.reply")}
                  </p>
                </div>
              )}

              {/* Message Content by Kind */}
              {message.deleted ? (
                <p className="italic opacity-70">{t("chat.deletedText")}</p>
              ) : message.kind === "voice" ? (
                <VoiceNote
                  durationSec={message.voiceDurationSec}
                  voiceHeights={message.voiceHeights}
                  isMine={isMine}
                />
              ) : message.kind === "photo" ? (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenPhoto(message.photoTitle, message.photoUrl)}
                    aria-label={message.photoTitle || t("chat.type.photo")}
                    className="pressable block overflow-hidden rounded-2xl bg-black/5"
                  >
                    <div className="flex aspect-4/3 w-64 items-center justify-center bg-gradient-to-br from-mint/50 to-forest/20 text-forest">
                      <span className="p-3 text-center text-xs font-semibold">
                        {message.photoTitle || t("chat.sample.photoTitle")}
                      </span>
                    </div>
                  </button>
                  {message.text && <p className="text-sm leading-relaxed">{message.text}</p>}
                </div>
              ) : message.kind === "location" ? (
                <div className="w-60 space-y-2">
                  <div className="flex aspect-16/9 w-full flex-col items-center justify-center rounded-2xl bg-mint/40 p-3 text-center">
                    <Sticker name="status_place" size={32} />
                    <span className="mt-1 text-xs font-bold text-forest">
                      {message.locationTitle || t("chat.sample.locationTitle")}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {message.locationSub || t("chat.sample.locationSub")}
                    </span>
                  </div>
                  {message.text && <p className="text-xs leading-normal">{message.text}</p>}
                  <button
                    type="button"
                    onClick={onOpenMap}
                    className="pressable flex w-full min-h-9 items-center justify-center gap-1.5 rounded-full bg-forest px-3 text-xs font-semibold text-white shadow-soft"
                  >
                    <MapPin className="size-3.5" aria-hidden />
                    <span>{t("chat.openOnMap")}</span>
                  </button>
                </div>
              ) : message.kind === "event" ? (
                <div className="w-64 space-y-2">
                  <div className="flex items-start gap-2 rounded-2xl bg-surface/80 p-2.5">
                    <Calendar className="size-5 shrink-0 text-forest" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <h4 className="text-xs font-extrabold text-ink">
                        {message.eventTitle || t("chat.sample.eventTitle")}
                      </h4>
                      <p className="text-[11px] text-muted-foreground">
                        {message.eventTime || t("chat.sample.eventTime")}
                      </p>
                    </div>
                  </div>
                  {message.text && <p className="text-xs leading-normal">{message.text}</p>}
                  {/* RSVP buttons */}
                  <div className="flex items-center gap-1 pt-1">
                    {(["yes", "maybe", "no"] as EventRsvpChoice[]).map((c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => onRsvp?.(c)}
                        className={cn(
                          "pressable flex-1 min-h-8 rounded-full text-xs font-semibold transition-all",
                          message.rsvp === c
                            ? "bg-forest text-white"
                            : isMine
                              ? "bg-white/20 text-white hover:bg-white/30"
                              : "bg-surface text-ink hover:bg-mint/40",
                        )}
                      >
                        {t(`chat.rsvp.${c}` as keyof Dict)}
                      </button>
                    ))}
                  </div>
                </div>
              ) : message.kind === "file" ? (
                <div className="flex items-center gap-2.5 rounded-2xl bg-surface/70 p-2.5 text-ink">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-forest text-white">
                    <FileText className="size-5" aria-hidden />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold">
                      {message.fileName || t("chat.sample.fileName")}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {message.fileMeta || t("chat.sample.fileMeta")}
                    </p>
                  </div>
                </div>
              ) : (
                /* Text & long text */
                <div className="space-y-1">
                  <p className="whitespace-pre-wrap text-[15px] leading-relaxed break-words">
                    {isTranslatedActive && translatedText ? translatedText : message.text}
                  </p>
                  {isTranslatedActive && (
                    <div className="flex flex-col gap-1 pt-1 text-[11px] opacity-80">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1 font-medium">
                          <Sparkles className="size-3" aria-hidden />
                          {t("chat.translatedBadge")}
                        </span>
                        <button
                          type="button"
                          onClick={onToggleShowOriginal}
                          className="font-semibold underline hover:opacity-100"
                        >
                          {t("chat.showOriginal")}
                        </button>
                      </div>
                      <p className="flex items-center gap-1 text-[11px]">
                        <Sparkles className="size-3 shrink-0" aria-hidden />
                        <span>{t("chat.aylaTranslationNote")}</span>
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Bottom metadata row: Time, Edited, Receipts */}
              <div
                className={cn(
                  "mt-1 flex items-center justify-end gap-1.5 text-[11px] font-medium leading-none",
                  isMine ? "text-white/75" : "text-muted-foreground",
                )}
              >
                {message.edited && <span>{t("chat.edited")}</span>}
                <span>{message.time}</span>
                {/* Receipts honesty rule: only render if status is explicitly present */}
                {isMine && message.status && <ReceiptStatusIcon status={message.status} />}
              </div>
            </div>
          )}

          {/* Reaction Bar popover */}
          {showQuickReactions && (
            <div className="absolute -top-12 z-20">
              <ReactionBar
                onSelect={(k) => {
                  onReact(k);
                  setShowQuickReactions(false);
                }}
                onClose={() => setShowQuickReactions(false)}
              />
            </div>
          )}

          {/* Reaction pills under bubble */}
          {message.reactions.length > 0 && (
            <div
              className={cn(
                "mt-1 flex flex-wrap items-center gap-1",
                isMine ? "justify-end" : "justify-start",
              )}
            >
              {message.reactions.map((r) => (
                <button
                  key={r.kind}
                  type="button"
                  onClick={() => onReact(r.kind)}
                  aria-label={`${r.count} reactions`}
                  className={cn(
                    "pressable inline-flex h-6 min-w-7 items-center gap-1 rounded-full px-1.5 text-[11px] font-bold shadow-xs transition-all",
                    r.reactedByMe
                      ? "border border-forest/30 bg-mint text-forest"
                      : "border border-hairline/60 bg-white text-ink",
                  )}
                >
                  <Sticker name={r.kind} size={15} />
                  <span>{r.count}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Message action 3-dot trigger button */}
        <button
          type="button"
          data-testid={`msg-menu-btn-${message.id}`}
          onClick={() => onOpenActions(message)}
          aria-label={t("chat.msg.menu")}
          className="pressable inline-flex size-8 shrink-0 items-center justify-center rounded-full text-muted-foreground/60 opacity-0 transition-opacity hover:bg-surface hover:text-ink focus:opacity-100 group-hover:opacity-100"
        >
          <MoreHorizontal className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

function ReceiptStatusIcon({ status }: { status: "sent" | "delivered" | "seen" }) {
  if (status === "seen" || status === "delivered") {
    return <CheckCheck className="size-3.5 stroke-[2.2] text-current" aria-label={status} />;
  }
  return <Check className="size-3.5 stroke-[2.2] text-current" aria-label={status} />;
}
