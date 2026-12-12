import { STICKER_REACTIONS } from "@/features/messages/constants";
import { Sticker } from "@/features/stickers/Sticker";
import type { ChatReactionKind } from "@/lib/messagesPreview";

interface ReactionBarProps {
  onSelect: (kind: ChatReactionKind) => void;
  onClose?: () => void;
  className?: string;
}

export function ReactionBar({ onSelect, onClose, className = "" }: ReactionBarProps) {
  return (
    <div
      role="toolbar"
      aria-label="Reaction stickers"
      className={`inline-flex items-center gap-1 rounded-full border border-hairline/60 bg-white/95 px-2 py-1.5 shadow-float backdrop-blur-md animate-in zoom-in-95 duration-150 ${className}`}
    >
      {STICKER_REACTIONS.map(({ kind, label }) => (
        <button
          key={kind}
          type="button"
          aria-label={label}
          onClick={() => {
            onSelect(kind);
            if (onClose) onClose();
          }}
          className="pressable flex size-10 items-center justify-center rounded-full transition-transform hover:scale-120 active:scale-95 focus:outline-none"
        >
          <Sticker name={kind} size={26} />
        </button>
      ))}
    </div>
  );
}
