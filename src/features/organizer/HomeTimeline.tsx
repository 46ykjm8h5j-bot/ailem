import { memo, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Check, ChevronDown, MoreHorizontal, Plus, X } from "lucide-react";
import type { AccountData } from "@/features/account/functions";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import { localizedDate } from "@/lib/calendar";
import { cn } from "@/lib/utils";
import { EventBadge } from "./Calendar";
import {
  HOLD_MOVE_CANCEL_PX,
  LONG_PRESS_MS,
  canEditHomeEvent,
  categoryBarClass,
  classifyTimelineOccurrences,
  dismissHomeHint,
  formatInCountdown,
  formatTime24,
  getDoneKey,
  isHomeHintDismissed,
  type DoneEntry,
} from "./homeEvents";
import { dayInZone, type Occurrence } from "./time";

function isReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export const HomeTimeline = memo(function HomeTimeline({
  account,
  occurrences,
  today,
  zone,
  doneMap,
  onToggleDone,
  onOpenDetails,
  onOpenSettings,
  onAddEvent,
  onSeeAll,
  sectionTitle,
  deviceNoteVisible,
  onDismissDeviceNote,
}: {
  account: AccountData;
  occurrences: Occurrence[];
  today: string;
  zone: string;
  doneMap: Record<string, DoneEntry>;
  onToggleDone: (occ: Occurrence, nextDone: boolean) => void;
  onOpenDetails: (occ: Occurrence) => void;
  onOpenSettings: (occ: Occurrence) => void;
  onAddEvent: () => void;
  onSeeAll: () => void;
  sectionTitle: string;
  deviceNoteVisible: boolean;
  onDismissDeviceNote: () => void;
}) {
  const { t, lang } = useT();
  // Keep clock updates local to the timeline so RealHome does not re-render every minute.
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [showEarlier, setShowEarlier] = useState(false);
  const [holdHintDismissed, setHoldHintDismissed] = useState(() => isHomeHintDismissed("holdEdit"));

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(id);
  }, [occurrences, today]);

  const activeToday = useMemo(() => dayInZone(new Date(nowMs).toISOString(), zone), [nowMs, zone]);

  const groups = useMemo(
    () => classifyTimelineOccurrences(occurrences, { nowMs, today: activeToday, zone }),
    [occurrences, nowMs, activeToday, zone],
  );

  const memberId = account.membership?.id ?? account.profile?.id ?? "self";
  const hasAny = groups.hasAnyToday || groups.upcoming.length > 0;
  const hasEditable = occurrences.some((o) => canEditHomeEvent(o.event, account));
  const todayCount =
    groups.allDay.length +
    groups.now.length +
    (groups.next ? 1 : 0) +
    groups.later.length +
    groups.earlier.length;
  const totalCount = todayCount + groups.upcoming.length;

  const isDone = (o: Occurrence) => Boolean(doneMap[getDoneKey(memberId, o.event.id, o.date)]);

  return (
    <section data-testid="home-timeline-section" aria-label={sectionTitle}>
      <div className="mb-2 flex min-h-10 items-center gap-2">
        <CalendarDays className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden />
        <h2 className="text-[12px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
          {sectionTitle}
        </h2>
        <span
          data-testid="home-timeline-count"
          className="rounded-full bg-surface-strong px-2 py-0.5 text-[11px] font-bold tabular-nums text-muted-foreground"
        >
          {totalCount}
        </span>
        <span className="flex-1" />
        <button
          type="button"
          onClick={onSeeAll}
          className="pressable min-h-11 rounded-full px-3 text-sm font-semibold text-forest"
        >
          {t("home.seeAll")}
        </button>
      </div>

      {hasEditable && !holdHintDismissed && (
        <div
          data-testid="home-hold-edit-hint"
          className="mb-2.5 flex items-center justify-between gap-2 rounded-[14px] bg-surface/80 px-3 py-1.5 text-xs text-muted-foreground"
        >
          <span>{t("real.home.holdEditHint")}</span>
          <button
            type="button"
            aria-label={t("real.home.dismiss")}
            onClick={() => {
              dismissHomeHint("holdEdit");
              setHoldHintDismissed(true);
            }}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-strong"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      )}

      {deviceNoteVisible && (
        <div
          data-testid="home-device-done-note"
          className="mb-2.5 flex items-center justify-between gap-2 rounded-[14px] bg-mint/55 px-3 py-1.5 text-xs font-medium text-forest"
        >
          <span>{t("real.home.deviceDoneNote")}</span>
          <button
            type="button"
            aria-label={t("real.home.dismiss")}
            onClick={onDismissDeviceNote}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-forest/80 hover:bg-mint"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      )}

      {!hasAny ? (
        <div
          data-testid="home-timeline-empty"
          className="flex flex-col items-center gap-2.5 rounded-[20px] bg-white p-4 text-center shadow-soft"
        >
          <Sticker name="clover" size={40} />
          <p className="text-sm font-medium text-muted-foreground">{t("real.home.emptyEvents")}</p>
          <button
            type="button"
            data-testid="home-empty-add-event"
            onClick={onAddEvent}
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-mint px-4 text-sm font-semibold text-forest"
          >
            <Plus className="size-4" strokeWidth={2.2} aria-hidden />
            <span>{t("real.home.addEvent")}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-3 rounded-[20px] bg-white p-4 shadow-soft">
          {/* All-day row(s) at the top */}
          {groups.allDay.length > 0 && (
            <div data-testid="timeline-all-day" className="space-y-1.5">
              {groups.allDay.map((o) => (
                <TimelineEventRow
                  key={o.key}
                  account={account}
                  occurrence={o}
                  done={isDone(o)}
                  variant="allDay"
                  timeLabel={t("real.home.timeline.allDay")}
                  zone={zone}
                  onToggleDone={onToggleDone}
                  onOpenDetails={onOpenDetails}
                  onOpenSettings={onOpenSettings}
                />
              ))}
            </div>
          )}

          {/* Happening now */}
          {groups.now.length > 0 && (
            <div data-testid="timeline-now" className="space-y-2">
              {groups.now.map((o) => (
                <TimelineEventRow
                  key={o.key}
                  account={account}
                  occurrence={o}
                  done={isDone(o)}
                  variant="now"
                  badgeLabel={t("real.home.timeline.now")}
                  timeLabel={`${formatTime24(o.start, zone)}–${formatTime24(o.end, zone)}`}
                  zone={zone}
                  onToggleDone={onToggleDone}
                  onOpenDetails={onOpenDetails}
                  onOpenSettings={onOpenSettings}
                />
              ))}
            </div>
          )}

          {/* Next event with live "in X min" label */}
          {groups.next && (
            <div data-testid="timeline-next">
              <TimelineEventRow
                account={account}
                occurrence={groups.next.occurrence}
                done={isDone(groups.next.occurrence)}
                variant="next"
                badgeLabel={`${t("real.home.timeline.next")} · ${formatInCountdown(groups.next.startsInMs, t)}`}
                timeLabel={formatTime24(groups.next.occurrence.start, zone)}
                zone={zone}
                onToggleDone={onToggleDone}
                onOpenDetails={onOpenDetails}
                onOpenSettings={onOpenSettings}
              />
            </div>
          )}

          {/* Rest of today */}
          {groups.later.length > 0 && (
            <div data-testid="timeline-later" className="space-y-1">
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
                {t("real.home.timeline.later")}
              </p>
              <div className="divide-y divide-hairline">
                {groups.later.map((o) => (
                  <TimelineEventRow
                    key={o.key}
                    account={account}
                    occurrence={o}
                    done={isDone(o)}
                    variant="standard"
                    timeLabel={formatTime24(o.start, zone)}
                    zone={zone}
                    onToggleDone={onToggleDone}
                    onOpenDetails={onOpenDetails}
                    onOpenSettings={onOpenSettings}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Earlier today (collapsed by default) */}
          {groups.earlier.length > 0 && (
            <div data-testid="timeline-earlier" className="border-t border-hairline pt-2">
              <button
                type="button"
                data-testid="earlier-today-toggle"
                aria-expanded={showEarlier}
                onClick={() => setShowEarlier((prev) => !prev)}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-1 text-left text-xs font-bold uppercase tracking-[0.08em] text-muted-foreground"
              >
                <span>
                  {t("real.home.timeline.earlier")} ({groups.earlier.length})
                </span>
                <ChevronDown
                  className={cn("size-4 transition-transform", showEarlier && "rotate-180")}
                  aria-hidden
                />
              </button>
              {showEarlier && (
                <div className="mt-1 divide-y divide-hairline">
                  {groups.earlier.map((o) => (
                    <TimelineEventRow
                      key={o.key}
                      account={account}
                      occurrence={o}
                      done={isDone(o)}
                      variant="earlier"
                      passed={!isDone(o)}
                      timeLabel={formatTime24(o.start, zone)}
                      zone={zone}
                      onToggleDone={onToggleDone}
                      onOpenDetails={onOpenDetails}
                      onOpenSettings={onOpenSettings}
                    />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Future days in Family mode */}
          {groups.upcoming.length > 0 && (
            <div
              data-testid="timeline-upcoming"
              className="space-y-1 border-t border-hairline pt-2.5"
            >
              <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted-foreground">
                {t("real.home.timeline.upcoming")}
              </p>
              <div className="divide-y divide-hairline">
                {groups.upcoming.map((o) => {
                  const dayLabel = localizedDate(o.date, lang, {
                    weekday: "short",
                    day: "numeric",
                    month: "short",
                  });
                  return (
                    <TimelineEventRow
                      key={o.key}
                      account={account}
                      occurrence={o}
                      done={isDone(o)}
                      variant="standard"
                      timeLabel={o.event.all_day ? t("cal.allDay") : formatTime24(o.start, zone)}
                      subtitlePrefix={dayLabel}
                      zone={zone}
                      onToggleDone={onToggleDone}
                      onOpenDetails={onOpenDetails}
                      onOpenSettings={onOpenSettings}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
});

function TimelineEventRow({
  account,
  occurrence,
  done,
  variant,
  badgeLabel,
  timeLabel,
  subtitlePrefix,
  passed = false,
  onToggleDone,
  onOpenDetails,
  onOpenSettings,
}: {
  account: AccountData;
  occurrence: Occurrence;
  done: boolean;
  variant: "allDay" | "now" | "next" | "standard" | "earlier";
  badgeLabel?: string;
  timeLabel: string;
  subtitlePrefix?: string;
  passed?: boolean;
  zone: string;
  onToggleDone: (occ: Occurrence, nextDone: boolean) => void;
  onOpenDetails: (occ: Occurrence) => void;
  onOpenSettings: (occ: Occurrence) => void;
}) {
  const { t } = useT();
  const editable = canEditHomeEvent(occurrence.event, account);
  const reduced = isReducedMotion();
  const [holding, setHolding] = useState(false);

  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);

  const clearHold = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
    setHolding(false);
  };

  useEffect(() => clearHold, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const x = Number.isFinite(e.clientX) ? e.clientX : 0;
    const y = Number.isFinite(e.clientY) ? e.clientY : 0;
    startPosRef.current = { x, y };
    suppressClickRef.current = false;
    if (!editable) return;

    setHolding(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      suppressClickRef.current = true;
      setHolding(false);
      if (!reduced && typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
        try {
          navigator.vibrate(15);
        } catch {
          // Ignore unsupported vibrate calls
        }
      }
      onOpenSettings(occurrence);
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!startPosRef.current) return;
    const x = Number.isFinite(e.clientX) ? e.clientX : startPosRef.current.x;
    const y = Number.isFinite(e.clientY) ? e.clientY : startPosRef.current.y;
    const dx = x - startPosRef.current.x;
    const dy = y - startPosRef.current.y;
    if (Math.hypot(dx, dy) > HOLD_MOVE_CANCEL_PX) {
      suppressClickRef.current = true;
      clearHold();
    }
  };

  const handleBodyClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    onOpenDetails(occurrence);
  };

  const isFeatured = variant === "now" || variant === "next";
  const barTone = categoryBarClass(occurrence.event.category);

  return (
    <div
      data-testid={`timeline-row-${occurrence.key}`}
      data-done={done ? "true" : "false"}
      data-passed={passed ? "true" : "false"}
      className={cn(
        "relative flex items-center gap-2 overflow-hidden transition-[opacity,transform] duration-150",
        variant === "allDay" && "rounded-[14px] bg-mint/45 px-2.5 py-2",
        variant === "now" && "rounded-[16px] bg-mint/55 px-2.5 py-3 ring-1 ring-forest/20",
        variant === "next" && "rounded-[16px] bg-surface px-2.5 py-3",
        (variant === "standard" || variant === "earlier") && "py-2",
        done && "opacity-55",
        !done && passed && "opacity-75",
        holding && !reduced && "scale-[0.98]",
      )}
    >
      {/* Visual hold progress indicator */}
      {editable && (
        <span
          aria-hidden
          data-holding={holding ? "true" : "false"}
          className={cn(
            "pointer-events-none absolute inset-x-0 bottom-0 h-1 origin-left bg-forest/35",
            holding ? "opacity-100" : "opacity-0",
          )}
          style={{
            transform: holding ? "scaleX(1)" : "scaleX(0)",
            transitionProperty: "transform, opacity",
            transitionDuration: holding && !reduced ? `${LONG_PRESS_MS}ms, 120ms` : "120ms",
            transitionTimingFunction: "linear, ease",
          }}
        />
      )}

      {/* 44px round completion circle */}
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={t("real.home.markDoneAria").replace("{title}", occurrence.event.title)}
        data-testid={`event-done-toggle-${occurrence.key}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggleDone(occurrence, !done);
        }}
        onKeyDown={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            onToggleDone(occurrence, !done);
          }
        }}
        className="inline-flex size-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span
          className={cn(
            "inline-flex size-6 items-center justify-center rounded-full border-2 transition-colors",
            done
              ? cn("border-forest bg-forest text-white", !reduced && "pop-in")
              : "border-muted-foreground/45 bg-white text-transparent",
          )}
        >
          <Check className="size-3.5" strokeWidth={2.75} aria-hidden />
        </span>
      </button>

      {/* Main row button: short tap opens details, 1200ms hold opens EventEditor if permitted */}
      <button
        type="button"
        data-testid={`event-body-${occurrence.key}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={clearHold}
        onPointerCancel={clearHold}
        onPointerLeave={clearHold}
        onContextMenu={(e) => {
          if (editable) e.preventDefault();
        }}
        onClick={handleBodyClick}
        className="flex min-h-11 min-w-0 flex-1 touch-pan-y items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent"
      >
        <span
          className={cn(
            "w-1 shrink-0 rounded-full",
            isFeatured ? "h-10 w-1.5" : variant === "allDay" ? "h-6" : "h-8",
            barTone,
          )}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          {badgeLabel && (
            <p className="mb-0.5 text-[11px] font-bold uppercase tracking-[0.06em] text-forest">
              {badgeLabel}
            </p>
          )}
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {variant !== "allDay" && (
              <span className="shrink-0 text-[13px] font-bold tabular-nums text-ink">
                {timeLabel}
              </span>
            )}
            {variant === "allDay" && (
              <span className="shrink-0 rounded-full bg-forest/10 px-2 py-0.5 text-[11px] font-bold text-forest">
                {timeLabel}
              </span>
            )}
            <span
              data-done={done ? "true" : "false"}
              className={cn(
                "strike min-w-0 break-words font-semibold text-ink",
                isFeatured ? "text-[16px] font-bold" : "text-[14px]",
                !done && passed && "text-muted-foreground",
              )}
            >
              {occurrence.event.title}
            </span>
          </div>
          {(subtitlePrefix || occurrence.event.location_text) && (
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              {[subtitlePrefix, occurrence.event.location_text].filter(Boolean).join(" · ")}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!done && passed && (
            <span
              data-testid={`event-passed-badge-${occurrence.key}`}
              className="rounded-full bg-surface-strong px-2 py-0.5 text-[11px] font-semibold text-muted-foreground"
            >
              {t("real.home.timeline.passed")}
            </span>
          )}
          {isFeatured && !passed && <EventBadge category={occurrence.event.category} />}
        </div>
      </button>

      {/* Discoverability "..." button for editors */}
      {editable && (
        <button
          type="button"
          data-testid={`event-settings-btn-${occurrence.key}`}
          aria-label={t("real.home.eventSettingsAria").replace("{title}", occurrence.event.title)}
          onClick={(e) => {
            e.stopPropagation();
            onOpenSettings(occurrence);
          }}
          className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent"
        >
          <MoreHorizontal className="size-4" strokeWidth={2} aria-hidden />
        </button>
      )}
    </div>
  );
}
