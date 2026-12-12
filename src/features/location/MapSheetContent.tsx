import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  BatteryCharging,
  BatteryLow,
  BatteryMedium,
  Bell,
  Briefcase,
  ChevronRight,
  Clock,
  Crosshair,
  Home,
  MapPin,
  Navigation,
  PauseCircle,
  Pencil,
  Plus,
  Radio,
  Route,
  School,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  WifiOff,
} from "lucide-react";
import { Button, SegmentedControl, Skeleton } from "@/components/ailem/primitives";
import type { Snap } from "@/components/ailem/BottomSheet";
import { SosHoldButton } from "@/features/safety/SafetyMapControls";
import type { SosEvent } from "@/features/safety/types";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import type { PingRow, PlaceKind, SavedPlaceRow } from "@/integrations/firebase/types";
import { cn } from "@/lib/utils";
import { PingSeenBadge } from "./PingUI";
import { readHistory } from "./history.functions";
import type { HistoryResult, TripSummary } from "./history";
import {
  findContainingPlace,
  formatApproxSpeed,
  formatFreshnessLabel,
  initialsFromName,
  isMutedState,
  isSustainedMoving,
  membersInsidePlace,
  memberVisualState,
  roleLabelKey,
  type MapMemberView,
  type MemberVisualState,
} from "./mapHelpers";

export type FullTab = "people" | "places" | "trips";

const placeIcons: Record<PlaceKind, typeof Home> = {
  home: Home,
  school: School,
  work: Briefcase,
  other: MapPin,
};

const kindLabelKey: Record<
  PlaceKind,
  "map.place.home" | "map.place.school" | "map.place.work" | "cal.other"
> = {
  home: "map.place.home",
  school: "map.place.school",
  work: "map.place.work",
  other: "cal.other",
};

export function MemberAvatarBadge({
  member,
  state,
  isMe,
  size = 40,
}: {
  member: MapMemberView;
  state: MemberVisualState;
  isMe: boolean;
  size?: number;
}) {
  const ringClass =
    state === "live"
      ? "border-[2.5px] border-forest"
      : state === "paused"
        ? "border-2 border-dashed border-muted-foreground"
        : state === "stale" || state === "old"
          ? "border-2 border-muted-foreground/55"
          : "border border-transparent";

  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-full bg-mint text-forest font-bold select-none",
        ringClass,
        isMutedState(state) && "opacity-75",
        isMe && "ring-2 ring-accent ring-offset-2 ring-offset-card",
      )}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.34) }}
    >
      {member.avatarUrl ? (
        <img
          src={member.avatarUrl}
          alt=""
          referrerPolicy="no-referrer"
          className="size-full rounded-full object-cover"
        />
      ) : (
        initialsFromName(member.name)
      )}
    </span>
  );
}

export function StatusBadge({ state }: { state: MemberVisualState }) {
  const { t } = useT();
  const config: Record<
    MemberVisualState,
    { labelKey: keyof Dict; Icon: typeof Radio; className: string }
  > = {
    live: {
      labelKey: "loc.status.live",
      Icon: Radio,
      className: "bg-mint text-forest",
    },
    stale: {
      labelKey: "loc.status.stale",
      Icon: Clock,
      className: "bg-pastel-peach text-ink",
    },
    old: {
      labelKey: "loc.status.stale",
      Icon: Clock,
      className: "bg-surface-strong text-muted-foreground",
    },
    paused: {
      labelKey: "loc.status.paused",
      Icon: PauseCircle,
      className: "bg-pastel-blue text-ink",
    },
    off: {
      labelKey: "loc.status.off",
      Icon: WifiOff,
      className: "bg-surface-strong text-muted-foreground",
    },
  };

  const { labelKey, Icon, className } = config[state];
  return (
    <span
      data-state-badge={state}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap",
        className,
      )}
    >
      <Icon className="size-3 shrink-0" strokeWidth={2.2} aria-hidden />
      <span>{t(labelKey)}</span>
    </span>
  );
}

