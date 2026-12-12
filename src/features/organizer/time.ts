import { Temporal } from "@js-temporal/polyfill";
import * as rrule from "rrule";
const engine = rrule as typeof rrule & { default?: typeof rrule };
const RRule = engine.RRule ?? engine.default?.RRule;
import type { EventRow } from "@/integrations/firebase/types";
export type { EventRow };
export type Repeat = {
  freq: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  by_weekday?: number[];
  until?: string;
};
export type Occurrence = { event: EventRow; date: string; start: string; end: string; key: string };
export const dayInZone = (instant: string, zone: string) =>
  Temporal.Instant.from(instant).toZonedDateTimeISO(zone).toPlainDate().toString();
export const todayInZone = (zone: string) => dayInZone(new Date().toISOString(), zone);
export const addMonths = (date: string, months: number) =>
  Temporal.PlainDate.from(date).add({ months }).toString();
export const addDate = (date: string, days: number) =>
  Temporal.PlainDate.from(date).add({ days }).toString();
export function dateRange(date: string, view: "day" | "week" | "month" | "agenda") {
  const d = Temporal.PlainDate.from(date);
  if (view === "day") return { from: date, to: addDate(date, 1) };
  if (view === "agenda") return { from: date, to: addDate(date, 31) };
  if (view === "week") {
    const from = d.subtract({ days: d.dayOfWeek - 1 }).toString();
    return { from, to: addDate(from, 7) };
  }
  const first = d.with({ day: 1 });
  const from = first.subtract({ days: first.dayOfWeek - 1 }).toString();
  const last = first.add({ months: 1 });
  const to = last.add({ days: (8 - last.dayOfWeek) % 7 }).toString();
  return { from, to };
}
export function localToUTC(date: string, time: string, zone: string) {
  return Temporal.PlainDateTime.from(`${date}T${time}`)
    .toZonedDateTime(zone, { disambiguation: "reject" })
    .toInstant()
    .toString();
}
export function localFields(instant: string, zone: string) {
  const d = Temporal.Instant.from(instant).toZonedDateTimeISO(zone);
  return { date: d.toPlainDate().toString(), time: d.toPlainTime().toString().slice(0, 5) };
}
export function instantRange(from: string, to: string, zone: string) {
  return {
    from: Temporal.PlainDate.from(from).toZonedDateTime(zone).toInstant().toString(),
    to: Temporal.PlainDate.from(to).toZonedDateTime(zone).toInstant().toString(),
  };
}
const floating = (d: Temporal.PlainDateTime) =>
  new Date(Date.UTC(d.year, d.month - 1, d.day, d.hour, d.minute, d.second));
export function expandEvent(
  event: EventRow,
  from: string,
  to: string,
  viewerZone: string,
  skipped: string[] = [],
): Occurrence[] {
  const zone = event.all_day ? "UTC" : event.timezone;
  const base = Temporal.Instant.from(event.starts_at).toZonedDateTimeISO(zone).toPlainDateTime();
  const duration = Date.parse(event.ends_at) - Date.parse(event.starts_at);
  const range = instantRange(from, to, event.all_day ? "UTC" : viewerZone);
  const r = event.recurrence as Repeat | null;
  let dates = [floating(base)];
  if (r) {
    if (!RRule) throw new Error("recurrence_unavailable");
    const frequencies = {
      daily: RRule.DAILY,
      weekly: RRule.WEEKLY,
      monthly: RRule.MONTHLY,
      yearly: RRule.YEARLY,
    };
    const floor = Temporal.Instant.from(range.from)
      .subtract({ milliseconds: duration })
      .toZonedDateTimeISO(zone)
      .toPlainDateTime()
      .subtract({ days: 1 });
    const ceiling = Temporal.Instant.from(range.to)
      .toZonedDateTimeISO(zone)
      .toPlainDateTime()
      .add({ days: 1 });
    const rule = new RRule({
      freq: frequencies[r.freq],
      interval: r.interval,
      dtstart: floating(base),
      wkst: RRule.MO,
      ...(r.by_weekday ? { byweekday: r.by_weekday } : {}),
      ...(r.until
        ? { until: floating(Temporal.PlainDate.from(r.until).toPlainDateTime("23:59:59")) }
        : {}),
    });
    dates = rule.between(floating(floor), floating(ceiling), true);
  }
  return dates.flatMap((d) => {
    const local = Temporal.PlainDateTime.from({
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
      day: d.getUTCDate(),
      hour: d.getUTCHours(),
      minute: d.getUTCMinutes(),
      second: d.getUTCSeconds(),
    });
    const date = local.toPlainDate().toString();
    if (skipped.includes(date)) return [];
    // Generated gap occurrences are skipped; fold occurrences use the earlier instant.
    const z = local.toZonedDateTime(zone, { disambiguation: "earlier" });
    if (!z.toPlainDateTime().equals(local)) return [];
    const start = r ? z.toInstant().toString() : event.starts_at;
    const end = r ? z.toInstant().add({ milliseconds: duration }).toString() : event.ends_at;
    if (
      Date.parse(start) >= Date.parse(range.to) ||
      (duration === 0
        ? Date.parse(start) < Date.parse(range.from)
        : Date.parse(end) <= Date.parse(range.from))
    )
      return [];
    return [{ event, date, start, end, key: `${event.id}:${date}` }];
  });
}
export function hasConflict(a: Occurrence, b: Occurrence) {
  return (
    a.key !== b.key &&
    !a.event.all_day &&
    !b.event.all_day &&
    Date.parse(a.start) < Date.parse(b.end) &&
    Date.parse(b.start) < Date.parse(a.end)
  );
}
