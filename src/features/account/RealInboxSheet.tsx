import { useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCheck,
  CheckCircle2,
  Heart,
  LogOut as LeaveIcon,
  MapPin,
  Phone,
  Settings,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { IconButton } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import type { AccountData } from "@/features/account/functions";
import { resolveMemberAvatarProps } from "@/features/profile/firebaseRepository";
import { MemberAvatar } from "@/features/profile/MemberAvatar";
import type { MapColor } from "@/features/profile/types";
import type { SafetyAlert, SavedPlaceGeo } from "@/features/safety/types";
import type { PingRow } from "@/integrations/firebase/types";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import { cn } from "@/lib/utils";

type InboxSegment = "all" | "action" | "updates";
type DayBucket = "today" | "yesterday" | "earlier";

const DAY_LABEL_KEYS: Record<DayBucket, keyof Dict> = {
  today: "inb.day.today",
  yesterday: "inb.day.yesterday",
  earlier: "inb.day.earlier",
};

const MEMBER_COLORS: readonly MapColor[] = ["mint", "sky", "coral", "amber", "forest", "rose"];

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

function resolveDayBucket(iso: string | null | undefined): DayBucket {
  if (!iso) return "earlier";
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "earlier";
  const now = new Date();
  const target = new Date(ts);
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86_400_000;
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  if (targetDay >= startToday) return "today";
  if (targetDay >= startYesterday) return "yesterday";
  return "earlier";
}

export interface RealInboxSheetProps {
  open: boolean;
  onClose: () => void;
  familyId?: string;
  alerts: readonly SafetyAlert[];
  members: readonly AccountData["members"][number][];
  places: readonly SavedPlaceGeo[];
  onMarkRead: (alertId: string) => Promise<void>;
  incomingPing?: PingRow | null;
  onDismissPing?: (pingId: string) => Promise<void>;
  onOpenSafetySettings?: () => void;
}

/**
 * Sample-free Inbox sheet for the real authenticated app.
 * Uses the modern Inbox visual design fed exclusively by real Firestore safety alerts and live pings.
 */
export function RealInboxSheet({
  open,
  onClose,
  familyId,
  alerts,
  members,
  places,
  onMarkRead,
  incomingPing = null,
  onDismissPing,
  onOpenSafetySettings,
}: RealInboxSheetProps) {
  const { t, lang } = useT();
  const reducedMotion = useReducedMotion();
  const [segment, setSegment] = useState<InboxSegment>("all");
  const [memberFilter, setMemberFilter] = useState<string>("all");
  const [busyAll, setBusyAll] = useState(false);

  const activeMembers = useMemo(() => members.filter((m) => m.status === "active"), [members]);

  const colorByMemberId = useMemo(() => {
    const map: Record<string, MapColor> = {};
    activeMembers.forEach((m, idx) => {
      map[m.id] = MEMBER_COLORS[idx % MEMBER_COLORS.length]!;
    });
    return map;
  }, [activeMembers]);

  const memberFilteredAlerts = useMemo(
    () =>
      memberFilter === "all" ? alerts : alerts.filter((a) => a.subjectMemberId === memberFilter),
    [alerts, memberFilter],
  );

  const matchingPing =
    incomingPing && (memberFilter === "all" || incomingPing.fromMemberId === memberFilter)
      ? incomingPing
      : null;

  const isActionAlert = (alert: SafetyAlert) => alert.kind === "sos" && !alert.readAt;

  const segmentCounts = useMemo(() => {
    const actionAlerts = memberFilteredAlerts.filter(isActionAlert).length;
    const pingCount = matchingPing ? 1 : 0;
    const action = actionAlerts + pingCount;
    const updates = memberFilteredAlerts.length - actionAlerts;
    return {
      all: memberFilteredAlerts.length + pingCount,
      action,
      updates,
    };
  }, [memberFilteredAlerts, matchingPing]);

  const visibleAlerts = useMemo(() => {
    if (segment === "action") return memberFilteredAlerts.filter(isActionAlert);
    if (segment === "updates") return memberFilteredAlerts.filter((a) => !isActionAlert(a));
    return memberFilteredAlerts;
  }, [memberFilteredAlerts, segment]);

  const showPing = Boolean(matchingPing && (segment === "all" || segment === "action"));

  const pinnedSosAlerts = useMemo(
    () => visibleAlerts.filter((a) => a.kind === "sos" && !a.readAt),
    [visibleAlerts],
  );

  const regularAlerts = useMemo(
    () => visibleAlerts.filter((a) => !(a.kind === "sos" && !a.readAt)),
    [visibleAlerts],
  );

  const dayGroups = useMemo(() => {
    const order: DayBucket[] = ["today", "yesterday", "earlier"];
    return order
      .map((day) => ({
        day,
        items: regularAlerts.filter((a) => resolveDayBucket(a.createdAt) === day),
      }))
      .filter((g) => g.items.length > 0);
  }, [regularAlerts]);

  const unreadAlerts = useMemo(() => alerts.filter((a) => !a.readAt), [alerts]);

  const handleMarkAllRead = async () => {
    if (unreadAlerts.length === 0 || busyAll) return;
    setBusyAll(true);
    try {
      await Promise.all(unreadAlerts.map((a) => onMarkRead(a.id)));
    } finally {
      setBusyAll(false);
    }
  };

  const iconForKind = (kind: SafetyAlert["kind"]) => {
    switch (kind) {
      case "sos":
        return {
          Icon: ShieldAlert,
          tone: "bg-pastel-peach text-danger",
          labelKey: "m6.alert.kind.sos" as const,
        };
      case "arrived":
        return {
          Icon: MapPin,
          tone: "bg-mint text-forest",
          labelKey: "m6.alert.kind.arrived" as const,
        };
      case "left":
        return {
          Icon: LeaveIcon,
          tone: "bg-surface-strong text-ink",
          labelKey: "m6.alert.kind.left" as const,
        };
      case "checked_in":
        return {
          Icon: ShieldCheck,
          tone: "bg-mint text-forest",
          labelKey: "m6.alert.kind.checked_in" as const,
        };
    }
  };

  const segmentOptions: { value: InboxSegment; label: string; count: number }[] = [
    { value: "all", label: t("inb.seg.all"), count: segmentCounts.all },
    { value: "action", label: t("inb.seg.action"), count: segmentCounts.action },
    { value: "updates", label: t("inb.seg.updates"), count: segmentCounts.updates },
  ];
  const activeSegIndex = Math.max(
    0,
    segmentOptions.findIndex((opt) => opt.value === segment),
  );

  const hasVisibleContent = pinnedSosAlerts.length > 0 || showPing || dayGroups.length > 0;

  return (
    <BottomSheet open={open} onClose={onClose} label={t("inb.title")} initial="full">
      <div data-testid="real-inbox-sheet" className="flex flex-col gap-4 pb-6">
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-2xl font-extrabold tracking-tight text-ink">
              {t("inb.title")}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">{t("m6.honesty.inApp")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {onOpenSafetySettings && (
              <IconButton
                icon={Settings}
                label={t("m6.alerts.managePrefs")}
                onClick={() => {
                  onClose();
                  onOpenSafetySettings();
                }}
              />
            )}
            <IconButton icon={X} label={t("sheet.close")} onClick={onClose} />
          </div>
        </div>

        {/* Mark all read bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">
            {t("real.inbox.comingSoonCategories")}
          </span>
          <button
            type="button"
            data-testid="real-inbox-mark-all-read"
            onClick={() => void handleMarkAllRead()}
            disabled={unreadAlerts.length === 0 || busyAll}
            className={cn(
              "pressable inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-mint px-3.5 text-xs font-semibold text-forest shadow-soft",
              (unreadAlerts.length === 0 || busyAll) && "opacity-50",
            )}
          >
            <CheckCheck className="size-4" strokeWidth={1.9} aria-hidden />
            <span>{t("inb.markAllRead")}</span>
          </button>
        </div>

        {/* Segmented Control with live count badges */}
        <div
          role="tablist"
          aria-label={t("inb.title")}
          className="relative grid rounded-full bg-surface-strong p-1"
          style={{ gridTemplateColumns: `repeat(${segmentOptions.length}, minmax(0, 1fr))` }}
        >
          <span
            aria-hidden
            className="absolute inset-y-1 left-1 rounded-full bg-white shadow-soft"
            style={{
              width: `calc((100% - 8px) / ${segmentOptions.length})`,
              transform: `translateX(${activeSegIndex * 100}%)`,
              transition: reducedMotion
                ? "none"
                : "transform var(--dur-regular) var(--ease-spring)",
            }}
          />
          {segmentOptions.map((opt) => {
            const selected = segment === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="tab"
                aria-selected={selected}
                onClick={() => setSegment(opt.value)}
                className={cn(
                  "pressable relative z-10 flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-full px-1.5 text-[11px] font-semibold leading-tight sm:gap-1.5 sm:px-2 sm:text-xs",
                  selected ? "text-forest" : "text-muted-foreground",
                )}
              >
                <span className="truncate">{opt.label}</span>
                <span
                  className={cn(
                    "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums sm:px-1.5 sm:text-[11px]",
                    selected ? "bg-mint text-forest" : "bg-white/80 text-muted-foreground",
                  )}
                >
                  {opt.count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Active family member filter chips */}
        {activeMembers.length > 0 && (
          <div
            className="no-scrollbar -mx-1 flex items-center gap-2 overflow-x-auto px-1 pb-0.5"
            role="group"
            aria-label={t("inb.memberAll")}
          >
            <button
              type="button"
              aria-pressed={memberFilter === "all"}
              onClick={() => setMemberFilter("all")}
              className={cn(
                "pressable inline-flex min-h-11 shrink-0 items-center rounded-full px-3.5 text-[13px] font-semibold",
                memberFilter === "all"
                  ? "bg-forest text-white shadow-soft"
                  : "bg-white text-ink shadow-soft",
              )}
            >
              {t("inb.memberAll")}
            </button>
            {activeMembers.map((m) => {
              const active = memberFilter === m.id;
              const avatarProps = resolveMemberAvatarProps(
                m,
                colorByMemberId[m.id] ?? "mint",
                familyId,
              );
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMemberFilter(m.id)}
                  className={cn(
                    "pressable inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full pl-2 pr-3 text-[13px] font-semibold",
                    active ? "bg-forest text-white shadow-soft" : "bg-white text-ink shadow-soft",
                  )}
                >
                  <MemberAvatar
                    name={avatarProps.name}
                    avatar={avatarProps.avatar}
                    mapColor={avatarProps.mapColor}
                    familyId={avatarProps.familyId}
                    memberId={avatarProps.memberId}
                    size={24}
                    showRing={false}
                  />
                  <span>{m.display_name}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Content */}
        {!hasVisibleContent ? (
          <div
            data-testid="real-inbox-empty"
            className="mt-2 flex flex-col items-center rounded-3xl bg-white px-6 py-10 text-center shadow-soft"
          >
            <div className="mb-3 flex size-20 items-center justify-center rounded-full bg-mint">
              <Sticker name="check" size={50} />
            </div>
            <h3 className="text-lg font-extrabold text-ink">{t("inb.emptyTitle")}</h3>
            <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted-foreground">
              {segment === "action" ? t("real.inbox.emptyAction") : t("real.inbox.emptyUpdates")}
            </p>
          </div>
        ) : (
          <div className="space-y-4" data-testid="safety-alerts-list">
            {/* Calm Pinned SOS Cards */}
            {pinnedSosAlerts.map((alert) => {
              const member = members.find((m) => m.id === alert.subjectMemberId);
              const timeStr = alert.createdAt
                ? new Intl.DateTimeFormat(lang, {
                    dateStyle: "short",
                    timeStyle: "short",
                  }).format(new Date(alert.createdAt))
                : "";
              return (
                <section
                  key={alert.id}
                  aria-label={t("inb.cat.safety")}
                  className="rounded-3xl border border-danger/20 bg-pastel-peach p-4 shadow-soft"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-danger shadow-soft">
                        <ShieldAlert className="size-5" strokeWidth={1.9} aria-hidden />
                      </span>
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-danger">
                            {t("m6.alert.kind.sos")}
                          </span>
                          <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-ink">
                            {t("inb.pinned")}
                          </span>
                        </div>
                        <h3 className="mt-1 text-[16px] font-extrabold text-ink">
                          {member?.display_name ?? t("m6.sos.familyMember")}
                        </h3>
                      </div>
                    </div>
                    <span className="shrink-0 text-xs font-medium text-muted-foreground">
                      {timeStr}
                    </span>
                  </div>
                  {alert.note && <p className="mt-2 break-words text-sm text-ink">{alert.note}</p>}
                  <p className="mt-2.5 text-sm font-medium text-ink">
                    <a href="tel:112" className="underline decoration-danger/50 underline-offset-2">
                      {t("m6.honesty.call112")}
                    </a>
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <a
                      href="tel:112"
                      className="pressable inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-forest px-4 text-sm font-semibold text-white shadow-soft"
                    >
                      <Phone className="size-4" strokeWidth={1.85} aria-hidden />
                      <span>112</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => void onMarkRead(alert.id)}
                      className="pressable inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-ink shadow-soft"
                    >
                      <Check className="size-4" strokeWidth={2} aria-hidden />
                      <span>{t("m6.alerts.markRead")}</span>
                    </button>
                  </div>
                </section>
              );
            })}

            {/* Live incoming ping card */}
            {showPing && matchingPing && (
              <section
                aria-label={t("inb.cat.pings")}
                data-testid="real-inbox-ping-card"
                className="rounded-3xl bg-white p-4 shadow-soft ring-1 ring-forest/15"
              >
                <div className="flex items-start gap-3">
                  <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-pastel-peach text-ink">
                    <Heart className="size-5 text-forest" strokeWidth={1.85} aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center rounded-full bg-mint px-2.5 py-0.5 text-[11px] font-bold text-forest">
                        {t("inb.cat.pings")}
                      </span>
                      <span
                        className="size-2.5 rounded-full bg-forest"
                        aria-label={t("inb.unread")}
                      />
                    </div>
                    <p className="mt-1.5 text-[15px] font-extrabold text-ink">
                      {t("real.inbox.pingFrom").replace(
                        "{name}",
                        members.find((m) => m.id === matchingPing.fromMemberId)?.display_name ??
                          t("m6.sos.familyMember"),
                      )}
                    </p>
                    {onDismissPing && (
                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={() => void onDismissPing(matchingPing.id)}
                          className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full bg-mint px-3.5 text-xs font-bold text-forest"
                        >
                          <CheckCircle2 className="size-3.5" aria-hidden />
                          <span>{t("real.inbox.pingDismiss")}</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </section>
            )}

            {/* Day-grouped Safety Alerts */}
            {dayGroups.map((group) => (
              <section key={group.day} aria-label={t(DAY_LABEL_KEYS[group.day])}>
                <h3 className="mb-2 px-1 text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                  {t(DAY_LABEL_KEYS[group.day])}
                </h3>
                <ul className="space-y-2.5">
                  {group.items.map((alert) => {
                    const { Icon, tone, labelKey } = iconForKind(alert.kind);
                    const member = members.find((m) => m.id === alert.subjectMemberId);
                    const place = alert.placeId ? places.find((p) => p.id === alert.placeId) : null;
                    const unread = !alert.readAt;
                    const timeStr = alert.createdAt
                      ? new Intl.DateTimeFormat(lang, {
                          dateStyle: "short",
                          timeStyle: "short",
                        }).format(new Date(alert.createdAt))
                      : "";

                    return (
                      <li
                        key={alert.id}
                        className={cn(
                          "rounded-3xl bg-white p-3.5 shadow-soft",
                          unread && "ring-1 ring-forest/20",
                        )}
                      >
                        <div className="flex items-start gap-3">
                          <span
                            className={cn(
                              "inline-flex size-11 shrink-0 items-center justify-center rounded-full",
                              tone,
                            )}
                          >
                            <Icon className="size-5" strokeWidth={1.85} aria-hidden />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="inline-flex items-center rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-bold text-ink">
                                  {t(labelKey)}
                                </span>
                                <span className="truncate text-sm font-extrabold text-ink">
                                  {member?.display_name ?? t("m6.sos.familyMember")}
                                </span>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="text-[11px] font-medium text-muted-foreground">
                                  {timeStr}
                                </span>
                                {unread && (
                                  <span
                                    className="size-2.5 rounded-full bg-forest"
                                    aria-label={t("inb.unread")}
                                  />
                                )}
                              </div>
                            </div>
                            {place && (
                              <p className="mt-1 text-xs font-semibold text-forest">{place.name}</p>
                            )}
                            {alert.note && alert.note !== place?.name && (
                              <p className="mt-1 break-words text-xs text-muted-foreground">
                                {alert.note}
                              </p>
                            )}
                            <div className="mt-2.5 flex items-center justify-end">
                              {unread ? (
                                <button
                                  type="button"
                                  onClick={() => void onMarkRead(alert.id)}
                                  className="pressable inline-flex min-h-10 items-center gap-1.5 rounded-full bg-mint px-3.5 text-xs font-bold text-forest"
                                >
                                  <CheckCircle2 className="size-3.5" aria-hidden />
                                  <span>{t("m6.alerts.markRead")}</span>
                                </button>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                                  <CheckCircle2 className="size-3" aria-hidden />
                                  <span>{t("m6.alerts.read")}</span>
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
