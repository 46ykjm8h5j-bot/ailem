import { useEffect, useRef } from "react";
import { ArrowUp, Mic, Plus, Smile, X } from "lucide-react";
import { useT } from "@/i18n";
import type { ChatMessageItem } from "@/lib/messagesPreview";
import { cn } from "@/lib/utils";

interface ComposerProps {
  text: string;
  onChangeText: (val: string) => void;
  onSendText: () => void;
  onOpenAttach: () => void;
  onOpenStickerTray: () => void;
  onStartVoiceMock: () => void;
  replyToMessage?: ChatMessageItem | null;
  onCancelReply?: () => void;
  replySenderName?: string;
  disabled?: boolean;
}

export function Composer({
  text,
  onChangeText,
  onSendText,
  onOpenAttach,
  onOpenStickerTray,
  onStartVoiceMock,
  replyToMessage,
  onCancelReply,
  replySenderName,
  disabled = false,
}: ComposerProps) {
  const { t } = useT();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Auto-grow textarea up to 5 lines (~120px)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(el.scrollHeight, 120);
    el.style.height = `${Math.max(38, nextHeight)}px`;
  }, [text]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (text.trim()) {
        onSendText();
      }
    }
  };

  const hasContent = text.trim().length > 0;

  return (
    <div className="w-full space-y-1.5 pb-safe pt-1">
      {/* Reply banner preview */}
      {replyToMessage && (
        <div className="flex items-center justify-between rounded-2xl border border-hairline/80 bg-white/90 px-3.5 py-2 text-xs shadow-soft backdrop-blur-md animate-in slide-in-from-bottom-2 duration-150">
          <div className="min-w-0 flex-1 border-l-2 border-forest pl-2">
            <span className="font-bold text-forest">{replySenderName || t("chat.you")}</span>
            <p className="truncate text-muted-foreground">
              {replyToMessage.text || replyToMessage.fileName || "Media"}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            aria-label={t("chat.cancelReply")}
            className="pressable ml-2 inline-flex size-7 items-center justify-center rounded-full bg-surface text-muted-foreground hover:text-ink"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      )}

      {/* Floating Composer Bar */}
      <div className="flex items-end gap-1.5 rounded-full border border-hairline/70 bg-white px-2 py-1.5 shadow-float">
        {/* Attachment button (+) */}
        <button
          type="button"
          onClick={onOpenAttach}
          disabled={disabled}
          aria-label={t("chat.composer.attach")}
          className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-ink transition-transform hover:bg-mint/40 active:scale-95 focus:outline-none disabled:opacity-50"
        >
          <Plus className="size-5" aria-hidden />
        </button>

        {/* Text input area */}
        <div className="flex min-h-11 min-w-0 flex-1 items-center px-1">
          <textarea
            ref={textareaRef}
            rows={1}
            value={text}
            onChange={(e) => onChangeText(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={disabled}
            placeholder={t("chat.composer.placeholder")}
            aria-label={t("chat.composer.placeholder")}
            className="w-full resize-none bg-transparent py-2 text-[15px] leading-snug text-ink placeholder:text-muted-foreground focus:outline-none"
          />
        </div>

        {/* Sticker Tray button */}
        <button
          type="button"
          onClick={onOpenStickerTray}
          disabled={disabled}
          aria-label={t("chat.stickers")}
          className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface/60 text-muted-foreground transition-transform hover:bg-mint/40 hover:text-forest active:scale-95 focus:outline-none disabled:opacity-50"
        >
          <Smile className="size-5" aria-hidden />
        </button>

        {/* Send / Mic button */}
        {hasContent ? (
          <button
            type="button"
            onClick={onSendText}
            disabled={disabled}
            aria-label={t("chat.composer.send")}
            className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-forest text-white shadow-soft transition-transform hover:bg-[#24572f] active:scale-95 focus:outline-none disabled:opacity-50"
          >
            <ArrowUp className="size-5 stroke-[2.5]" aria-hidden />
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartVoiceMock}
            disabled={disabled}
            aria-label={t("chat.composer.mic")}
            className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-forest transition-transform hover:bg-mint/40 active:scale-95 focus:outline-none disabled:opacity-50"
          >
            <Mic className="size-5" aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}
