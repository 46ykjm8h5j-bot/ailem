import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

type ForcedState = { forceState?: "pressed" | "focus" };
const forced = (s?: ForcedState["forceState"]) =>
  s === "pressed" ? "is-pressed" : s === "focus" ? "is-focus" : "";

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> &
  ForcedState & { variant?: "primary" | "soft"; icon?: LucideIcon };
export function Button({
  variant = "primary",
  icon: Icon,
  forceState,
  className,
  children,
  ...p
}: BtnProps) {
  return (
    <button
      type="button"
      {...p}
      className={cn(
        "pressable inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-semibold",
        variant === "primary" ? "bg-forest text-white shadow-soft" : "bg-mint text-forest",
        forced(forceState),
        className,
      )}
    >
      {Icon && <Icon className="size-[18px]" strokeWidth={1.75} />}
      {children}
    </button>
  );
}

type IconBtnProps = ButtonHTMLAttributes<HTMLButtonElement> &
  ForcedState & { icon: LucideIcon; label: string };
export function IconButton({ icon: Icon, label, forceState, className, ...p }: IconBtnProps) {
  return (
    <button
      type="button"
      {...p}
      aria-label={label}
      className={cn(
        "pressable inline-flex size-11 items-center justify-center rounded-full bg-white text-ink shadow-float",
        forced(forceState),
        className,
      )}
    >
      <Icon className="size-5" strokeWidth={1.75} />
    </button>
  );
}

type ChipProps = ButtonHTMLAttributes<HTMLButtonElement> & ForcedState & { icon: LucideIcon };
export function Chip({ icon: Icon, forceState, className, children, ...p }: ChipProps) {
  return (
    <button
      type="button"
      {...p}
      className={cn(
        "pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-surface px-4 text-sm font-medium text-ink",
        forced(forceState),
        className,
      )}
    >
      <Icon className="size-4 text-muted-foreground" strokeWidth={1.75} />
      {children}
    </button>
  );
}

export function Surface({ className, ...p }: HTMLAttributes<HTMLDivElement>) {
  return <div {...p} className={cn("rounded-3xl bg-surface p-4", className)} />;
}

export function Avatar({
  initials,
  size = 56,
  badge,
  tone = "mint",
}: {
  initials: string;
  size?: number;
  badge?: ReactNode;
  tone?: "mint" | "blue" | "peach" | "lavender";
}) {
  const bg = {
    mint: "bg-mint",
    blue: "bg-pastel-blue",
    peach: "bg-pastel-peach",
    lavender: "bg-pastel-lavender",
  }[tone];
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      <span
        className={cn(
          "inline-flex size-full items-center justify-center rounded-full font-bold text-forest ring-[3px] ring-white shadow-soft",
          bg,
        )}
        style={{ fontSize: size * 0.34 }}
      >
        {initials}
      </span>
      {badge && (
        <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-full bg-white px-1.5 py-0.5 text-[10px] font-semibold text-ink shadow-soft">
          {badge}
        </span>
      )}
    </span>
  );
}

export function AvatarPin({
  initials,
  tone,
}: {
  initials: string;
  tone?: "mint" | "blue" | "peach" | "lavender";
}) {
  return (
    <span className="relative inline-flex flex-col items-center drop-shadow-[0_8px_12px_color-mix(in_oklab,var(--forest)_25%,transparent)]">
      <span className="rounded-full bg-white p-1">
        <Avatar initials={initials} size={52} {...(tone ? { tone } : {})} />
      </span>
      <span className="-mt-2 size-4 rotate-45 rounded-br-[4px] bg-white" />
    </span>
  );
}

export function ListRow({
  avatar,
  name,
  status,
  trailing,
}: {
  avatar: ReactNode;
  name: string;
  status: string;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex min-h-[76px] items-center gap-4 border-b border-hairline py-3 last:border-0">
      {avatar}
      <div className="min-w-0 flex-1">
        <div className="truncate text-[17px] font-bold text-ink">{name}</div>
        <div className="truncate text-sm text-muted-foreground">{status}</div>
      </div>
      {trailing}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cn(
        "pressable relative inline-flex h-8 w-[52px] shrink-0 items-center rounded-full p-1",
        checked ? "bg-forest" : "bg-surface-strong",
      )}
    >
      <span
        className="size-6 rounded-full bg-white shadow-soft"
        style={{
          transform: `translateX(${checked ? 20 : 0}px)`,
          transition: "transform var(--dur-regular) var(--ease-spring)",
        }}
      />
    </button>
  );
}

export function Checkbox({
  checked,
  onChange,
  disabled,
  label,
  drawStrike,
}: {
  checked: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  label: string;
  drawStrike?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className="pressable inline-flex min-h-11 items-center gap-3 rounded-full pr-2 text-[15px] text-ink"
    >
      <span
        className={cn(
          "inline-flex size-6 items-center justify-center rounded-lg border-[1.5px]",
          checked ? "border-forest bg-forest" : "border-muted-foreground/40 bg-white",
        )}
        style={{
          transition: "background-color var(--dur-micro) ease, border-color var(--dur-micro) ease",
        }}
      >
        <Check
          className="size-4 text-white"
          strokeWidth={2.5}
          style={{
            transform: checked ? "scale(1)" : "scale(0.4)",
            opacity: checked ? 1 : 0,
            transition:
              "transform var(--dur-regular) var(--ease-spring), opacity var(--dur-micro) ease",
          }}
        />
      </span>
      {drawStrike ? (
        <span
          className="strike text-left"
          data-done={checked}
          style={{
            color: checked ? "var(--muted)" : undefined,
            transition: "color var(--dur-regular) ease",
          }}
        >
          {label}
        </span>
      ) : (
        <span className={cn("text-left", checked && "text-muted-foreground line-through")}>
          {label}
        </span>
      )}
    </button>
  );
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  disabled,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange?: (v: T) => void;
  disabled?: boolean;
}) {
  const idx = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  return (
    <div
      role="tablist"
      className={cn("relative grid rounded-full bg-surface-strong p-1", disabled && "opacity-45")}
      style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}
    >
      <span
        className="absolute inset-y-1 left-1 rounded-full bg-white shadow-soft"
        style={{
          width: `calc((100% - 8px) / ${options.length})`,
          transform: `translateX(${idx * 100}%)`,
          transition: "transform var(--dur-regular) var(--ease-spring)",
        }}
      />
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          role="tab"
          aria-selected={o.value === value}
          disabled={disabled}
          onClick={() => onChange?.(o.value)}
          className={cn(
            "pressable relative z-10 min-h-10 rounded-full px-4 text-sm font-semibold",
            o.value === value ? "text-forest" : "text-muted-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton rounded-xl", className)} />;
}
