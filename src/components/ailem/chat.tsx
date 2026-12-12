import type { RefObject } from "react";
import { ArrowUp, Mic } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/utils";

type ComposerProps = {
  placeholder: string;
  micLabel: string;
  sendLabel: string;
  disabled?: boolean;
  actionsDisabled?: boolean;
  value?: string;
  onValueChange?: (v: string) => void;
  onSend?: (v: string) => void;
  onMic?: () => void;
  inputRef?: RefObject<HTMLInputElement | null>;
};

export function Composer({
  placeholder,
  micLabel,
  sendLabel,
  disabled,
  actionsDisabled,
  value,
  onValueChange,
  onSend,
  onMic,
  inputRef,
}: ComposerProps) {
  const [inner, setInner] = useState("");
  const v = value ?? inner;
  const setV = (next: string) => (onValueChange ? onValueChange(next) : setInner(next));
  const hasText = v.trim().length > 0;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (hasText) onSend?.(v);
      }}
      className={cn(
        "flex items-center gap-2 rounded-full bg-white p-1.5 pl-5 shadow-float",
        disabled && "opacity-45",
      )}
    >
      <input
        ref={inputRef}
        value={v}
        onChange={(e) => setV(e.target.value)}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={placeholder}
        className="min-h-11 min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted-foreground"
      />
      <button
        type={hasText ? "submit" : "button"}
        onClick={hasText ? undefined : onMic}
        disabled={disabled || actionsDisabled}
        aria-label={hasText ? sendLabel : micLabel}
        className={cn(
          "pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full",
          hasText ? "bg-forest text-white" : "bg-mint text-forest",
        )}
      >
        {hasText ? (
          <ArrowUp className="size-5" strokeWidth={2} />
        ) : (
          <Mic className="size-5" strokeWidth={1.75} />
        )}
      </button>
    </form>
  );
}

export function MessageBubble({
  role,
  children,
}: {
  role: "user" | "assistant";
  children: string;
}) {
  if (role === "user")
    return (
      <div className="flex justify-end">
        <div className="max-w-[80%] rounded-3xl rounded-br-lg bg-mint px-4 py-3 text-[15px] text-ink">
          {children}
        </div>
      </div>
    );
  return (
    <div className="flex items-start gap-3">
      <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-mint text-xs font-bold text-forest">
        Ai
      </span>
      <p className="pt-1.5 text-[15px] leading-relaxed text-ink">{children}</p>
    </div>
  );
}
