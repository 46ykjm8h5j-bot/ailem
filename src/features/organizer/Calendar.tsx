import { useRef, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  CalendarDays,
  Dumbbell,
  GraduationCap,
  Users,
  HeartPulse,
  Home,
  Gift,
  Briefcase,
  MoreHorizontal,
  Pencil,
  Trash2,
  MapPin,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import {
  Button,
  IconButton,
  SegmentedControl,
  Skeleton,
  Toggle,
} from "@/components/ailem/primitives";
import type { AccountData } from "@/features/account/functions";
import { resolveMemberAvatarProps } from "@/features/profile/firebaseRepository";
import { MemberAvatar } from "@/features/profile/MemberAvatar";
import type { MapColor } from "@/features/profile/types";
import { useT } from "@/i18n";
import { localizedDate, calendarLocale, weekDates } from "@/lib/calendar";
import { cn } from "@/lib/utils";
import { organizerQuery, type LoadedEvent } from "./data";
import {
  addDate,
  addMonths,
  dateRange,
  expandEvent,
  instantRange,
  todayInZone,
  hasConflict,
  dayInZone,
  type Occurrence,
} from "./time";
import { EventEditor } from "./EventEditor";
import { QuickAdd } from "./QuickAdd";
import { ErrorNotice, DeleteConfirmation, useOrganizerAction } from "./Common";

const MEMBER_COLORS: readonly MapColor[] = ["mint", "sky", "coral", "amber", "forest", "rose"];
const PULL_TRIGGER = 64;

const isReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function EventBadge({ category }: { category: LoadedEvent["category"] }) {
  const { t } = useT();
  const icons = {
    sport: Dumbbell,
    school: GraduationCap,
    family: Users,
    health: HeartPulse,
    home: Home,
    celebration: Gift,
    work: Briefcase,
    other: MoreHorizontal,
  };
  const Icon = icons[category];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-mint px-2.5 py-1 text-xs font-semibold text-forest">
      <Icon className="size-3.5" aria-hidden />
      {t(category === "work" ? "m2.work" : `cal.${category}`)}
    </span>
  );
}

export function OccurrenceRow({
  occurrence,
  onClick,
  zone,
}: {
  occurrence: Occurrence;
  onClick: () => void;
  zone: string;
}) {
  const { t, lang } = useT();
  const formatter = new Intl.DateTimeFormat(calendarLocale[lang], {
    timeZone: zone,
    hour: "2-digit",
    minute: "2-digit",
  });
  return (
    <button
      type="button"
      className="pressable flex min-h-[72px] w-full items-center gap-3.5 border-b border-hairline py-3 text-left text-ink last:border-0"
      onClick={onClick}
    >
      <span className="h-10 w-1.5 shrink-0 rounded-full bg-forest" aria-hidden />
      <span className="w-14 shrink-0 text-[13px] font-bold tabular-nums text-ink">
        {occurrence.event.all_day ? t("cal.allDay") : formatter.format(new Date(occurrence.start))}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[15px] font-bold text-ink">
          {occurrence.event.title}
        </span>
        {occurrence.event.location_text && (
          <span className="mt-0.5 block truncate text-xs font-medium text-muted-foreground">
            {occurrence.event.location_text}
          </span>
        )}
      </span>
      <EventBadge category={occurrence.event.category} />
    </button>
  );
}

