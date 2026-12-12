import { useMemo, useState } from "react";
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
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, IconButton, SegmentedControl, Toggle } from "@/components/ailem/primitives";
import { AccountField } from "@/features/account/UI";
import type { AccountData } from "@/features/account/functions";
import { useT } from "@/i18n";
import { localizedDate, calendarLocale } from "@/lib/calendar";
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
import {
  ErrorNotice,
  LoadingRows,
  DeleteConfirmation,
  SectionHeader,
  useOrganizerAction,
} from "./Common";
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
    <span className="inline-flex items-center gap-1.5 rounded-full bg-mint px-2.5 py-1 text-xs font-semibold text-forest">
      <Icon className="size-3.5" />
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
    <Button
      variant="soft"
      className="flex min-h-20 w-full justify-start gap-3 rounded-none border-b border-hairline bg-transparent px-0 py-3 text-left text-ink"
      onClick={onClick}
    >
      <CalendarDays className="size-5 shrink-0 text-forest" />
      <span className="min-w-0 flex-1">
        <span className="block break-words text-[15px] font-bold">{occurrence.event.title}</span>
        <span className="mt-1 block text-xs font-medium text-muted-foreground">
          {occurrence.event.all_day
            ? t("cal.allDay")
            : formatter.format(new Date(occurrence.start))}
        </span>
      </span>
      <EventBadge category={occurrence.event.category} />
    </Button>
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
  const [edit, setEdit] = useState(false),
    [remove, setRemove] = useState(false);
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
  const [date, setDate] = useState(() => todayInZone(zone)),
    [view, setView] = useState<"day" | "week" | "month" | "agenda">("week"),
    [member, setMember] = useState("all"),
    [add, setAdd] = useState(false),
    [selected, setSelected] = useState<string | null>(null);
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
  return (
    <section>
      <SectionHeader
        title={t("tab.calendar")}
        onAdd={() => setAdd(true)}
        onRefresh={() => void query.refetch()}
      />
      <SegmentedControl
        value={view}
        onChange={setView}
        options={(["day", "week", "month", "agenda"] as const).map((value) => ({
          value,
          label: t(`cal.${value}`),
        }))}
      />
      <div className="my-4 flex items-center gap-2">
        <IconButton icon={ChevronLeft} label={t("m2.previous")} onClick={() => move(-1)} />
        <div className="min-w-0 flex-1">
          <AccountField
            label={t("m2.startDate")}
            type="date"
            value={date}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </div>
        <IconButton icon={ChevronRight} label={t("m2.next")} onClick={() => move(1)} />
      </div>
      <Button variant="soft" onClick={() => setDate(todayInZone(zone))}>
        {t("m2.today")}
      </Button>
      <div className="no-scrollbar my-4 flex gap-2 overflow-x-auto">
        <Button variant="soft" aria-pressed={member === "all"} onClick={() => setMember("all")}>
          {t("m2.all")}
        </Button>
        {account.members
          .filter((m) => m.status === "active")
          .map((m) => (
            <Button
              key={m.id}
              variant="soft"
              className={
                member === m.id
                  ? "shrink-0 bg-forest text-primary-foreground"
                  : "shrink-0 bg-surface text-ink"
              }
              aria-pressed={member === m.id}
              onClick={() => setMember(m.id)}
            >
              {m.display_name}
            </Button>
          ))}
      </div>
      {conflict && (
        <p role="status" className="mb-4 rounded-2xl bg-pastel-peach p-3 text-sm">
          {t("m2.conflict")}
        </p>
      )}
      {query.isPending ? (
        <LoadingRows />
      ) : query.isError ? (
        <ErrorNotice error="load" onRetry={() => void query.refetch()} />
      ) : (
        <>
          {view === "month" && (
            <div className="mb-6 grid grid-cols-7 border-t border-hairline">
              {[1, 2, 3, 4, 5, 6, 0].map((day) => (
                <span
                  key={`weekday:${day}`}
                  className="py-3 text-center text-xs font-semibold text-muted-foreground"
                >
                  {t(`cal.weekdayShort.${day}` as "cal.weekdayShort.0")}
                </span>
              ))}
              {days.map((day) => (
                <Button
                  key={day}
                  variant="soft"
                  className={`flex min-h-20 min-w-0 flex-col gap-2 rounded-none border-b border-hairline px-1 py-2 ${day === date ? "bg-mint text-forest" : "bg-transparent text-ink"}`}
                  onClick={() => {
                    setDate(day);
                    setView("day");
                  }}
                >
                  <span className="text-sm">{Number(day.slice(-2))}</span>
                  <span className="min-h-4 text-xs text-forest">
                    {occurrences.filter((o) => onDay(o, day)).length || ""}
                  </span>
                </Button>
              ))}
            </div>
          )}
          {occurrences.length === 0 && (
            <p className="py-8 text-sm text-muted-foreground">{t("m2.emptyCalendar")}</p>
          )}
          {view === "agenda"
            ? occurrences.map((o) => (
                <div key={o.key}>
                  <p className="mt-4 text-xs font-semibold text-muted-foreground">
                    {localizedDate(o.event.all_day ? o.date : dayInZone(o.start, zone), lang, {
                      day: "numeric",
                      month: "short",
                      weekday: "short",
                    })}
                  </p>
                  <OccurrenceRow occurrence={o} zone={zone} onClick={() => setSelected(o.key)} />
                </div>
              ))
            : days
                .filter((day) => view !== "month" || day === date)
                .map((day) => (
                  <div key={day}>
                    <h2 className="mt-5 text-sm font-bold text-forest">
                      {localizedDate(day, lang, {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                      })}
                    </h2>
                    {occurrences
                      .filter((o) => onDay(o, day))
                      .map((o) => (
                        <OccurrenceRow
                          key={`${o.key}:${day}`}
                          occurrence={o}
                          zone={zone}
                          onClick={() => setSelected(o.key)}
                        />
                      ))}
                  </div>
                ))}
          {query.hasNextPage && (
            <Button
              variant="soft"
              className="my-5"
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {t("m2.more")}
            </Button>
          )}
        </>
      )}
      {add && <QuickAdd account={account} date={date} onClose={() => setAdd(false)} />}{" "}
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
