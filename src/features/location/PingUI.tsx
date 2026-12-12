import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  BellOff,
  Check,
  CheckCheck,
  CheckCircle2,
  Gauge,
  Heart,
  HelpCircle,
  MoreHorizontal,
  Phone,
  Snowflake,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, Toggle } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { PingRow, PingSettingsRow, PingType } from "@/integrations/firebase/types";
import { cn } from "@/lib/utils";
import { MemberAvatarBadge } from "./MapSheetContent";
import type { MapMemberView } from "./mapHelpers";
import { Sticker } from "@/features/stickers/Sticker";
import {
  getPingPreset,
  groupPingPresets,
  PING_COOLDOWN_MS,
  type PingIntensity,
  type PingPreset,
  type PingPresetTone,
} from "./pings";

function reducedMotionActive(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
  );
}

export function PingPresetIcon({
  type,
  className = "size-5",
}: {
  type: PingType | string;
  className?: string;
}) {
  switch (type) {
    case "thinking_of_you":
      return <Heart className={className} strokeWidth={2} aria-hidden />;
    case "call_me":
      return <Phone className={className} strokeWidth={2} aria-hidden />;
    case "are_you_ok":
      return <HelpCircle className={className} strokeWidth={2} aria-hidden />;
    case "arrived_safely":
      return <CheckCircle2 className={className} strokeWidth={2} aria-hidden />;
    case "slow_down":
      return <Gauge className={className} strokeWidth={2} aria-hidden />;
    case "snowball":
      return <Snowflake className={className} strokeWidth={2} aria-hidden />;
    default:
      return (
        <span
          className={cn("inline-flex items-center justify-center leading-none", className)}
          aria-hidden
        >
          {getPingPreset(type).emoji}
        </span>
      );
  }
}

function toneSurfaceClass(tone: PingPresetTone): string {
  switch (tone) {
    case "rose":
      return "bg-pastel-rose text-rose-ink border-rose-ink/20";
    case "mint":
      return "bg-mint text-forest border-forest/20";
    case "blue":
      return "bg-pastel-blue text-ink border-hairline";
    case "peach":
      return "bg-pastel-peach text-ink border-hairline";
  }
}

function presetBadgeClass(type: PingType | string): string {
  return toneSurfaceClass(getPingPreset(type).tone);
}

export function PingCooldownRing({
  remainingMs,
  totalMs = PING_COOLDOWN_MS,
}: {
  remainingMs: number;
  totalMs?: number;
}) {
  const secs = Math.max(1, Math.ceil(remainingMs / 1000));
  const pct = Math.max(0, Math.min(1, remainingMs / totalMs));
  const radius = 6.5;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - pct);
  return (
    <span
      data-testid="ping-cooldown-indicator"
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[10px] font-bold tabular-nums text-muted-foreground"
    >
      <svg width="14" height="14" viewBox="0 0 18 18" className="-rotate-90" aria-hidden>
        <circle
          cx="9"
          cy="9"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.2"
          strokeWidth="2.2"
        />
        <circle
          cx="9"
          cy="9"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span>{secs}s</span>
    </span>
  );
}