export function EventDetails({
  account,
  occurrence,
  event,
  onClose,
}: {
  account: AccountData;
  occurrence: Occurrence;
  event: LoadedEvent;
  onClose: () => void;
}) {
  const { t, lang } = useT();
  const [edit, setEdit] = useState(false);
  const [remove, setRemove] = useState(false);
  const op = useOrganizerAction(account.family?.id ?? "");
  const isAdult = account.membership?.role === "owner" || account.membership?.role === "adult";
  const creator = event.created_by === account.profile?.id;
  const manager =
    isAdult && (creator || (account.membership?.role === "owner" && event.visibility === "family"));
  const own = event.event_participants.find((p) => p.member_id === account.membership?.id);
  const completed = event.event_completions.find((c) => c.occurrence_date === occurrence.date);
  const canComplete =
    creator ||
    (Boolean(own) && (!completed || completed.completed_by_member_id === account.membership?.id));
  const date = localizedDate(occurrence.date, lang, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return (
    <>
      <BottomSheet open onClose={onClose} label={event.title}>
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 break-words text-2xl font-extrabold text-ink">{event.title}</h2>
          <EventBadge category={event.category} />
        </div>
        <p className="mt-3 text-sm text-muted-foreground">{date}</p>
        <p className="mt-2 text-sm text-ink">
          {event.all_day
            ? t("cal.allDay")
            : new Intl.DateTimeFormat(calendarLocale[lang], {
                timeZone: account.profile?.timezone ?? event.timezone,
                hour: "2-digit",
                minute: "2-digit",
              }).formatRange(new Date(occurrence.start), new Date(occurrence.end))}
        </p>
        {event.location_text && (
          <p className="mt-4 flex items-center gap-2 break-words text-sm">
            <MapPin className="size-4 shrink-0" />
            {event.location_text}
          </p>
        )}
        {event.description && (
          <p className="mt-4 whitespace-pre-wrap break-words text-sm">{event.description}</p>
        )}
        <p className="mt-4 text-xs text-muted-foreground">
          {t(
            event.visibility === "private"
              ? "m2.privateHelp"
              : event.visibility === "family"
                ? "m2.familyHelp"
                : "m2.selectedHelp",
          )}
        </p>
        {event.event_participants.length > 0 && (
          <div className="mt-5">
            <h3 className="text-sm font-semibold">{t("cal.participants")}</h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {event.event_participants.map((p) => (
                <span key={p.member_id} className="rounded-full bg-surface px-3 py-2 text-xs">
                  {account.members.find((m) => m.id === p.member_id)?.display_name}
                </span>
              ))}
            </div>
          </div>
        )}
        <div className="mt-5 flex min-h-11 items-center justify-between gap-3">
          <span>{t("m2.complete")}</span>
          <Toggle
            label={t("m2.complete")}
            checked={Boolean(completed)}
            disabled={!canComplete || op.pending}
            onChange={(v) =>
              void op.run("event_complete", event.id, { date: occurrence.date, value: v })
            }
          />
        </div>
        {own && (
          <fieldset className="mt-5">
            <legend className="mb-2 text-sm font-semibold">{t("m2.rsvp")}</legend>
            <div className="flex flex-wrap gap-2">
              {(["accepted", "maybe", "declined"] as const).map((response) => (
                <Button
                  key={response}
                  variant="soft"
                  aria-pressed={own.response === response}
                  disabled={op.pending}
                  className={
                    own.response === response
                      ? "bg-forest text-primary-foreground"
                      : "bg-surface text-ink"
                  }
                  onClick={() => void op.run("event_rsvp", event.id, { response })}
                >
                  {t(`m2.rsvp.${response}`)}
                </Button>
              ))}
            </div>
          </fieldset>
        )}
        <div className="mt-5 flex min-h-11 items-center justify-between gap-3">
          <span className="text-sm">{t("m2.followup")}</span>
          <Toggle
            checked={event.followup_enabled}
            label={t("m2.followup")}
            disabled={!manager || op.pending}
            onChange={(v) =>
              void op.run("event_edit", event.id, {
                title: event.title,
                description: event.description,
                location_text: event.location_text,
                category: event.category,
                starts_at: event.starts_at,
                ends_at: event.ends_at,
                all_day: event.all_day,
                timezone: event.timezone,
                visibility: event.visibility,
                recurrence: event.recurrence,
                followup_enabled: v,
              })
            }
          />
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{t("m2.followupHelp")}</p>
        <ErrorNotice error={op.error} />
        {manager && (
          <div className="mt-6 flex flex-wrap gap-3">
            <Button
              variant="soft"
              icon={Pencil}
              disabled={op.pending}
              onClick={() => setEdit(true)}
            >
              {t("m2.edit")}
            </Button>
            <Button
              variant="soft"
              icon={Trash2}
              disabled={op.pending}
              onClick={() => setRemove(true)}
            >
              {t("m2.delete")}
            </Button>
          </div>
        )}
      </BottomSheet>
      {edit && <EventEditor account={account} event={event} onClose={() => setEdit(false)} />}
      <DeleteConfirmation
        open={remove}
        onClose={() => setRemove(false)}
        pending={op.pending}
        onDelete={() => void op.run("event_delete", event.id, {}, onClose)}
      >
        {Boolean(event.recurrence) && (
          <div className="flex flex-col gap-3">
            {creator && (
              <Button
                variant="soft"
                disabled={op.pending}
                onClick={() =>
                  void op.run(
                    "event_skip",
                    event.id,
                    { date: occurrence.date, value: true },
                    onClose,
                  )
                }
              >
                {t("m2.skip")}
              </Button>
            )}
            <p className="text-sm">{t("m2.allEvents")}</p>
          </div>
        )}
        <ErrorNotice error={op.error} />
      </DeleteConfirmation>
    </>
  );
}

export function Calendar({ account }: { account: AccountData }) {
  const { t, lang } = useT();
  const zone = account.profile?.timezone ?? "Asia/Baku";
  const userId = account.profile?.id ?? "";
  const familyId = account.family?.id ?? "";
  const [date, setDate] = useState(() => todayInZone(zone));
  const [view, setView] = useState<"day" | "week" | "month" | "agenda">("week");
  const [member, setMember] = useState("all");
  const [add, setAdd] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [pull, setPull] = useState(0);
  const rootRef = useRef<HTMLElement>(null);
  const touchRef = useRef<number | null>(null);

  const range = dateRange(date, view);
  const instant = instantRange(range.from, range.to, zone);
  // Widen UTC bounds for all-day dates, without changing their displayed dates.
  const input = {
    familyId,
    section: "calendar" as const,
    from: new Date(
      Math.min(Date.parse(instant.from), Date.parse(`${range.from}T00:00:00Z`)),
    ).toISOString(),
    to: new Date(
      Math.max(Date.parse(instant.to), Date.parse(`${range.to}T00:00:00Z`)),
    ).toISOString(),
    mode: "all" as const,
  };
  const query = useInfiniteQuery(organizerQuery(input, userId));
  const events = query.data?.pages.flatMap((p) => p.events) ?? [];
  const occurrences = events
    .flatMap((e) =>
      expandEvent(
        e,
        range.from,
        range.to,
        zone,
        e.event_exceptions.map((x) => x.occurrence_date),
      ),
    )
    .filter(
      (o) =>
        member === "all" ||
        o.event.created_by === account.members.find((m) => m.id === member)?.user_id ||
        events
          .find((e) => e.id === o.event.id)
          ?.event_participants.some((p) => p.member_id === member),
    )
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.key.localeCompare(b.key));
  const conflict = occurrences.some((a) => occurrences.some((b) => hasConflict(a, b)));
  const chosen = occurrences.find((o) => o.key === selected);
  const loaded = chosen ? events.find((e) => e.id === chosen.event.id) : undefined;
  const days = Array.from(
    {
      length: Math.round(
        (Date.parse(`${range.to}T00:00:00Z`) - Date.parse(`${range.from}T00:00:00Z`)) / 86400000,
      ),
    },
    (_, i) => addDate(range.from, i),
  );
  const stripDates = weekDates(date);
  const activeMembers = account.members.filter((m) => m.status === "active");

  const onDay = (o: Occurrence, day: string) =>
    o.event.all_day
      ? o.date <= day && o.end > `${day}T00:00:00Z`
      : dayInZone(o.start, zone) <= day &&
        dayInZone(
          new Date(Math.max(Date.parse(o.start), Date.parse(o.end) - 1)).toISOString(),
          zone,
        ) >= day;

  const move = (direction: number) =>
    setDate(
      view === "month"
        ? addMonths(date, direction)
        : addDate(date, direction * (view === "day" ? 1 : view === "agenda" ? 31 : 7)),
    );

  const scroller = () => rootRef.current?.closest("main") as HTMLElement | null;

  return (
    <section
      ref={rootRef}
      data-testid="real-calendar-screen"
      className="pb-16"
      onTouchStart={(e) => {
        if (isReducedMotion()) return;
        touchRef.current =
          (scroller()?.scrollTop ?? 0) <= 0 && !query.isFetching
            ? (e.touches[0]?.clientY ?? null)
            : null;
      }}
      onTouchMove={(e) => {
        if (touchRef.current === null) return;
        const dy = (e.touches[0]?.clientY ?? touchRef.current) - touchRef.current;
        setPull(Math.max(0, Math.min(96, dy * 0.5)));
      }}
      onTouchEnd={() => {
        if (touchRef.current !== null && pull >= PULL_TRIGGER) {
          void query.refetch();
        }
        touchRef.current = null;
        setPull(0);
      }}
    >
      {pull > 0 && (
        <div className="flex justify-center py-2 text-forest">
          <RefreshCw className="size-5" aria-label={t("home.refreshing")} />
        </div>
      )}

      {/* Demo-styled Month/Year header + Prev/Next + Add */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="min-w-0 break-words text-[23px] font-extrabold capitalize leading-tight tracking-[-0.02em] text-ink">
          {localizedDate(date, lang, { month: "long", year: "numeric" })}
        </h1>
        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            icon={ChevronLeft}
            label={t("m2.previous")}
            onClick={() => move(-1)}
            className="bg-transparent shadow-none"
          />
          <IconButton
            icon={ChevronRight}
            label={t("m2.next")}
            onClick={() => move(1)}
            className="bg-transparent shadow-none"
          />
          <IconButton
            icon={Plus}
            label={t("m2.quickAdd")}
            onClick={() => setAdd(true)}
            className="bg-forest text-primary-foreground shadow-soft"
          />
        </div>
      </div>

      {/* Selected date caption + Today button */}
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-xs font-medium capitalize text-muted-foreground">
          {localizedDate(date, lang, { weekday: "long", day: "numeric", month: "short" })}
        </p>
        <div className="flex items-center gap-1.5">
          <IconButton
            icon={RefreshCw}
            label={t("m2.refresh")}
            onClick={() => void query.refetch()}
            className="size-10 bg-surface shadow-none"
          />
          <Button
            variant="soft"
            className="min-h-10 px-4 text-xs"
            onClick={() => setDate(todayInZone(zone))}
          >
            {t("m2.today")}
          </Button>
        </div>
      </div>

      {/* View Switcher */}
      <SegmentedControl
        value={view}
        onChange={setView}
        options={(["day", "week", "month", "agenda"] as const).map((value) => ({
          value,
          label: t(`cal.${value}`),
        }))}
      />

      {/* 7-day interactive pill strip for Day / Week */}
      {(view === "day" || view === "week") && (
        <div className="no-scrollbar -mx-5 mt-5 overflow-x-auto px-5">
          <div className="grid min-w-[320px] grid-cols-7 gap-1">
            {stripDates.map((d) => {
              const isSelected = d === date;
              const hasEvents = occurrences.some((o) => onDay(o, d));
              return (
                <Button
                  key={d}
                  variant="soft"
                  aria-pressed={isSelected}
                  aria-label={localizedDate(d, lang, {
                    weekday: "long",
                    day: "numeric",
                    month: "long",
                  })}
                  onClick={() => setDate(d)}
                  className={cn(
                    "min-h-[76px] flex-col gap-1 rounded-full px-1 text-ink",
                    isSelected ? "bg-forest text-primary-foreground shadow-soft" : "bg-transparent",
                  )}
                >
                  <span className="text-[10px] font-medium capitalize">
                    {localizedDate(d, lang, { weekday: "short" })}
                  </span>
                  <span className="text-[17px] font-bold">
                    {localizedDate(d, lang, { day: "numeric" })}
                  </span>
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      hasEvents
                        ? isSelected
                          ? "bg-primary-foreground"
                          : "bg-accent"
                        : "bg-transparent",
                    )}
                  />
                </Button>
              );
            })}
          </div>
        </div>
      )}

      {/* Active family member filter chips */}
      <div className="no-scrollbar -mx-5 my-5 flex gap-2 overflow-x-auto px-5 pb-1">
        <Button
          variant="soft"
          aria-pressed={member === "all"}
          onClick={() => setMember("all")}
          icon={CalendarDays}
          className={cn(
            "shrink-0 px-3.5 text-xs",
            member === "all"
              ? "bg-forest text-primary-foreground shadow-soft"
              : "bg-white text-muted-foreground shadow-soft",
          )}
        >
          {t("m2.all")}
        </Button>
        {activeMembers.map((m, idx) => {
          const avatarProps = resolveMemberAvatarProps(
            m,
            MEMBER_COLORS[idx % MEMBER_COLORS.length]!,
            familyId,
          );
          return (
            <Button
              key={m.id}
              variant="soft"
              aria-pressed={member === m.id}
              onClick={() => setMember(m.id)}
              className={cn(
                "shrink-0 px-3 text-xs",
                member === m.id
                  ? "bg-forest text-primary-foreground shadow-soft"
                  : "bg-white text-muted-foreground shadow-soft",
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
            </Button>
          );
        })}
      </div>

      {/* Conflict banner */}
      {conflict && (
        <div
          role="status"
          className="mb-5 flex items-center gap-2.5 rounded-2xl bg-pastel-peach p-3.5 shadow-soft"
        >
          <TriangleAlert className="size-5 shrink-0 text-ink" aria-hidden />
          <p className="text-xs font-semibold text-ink">{t("m2.conflict")}</p>
        </div>
      )}

      {/* Calendar Body */}
      {query.isPending ? (
        <div role="status" aria-label={t("home.loading")} className="space-y-3 py-2">
          <Skeleton className="h-10 w-2/3 rounded-2xl" />
          <Skeleton className="h-24 w-full rounded-3xl" />
          <Skeleton className="h-24 w-full rounded-3xl" />
        </div>
      ) : query.isError ? (
        <ErrorNotice error="load" onRetry={() => void query.refetch()} />
      ) : (
        <div key={view} className="scope-in">
          {view === "month" && (
            <div className="mb-6 rounded-3xl bg-white p-3.5 shadow-soft">
              <div className="mb-2 grid grid-cols-7">
                {[1, 2, 3, 4, 5, 6, 0].map((weekday) => (
                  <span
                    key={`weekday:${weekday}`}
                    className="py-1 text-center text-[10px] font-bold uppercase text-muted-foreground"
                  >
                    {t(`cal.weekdayShort.${weekday}` as "cal.weekdayShort.0")}
                  </span>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-y-1">
                {days.map((day) => {
                  const count = occurrences.filter((o) => onDay(o, day)).length;
                  const isCurrentMonth = day.slice(0, 7) === date.slice(0, 7);
                  const isSelected = day === date;
                  return (
                    <Button
                      key={day}
                      variant="soft"
                      aria-pressed={isSelected}
                      aria-label={localizedDate(day, lang, {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                      onClick={() => {
                        setDate(day);
                      }}
                      className={cn(
                        "min-h-12 min-w-0 flex-col gap-1 rounded-2xl px-0 text-sm",
                        isSelected
                          ? "bg-forest text-primary-foreground shadow-soft"
                          : "bg-transparent text-ink",
                        !isCurrentMonth && "opacity-40",
                      )}
                    >
                      <span>{Number(day.slice(-2))}</span>
                      <span className="flex h-1.5 items-center gap-0.5">
                        {Array.from({ length: Math.min(count, 3) }, (_, dotIdx) => (
                          <span
                            key={dotIdx}
                            className={cn(
                              "size-1 rounded-full",
                              isSelected ? "bg-primary-foreground" : "bg-accent",
                            )}
                          />
                        ))}
                      </span>
                    </Button>
                  );
                })}
              </div>
            </div>
          )}

          {occurrences.length === 0 ? (
            <div className="rounded-3xl bg-white p-6 text-center shadow-soft">
              <p className="text-sm font-medium text-muted-foreground">{t("m2.emptyCalendar")}</p>
            </div>
          ) : view === "agenda" ? (
            <div className="space-y-4">
              {occurrences.map((o) => (
                <div key={o.key}>
                  <p className="mb-1.5 px-1 text-xs font-bold capitalize text-muted-foreground">
                    {localizedDate(o.event.all_day ? o.date : dayInZone(o.start, zone), lang, {
                      day: "numeric",
                      month: "short",
                      weekday: "short",
                    })}
                  </p>
                  <div className="rounded-3xl bg-white px-4 shadow-soft">
                    <OccurrenceRow occurrence={o} zone={zone} onClick={() => setSelected(o.key)} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="space-y-5">
              {days
                .filter((day) => view !== "month" || day === date)
                .map((day) => {
                  const dayItems = occurrences.filter((o) => onDay(o, day));
                  if (view === "week" && dayItems.length === 0) return null;
                  return (
                    <div key={day}>
                      <h2 className="mb-2 px-1 text-sm font-bold capitalize text-ink">
                        {localizedDate(day, lang, {
                          weekday: "long",
                          day: "numeric",
                          month: "short",
                        })}
                      </h2>
                      {dayItems.length === 0 ? (
                        <div className="rounded-3xl bg-white p-4 text-sm text-muted-foreground shadow-soft">
                          {t("m2.emptyCalendar")}
                        </div>
                      ) : (
                        <div className="rounded-3xl bg-white px-4 shadow-soft">
                          {dayItems.map((o) => (
                            <OccurrenceRow
                              key={`${o.key}:${day}`}
                              occurrence={o}
                              zone={zone}
                              onClick={() => setSelected(o.key)}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>
          )}

          {query.hasNextPage && (
            <Button
              variant="soft"
              className="my-5 w-full"
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {t("m2.more")}
            </Button>
          )}
        </div>
      )}

      {add && <QuickAdd account={account} date={date} onClose={() => setAdd(false)} />}
      {chosen && loaded && (
        <EventDetails
          account={account}
          occurrence={chosen}
          event={loaded}
          onClose={() => setSelected(null)}
        />
      )}
    </section>
  );
}
