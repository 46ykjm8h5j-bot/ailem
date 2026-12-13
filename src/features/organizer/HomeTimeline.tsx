import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, MoreHorizontal, X } from "lucide-react";
import type { AccountData } from "@/features/account/functions";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import { localizedDate } from "@/lib/calendar";
import { dayPart } from "@/lib/greeting";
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
  getTodayHeaderStatus,
  isHomeHintDismissed,
  type DoneEntry,
} from "./homeEvents";
import { dayInZone, localFields, type Occurrence } from "./time";

function isReducedMotion(): boolean {
  return (
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function stickerForDayPart(part: ReturnType<typeof dayPart>): string {
  switch (part) {
    case "morning":
      return "sprout";
    case "afternoon":
      return "clover";
    case "evening":
      return "house";
    case "night":
      return "sleep";
  }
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
  headerRight,
  afterHeaderSlot,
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
  headerRight?: ReactNode;
  afterHeaderSlot?: ReactNode;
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
  const localHour = useMemo(() => {
    const hh = Number.parseInt(
      localFields(new Date(nowMs).toISOString(), zone).time.slice(0, 2),
      10,
    );
    return Number.isFinite(hh) ? hh : new Date(nowMs).getHours();
  }, [nowMs, zone]);

  const groups = useMemo(
    () => classifyTimelineOccurrences(occurrences, { nowMs, today: activeToday, zone }),
    [occurrences, nowMs, activeToday, zone],
  );

  const memberId = account.membership?.id ?? account.profile?.id ?? "self";
  const headerStatus = useMemo(() => getTodayHeaderStatus(groups), [groups]);
  const hasEditable = occurrences.some((o) => canEditHomeEvent(o.event, account));
  const isDone = (o: Occurrence) => Boolean(doneMap[getDoneKey(memberId, o.event.id, o.date)]);

  const heroNow = groups.now[0] ?? null;
  const heroNext = !heroNow ? groups.next : null;
  const heroOccurrence = heroNow ?? heroNext?.occurrence ?? null;
  const extraNow = heroNow ? groups.now.slice(1) : [];
  const remainingLater =
    heroNow && groups.next ? [groups.next.occurrence, ...groups.later] : groups.later;
  const hasRemainingRows =
    extraNow.length > 0 ||
    groups.allDay.length > 0 ||
    remainingLater.length > 0 ||
    groups.upcoming.length > 0;
  const nothingRemainsToday = headerStatus.remainingCount === 0;
  const currentDayPart = dayPart(localHour);

  const shortDate = useMemo(
    () => localizedDate(activeToday, lang, { day: "numeric", month: "short" }),
    [activeToday, lang],
  );

  const countLabel =
    headerStatus.kind === "count"
      ? t("real.home.remainingCount").replace("{n}", String(headerStatus.remainingCount))
      : headerStatus.kind === "all_done"
        ? t("real.home.allDone")
        : "";

  return (
    <section data-testid="home-timeline-section" aria-label={sectionTitle} className="space-y-3">
      <div className="flex min-h-10 flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          <h2 className="text-[20px] font-semibold leading-tight tracking-[-0.02em] text-ink">
            {sectionTitle}
          </h2>
          <span className="text-[13px] font-medium text-muted-foreground">{shortDate}</span>
          {countLabel && (
            <span
              data-testid="home-timeline-count"
              className="text-[13px] font-medium text-muted-foreground"
            >
              · {countLabel}
            </span>
          )}
        </div>
        {headerRight ? (
          <div className="shrink-0">{headerRight}</div>
        ) : (
          <button
            type="button"
            onClick={onSeeAll}
            className="pressable min-h-11 shrink-0 rounded-full px-2.5 text-sm font-semibold text-forest"
          >
            {t("home.seeAll")}
          </button>
        )}
      </div>

      {afterHeaderSlot}

      {hasEditable && !holdHintDismissed && (
        <div
          data-testid="home-hold-edit-hint"
          className="flex items-center justify-between gap-2 rounded-[14px] bg-surface px-3 py-1.5 text-xs text-muted-foreground"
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
          className="flex items-center justify-between gap-2 rounded-[14px] bg-mint px-3 py-1.5 text-xs font-medium text-forest"
        >
          <span>{t("real.home.deviceDoneNote")}</span>
          <button
            type="button"
            aria-label={t("real.home.dismiss")}
            onClick={onDismissDeviceNote}
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-full text-forest/80 hover:bg-surface-strong"
          >
            <X className="size-3.5" aria-hidden />
          </button>
        </div>
      )}

      {/* HERO CARD: happening now, next event, or calm empty card */}
      {heroNow && (
        <div data-testid="timeline-now">
          <TimelineEventRow
            account={account}
            occurrence={heroNow}
            done={isDone(heroNow)}
            variant="heroNow"
            badgeLabel={t("real.home.timeline.nowUntil").replace(
              "{time}",
              formatTime24(heroNow.end, zone),
            )}
            timeLabel={`${formatTime24(heroNow.start, zone)}–${formatTime24(heroNow.end, zone)}`}
            zone={zone}
            onToggleDone={onToggleDone}
            onOpenDetails={onOpenDetails}
            onOpenSettings={onOpenSettings}
          />
        </div>
      )}

      {heroNext && (
        <div data-testid="timeline-next">
          <TimelineEventRow
            account={account}
            occurrence={heroNext.occurrence}
            done={isDone(heroNext.occurrence)}
            variant="heroNext"
            badgeLabel={formatInCountdown(heroNext.startsInMs, t)}
            timeLabel={formatTime24(heroNext.occurrence.start, zone)}
            zone={zone}
            onToggleDone={onToggleDone}
            onOpenDetails={onOpenDetails}
            onOpenSettings={onOpenSettings}
          />
        </div>
      )}

      {nothingRemainsToday && (
        <div
          data-testid="home-timeline-empty"
          className="flex items-center gap-3 rounded-[20px] border border-hairline bg-card p-4 shadow-soft"
        >
          <Sticker name={stickerForDayPart(currentDayPart)} size={32} className="shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium leading-snug text-ink">
              {t(`real.home.emptyEvents.${currentDayPart}`)}
            </p>
            <button
              type="button"
              data-testid="home-empty-add-event"
              onClick={onAddEvent}
              className="pressable mt-1 inline-flex min-h-11 items-center px-0 text-sm font-semibold text-forest"
            >
              + {t("real.home.addEvent")}
            </button>
          </div>
        </div>
      )}

      {/* Remaining events today + future days in Family mode */}
      {hasRemainingRows && (
        <div className="space-y-3 rounded-[20px] border border-hairline bg-card p-4 shadow-soft">
          {extraNow.length > 0 && (
            <div data-testid="timeline-now-extra" className="space-y-2">
              {extraNow.map((o) => (
                <TimelineEventRow
                  key={o.key}
                  account={account}
                  occurrence={o}
                  done={isDone(o)}
                  variant="standard"
                  badgeLabel={t("real.home.timeline.nowUntil").replace(
                    "{time}",
                    formatTime24(o.end, zone),
                  )}
                  timeLabel={`${formatTime24(o.start, zone)}–${formatTime24(o.end, zone)}`}
                  zone={zone}
                  onToggleDone={onToggleDone}
                  onOpenDetails={onOpenDetails}
                  onOpenSettings={onOpenSettings}
                />
              ))}
            </div>
          )}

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

          {remainingLater.length > 0 && (
            <div data-testid="timeline-later" className="space-y-1">
              <p className="text-[12px] font-semibold text-muted-foreground">
                {t("real.home.timeline.later")}
              </p>
              <div className="divide-y divide-hairline">
                {remainingLater.map((o) => (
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

          {groups.upcoming.length > 0 && (
            <div
              data-testid="timeline-upcoming"
              className="space-y-1 border-t border-hairline pt-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[12px] font-semibold text-muted-foreground">
                  {t("real.home.timeline.upcoming")}
                </p>
                {headerRight && (
                  <button
                    type="button"
                    onClick={onSeeAll}
                    className="pressable min-h-9 rounded-full px-2 text-xs font-semibold text-forest"
                  >
                    {t("home.seeAll")}
                  </button>
                )}
              </div>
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

      {/* Earlier today always at the very end, collapsed by default */}
      {groups.earlier.length > 0 && (
        <div
          data-testid="timeline-earlier"
          className="rounded-[18px] border border-hairline bg-surface px-3.5 py-1"
        >
          <button
            type="button"
            data-testid="earlier-today-toggle"
            aria-expanded={showEarlier}
            onClick={() => setShowEarlier((prev) => !prev)}
            className="flex min-h-11 w-full items-center justify-between gap-2 text-left text-xs font-semibold text-muted-foreground"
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
            <div className="mt-1 divide-y divide-hairline border-t border-hairline">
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

      {headerRight &&
        (heroOccurrence || groups.allDay.length > 0) &&
        groups.upcoming.length === 0 && (
          <div className="flex justify-end">
            <button
              type="button"
              onClick={onSeeAll}
              className="pressable min-h-9 rounded-full px-2 text-xs font-semibold text-forest"
            >
              {t("home.seeAll")}
            </button>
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
  variant: "allDay" | "heroNow" | "heroNext" | "standard" | "earlier";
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

  const isHero = variant === "heroNow" || variant === "heroNext";
  const barTone = categoryBarClass(occurrence.event.category);

  return (
    <div
      data-testid={`timeline-row-${occurrence.key}`}
      data-done={done ? "true" : "false"}
      data-passed={passed ? "true" : "false"}
      className={cn(
        "relative flex items-center gap-2 overflow-hidden transition-[opacity,transform] duration-150",
        variant === "allDay" && "rounded-[14px] bg-mint/65 px-2.5 py-2",
        variant === "heroNow" &&
          "rounded-[22px] border border-forest/20 bg-gradient-to-br from-mint via-mint/70 to-card px-3 py-3.5 shadow-soft",
        variant === "heroNext" &&
          "rounded-[22px] border border-hairline bg-gradient-to-br from-mint/75 via-surface to-card px-3 py-3.5 shadow-soft",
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
              ? cn("border-forest bg-forest text-primary-foreground", !reduced && "pop-in")
              : "border-muted-foreground/45 bg-card text-transparent",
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
            isHero ? "w-1.5 self-stretch" : variant === "allDay" ? "h-6" : "h-8",
            barTone,
          )}
          aria-hidden
        />
        <div className="min-w-0 flex-1">
          {isHero ? (
            <>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-[16px] font-extrabold tabular-nums text-ink">
                  {timeLabel}
                </span>
                {badgeLabel && (
                  <span className="text-[12px] font-bold text-forest">{badgeLabel}</span>
                )}
              </div>
              <p
                data-done={done ? "true" : "false"}
                className="strike mt-0.5 min-w-0 break-words text-[17px] font-bold leading-snug text-ink"
              >
                {occurrence.event.title}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <EventBadge category={occurrence.event.category} />
                {occurrence.event.location_text && (
                  <span className="min-w-0 truncate text-xs text-muted-foreground">
                    {occurrence.event.location_text}
                  </span>
                )}
              </div>
            </>
          ) : (
            <>
              {badgeLabel && (
                <p className="mb-0.5 text-[11px] font-bold text-forest">{badgeLabel}</p>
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
                    "strike min-w-0 break-words text-[14px] font-semibold text-ink",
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
            </>
          )}
        </div>

        {!isHero && !done && passed && (
          <span
            data-testid={`event-passed-badge-${occurrence.key}`}
            className="shrink-0 rounded-full bg-surface-strong px-2 py-0.5 text-[11px] font-semibold text-muted-foreground"
          >
            {t("real.home.timeline.passed")}
          </span>
        )}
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
