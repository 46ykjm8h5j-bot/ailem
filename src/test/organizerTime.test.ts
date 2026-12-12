import { describe, it, expect } from "vitest";
import {
  expandEvent,
  localToUTC,
  dateRange,
  dayInZone,
  hasConflict,
  type EventRow,
  type Repeat,
} from "@/features/organizer/time";
const fixture = (recurrence: Repeat | null, extra: Partial<EventRow> = {}): EventRow => ({
  id: "00000000-0000-4000-8000-000000000001",
  family_id: "00000000-0000-4000-8000-000000000002",
  created_by: "00000000-0000-4000-8000-000000000003",
  title: "Test",
  description: "",
  location_text: "",
  category: "other",
  starts_at: "2026-01-01T09:00:00Z",
  ends_at: "2026-01-01T10:00:00Z",
  timezone: "UTC",
  all_day: false,
  visibility: "private",
  recurrence,
  followup_enabled: false,
  participant_member_ids: [],
  participant_responses: {},
  skipped_dates: [],
  completions: {},
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  event_participants: [],
  event_exceptions: [],
  event_completions: [],
  ...extra,
});
const dates = (e: EventRow, from: string, to: string, skips: string[] = []) =>
  expandEvent(e, from, to, "UTC", skips).map((x) => x.date);
