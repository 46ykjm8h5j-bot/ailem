import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  addDays,
  addMonths,
  parseISO,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  differenceInCalendarDays,
} from "date-fns";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  X,
  CalendarDays,
  Gift,
  CheckSquare,
  TriangleAlert,
  Lock,
} from "lucide-react";
import { Avatar, Button, IconButton, SegmentedControl, Skeleton } from "./primitives";
import {
  AddEvent,
  CalendarSheet,
  CategoryBadge,
  categoryIcons,
  categoryTones,
  EventDetails,
  EventRow,
  QuickAdd,
  SampleLabel,
} from "./CalendarParts";
import { useT } from "@/i18n";
import {
  calendarEvents,
  calendarInitialDate,
  calendarSummary,
  family,
  type CalendarEvent,
} from "@/lib/sampleData";
import {
  dateKey,
  filterCalendarEvents,
  localizedDate,
  localizedTime,
  overlappingEvents,
  weekDates,
  type CalendarView,
} from "@/lib/calendar";
import { cn } from "@/lib/utils";

type Sheet = "quick" | "add" | "conflict" | null;
export function CalendarScreen({ active }: { active: boolean }) {
  const { t, lang } = useT();
  const [selected, setSelected] = useState(calendarInitialDate);
  const [view, setView] = useState<CalendarView>("day");
  const [member, setMember] = useState("all");
  const [done, setDone] = useState<string[]>([]);
  const [event, setEvent] = useState<CalendarEvent | null>(null);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [summary, setSummary] = useState(true);
  const [dismissing, setDismissing] = useState(false);
  const [busy, setBusy] = useState(true);
  const [toast, setToast] = useState<"preview" | "saved" | null>(null);
  const [pull, setPull] = useState(0);
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const loaded = useRef(false);
  const root = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const later = (callback: () => void, ms: number) => {
    timers.current.push(setTimeout(callback, ms));
  };
  useEffect(() => {
    if (!active || loaded.current) return;
    loaded.current = true;
    const id = setTimeout(() => setBusy(false), 800);
    return () => clearTimeout(id);
  }, [active]);
  // If a tab switch interrupts the first skeleton, finish it on return.
  useEffect(() => {
    if (active && loaded.current && busy) {
      const id = setTimeout(() => setBusy(false), 800);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [active, busy]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const filtered = filterCalendarEvents(calendarEvents, member).sort(
    (a, b) => a.date.localeCompare(b.date) || a.start - b.start,
  );
  const dates = weekDates(selected);
  const dayEvents = filtered.filter((e) => e.date === selected);
  const visibleEvents =
    view === "day" || view === "month" ? dayEvents : filtered.filter((e) => dates.includes(e.date));
  const conflicts = overlappingEvents(visibleEvents.filter((e) => !done.includes(e.id)));
  const notify = (kind: "preview" | "saved") => {
    setToast(kind);
    later(() => setToast(null), 3000);
  };
  const move = (direction: number) =>
    setSelected(
      dateKey(
        view === "month"
          ? addMonths(parseISO(selected), direction)
          : addDays(parseISO(selected), direction * (view === "day" ? 1 : 7)),
      ),
    );
  const refresh = () => {
    setBusy(true);
    later(() => setBusy(false), 800);
  };
  const rows = (items: CalendarEvent[]) => (
    <>
      {items.length === 0 && (
        <p className="py-8 text-center text-sm text-muted-foreground">{t("cal.empty")}</p>
      )}
      <div className="divide-y divide-hairline">
        {items
          .filter((e) => !done.includes(e.id))
          .map((e) => (
            <EventRow key={e.id} event={e} done={false} onClick={() => setEvent(e)} />
          ))}
      </div>
      {items.some((e) => done.includes(e.id)) && (
        <div className="scope-in mt-4">
          <h3 className="flex items-center justify-between text-sm font-bold text-forest">
            {t("cal.done")}
            <SampleLabel />
          </h3>
          {items
            .filter((e) => done.includes(e.id))
            .map((e) => (
              <EventRow key={e.id} event={e} done onClick={() => setEvent(e)} />
            ))}
        </div>
      )}
    </>
  );
  return (
    <div
      ref={root}
      className="calendar-screen relative min-h-full px-5 pb-24 pt-2"
      onTouchStart={(e) => {
        touch.current =
          (root.current?.closest(".tab-panel")?.scrollTop ?? 0) === 0 && !busy
            ? (e.touches[0]?.clientY ?? null)
            : null;
      }}
      onTouchMove={(e) => {
        if (touch.current !== null)
          setPull(
            Math.max(
              0,
              Math.min(100, ((e.touches[0]?.clientY ?? touch.current) - touch.current) * 0.5),
            ),
          );
      }}
      onTouchEnd={() => {
        if (pull >= 64) refresh();
        touch.current = null;
        setPull(0);
      }}
      onTouchCancel={() => {
        touch.current = null;
        setPull(0);
      }}
    >
      {pull > 0 && (
        <div className="flex justify-center py-2 text-forest">
          <RefreshCw className="size-5" aria-label={t("home.refreshing")} />
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="rounded-full bg-pastel-peach px-3 py-1 text-[10px] font-semibold text-ink">
          {t("design.preview")}
        </span>
        <SampleLabel />
      </div>
      <div className="mb-4 mt-4 flex items-center justify-between gap-1">
        <h1 className="min-w-0 break-words text-[23px] font-extrabold capitalize leading-tight text-ink">
          {localizedDate(selected, lang, { month: "long", year: "numeric" })}
        </h1>
        <div className="flex shrink-0">
          <IconButton
            icon={ChevronLeft}
            label={t("cal.prev")}
            onClick={() => move(-1)}
            className="bg-transparent shadow-none"
          />
          <IconButton
            icon={ChevronRight}
            label={t("cal.next")}
            onClick={() => move(1)}
            className="bg-transparent shadow-none"
          />
        </div>
      </div>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-xs capitalize text-muted-foreground">
          {localizedDate(selected, lang, { weekday: "long", day: "numeric", month: "short" })}
        </p>
        <Button
          variant="soft"
          className="min-h-11 px-4 text-xs"
          onClick={() => setSelected(dateKey(new Date()))}
        >
          {t("cal.today")}
        </Button>
      </div>
      <SegmentedControl
        value={view}
        onChange={setView}
        options={(["day", "week", "month", "agenda"] as const).map((value) => ({
          value,
          label: t(`cal.${value}`),
        }))}
      />
      {(view === "day" || view === "week") && (
        <div className="no-scrollbar -mx-5 mt-5 overflow-x-auto px-5">
          <div className="grid min-w-[320px] grid-cols-7 gap-1">
            {dates.map((date) => (
              <Button
                key={date}
                variant="soft"
                aria-pressed={selected === date}
                aria-label={localizedDate(date, lang, {
                  weekday: "long",
                  day: "numeric",
                  month: "long",
                })}
                onClick={() => setSelected(date)}
                className={cn(
                  "min-h-[76px] flex-col gap-1 rounded-full px-1 text-ink",
                  selected === date
                    ? "bg-forest text-primary-foreground shadow-soft"
                    : "bg-transparent",
                )}
              >
                <span className="text-[10px] font-medium capitalize">
                  {localizedDate(date, lang, { weekday: "short" })}
                </span>
                <span className="text-[17px] font-bold">
                  {localizedDate(date, lang, { day: "numeric" })}
                </span>
                <span
                  className={cn(
                    "size-1 rounded-full",
                    filtered.some((e) => e.date === date)
                      ? selected === date
                        ? "bg-primary-foreground"
                        : "bg-accent"
                      : "bg-transparent",
                  )}
                />
              </Button>
            ))}
          </div>
        </div>
      )}
      <div className="no-scrollbar -mx-5 my-5 flex gap-2 overflow-x-auto px-5 pb-1">
        <Button
          variant="soft"
          aria-pressed={member === "all"}
          onClick={() => setMember("all")}
          className={cn(
            "shrink-0 px-3 text-xs",
            member !== "all" && "bg-white text-muted-foreground",
          )}
          icon={CalendarDays}
        >
          {t("cal.all")}
        </Button>
        {family.map((p) => (
          <Button
            variant="soft"
            key={p.id}
            aria-pressed={member === p.id}
            onClick={() => setMember(p.id)}
            className={cn(
              "shrink-0 px-3 text-xs",
              member !== p.id && "bg-white text-muted-foreground",
            )}
          >
            <Avatar initials={p.initials} tone={p.tone} size={26} />
            {p.name}
          </Button>
        ))}
      </div>
      {busy ? (
        <div role="status" aria-label={t("home.loading")} className="space-y-4 py-3">
          <Skeleton className="h-12 w-3/4" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <div key={view} className="scope-in">
          {conflicts.length > 0 && (
            <div className="mb-5 flex items-center gap-2 rounded-2xl bg-pastel-peach p-3">
              <TriangleAlert className="size-5 shrink-0 text-ink" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-ink">{t("cal.overlap")}</p>
                <SampleLabel />
              </div>
              <Button
                variant="soft"
                onClick={() => setSheet("conflict")}
                className="shrink-0 bg-white px-3 text-xs text-ink"
              >
                {t("cal.review")}
              </Button>
            </div>
          )}
          {view === "month" && (
            <MonthGrid selected={selected} events={filtered} onSelect={setSelected} />
          )}
          {view === "week" ? (
            <WeekGrid dates={dates} events={visibleEvents} done={done} onEvent={setEvent} />
          ) : view === "agenda" ? (
            <div>
              {dates
                .filter((date) => filtered.some((e) => e.date === date))
                .map((date) => (
                  <section key={date} className="mb-5">
                    <h2 className="flex items-center justify-between border-b border-hairline pb-2 text-sm font-bold capitalize text-ink">
                      {localizedDate(date, lang, {
                        weekday: "long",
                        day: "numeric",
                        month: "short",
                      })}
                      <SampleLabel />
                    </h2>
                    {rows(filtered.filter((e) => e.date === date))}
                  </section>
                ))}
              {visibleEvents.length === 0 && rows([])}
            </div>
          ) : (
            <section className="mt-4">
              <h2 className="flex items-center justify-between text-sm font-bold capitalize text-ink">
                {localizedDate(selected, lang, { weekday: "long", day: "numeric", month: "short" })}
                <SampleLabel />
              </h2>
              {rows(dayEvents)}
            </section>
          )}
          {summary && (
            <section
              className={cn(
                "calendar-summary mt-6 rounded-3xl bg-surface p-4 shadow-soft",
                dismissing && "calendar-dismiss",
              )}
            >
              <div className="flex items-center justify-between">
                <div>
                  <SampleLabel />
                  <h2 className="mt-1 text-[16px] font-extrabold text-ink">{t("cal.summary")}</h2>
                </div>
                <IconButton
                  icon={X}
                  label={t("cal.dismiss")}
                  className="shrink-0 bg-transparent shadow-none"
                  onClick={() => {
                    setDismissing(true);
                    later(() => setSummary(false), 220);
                  }}
                />
              </div>
              <div className="mt-4 grid grid-cols-2 gap-x-3 gap-y-5">
                {[
                  {
                    key: "lastWeek",
                    value: calendarSummary.lastWeek,
                    icon: CalendarDays,
                    unit: "eventsCount",
                  },
                  {
                    key: "nextWeek",
                    value: calendarSummary.nextWeek,
                    icon: CalendarDays,
                    unit: "eventsCount",
                  },
                  { key: "birthdays", value: calendarSummary.birthdays, icon: Gift, unit: null },
                  {
                    key: "tasks",
                    value: calendarSummary.tasks,
                    icon: CheckSquare,
                    unit: "tasksCount",
                  },
                ].map(({ key, value, icon: Icon, unit }) => (
                  <div key={key}>
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Icon className="size-3.5" aria-hidden />
                      {t(`cal.${key}` as "cal.lastWeek")}
                    </div>
                    <p className="mt-1 text-sm font-bold text-ink">
                      {unit
                        ? t(`cal.${unit}` as "cal.eventsCount").replace("{n}", String(value))
                        : String(value)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}
          <p className="mt-5 text-[10px] leading-relaxed text-muted-foreground">
            {t("home.resetNote")}
          </p>
        </div>
      )}
      {mounted &&
        active &&
        createPortal(
          <div className="calendar-add-dock">
            <IconButton
              icon={Plus}
              label={t("cal.quick")}
              className="size-14 bg-forest text-primary-foreground shadow-float"
              onClick={() => setSheet("quick")}
            />
          </div>,
          document.body,
        )}
      {toast &&
        mounted &&
        createPortal(
          <div
            role="status"
            className="calendar-toast toast-in rounded-2xl bg-ink px-4 py-3 text-center text-xs font-semibold text-primary-foreground shadow-float"
          >
            {t(toast === "saved" ? "cal.toast" : "design.preview")}
          </div>,
          document.body,
        )}
      {event && (
        <EventDetails
          key={event.id}
          event={event}
          done={done.includes(event.id)}
          onDone={() =>
            setDone((prev) =>
              prev.includes(event.id) ? prev.filter((id) => id !== event.id) : [...prev, event.id],
            )
          }
          onClose={() => setEvent(null)}
          preview={() => notify("preview")}
        />
      )}
      {sheet === "quick" && (
        <QuickAdd
          onClose={() => setSheet(null)}
          onEvent={() => setSheet("add")}
          preview={() => notify("preview")}
        />
      )}
      {sheet === "add" && (
        <AddEvent
          date={selected}
          onClose={() => setSheet(null)}
          onSave={() => {
            setSheet(null);
            notify("saved");
          }}
        />
      )}
      {sheet === "conflict" && (
        <CalendarSheet open title={t("cal.overlap")} onClose={() => setSheet(null)}>
          <p className="mb-3 text-xs text-muted-foreground">{t("design.preview")}</p>
          {conflicts.map((e) => (
            <EventRow
              key={e.id}
              event={e}
              done={false}
              onClick={() => {
                setSheet(null);
                setEvent(e);
              }}
            />
          ))}
          <div className="mt-4 space-y-4 border-t border-hairline pt-4">
            <p className="text-sm text-ink">{t("cal.suggestion1")}</p>
            <p className="text-sm text-ink">{t("cal.suggestion2")}</p>
          </div>
        </CalendarSheet>
      )}
    </div>
  );
}
function MonthGrid({
  selected,
  events,
  onSelect,
}: {
  selected: string;
  events: CalendarEvent[];
  onSelect: (date: string) => void;
}) {
  const { lang } = useT();
  const month = startOfMonth(parseISO(selected));
  const start = startOfWeek(month, { weekStartsOn: 1 });
  const count = Math.ceil((differenceInCalendarDays(endOfMonth(month), start) + 1) / 7) * 7;
  const dates = Array.from({ length: count }, (_, i) => dateKey(addDays(start, i)));
  return (
    <div>
      <div className="mb-1 grid grid-cols-7">
        {dates.slice(0, 7).map((date) => (
          <span key={date} className="text-center text-[10px] capitalize text-muted-foreground">
            {localizedDate(date, lang, { weekday: "short" })}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-1">
        {dates.map((date) => (
          <Button
            key={date}
            variant="soft"
            aria-pressed={date === selected}
            aria-label={localizedDate(date, lang, {
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
            onClick={() => onSelect(date)}
            className={cn(
              "min-h-12 flex-col gap-1 px-0 text-sm",
              date === selected ? "bg-forest text-primary-foreground" : "bg-transparent text-ink",
              date.slice(0, 7) !== selected.slice(0, 7) && "opacity-40",
            )}
          >
            <span>{localizedDate(date, lang, { day: "numeric" })}</span>
            <span className="flex h-1 gap-0.5">
              {events
                .filter((e) => e.date === date)
                .slice(0, 3)
                .map((e) => (
                  <span
                    key={e.id}
                    className={cn(
                      "size-1 rounded-full",
                      date === selected ? "bg-primary-foreground" : "bg-accent",
                    )}
                  />
                ))}
            </span>
          </Button>
        ))}
      </div>
    </div>
  );
}
function WeekGrid({
  dates,
  events,
  done,
  onEvent,
}: {
  dates: string[];
  events: CalendarEvent[];
  done: string[];
  onEvent: (event: CalendarEvent) => void;
}) {
  const { t, lang } = useT();
  const start = 8 * 60;
  const rowHeight = 72;
  return (
    <section>
      <div className="mb-3 flex justify-between text-sm font-bold text-ink">
        <span>{t("cal.week")}</span>
        <SampleLabel />
      </div>
      <div className="no-scrollbar -mx-5 overflow-x-auto px-5">
        <div className="w-[820px]">
          <div className="ml-12 grid grid-cols-7 border-b border-hairline pb-2">
            {dates.map((date) => (
              <div key={date} className="text-center text-xs capitalize text-ink">
                {localizedDate(date, lang, { weekday: "short", day: "numeric" })}
              </div>
            ))}
          </div>
          <div className="ml-12 grid grid-cols-7 border-b border-hairline">
            {dates.map((date) => (
              <div key={date} className="min-h-12 border-r border-hairline p-1">
                {events
                  .filter((e) => e.date === date && e.allDay)
                  .map((e) => (
                    <Button
                      variant="soft"
                      key={e.id}
                      className="min-h-11 w-full rounded-lg px-2 text-[10px]"
                      onClick={() => onEvent(e)}
                    >
                      <Gift className="size-3 shrink-0" />
                      {t(e.titleKey)}
                    </Button>
                  ))}
              </div>
            ))}
          </div>
          <div className="relative ml-12" style={{ height: 14 * rowHeight }}>
            {Array.from({ length: 14 }, (_, i) => (
              <div
                key={i}
                className="absolute inset-x-0 border-t border-hairline"
                style={{ top: i * rowHeight }}
              >
                <span className="absolute -left-12 -top-2 w-10 text-[10px] text-muted-foreground">
                  {localizedTime(start + i * 60, lang)}
                </span>
              </div>
            ))}
            <div className="absolute inset-0 grid grid-cols-7">
              {dates.map((date) => (
                <div key={date} className="relative border-r border-hairline">
                  {events
                    .filter((e) => e.date === date && !e.allDay)
                    .map((e) => {
                      const Icon = categoryIcons[e.category];
                      const collisions = events
                        .filter(
                          (other) =>
                            !other.allDay &&
                            other.date === date &&
                            other.start < e.end &&
                            e.start < other.end,
                        )
                        .sort((a, b) => a.start - b.start);
                      const lane = collisions.findIndex((other) => other.id === e.id);
                      return (
                        <Button
                          variant="soft"
                          key={e.id}
                          onClick={() => onEvent(e)}
                          className={cn(
                            "absolute min-h-11 flex-col items-start justify-start gap-1 overflow-hidden rounded-lg px-1.5 py-2 text-left",
                            categoryTones[e.category],
                            done.includes(e.id) && "opacity-60",
                          )}
                          style={{
                            top: ((e.start - start) / 60) * rowHeight,
                            height: Math.max(52, ((e.end - e.start) / 60) * rowHeight - 3),
                            left: `${(lane / collisions.length) * 100}%`,
                            width: `${100 / collisions.length}%`,
                          }}
                        >
                          <span className="flex items-center gap-1 text-[9px]">
                            <Icon className="size-3 shrink-0" />
                            {t(`cal.${e.category}`)}
                          </span>
                          <span
                            className={cn(
                              "w-full break-words text-[10px] font-bold leading-tight",
                              done.includes(e.id) && "line-through",
                            )}
                          >
                            {t(e.titleKey)}
                          </span>
                          <span className="text-[9px]">{localizedTime(e.start, lang)}</span>
                          {e.visibility === "private" && (
                            <span className="flex items-center gap-1 text-[9px]">
                              <Lock className="size-3" />
                              {t("cal.private")}
                            </span>
                          )}
                        </Button>
                      );
                    })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {Array.from(new Set(events.map((e) => e.category))).map((category) => (
          <CategoryBadge key={category} category={category} />
        ))}
      </div>
    </section>
  );
}
