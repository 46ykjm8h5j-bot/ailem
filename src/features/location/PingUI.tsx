import { useEffect, useRef, useState } from "react";
import {
  BellOff,
  Check,
  CheckCheck,
  CheckCircle2,
  Gauge,
  Heart,
  HelpCircle,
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
import { getPingPreset, type PingPreset } from "./pings";

export function PingPresetIcon({
  type,
  className = "size-5",
}: {
  type: PingType;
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
  }
}

function presetBadgeClass(type: PingType): string {
  switch (type) {
    case "thinking_of_you":
      return "bg-pastel-peach text-ink";
    case "call_me":
      return "bg-mint text-forest";
    case "are_you_ok":
      return "bg-pastel-blue text-ink";
    case "arrived_safely":
      return "bg-mint text-forest";
    case "slow_down":
      return "bg-pastel-peach text-ink";
    case "snowball":
      return "bg-pastel-blue text-forest";
  }
}

const PING_SHEET_SNAPS = { peek: 0.46, half: 0.78, full: 0.92 } as const;

export function PingPresetSheet({
  open,
  onClose,
  recipient,
  presets,
  sending,
  errorMessage,
  onSelectPreset,
}: {
  open: boolean;
  onClose: () => void;
  recipient: MapMemberView | null;
  presets: PingPreset[];
  sending: boolean;
  errorMessage: string | null;
  onSelectPreset: (type: PingType) => void;
}) {
  const { t } = useT();
  const errorRef = useRef<HTMLParagraphElement>(null);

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
        <div className="space-y-2.5 pb-4" data-testid="ping-preset-sheet">
          <div>
            <h2 className="text-lg font-extrabold text-ink">{t("ping.title")}</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {t("ping.sheetSubtitle").replace("{name}", recipient.name)}
            </p>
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
            <div className="space-y-2" role="list" aria-label={t("ping.title")}>
              {presets.map((preset) => (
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
                      "flex size-10 shrink-0 items-center justify-center rounded-2xl",
                      presetBadgeClass(preset.type),
                    )}
                  >
                    <PingPresetIcon type={preset.type} className="size-5" />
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
                  "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold",
                  presetBadgeClass(ping.type),
                )}
              >
                <PingPresetIcon type={ping.type} className="size-3" />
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
            className="min-h-11 px-3.5 text-xs font-bold text-forest"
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

const SNOW_FLAKES = [
  { id: "f1", left: "16%", delay: "0ms", size: 16 },
  { id: "f2", left: "32%", delay: "90ms", size: 22 },
  { id: "f3", left: "50%", delay: "40ms", size: 26 },
  { id: "f4", left: "68%", delay: "120ms", size: 20 },
  { id: "f5", left: "82%", delay: "60ms", size: 16 },
] as const;

/** Short 1-second seasonal winter snowball burst (respects prefers-reduced-motion). */
export function SnowballBurstOverlay({ triggerNonce }: { triggerNonce: number }) {
  const [active, setActive] = useState(false);

  useEffect(() => {
    if (triggerNonce <= 0) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    setActive(true);
    const timer = setTimeout(() => setActive(false), 1050);
    return () => clearTimeout(timer);
  }, [triggerNonce]);

  if (!active) return null;

  return (
    <div
      aria-hidden="true"
      data-testid="snowball-animation"
      className="snowball-burst-layer pointer-events-none fixed inset-0 z-[70] overflow-hidden"
    >
      {SNOW_FLAKES.map((flake) => (
        <span
          key={flake.id}
          className="snowball-flake"
          style={{
            left: flake.left,
            animationDelay: flake.delay,
          }}
        >
          <Snowflake size={flake.size} strokeWidth={2} />
        </span>
      ))}
    </div>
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
