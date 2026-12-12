import { describe, expect, it } from "vitest";
import { filterCalendarEvents, overlappingEvents, weekDates, localizedTime } from "@/lib/calendar";
import { calendarEvents } from "@/lib/sampleData";
describe("Calendar preview rules", () => {
  it("starts the week on Monday", () => {
    expect(weekDates("2026-11-28")).toEqual([
      "2026-11-23",
      "2026-11-24",
      "2026-11-25",
      "2026-11-26",
      "2026-11-27",
      "2026-11-28",
      "2026-11-29",
    ]);
  });
  it("filters sample events by participant", () => {
    expect(filterCalendarEvents(calendarEvents, "rashad").map((e) => e.id)).toEqual([
      "teacher",
      "dinner",
      "doctor",
      "birthday",
      "shopping",
    ]);
  });
  it("shows the two overlapping training events, not all-day events", () => {
    expect(overlappingEvents(calendarEvents).map((e) => e.id)).toEqual(["football", "boxing"]);
  });
  it("includes an all-day birthday", () => {
    expect(calendarEvents.find((e) => e.id === "birthday")?.allDay).toBe(true);
  });
  it("keeps the personal sample event private", () => {
    expect(calendarEvents.find((e) => e.id === "private")?.visibility).toBe("private");
  });
  it("formats time in all four selected languages", () => {
    for (const lang of ["az", "en", "ru", "tr"] as const)
      expect(localizedTime(1050, lang)).toBe("17:30");
  });
});