function BatteryIndicator({ level, charging }: { level: number; charging?: boolean | undefined }) {
  const { t } = useT();
  const pct = Math.max(0, Math.min(100, Math.round(level)));
  const Icon = charging ? BatteryCharging : pct < 20 ? BatteryLow : BatteryMedium;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 text-xs font-semibold tabular-nums",
        pct < 20 && !charging ? "text-destructive" : "text-muted-foreground",
      )}
      aria-label={`${t("map.battery")} ${pct}%${charging ? `, ${t("loc.charging")}` : ""}`}
    >
      <Icon className="size-3.5 shrink-0" strokeWidth={2} aria-hidden />
      <span>{pct}%</span>
    </span>
  );
}

export type MapSheetContentProps = {
  snap: Snap;
  fullTab: FullTab;
  onFullTabChange: (tab: FullTab) => void;
  loading: boolean;
  meId: string;
  userId: string;
  isAdult: boolean;
  permitted: boolean;
  serverNowMs: number;
  settings: {
    state: "off" | "sharing" | "paused";
    audience: "family" | "adults" | "guardians";
    pausedUntil: string | null;
    history: boolean;
  } | null;
  members: MapMemberView[];
  places: SavedPlaceRow[];
  selectedMemberId: string | null;
  selectedPlaceId: string | null;
  resolvedAddress: string | null;
  addressLoading: boolean;
  sampleTrips?: HistoryResult | undefined;
  onSelectMember: (memberId: string, expandHalf?: boolean) => void;
  onSelectPlace: (placeId: string, expandHalf?: boolean) => void;
  onCenterMember: (memberId: string) => void;
  onCenterPlace: (placeId: string) => void;
  onOpenSettings: () => void;
  onOpenPlacesSheet: () => void;
  onOpenHistorySheet: (memberId: string) => void;
  onSnapChange: (snap: Snap) => void;
  canPingMember?: ((member: MapMemberView) => boolean) | undefined;
  latestPingToMember?: ((memberId: string) => PingRow | null) | undefined;
  onOpenPingSheet?: ((memberId: string) => void) | undefined;
  activeOwnSos?: SosEvent | null | undefined;
  onSosHoldComplete?: (() => void) | undefined;
  onOpenActiveSos?: (() => void) | undefined;
  onOpenCheckIn?: (() => void) | undefined;
  onOpenAlerts?: (() => void) | undefined;
  unreadAlertsCount?: number | undefined;
};