/** Floating pastel Quick Ping pills rendered cleanly above BottomSheet for a pingable target. */
export function QuickPingRow({
  recipient,
  presets,
  sending,
  cooldownRemainingMs,
  errorMessage,
  onSelectPreset,
  onOpenMore,
}: {
  recipient: MapMemberView;
  presets: PingPreset[];
  sending: boolean;
  cooldownRemainingMs: number;
  errorMessage?: string | null;
  onSelectPreset: (type: PingType) => void;
  onOpenMore: () => void;
}) {
  const { t } = useT();
  if (presets.length === 0) return null;

  return (
    <div
      data-testid="quick-ping-row"
      aria-label={`${t("ping.title")}: ${recipient.name}`}
      className="pointer-events-auto w-full"
    >
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
        {cooldownRemainingMs > 0 && <PingCooldownRing remainingMs={cooldownRemainingMs} />}
        {presets.map((preset) => (
          <button
            key={preset.type}
            type="button"
            disabled={sending}
            data-testid={`quick-ping-${preset.type}`}
            onClick={() => onSelectPreset(preset.type)}
            className={cn(
              "quick-ping-pill pressable inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold shadow-soft backdrop-blur-md",
              toneSurfaceClass(preset.tone),
            )}
          >
            <Sticker name={preset.type} size={28} className="ailem-sticker shrink-0" />
            <span className="whitespace-nowrap">{t(preset.shortLabelKey)}</span>
          </button>
        ))}
        <button
          type="button"
          data-testid="quick-ping-more-btn"
          onClick={onOpenMore}
          className="map-float-pill pressable inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-bold text-ink"
        >
          <MoreHorizontal className="size-3.5 shrink-0" aria-hidden />
          <span className="whitespace-nowrap">{t("ping.more")}</span>
        </button>
      </div>
      {errorMessage && (
        <p
          role="alert"
          data-testid="quick-ping-error"
          className="mt-1 inline-flex rounded-full bg-pastel-peach px-3 py-1 text-[11px] font-semibold text-destructive shadow-soft"
        >
          {errorMessage}
        </p>
      )}
    </div>
  );
}

const PING_SHEET_SNAPS = { peek: 0.46, half: 0.78, full: 0.92 } as const;

