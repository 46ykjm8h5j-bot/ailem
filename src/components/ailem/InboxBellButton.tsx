import { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useT } from "@/i18n";
import { formatBellBadge } from "@/lib/inboxPreview";
import { cn } from "@/lib/utils";

export type InboxBellButtonProps = {
  count: number;
  onClick?: () => void;
  label?: string;
  className?: string;
};

export function InboxBellButton({ count, onClick, label, className }: InboxBellButtonProps) {
  const { t } = useT();
  const badge = formatBellBadge(count);
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const prevCountRef = useRef(safeCount);
  const [ringing, setRinging] = useState(false);

  useEffect(() => {
    const prev = prevCountRef.current;
    prevCountRef.current = safeCount;
    if (safeCount === prev) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    setRinging(true);
    const timer = window.setTimeout(() => setRinging(false), 540);
    return () => window.clearTimeout(timer);
  }, [safeCount]);

  const ariaLabel = label ?? t("inb.bell.aria").replace("{count}", badge ?? "0");

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      data-testid="inbox-bell-button"
      className={cn(
        "pressable relative inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-ink shadow-float",
        className,
      )}
    >
      <span className={cn("inline-flex", ringing && "inbox-bell-ring")}>
        <Bell className="size-5" strokeWidth={1.75} aria-hidden />
      </span>
      {badge !== null && (
        <span
          data-testid="inbox-bell-badge"
          className="absolute -right-0.5 -top-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-forest px-1 text-[10px] font-bold leading-none tabular-nums text-white ring-2 ring-white"
        >
          {badge}
        </span>
      )}
    </button>
  );
}