export function MapSheetContent({
  snap,
  fullTab,
  onFullTabChange,
  loading,
  meId,
  userId,
  isAdult,
  permitted,
  serverNowMs,
  settings,
  members,
  places,
  selectedMemberId,
  selectedPlaceId,
  resolvedAddress,
  addressLoading,
  sampleTrips,
  onSelectMember,
  onSelectPlace,
  onCenterMember,
  onCenterPlace,
  onOpenSettings,
  onOpenPlacesSheet,
  onOpenHistorySheet,
  onSnapChange,
  canPingMember,
  latestPingToMember,
  onOpenPingSheet,
  activeOwnSos = null,
  onSosHoldComplete,
  onOpenActiveSos,
  onOpenCheckIn,
  onOpenAlerts,
  unreadAlertsCount = 0,
}: MapSheetContentProps) {
  const { t, lang } = useT();
  const [tripDays, setTripDays] = useState<7 | 30>(7);
  const [selectedTrip, setSelectedTrip] = useState<TripSummary | null>(null);

  const selectedMember =
    members.find((m) => m.id === selectedMemberId) ??
    members.find((m) => m.id === meId) ??
    members[0] ??
    null;

  const selectedPlace = selectedPlaceId
    ? (places.find((p) => p.id === selectedPlaceId) ?? null)
    : null;

  const tripsMemberId = selectedMember?.id ?? meId;
  const tripsEnabled =
    snap === "full" && fullTab === "trips" && !sampleTrips && Boolean(tripsMemberId);

  const tripsQuery = useQuery({
    queryKey: ["location", userId, "history", tripsMemberId, tripDays, 0],
    queryFn: () => readHistory({ memberId: tripsMemberId, days: tripDays, offset: 0 }),
    enabled: tripsEnabled,
    staleTime: 15000,
  });

  const tripsResult = sampleTrips ?? (tripsQuery.data?.ok ? tripsQuery.data : null);

  const sharingSummaryText = (() => {
    if (!settings) return t("loc.loading");
    if (settings.state === "sharing") {
      const aud = t(`loc.aud.${settings.audience}` as keyof Dict);
      const stateStr = t("loc.sharingOnAudience").replace("{audience}", aud);
      return t("loc.sharingLine").replace("{state}", stateStr);
    }
    if (settings.state === "paused") {
      return t("loc.sharingLine").replace("{state}", t("loc.state.paused"));
    }
    return t("loc.sharingLine").replace("{state}", t("loc.state.off"));
  })();

  const formatShortTime = (iso: string) => {
    const parsed = Date.parse(iso);
    if (!Number.isFinite(parsed)) return "";
    return new Intl.DateTimeFormat(lang, { hour: "2-digit", minute: "2-digit" }).format(
      new Date(parsed),
    );
  };

  const formatTripDate = (iso: string) =>
    new Intl.DateTimeFormat(lang, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));

  const formatKm = (meters: number) => {
    const km = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(meters / 1000);
    return t("loc.distanceApprox").replace("{n}", km);
  };

  const formatMins = (seconds: number | null) =>
    seconds === null ? t("loc.unknown") : `${Math.round(seconds / 60)} ${t("loc.minutes")}`;

  const formatSpeed = (mps: number | null) =>
    mps === null ? t("loc.unknown") : formatApproxSpeed(mps, lang, t);

  if (loading) {
    return (
      <div
        className="space-y-3 px-4 pb-[calc(6rem+env(safe-area-inset-bottom))]"
        data-testid="map-sheet-skeleton"
      >
        <div className="flex gap-2.5 overflow-hidden">
          <Skeleton className="h-14 w-36 shrink-0 rounded-2xl" />
          <Skeleton className="h-14 w-36 shrink-0 rounded-2xl" />
          <Skeleton className="h-14 w-36 shrink-0 rounded-2xl" />
        </div>
        <Skeleton className="h-11 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* PEEK VIEW: horizontally scrollable member chips + sharing status line + honesty note */}
      {snap === "peek" && (
        <div
          className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 pb-[calc(5.75rem+env(safe-area-inset-bottom))]"
          data-testid="sheet-peek-content"
        >
          <div
            className="no-scrollbar flex shrink-0 gap-2 overflow-x-auto pb-0.5"
            role="list"
            aria-label={t("loc.tab.people")}
          >
            {members.map((m) => {
              const state = memberVisualState(m, serverNowMs);
              const place = findContainingPlace(m.lat, m.lng, places);
              const secondary =
                state === "live" && place ? place.name : formatFreshnessLabel(m, serverNowMs, t);
              const isSelected = selectedMemberId === m.id && !selectedPlaceId;
              return (
                <button
                  key={m.id}
                  type="button"
                  role="listitem"
                  data-testid={`member-chip-${m.id}`}
                  aria-pressed={isSelected}
                  onClick={() => onSelectMember(m.id, true)}
                  className={cn(
                    "pressable flex min-h-12 max-w-[248px] shrink-0 items-center gap-2.5 rounded-2xl border px-3 py-1.5 text-left transition-colors",
                    isSelected
                      ? "border-forest/40 bg-mint/70"
                      : "border-hairline bg-surface hover:bg-surface-strong/80",
                  )}
                >
                  <MemberAvatarBadge member={m} state={state} isMe={m.id === meId} size={34} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-bold leading-tight text-ink">
                      {m.name}
                      {m.id === meId ? ` (${t("map.you")})` : ""}
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <span className="min-w-0 truncate">{secondary}</span>
                      {typeof m.batteryLevel === "number" && (
                        <span className="inline-flex shrink-0 items-center gap-1">
                          <span aria-hidden>·</span>
                          <BatteryIndicator level={m.batteryLevel} charging={m.batteryCharging} />
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            data-testid="sharing-status-line"
            onClick={onOpenSettings}
            className="pressable flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl bg-surface px-3.5 py-2 text-left"
          >
            <span className="flex min-w-0 items-center gap-2">
              <SlidersHorizontal className="size-4 shrink-0 text-forest" aria-hidden />
              <span className="truncate text-[13px] font-semibold text-ink">
                {sharingSummaryText}
              </span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </button>

          {(onSosHoldComplete || onOpenCheckIn || onOpenAlerts) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {onOpenCheckIn && (
                  <button
                    type="button"
                    data-testid="map-checkin-btn"
                    onClick={onOpenCheckIn}
                    className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full border border-hairline bg-mint/70 px-3.5 text-xs font-bold text-forest"
                  >
                    <ShieldCheck className="size-4 shrink-0" aria-hidden />
                    <span>{t("m6.checkin.quickBtn")}</span>
                  </button>
                )}
                {onOpenAlerts && (
                  <button
                    type="button"
                    data-testid="map-alerts-btn"
                    aria-label={t("m6.alerts.openAria")}
                    onClick={onOpenAlerts}
                    className="pressable relative inline-flex min-h-11 items-center gap-1.5 rounded-full border border-hairline bg-surface px-3 text-xs font-bold text-ink"
                  >
                    <Bell className="size-4 shrink-0 text-forest" aria-hidden />
                    <span>{t("m6.alerts.title")}</span>
                    {unreadAlertsCount > 0 && (
                      <span className="inline-flex min-w-[18px] items-center justify-center rounded-full bg-forest px-1 text-[10px] font-bold text-white">
                        {unreadAlertsCount > 9 ? "9+" : unreadAlertsCount}
                      </span>
                    )}
                  </button>
                )}
              </div>
              {onSosHoldComplete && (
                <SosHoldButton
                  activeSos={activeOwnSos}
                  onHoldComplete={onSosHoldComplete}
                  onOpenActive={() => onOpenActiveSos?.()}
                />
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 px-1 text-[11px] text-muted-foreground">
            <span>{t("loc.updatesWhileOpen")}</span>
            <a
              href="tel:112"
              className="inline-flex items-center gap-1 font-semibold text-amber-900 underline-offset-2 hover:underline"
            >
              <ShieldAlert className="size-3 shrink-0" aria-hidden />
              <span>{t("m6.honesty.call112")}</span>
            </a>
          </div>
        </div>
      )}

      {/* HALF VIEW: selected place card OR selected person card */}
      {snap === "half" && (
        <div
          className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(6rem+env(safe-area-inset-bottom))]"
          data-testid="sheet-half-content"
        >
          {selectedPlace ? (
            <div className="space-y-4" data-testid={`place-card-${selectedPlace.id}`}>
              {(() => {
                const Icon = placeIcons[selectedPlace.kind];
                const inside = membersInsidePlace(selectedPlace, members);
                return (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-mint text-forest">
                          <Icon className="size-5" aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <h2 className="truncate text-lg font-extrabold text-ink">
                            {selectedPlace.name}
                          </h2>
                          <p className="text-xs text-muted-foreground">
                            {t(kindLabelKey[selectedPlace.kind])} ·{" "}
                            {t("loc.places.radiusValue").replace(
                              "{n}",
                              String(selectedPlace.radius_m),
                            )}
                          </p>
                        </div>
                      </div>
                      <Button
                        variant="soft"
                        className="shrink-0 px-3.5 text-xs"
                        onClick={() => onSnapChange("full")}
                      >
                        {t("loc.tab.places")}
                      </Button>
                    </div>

                    {selectedPlace.address_text && (
                      <p className="text-sm text-muted-foreground">{selectedPlace.address_text}</p>
                    )}

                    <div className="rounded-2xl bg-surface p-3.5">
                      <p className="text-xs font-semibold text-muted-foreground">
                        {t("loc.insidePlace")}
                      </p>
                      {inside.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {inside.map((m) => (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => onSelectMember(m.id, true)}
                              className="pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-card px-3 py-1 text-xs font-semibold text-ink shadow-soft"
                            >
                              <MemberAvatarBadge
                                member={m}
                                state={memberVisualState(m, serverNowMs)}
                                isMe={m.id === meId}
                                size={24}
                              />
                              <span>{m.name}</span>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-1 text-sm text-muted-foreground">
                          {t("loc.nobodyInside")}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="soft"
                        icon={Crosshair}
                        className="flex-1"
                        onClick={() => onCenterPlace(selectedPlace.id)}
                      >
                        {t("loc.centerOnMap")}
                      </Button>
                      {isAdult && (
                        <Button
                          variant="soft"
                          icon={Pencil}
                          className="flex-1"
                          onClick={onOpenPlacesSheet}
                        >
                          {t("loc.place.edit")}
                        </Button>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          ) : selectedMember ? (
            <div className="space-y-4" data-testid={`person-card-${selectedMember.id}`}>
              {(() => {
                const state = memberVisualState(selectedMember, serverNowMs);
                const containing = findContainingPlace(
                  selectedMember.lat,
                  selectedMember.lng,
                  places,
                );
                const moving = state === "live" && isSustainedMoving(selectedMember.speedMps);
                const freshnessText = formatFreshnessLabel(selectedMember, serverNowMs, t);
                const placeDisplay = containing
                  ? containing.name
                  : resolvedAddress
                    ? resolvedAddress
                    : addressLoading
                      ? t("loc.addressLoading")
                      : null;

                return (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <MemberAvatarBadge
                          member={selectedMember}
                          state={state}
                          isMe={selectedMember.id === meId}
                          size={52}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h2 className="truncate text-lg font-extrabold text-ink">
                              {selectedMember.name}
                            </h2>
                            {selectedMember.id === meId && (
                              <span className="text-xs font-semibold text-muted-foreground">
                                ({t("map.you")})
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-medium text-muted-foreground">
                            {t(roleLabelKey(selectedMember.role))}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <StatusBadge state={state} />
                            {moving && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-forest px-2.5 py-0.5 text-[11px] font-semibold text-white">
                                <Navigation className="size-3" aria-hidden />
                                {t("loc.moving")}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      {typeof selectedMember.batteryLevel === "number" && (
                        <div className="rounded-full bg-surface px-2.5 py-1">
                          <BatteryIndicator
                            level={selectedMember.batteryLevel}
                            charging={selectedMember.batteryCharging}
                          />
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 rounded-2xl bg-surface p-3.5 text-sm">
                      {placeDisplay && (
                        <div className="flex items-start gap-2.5">
                          <MapPin className="mt-0.5 size-4 shrink-0 text-forest" aria-hidden />
                          <div className="min-w-0">
                            <p className="font-semibold text-ink">{placeDisplay}</p>
                            {containing?.address_text && (
                              <p className="text-xs text-muted-foreground">
                                {containing.address_text}
                              </p>
                            )}
                            {selectedMember.hereSince && (
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {t("loc.hereSince").replace(
                                  "{time}",
                                  formatShortTime(selectedMember.hereSince),
                                )}
                              </p>
                            )}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <Clock className="size-3.5 shrink-0" aria-hidden />
                          <span>
                            {t("loc.lastUpdated")}: {freshnessText}
                          </span>
                        </span>
                        {moving && typeof selectedMember.speedMps === "number" && (
                          <>
                            <span aria-hidden>·</span>
                            <span className="tabular-nums font-medium text-ink">
                              {formatApproxSpeed(selectedMember.speedMps, lang, t)}
                            </span>
                          </>
                        )}
                        {typeof selectedMember.accuracy === "number" &&
                          selectedMember.accuracy > 200 && (
                            <>
                              <span aria-hidden>·</span>
                              <span>{t("loc.approx")}</span>
                            </>
                          )}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        variant="soft"
                        icon={Crosshair}
                        disabled={selectedMember.lat === null || selectedMember.lng === null}
                        onClick={() => onCenterMember(selectedMember.id)}
                        className="px-3 text-sm"
                      >
                        {t("loc.centerOnMap")}
                      </Button>
                      <Button
                        variant="soft"
                        icon={Route}
                        disabled={!permitted}
                        onClick={() => onOpenHistorySheet(selectedMember.id)}
                        className="px-3 text-sm"
                      >
                        {t("loc.viewRoute")}
                      </Button>
                    </div>

                    {selectedMember.id !== meId &&
                      (() => {
                        const canPing = canPingMember ? canPingMember(selectedMember) : true;
                        const latestPing = latestPingToMember?.(selectedMember.id) ?? null;
                        return (
                          <div className="space-y-1.5">
                            <Button
                              variant="primary"
                              icon={Bell}
                              disabled={!canPing || !onOpenPingSheet}
                              data-testid="open-ping-sheet-btn"
                              onClick={() => onOpenPingSheet?.(selectedMember.id)}
                              className="w-full text-sm"
                            >
                              {t("loc.ping")}
                            </Button>
                            {latestPing?.seenAt && (
                              <div className="flex justify-end px-1">
                                <PingSeenBadge />
                              </div>
                            )}
                            {!canPing && (
                              <p
                                data-testid="ping-not-allowed-note"
                                className="text-center text-[11px] text-muted-foreground"
                              >
                                {t("ping.notAllowed")}
                              </p>
                            )}
                          </div>
                        );
                      })()}

                    <p className="text-center text-[11px] text-muted-foreground">
                      {t("loc.updatesWhileOpen")}
                    </p>
                  </>
                );
              })()}
            </div>
          ) : null}
        </div>
      )}

      {/* FULL VIEW: People / Places / Trips tabs */}
      {snap === "full" && (
        <div
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
          data-testid="sheet-full-content"
        >
          <div className="shrink-0 px-5 pb-3">
            <SegmentedControl
              value={fullTab}
              onChange={(v) => {
                onFullTabChange(v);
                setSelectedTrip(null);
              }}
              options={[
                { value: "people", label: t("loc.tab.people") },
                { value: "places", label: t("loc.tab.places") },
                { value: "trips", label: t("loc.tab.trips") },
              ]}
            />
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-[calc(6.25rem+env(safe-area-inset-bottom))]">
            {fullTab === "people" && (
              <div className="space-y-3">
                <ul className="divide-y divide-hairline">
                  {members.map((m) => {
                    const state = memberVisualState(m, serverNowMs);
                    const place = findContainingPlace(m.lat, m.lng, places);
                    const freshnessText = formatFreshnessLabel(m, serverNowMs, t);
                    const isSelected = selectedMemberId === m.id;
                    return (
                      <li key={m.id}>
                        <button
                          type="button"
                          onClick={() => onSelectMember(m.id, true)}
                          className={cn(
                            "pressable flex min-h-[68px] w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition-colors",
                            isSelected && "bg-mint/50",
                          )}
                        >
                          <MemberAvatarBadge
                            member={m}
                            state={state}
                            isMe={m.id === meId}
                            size={44}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="truncate text-[15px] font-bold text-ink">
                                {m.name}
                              </span>
                              {m.id === meId && (
                                <span className="shrink-0 text-xs text-muted-foreground">
                                  ({t("map.you")})
                                </span>
                              )}
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-2">
                              <StatusBadge state={state} />
                              <span className="truncate text-xs text-muted-foreground">
                                {place && state === "live"
                                  ? `${place.name} · ${freshnessText}`
                                  : freshnessText}
                              </span>
                            </div>
                          </div>
                          {typeof m.batteryLevel === "number" && (
                            <BatteryIndicator level={m.batteryLevel} charging={m.batteryCharging} />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>

                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="pressable flex min-h-12 w-full items-center justify-between rounded-2xl bg-surface px-4 text-sm font-semibold text-ink"
                >
                  <span>{sharingSummaryText}</span>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                </button>
                <p className="text-xs text-muted-foreground">{t("loc.foreground")}</p>
              </div>
            )}

            {fullTab === "places" && (
              <div className="space-y-3">
                {places.length === 0 ? (
                  <p className="py-6 text-sm text-muted-foreground">{t("loc.places.empty")}</p>
                ) : (
                  <ul className="divide-y divide-hairline">
                    {places.map((p) => {
                      const Icon = placeIcons[p.kind];
                      const inside = membersInsidePlace(p, members);
                      return (
                        <li key={p.id} className="py-2.5">
                          <button
                            type="button"
                            onClick={() => onSelectPlace(p.id, true)}
                            className="pressable flex min-h-[60px] w-full items-start gap-3 rounded-2xl px-2 py-2 text-left"
                          >
                            <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-2xl bg-mint text-forest">
                              <Icon className="size-4" aria-hidden />
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-bold text-ink">{p.name}</p>
                              <p className="text-xs text-muted-foreground">
                                {t(kindLabelKey[p.kind])} ·{" "}
                                {t("loc.places.radiusValue").replace("{n}", String(p.radius_m))}
                              </p>
                              <p className="mt-1 text-xs font-medium text-forest">
                                {inside.length > 0
                                  ? `${t("loc.insidePlace")}: ${inside.map((m) => m.name).join(", ")}`
                                  : t("loc.nobodyInside")}
                              </p>
                            </div>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {isAdult ? (
                  <Button variant="soft" icon={Plus} className="w-full" onClick={onOpenPlacesSheet}>
                    {t("loc.place.edit")}
                  </Button>
                ) : (
                  <p className="rounded-2xl bg-surface p-3 text-xs text-muted-foreground">
                    {t("loc.places.adultOnly")}
                  </p>
                )}
              </div>
            )}

            {fullTab === "trips" && (
              <div className="space-y-3">
                <SegmentedControl
                  value={String(tripDays)}
                  onChange={(v) => {
                    setTripDays(v === "7" ? 7 : 30);
                    setSelectedTrip(null);
                  }}
                  options={[
                    { value: "7", label: t("loc.days7") },
                    { value: "30", label: t("loc.days30") },
                  ]}
                />
                <p className="text-xs text-muted-foreground">{t("loc.tripApprox")}</p>

                {tripsEnabled && tripsQuery.isPending && (
                  <div className="space-y-2">
                    <Skeleton className="h-14 w-full rounded-2xl" />
                    <Skeleton className="h-14 w-full rounded-2xl" />
                  </div>
                )}

                {tripsEnabled && (tripsQuery.isError || tripsQuery.data?.ok === false) && (
                  <p role="alert" className="text-sm text-destructive">
                    {t("loc.error")}
                  </p>
                )}

                {tripsResult && tripsResult.ok && (
                  <>
                    <section className="rounded-2xl bg-surface p-3.5">
                      <h3 className="text-sm font-bold text-ink">{t("loc.week")}</h3>
                      <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                        {tripsResult.week.count} {t("loc.trips")} ·{" "}
                        {formatKm(tripsResult.week.distance)} ·{" "}
                        {formatMins(tripsResult.week.duration)}
                      </p>
                      {tripsResult.week.partial && (
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {t("loc.partial")}
                        </p>
                      )}
                    </section>

                    {tripsResult.trips.length === 0 ? (
                      <p className="py-4 text-sm text-muted-foreground">{t("loc.noTrips")}</p>
                    ) : (
                      <ul className="divide-y divide-hairline">
                        {tripsResult.trips.map((trip) => (
                          <li key={trip.id} className="py-2">
                            <button
                              type="button"
                              onClick={() => setSelectedTrip(trip)}
                              className="pressable flex min-h-14 w-full items-center justify-between gap-2 rounded-2xl bg-surface px-3.5 py-2.5 text-left"
                            >
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-semibold text-ink">
                                  {trip.startPlace ?? t("loc.unsavedPlace")} →{" "}
                                  {trip.endPlace ?? t("loc.unsavedPlace")}
                                </span>
                                <span className="block text-xs text-muted-foreground tabular-nums">
                                  {formatTripDate(trip.startedAt)} · {formatKm(trip.distance)}
                                </span>
                              </span>
                              <ChevronRight
                                className="size-4 shrink-0 text-muted-foreground"
                                aria-hidden
                              />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}

                    {selectedTrip && (
                      <section className="rounded-2xl bg-surface p-4" aria-live="polite">
                        <h3 className="text-sm font-bold text-ink">{t("loc.tripDetail")}</h3>
                        <dl className="mt-2.5 grid grid-cols-[1fr_auto] gap-2 text-xs tabular-nums">
                          <dt className="text-muted-foreground">{t("loc.start")}</dt>
                          <dd className="font-semibold text-ink">
                            {formatTripDate(selectedTrip.startedAt)}
                          </dd>
                          <dt className="text-muted-foreground">{t("loc.end")}</dt>
                          <dd className="font-semibold text-ink">
                            {selectedTrip.endedAt
                              ? formatTripDate(selectedTrip.endedAt)
                              : t("loc.tripActive")}
                          </dd>
                          <dt className="text-muted-foreground">{t("loc.duration")}</dt>
                          <dd className="font-semibold text-ink">
                            {formatMins(selectedTrip.duration)}
                          </dd>
                          <dt className="text-muted-foreground">{t("loc.distance")}</dt>
                          <dd className="font-semibold text-ink">
                            {formatKm(selectedTrip.distance)}
                          </dd>
                          <dt className="text-muted-foreground">{t("loc.average")}</dt>
                          <dd className="font-semibold text-ink">
                            {formatSpeed(selectedTrip.averageSpeed)}
                          </dd>
                          <dt className="text-muted-foreground">{t("loc.maximum")}</dt>
                          <dd className="font-semibold text-ink">
                            {formatSpeed(selectedTrip.maxSpeed)}
                          </dd>
                        </dl>
                      </section>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