describe("Real calendar recurrence and time rules", () => {
  it("daily intervals are exact", () =>
    expect(dates(fixture({ freq: "daily", interval: 2 }), "2026-01-01", "2026-01-08")).toEqual([
      "2026-01-01",
      "2026-01-03",
      "2026-01-05",
      "2026-01-07",
    ]));
  it("weekly weekdays use Monday-based indices", () =>
    expect(
      dates(
        fixture({ freq: "weekly", interval: 1, by_weekday: [0, 4] }),
        "2026-01-01",
        "2026-01-10",
      ),
    ).toEqual(["2026-01-02", "2026-01-05", "2026-01-09"]));
  it("two-week repeats are anchored to Monday", () =>
    expect(
      dates(fixture({ freq: "weekly", interval: 2, by_weekday: [0] }), "2026-01-01", "2026-01-25"),
    ).toEqual(["2026-01-12"]));
  it("monthly skips nonexistent dates instead of clamping", () =>
    expect(
      dates(
        fixture(
          { freq: "monthly", interval: 1 },
          { starts_at: "2026-01-31T09:00:00Z", ends_at: "2026-01-31T10:00:00Z" },
        ),
        "2026-01-01",
        "2026-05-01",
      ),
    ).toEqual(["2026-01-31", "2026-03-31"]));
  it("yearly leap dates skip non-leap years", () =>
    expect(
      dates(
        fixture(
          { freq: "yearly", interval: 1 },
          { starts_at: "2024-02-29T09:00:00Z", ends_at: "2024-02-29T10:00:00Z" },
        ),
        "2025-01-01",
        "2029-01-01",
      ),
    ).toEqual(["2028-02-29"]));
  it("until dates include their local day", () =>
    expect(
      dates(
        fixture({ freq: "daily", interval: 1, until: "2026-01-03" }),
        "2026-01-01",
        "2026-01-10",
      ),
    ).toEqual(["2026-01-01", "2026-01-02", "2026-01-03"]));
  it("skipped dates are excluded", () =>
    expect(
      dates(fixture({ freq: "daily", interval: 1 }), "2026-01-01", "2026-01-04", ["2026-01-02"]),
    ).toEqual(["2026-01-01", "2026-01-03"]));
  it("recurrence preserves local clock across DST", () => {
    const e = fixture(
      { freq: "daily", interval: 1 },
      {
        timezone: "America/New_York",
        starts_at: "2026-03-07T14:00:00Z",
        ends_at: "2026-03-07T15:00:00Z",
      },
    );
    expect(
      expandEvent(e, "2026-03-07", "2026-03-10", "America/New_York").map((x) => x.start),
    ).toEqual(["2026-03-07T14:00:00Z", "2026-03-08T13:00:00Z", "2026-03-09T13:00:00Z"]);
  });
  it("all-day dates never shift with the viewer timezone", () => {
    const e = fixture(null, {
      all_day: true,
      starts_at: "2026-01-01T00:00:00Z",
      ends_at: "2026-01-02T00:00:00Z",
    });
    expect(expandEvent(e, "2026-01-01", "2026-01-02", "Pacific/Honolulu")[0]?.date).toBe(
      "2026-01-01",
    );
    expect(expandEvent(e, "2026-01-01", "2026-01-02", "Asia/Tokyo")[0]?.date).toBe("2026-01-01");
  });
  it("entered nonexistent local times are rejected", () =>
    expect(() => localToUTC("2026-03-08", "02:30", "America/New_York")).toThrow());
  it("entered ambiguous local times are rejected", () =>
    expect(() => localToUTC("2026-11-01", "01:30", "America/New_York")).toThrow());
  it("generated daylight saving gaps are skipped", () =>
    expect(
      dates(
        fixture(
          { freq: "daily", interval: 1 },
          {
            timezone: "America/New_York",
            starts_at: "2026-03-07T07:30:00Z",
            ends_at: "2026-03-07T08:30:00Z",
          },
        ),
        "2026-03-07",
        "2026-03-10",
      ),
    ).toEqual(["2026-03-07", "2026-03-09"]));
  it("weeks begin on Monday", () =>
    expect(dateRange("2026-11-28", "week")).toEqual({ from: "2026-11-23", to: "2026-11-30" }));
  it("until uses the event-local date rather than its UTC date", () => {
    const event = fixture(
      { freq: "daily", interval: 1, until: "2026-01-03" },
      {
        timezone: "Asia/Tokyo",
        starts_at: "2026-01-01T23:00:00Z",
        ends_at: "2026-01-02T00:00:00Z",
      },
    );
    expect(dates(event, "2026-01-01", "2026-01-05")).toEqual(["2026-01-02", "2026-01-03"]);
  });
  it("generated fall-back occurrences choose the earlier instant", () => {
    const event = fixture(
      { freq: "daily", interval: 1 },
      {
        timezone: "America/New_York",
        starts_at: "2026-10-31T05:30:00Z",
        ends_at: "2026-10-31T06:30:00Z",
      },
    );
    expect(expandEvent(event, "2026-11-01", "2026-11-02", "America/New_York")[0]?.start).toBe(
      "2026-11-01T05:30:00Z",
    );
  });
  it("nonrecurring events preserve the stored later instant in a folded hour", () => {
    const event = fixture(null, {
      timezone: "America/New_York",
      starts_at: "2026-11-01T06:30:00Z",
      ends_at: "2026-11-01T07:30:00Z",
    });
    const occurrence = expandEvent(event, "2026-11-01", "2026-11-02", "America/New_York")[0];
    expect(occurrence?.start).toBe("2026-11-01T06:30:00Z");
    expect(occurrence?.end).toBe("2026-11-01T07:30:00Z");
  });
  it("viewer local dates follow the profile timezone", () =>
    expect(dayInZone("2026-01-01T23:00:00Z", "Asia/Baku")).toBe("2026-01-02"));
  it("multi-day events starting before the range remain visible", () =>
    expect(
      dates(fixture(null, { ends_at: "2026-01-03T10:00:00Z" }), "2026-01-02", "2026-01-03"),
    ).toEqual(["2026-01-01"]));
  it("range end is exclusive", () =>
    expect(dates(fixture(null), "2025-12-31", "2026-01-01")).toEqual([]));
  it("events ending at range start are excluded", () =>
    expect(
      dates(fixture(null, { ends_at: "2026-01-02T00:00:00Z" }), "2026-01-02", "2026-01-03"),
    ).toEqual([]));
  it("zero duration events in range are retained", () =>
    expect(
      dates(fixture(null, { ends_at: "2026-01-01T09:00:00Z" }), "2026-01-01", "2026-01-02"),
    ).toEqual(["2026-01-01"]));
  it("conflicts require real overlap, not touching endpoints", () => {
    const a = expandEvent(fixture(null), "2026-01-01", "2026-01-02", "UTC")[0];
    const b = expandEvent(
      fixture(null, {
        id: "other",
        starts_at: "2026-01-01T10:00:00Z",
        ends_at: "2026-01-01T11:00:00Z",
      }),
      "2026-01-01",
      "2026-01-02",
      "UTC",
    )[0];
    if (!a || !b) throw new Error("Missing occurrences");
    expect(hasConflict(a, b)).toBe(false);
  });
});
