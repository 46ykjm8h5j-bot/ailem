import { addDays, format, parseISO, startOfWeek } from "date-fns";
import type { CalendarEvent } from "./sampleData";
import { languages, type Lang } from "@/i18n";
import type { Dict } from "@/i18n/en";
export type CalendarView = "day" | "week" | "month" | "agenda";
export const calendarLocale: Record<Lang, string> = {
  az: "az-AZ",
  en: "en-GB",
  ru: "ru-RU",
  tr: "tr-TR",
};
export const dateKey = (date: Date) => format(date, "yyyy-MM-dd");
export const weekDates = (date: string) => {
  const monday = startOfWeek(parseISO(date), { weekStartsOn: 1 });
  return Array.from({ length: 7 }, (_, index) => dateKey(addDays(monday, index)));
};
export const filterCalendarEvents = (events: CalendarEvent[], member: string) =>
  events.filter((event) => member === "all" || event.participants.includes(member));
export const overlappingEvents = (events: CalendarEvent[]) =>
  events.filter(
    (event, index) =>
      !event.allDay &&
      events.some(
        (other, otherIndex) =>
          otherIndex !== index &&
          !other.allDay &&
          event.date === other.date &&
          event.start < other.end &&
          other.start < event.end,
      ),
  );
export function localizedDate(date: string, lang: Lang, options: Intl.DateTimeFormatOptions) {
  const parsed = parseISO(date);
  // Chromium lacks Azerbaijani date names on some devices. Translate names explicitly,
  // retaining the locale's day/month order and punctuation through formatToParts.
  const formatter = new Intl.DateTimeFormat(
    lang === "az" ? "tr-TR" : calendarLocale[lang],
    options,
  );
  const translated = (key: string) => languages[lang][key as keyof Dict];
  return formatter
    .formatToParts(parsed)
    .map((part) => {
      if (part.type === "month" && options.month !== "numeric" && options.month !== "2-digit") {
        return translated(`cal.${options.day ? "monthDate" : "monthName"}.${parsed.getMonth()}`);
      }
      if (part.type === "weekday")
        return translated(
          `cal.${options.weekday === "short" ? "weekdayShort" : "weekdayName"}.${parsed.getDay()}`,
        );
      return part.value;
    })
    .join("");
}
export function localizedTime(minutes: number, lang: Lang) {
  const date = new Date(2026, 0, 1, Math.floor(minutes / 60), minutes % 60);
  return new Intl.DateTimeFormat(calendarLocale[lang], {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}