export function PingPresetSheet({
  open,
  onClose,
  recipient,
  presets,
  sending,
  errorMessage,
  cooldownRemainingMs = 0,
  onSelectPreset,
}: {
  open: boolean;
  onClose: () => void;
  recipient: MapMemberView | null;
  presets: PingPreset[];
  sending: boolean;
  errorMessage: string | null;
  cooldownRemainingMs?: number;
  onSelectPreset: (type: PingType) => void;
}) {
  const { t } = useT();
  const errorRef = useRef<HTMLParagraphElement>(null);
  const grouped = useMemo(() => groupPingPresets(presets), [presets]);

  useEffect(() => {
    if (errorMessage) {
      errorRef.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [errorMessage]);

  return (
    <BottomSheet
      open={open && recipient !== null}
      onClose={onClose}
      label={t("ping.title")}
      snapPoints={PING_SHEET_SNAPS}
      initial="half"
    >
      {recipient && (
        <div className="space-y-3 pb-4" data-testid="ping-preset-sheet">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold text-ink">{t("ping.title")}</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {t("ping.sheetSubtitle").replace("{name}", recipient.name)}
              </p>
            </div>
            {cooldownRemainingMs > 0 && <PingCooldownRing remainingMs={cooldownRemainingMs} />}
          </div>

          {errorMessage && (
            <p
              ref={errorRef}
              role="alert"
              data-testid="ping-error-message"
              className="rounded-2xl bg-pastel-peach px-3.5 py-2.5 text-xs font-semibold text-destructive"
            >
              {errorMessage}
            </p>
          )}

          {presets.length === 0 ? (
            <p className="rounded-2xl bg-surface p-4 text-sm text-muted-foreground">
              {t("ping.notAllowed")}
            </p>
          ) : (
            <div className="space-y-3" role="list" aria-label={t("ping.title")}>
              {grouped.map((section) => (
                <div key={section.group} className="space-y-1.5">
                  <p className="px-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    {t(section.labelKey)}
                  </p>
                  <div className="space-y-2">
                    {section.items.map((preset) => (
                      <button
                        key={preset.type}
                        type="button"
                        role="listitem"
                        disabled={sending}
                        data-testid={`ping-preset-${preset.type}`}
                        onClick={() => onSelectPreset(preset.type)}
                        className="pressable flex min-h-[56px] w-full items-center gap-3 rounded-2xl border border-hairline bg-surface px-3.5 py-2.5 text-left hover:bg-surface-strong/80"
                      >
                        <span
                          className={cn(
                            "flex size-10 shrink-0 items-center justify-center rounded-2xl border text-lg",
                            toneSurfaceClass(preset.tone),
                          )}
                          aria-hidden="true"
                        >
                          <Sticker name={preset.type} size={28} className="ailem-sticker" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold text-ink">
                            {t(preset.labelKey)}
                          </span>
                          <span className="mt-0.5 block text-xs leading-snug text-muted-foreground">
                            {t(preset.sentenceKey)}
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          <p className="pt-1 text-center text-[11px] text-muted-foreground">
            {t("ping.whileOpen")}
          </p>
        </div>
      )}
    </BottomSheet>
  );
}

export function IncomingPingBanner({
  ping,
  sender,
  canReplyHeart,
  replyBusy,
  onDismiss,
  onReplyHeart,
}: {
  ping: PingRow;
  sender: MapMemberView | null;
  canReplyHeart: boolean;
  replyBusy?: boolean | undefined;
  onDismiss: () => void;
  onReplyHeart: () => void;
}) {
  const { t } = useT();
  const preset = getPingPreset(ping.type);
  const displaySender: MapMemberView = sender ?? {
    id: ping.fromMemberId,
    name: t("map.family"),
    role: "adult",
    status: "sharing",
    lat: null,
    lng: null,
    accuracy: null,
    updatedAt: null,
  };

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="incoming-ping-banner"
      data-ping-type={ping.type}
      className="map-float-card toast-in pointer-events-auto w-full rounded-3xl p-3.5 text-ink"
    >
      <div className="flex items-start gap-3">
        <button
          type="button"
          onClick={onDismiss}
          aria-label={`${displaySender.name}: ${t(preset.labelKey)}. ${t("ping.dismiss")}`}
          className="flex min-h-11 min-w-0 flex-1 items-start gap-3 text-left"
        >
          <MemberAvatarBadge member={displaySender} state="live" isMe={false} size={42} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-sm font-extrabold text-ink">{displaySender.name}</span>
              <span
                className={cn(
                  "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold",
                  presetBadgeClass(ping.type),
                )}
              >
                <Sticker name={ping.type} size={20} className="ailem-sticker" />
                <span>{t(preset.labelKey)}</span>
              </span>
            </div>
            <p className="mt-1 text-xs leading-snug text-muted-foreground">
              {t(preset.sentenceKey)}
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("ping.dismiss")}
          data-testid="dismiss-ping-banner"
          className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground hover:text-ink"
        >
          <X className="size-4" strokeWidth={2} aria-hidden />
        </button>
      </div>

      {canReplyHeart && (
        <div className="mt-2.5 flex justify-end">
          <Button
            variant="soft"
            icon={Heart}
            disabled={Boolean(replyBusy)}
            data-testid="ping-reply-heart"
            onClick={onReplyHeart}
            className="min-h-11 border border-rose-ink/20 bg-pastel-rose px-3.5 text-xs font-bold text-rose-ink"
          >
            {t("ping.sendHeartBack")}
          </Button>
        </div>
      )}
    </div>
  );
}

export function PingSentToast({ visible }: { visible: boolean }) {
  const { t } = useT();
  if (!visible) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="ping-sent-toast"
      className="toast-in pointer-events-none fixed left-1/2 top-[calc(max(0.75rem,env(safe-area-inset-top))+4rem)] z-[65] -translate-x-1/2"
    >
      <div className="inline-flex items-center gap-1.5 rounded-full bg-forest px-4 py-2 text-xs font-bold text-white shadow-float">
        <Check className="size-3.5" strokeWidth={2.5} aria-hidden />
        <span>{t("ping.sent")}</span>
      </div>
    </div>
  );
}

export function PingSeenBadge() {
  const { t } = useT();
  return (
    <span
      data-testid="ping-seen-label"
      className="inline-flex items-center gap-1 text-[11px] font-semibold text-forest"
    >
      <CheckCheck className="size-3.5 shrink-0" strokeWidth={2.2} aria-hidden />
      <span>{t("ping.seen")}</span>
    </span>
  );
}

type BurstMotionKind =
  | "rise"
  | "walk"
  | "arc"
  | "pulse"
  | "pop"
  | "rain"
  | "wave"
  | "burst"
  | "drive"
  | "float"
  | "spin"
  | "swing";

function burstMotionForType(type: string): {
  kind: BurstMotionKind;
  heroKey: string;
  particles: readonly string[];
} {
  switch (type) {
    case "hearts":
    case "thinking_of_you":
    case "miss_you":
    case "hug":
    case "thank_you":
      return {
        kind: "rise",
        heroKey:
          type === "hug"
            ? "hug"
            : type === "thank_you"
              ? "thank_you"
              : type === "miss_you"
                ? "miss_you"
                : "thinking_of_you",
        particles: ["thinking_of_you", "miss_you", "hug"],
      };
    case "slow_down":
      return {
        kind: "walk",
        heroKey: "slow_down",
        particles: ["slow_down"],
      };
    case "snowball":
      return {
        kind: "arc",
        heroKey: "snowball",
        particles: ["snowball"],
      };
    case "call_me":
      return {
        kind: "pulse",
        heroKey: "call_me",
        particles: ["call_me", "thinking_of_you"],
      };
    case "arrived_safely":
    case "well_done":
      return {
        kind: "pop",
        heroKey: type === "well_done" ? "well_done" : "arrived_safely",
        particles: ["arrived_safely", "well_done"],
      };
    case "get_me_food":
    case "dinner_ready":
      return {
        kind: "rain",
        heroKey: type === "dinner_ready" ? "dinner_ready" : "get_me_food",
        particles: ["get_me_food", "dinner_ready"],
      };
    case "whats_up":
      return {
        kind: "wave",
        heroKey: "whats_up",
        particles: ["whats_up"],
      };
    case "celebrate":
    case "novruz":
      return {
        kind: "burst",
        heroKey: type === "novruz" ? "novruz" : "celebrate",
        particles: type === "novruz" ? ["novruz", "celebrate"] : ["celebrate", "good_luck"],
      };
    case "pick_me_up":
      return {
        kind: "drive",
        heroKey: "pick_me_up",
        particles: ["pick_me_up"],
      };
    case "on_my_way":
      return {
        kind: "walk",
        heroKey: "on_my_way",
        particles: ["on_my_way"],
      };
    case "boo":
      return {
        kind: "float",
        heroKey: "boo",
        particles: ["boo"],
      };
    case "good_luck":
      return {
        kind: "spin",
        heroKey: "good_luck",
        particles: ["good_luck", "celebrate"],
      };
    case "eta":
      return {
        kind: "swing",
        heroKey: "eta",
        particles: ["eta"],
      };
    default:
      return {
        kind: "rise",
        heroKey: type,
        particles: [type],
      };
  }
}

type ParticleSpec = {
  id: string;
  stickerKey: string;
  left: string;
  top: string;
  sizePx: number;
  delayMs: number;
  durMs: number;
  driftPx: number;
  yOffsetPx: number;
  rotDeg: number;
};

function buildBurstParticles(
  type: string,
  intensity: PingIntensity,
  nonce: number,
): ParticleSpec[] {
  const { kind, particles } = burstMotionForType(type);
  // Cap elements <= 18:
  // If pulse: 2 rings + 1 hero + 14 particles = 17 total elements.
  // Other kinds: 1 hero + 15 particles = 16 total elements.
  const count = kind === "pulse" ? 14 : intensity === "big" ? 15 : intensity === "medium" ? 14 : 13;
  const list: ParticleSpec[] = [];
  for (let i = 0; i < count; i++) {
    const seed = (nonce * 37 + i * 53) % 997;
    const fracA = ((seed * 17) % 100) / 100;
    const fracB = ((seed * 31) % 100) / 100;
    const stickerKey = particles[i % particles.length] ?? type;
    const sizePx = 28 + Math.round(fracA * 32); // 28..60px (within 24..64px)
    const delayMs = Math.round((i / count) * 400);
    const durMs = 1500 + Math.round(fracB * 450);

    let left = `${8 + Math.round(fracA * 84)}%`;
    let top = `${25 + Math.round(fracB * 55)}%`;
    let driftPx = Math.round((fracA - 0.5) * 90);
    let yOffsetPx = Math.round((fracB - 0.5) * 140);

    if (kind === "rise") {
      top = `${52 + Math.round(fracB * 30)}%`;
      driftPx = Math.round((fracB - 0.5) * 64);
    } else if (kind === "walk" || kind === "drive") {
      left = `${-6 - (i % 4) * 6}%`;
      top = `${28 + Math.round((i / count) * 44)}%`;
    } else if (kind === "arc") {
      left = `${-4 + Math.round((i % 3) * 6)}%`;
      top = `${36 + Math.round(fracB * 34)}%`;
    } else if (kind === "rain") {
      top = `${4 + Math.round(fracB * 18)}%`;
      driftPx = Math.round((fracA - 0.5) * 48);
    } else if (kind === "pop" || kind === "pulse") {
      left = "50%";
      top = "44%";
      const angle = (i / count) * Math.PI * 2;
      const dist = 64 + Math.round(fracB * 92);
      driftPx = Math.round(Math.cos(angle) * dist);
      yOffsetPx = Math.round(Math.sin(angle) * dist);
    } else if (kind === "burst") {
      top = "78%";
      left = `${22 + Math.round(fracA * 56)}%`;
      driftPx = Math.round((fracA - 0.5) * 140);
    } else if (kind === "float") {
      top = `${54 + Math.round(fracB * 24)}%`;
      driftPx = Math.round((fracA - 0.5) * 60);
    } else if (kind === "spin") {
      top = `${60 + Math.round(fracB * 26)}%`;
      driftPx = Math.round((fracA - 0.5) * 80);
    } else if (kind === "swing" || kind === "wave") {
      left = `${20 + Math.round(fracA * 60)}%`;
      top = `${32 + Math.round(fracB * 36)}%`;
    }

    list.push({
      id: `${nonce}-${i}`,
      stickerKey,
      left,
      top,
      sizePx,
      delayMs,
      durMs,
      driftPx,
      yOffsetPx,
      rotDeg: Math.round((fracB - 0.5) * 80),
    });
  }
  return list;
}

const MOTION_CLASS: Record<BurstMotionKind, string> = {
  rise: "ping-anim-rise",
  walk: "ping-anim-walk",
  arc: "ping-anim-arc",
  pulse: "ping-anim-pop",
  pop: "ping-anim-pop",
  rain: "ping-anim-rain",
  wave: "ping-anim-wave",
  burst: "ping-anim-burst",
  drive: "ping-anim-drive",
  float: "ping-anim-float",
  spin: "ping-anim-spin",
  swing: "ping-anim-swing",
};

/**
 * Reusable full-map PingBurst overlay used on send (Stage 1) and receipt (Stage 2).
 * Uses decorative AILEM stickers with ~2s CSS transform animations and auto-cleans.
 * Under `prefers-reduced-motion`, shows a single static large sticker for 1.2s.
 */
export function PingBurst({
  type,
  intensity = "big",
  triggerNonce,
}: {
  type: PingType | string | null;
  intensity?: PingIntensity;
  triggerNonce: number;
}) {
  const [active, setActive] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    if (triggerNonce <= 0 || !type) {
      setActive(false);
      return;
    }
    const isReduced = reducedMotionActive();
    setReduced(isReduced);
    setActive(true);

    if (!isReduced && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
      try {
        navigator.vibrate(20);
      } catch {
        // Ignore vibration denials
      }
    }

    const durationMs = isReduced ? 1200 : 1980;
    const timer = setTimeout(() => setActive(false), durationMs);
    return () => clearTimeout(timer);
  }, [triggerNonce, type]);

  if (!active || !type) return null;

  const { kind, heroKey } = burstMotionForType(type);
  const particles = reduced ? [] : buildBurstParticles(type, intensity, triggerNonce);

  return (
    <div
      aria-hidden="true"
      data-testid={type === "snowball" ? "snowball-animation" : "ping-burst-overlay"}
      data-ping-burst-type={type}
      data-reduced-motion={String(reduced)}
      className="pointer-events-none fixed inset-0 z-[70] overflow-hidden select-none"
    >
      {reduced ? (
        <span data-testid="ping-burst-hero" className="ping-burst-hero-reduced">
          <Sticker name={heroKey} size={112} className="ailem-sticker" />
        </span>
      ) : (
        <>
          {kind === "pulse" && (
            <>
              <span className="ping-burst-ring" />
              <span className="ping-burst-ring" style={{ animationDelay: "360ms" }} />
            </>
          )}
          <span data-testid="ping-burst-hero" className="ping-burst-hero">
            <Sticker name={heroKey} size={112} className="ailem-sticker" />
          </span>
          {particles.map((p) => (
            <span
              key={p.id}
              data-testid="ping-burst-particle"
              className={cn("ping-burst-particle", MOTION_CLASS[kind])}
              style={
                {
                  left: p.left,
                  top: p.top,
                  "--bdelay": `${p.delayMs}ms`,
                  "--bdur": `${p.durMs}ms`,
                  "--bdrift": `${p.driftPx}px`,
                  "--by-offset": `${p.yOffsetPx}px`,
                  "--brot": `${p.rotDeg}deg`,
                } as CSSProperties
              }
            >
              <Sticker name={p.stickerKey} size={p.sizePx} className="ailem-sticker" />
            </span>
          ))}
        </>
      )}
    </div>
  );
}

/** Backwards-compatible wrapper used by AccountApp non-map tabs during Stage 1. */
export function SnowballBurstOverlay({ triggerNonce }: { triggerNonce: number }) {
  return (
    <PingBurst
      type={triggerNonce > 0 ? "snowball" : null}
      intensity="big"
      triggerNonce={triggerNonce}
    />
  );
}

export function PingMuteSection({
  members,
  meId,
  settings,
  busy,
  onToggleMuteAll,
  onToggleMuteMember,
}: {
  members: MapMemberView[];
  meId: string;
  settings: Pick<PingSettingsRow, "muteAll" | "mutedMemberIds">;
  busy?: boolean | undefined;
  onToggleMuteAll: (muteAll: boolean) => void;
  onToggleMuteMember: (memberId: string, muted: boolean) => void;
}) {
  const { t } = useT();
  const others = members.filter((m) => m.id !== meId);

  return (
    <section
      className="space-y-3 border-t border-hairline pt-4"
      data-testid="ping-mute-section"
      aria-label={t("ping.mute.title")}
    >
      <div className="flex items-center gap-2">
        <BellOff className="size-4 shrink-0 text-forest" aria-hidden />
        <h3 className="text-sm font-extrabold text-ink">{t("ping.mute.title")}</h3>
      </div>

      <div className="flex min-h-[56px] items-center justify-between gap-3 rounded-2xl bg-surface px-3.5 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-ink">{t("ping.mute.all")}</p>
          <p className="text-xs text-muted-foreground">{t("ping.mute.allHelp")}</p>
        </div>
        <Toggle
          checked={settings.muteAll}
          onChange={(checked) => {
            if (!busy) onToggleMuteAll(checked);
          }}
          label={t("ping.mute.all")}
        />
      </div>

      {!settings.muteAll && others.length > 0 && (
        <div className="space-y-1.5">
          <p className="px-1 text-xs font-semibold text-muted-foreground">
            {t("ping.mute.byPerson")}
          </p>
          <ul className="space-y-1.5">
            {others.map((member) => {
              const muted = settings.mutedMemberIds.includes(member.id);
              return (
                <li
                  key={member.id}
                  className="flex min-h-[52px] items-center justify-between gap-3 rounded-2xl bg-surface px-3.5 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-ink">{member.name}</p>
                    <p className="text-[11px] text-muted-foreground">
                      {muted ? t("ping.mute.muted") : t("ping.mute.allowed")}
                    </p>
                  </div>
                  <Toggle
                    checked={muted}
                    onChange={(nextMuted) => {
                      if (!busy) onToggleMuteMember(member.id, nextMuted);
                    }}
                    label={`${t("ping.mute.byPerson")}: ${member.name}`}
                  />
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <p className="text-xs text-muted-foreground">{t("ping.whileOpen")}</p>
    </section>
  );
}
