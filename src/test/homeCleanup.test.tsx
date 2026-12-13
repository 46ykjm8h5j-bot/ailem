import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { I18nProvider, LANGUAGE_STORAGE_KEY, type Lang } from "@/i18n";
import { az } from "@/i18n/az";
import { en } from "@/i18n/en";
import { ru } from "@/i18n/ru";
import { tr } from "@/i18n/tr";
import type { AccountData } from "@/features/account/functions";
import type { ItemRow, ListRow, LoadedEvent, TaskRow } from "@/features/organizer/data";
import {
  DONE_STORAGE_KEY,
  LONG_PRESS_MS,
  canEditHomeEvent,
  classifyTimelineOccurrences,
  clearHomeDeviceMemoryForTests,
  formatInCountdown,
  formatTime24,
  getContextualAylaSuggestions,
  getDoneKey,
  getTodayHeaderStatus,
  readPrunedDoneMap,
  resolveGreetingName,
  setEventDone,
} from "@/features/organizer/homeEvents";
import type { Occurrence } from "@/features/organizer/time";

if (typeof globalThis.PointerEvent === "undefined") {
  class PolyfillPointerEvent extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    constructor(
      type: string,
      params: PointerEventInit & { pointerId?: number; pointerType?: string } = {},
    ) {
      super(type, params);
      this.pointerId = params.pointerId ?? 1;
      this.pointerType = params.pointerType ?? "touch";
    }
  }
  globalThis.PointerEvent = PolyfillPointerEvent as unknown as typeof PointerEvent;
}

const { mockNavigate, mockOrganizerAction, mockOrganizerData } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockOrganizerAction: vi.fn(),
  mockOrganizerData: {
    events: [] as LoadedEvent[],
    tasks: [] as TaskRow[],
    lists: [] as ListRow[],
    items: [] as ItemRow[],
  },
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("@/integrations/firebase/firebase", () => ({
  auth: { currentUser: { uid: "user-kamran" } },
  db: {},
}));

vi.mock("@/features/organizer/data", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/organizer/data")>();
  return {
    ...actual,
    organizerQuery: (input: { section: string; familyId: string }, userId?: string) => ({
      queryKey: ["organizer", userId ?? "", input.familyId, input.section, input],
      initialPageParam: null as string | null,
      getNextPageParam: () => null,
      queryFn: async () => ({
        events: input.section === "calendar" ? mockOrganizerData.events : [],
        tasks: input.section === "tasks" ? mockOrganizerData.tasks : [],
        lists:
          input.section === "lists" || input.section === "main_list" ? mockOrganizerData.lists : [],
        items: input.section === "items" ? mockOrganizerData.items : [],
        nextCursor: null,
      }),
    }),
  };
});

vi.mock("@/features/organizer/functions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/organizer/functions")>();
  return {
    ...actual,
    organizerAction: (...args: unknown[]) => mockOrganizerAction(...args),
  };
});

vi.mock("@/features/money/ChildMoneyScreen", () => ({
  ChildMoneyHomeCard: ({ onOpen }: { onOpen: () => void }) => (
    <button type="button" data-testid="child-money-home-card" onClick={onOpen}>
      Child Money Card
    </button>
  ),
}));

vi.mock("@/features/money/AdultMoneyScreen", () => ({
  AdultPendingRequestsBanner: ({
    count,
    onOpenFinance,
  }: {
    count: number;
    onOpenFinance: () => void;
  }) => (
    <button type="button" data-testid="adult-money-banner" onClick={onOpenFinance}>
      Pending: {count}
    </button>
  ),
}));

import { AYLA_ENABLED_FOR_YOUTH, MOMENTS_ENABLED, RealHome } from "@/features/organizer/Home";

function makeAccount({
  role = "owner",
  userId,
  displayName,
}: {
  role?: "owner" | "adult" | "teen" | "child";
  userId?: string;
  displayName?: string;
} = {}): AccountData {
  const resolvedUserId =
    userId ??
    (role === "owner"
      ? "user-kamran"
      : role === "adult"
        ? "user-gunel"
        : role === "teen"
          ? "user-tural"
          : "user-fidan");
  const memberId =
    role === "child"
      ? "mem-fidan"
      : role === "teen"
        ? "mem-tural"
        : role === "adult"
          ? "mem-gunel"
          : "mem-kamran";
  const name =
    displayName ??
    (role === "child"
      ? "Fidan Əliyeva"
      : role === "teen"
        ? "Tural Əliyev"
        : role === "adult"
          ? "Günel Əliyeva"
          : "Kamran Əliyev");

  return {
    profile: {
      id: resolvedUserId,
      display_name: name,
      language: "en",
      birthday: "1989-04-12",
      timezone: "Asia/Baku",
    },
    family: {
      id: "fam-aliyev-real",
      name: "Əliyev Ailəsi",
      created_by: "user-kamran",
    },
    membership: {
      id: memberId,
      family_id: "fam-aliyev-real",
      user_id: resolvedUserId,
      role,
      status: "active",
      display_name: name,
    },
    members: [
      {
        id: "mem-kamran",
        family_id: "fam-aliyev-real",
        user_id: "user-kamran",
        role: "owner",
        status: "active",
        display_name: "Kamran Əliyev",
      },
      {
        id: "mem-gunel",
        family_id: "fam-aliyev-real",
        user_id: "user-gunel",
        role: "adult",
        status: "active",
        display_name: "Günel Əliyeva",
      },
      {
        id: "mem-tural",
        family_id: "fam-aliyev-real",
        user_id: "user-tural",
        role: "teen",
        status: "active",
        display_name: "Tural Əliyev",
      },
      {
        id: "mem-fidan",
        family_id: "fam-aliyev-real",
        user_id: "user-fidan",
        role: "child",
        status: "active",
        display_name: "Fidan Əliyeva",
      },
    ],
    invitations: [],
    guardians: [],
    preferences: {
      user_id: resolvedUserId,
      notification_settings: { family: true, reminders: true },
      quiet_hours_start: "22:00",
      quiet_hours_end: "08:00",
    },
    privacy: {
      user_id: resolvedUserId,
      location_sharing_enabled: true,
    },
  };
}

function makeLoadedEvent(overrides: Partial<LoadedEvent>): LoadedEvent {
  return {
    id: "evt-default",
    family_id: "fam-aliyev-real",
    created_by: "user-kamran",
    title: "Default Event",
    description: null,
    location_text: null,
    category: "family",
    starts_at: "2026-05-15T06:00:00.000Z", // 10:00 Asia/Baku (+4)
    ends_at: "2026-05-15T07:00:00.000Z", // 11:00 Asia/Baku (+4)
    all_day: false,
    timezone: "Asia/Baku",
    visibility: "family",
    recurrence: null,
    followup_enabled: false,
    event_participants: [{ member_id: "mem-kamran", response: "accepted" }],
    event_exceptions: [],
    event_completions: [],
    ...overrides,
  };
}

function makeOccurrence(event: LoadedEvent, date: string): Occurrence {
  return {
    event,
    date,
    start: event.starts_at,
    end: event.ends_at,
    key: `${event.id}:${date}`,
  };
}

function renderWithProviders(ui: ReactNode, lang: Lang = "en") {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider>{ui}</I18nProvider>
    </QueryClientProvider>,
  );
}

describe("homeEvents pure logic & persistence", () => {
  beforeEach(() => {
    window.localStorage.clear();
    clearHomeDeviceMemoryForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("persists device-only done flags by member+event+date and prunes entries older than 3 days", () => {
    const today = "2026-05-15";
    window.localStorage.setItem(
      DONE_STORAGE_KEY,
      JSON.stringify({
        [getDoneKey("mem-kamran", "evt-stale", "2026-05-11")]: {
          date: "2026-05-11",
          doneAt: Date.parse("2026-05-11T08:00:00Z"),
        },
        [getDoneKey("mem-kamran", "evt-3d", "2026-05-12")]: {
          date: "2026-05-12",
          doneAt: Date.parse("2026-05-12T08:00:00Z"),
        },
      }),
    );

    const pruned = readPrunedDoneMap(today, Date.parse("2026-05-15T10:00:00Z"));
    expect(pruned[getDoneKey("mem-kamran", "evt-stale", "2026-05-11")]).toBeUndefined();
    expect(pruned[getDoneKey("mem-kamran", "evt-3d", "2026-05-12")]).toBeDefined();

    // Mark today's event done and check tomorrow's key is independent
    const updated = setEventDone({
      memberId: "mem-kamran",
      eventId: "evt-1",
      occurrenceDate: "2026-05-15",
      today,
      done: true,
      nowMs: Date.parse("2026-05-15T10:00:00Z"),
    });
    expect(updated[getDoneKey("mem-kamran", "evt-1", "2026-05-15")]).toBeDefined();
    expect(updated[getDoneKey("mem-kamran", "evt-1", "2026-05-16")]).toBeUndefined();
  });

  it("falls back safely in memory when localStorage throws", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("quota", "QuotaExceededError");
    });

    const updated = setEventDone({
      memberId: "mem-kamran",
      eventId: "evt-mem",
      occurrenceDate: "2026-05-15",
      today: "2026-05-15",
      done: true,
      nowMs: Date.parse("2026-05-15T09:00:00Z"),
    });
    expect(updated[getDoneKey("mem-kamran", "evt-mem", "2026-05-15")]).toBeDefined();
    const reread = readPrunedDoneMap("2026-05-15", Date.parse("2026-05-15T09:05:00Z"));
    expect(reread[getDoneKey("mem-kamran", "evt-mem", "2026-05-15")]).toBeDefined();
  });

  it("enforces exact EventDetails/firestore.rules edit permissions via canEditHomeEvent", () => {
    const ownerFamilyEvent = makeLoadedEvent({ created_by: "user-kamran", visibility: "family" });
    const gunelFamilyEvent = makeLoadedEvent({ created_by: "user-gunel", visibility: "family" });
    const gunelPrivateEvent = makeLoadedEvent({ created_by: "user-gunel", visibility: "private" });

    const ownerAcc = makeAccount({ role: "owner", userId: "user-kamran" });
    const adultAcc = makeAccount({ role: "adult", userId: "user-gunel" });
    const teenAcc = makeAccount({ role: "teen", userId: "user-tural" });
    const childAcc = makeAccount({ role: "child", userId: "user-fidan" });

    expect(canEditHomeEvent(ownerFamilyEvent, ownerAcc)).toBe(true);
    expect(canEditHomeEvent(gunelFamilyEvent, ownerAcc)).toBe(true);
    expect(canEditHomeEvent(gunelPrivateEvent, ownerAcc)).toBe(false);

    expect(canEditHomeEvent(gunelFamilyEvent, adultAcc)).toBe(true);
    expect(canEditHomeEvent(ownerFamilyEvent, adultAcc)).toBe(false);

    expect(canEditHomeEvent(ownerFamilyEvent, teenAcc)).toBe(false);
    expect(canEditHomeEvent(ownerFamilyEvent, childAcc)).toBe(false);
  });

  it("classifies all-day, now (including midnight crossover), next, later, earlier, and formats 24h times", () => {
    const zone = "Asia/Baku";
    expect(formatTime24("2026-05-15T19:55:00.000Z", zone)).toBe("23:55");
    expect(formatTime24("2026-05-15T20:05:00.000Z", zone)).toBe("00:05");

    // Local time: 2026-05-16 00:02:00 +04:00 == 2026-05-15T20:02:00.000Z
    const nowMs = Date.parse("2026-05-15T20:02:00.000Z");
    const today = "2026-05-16";

    const midnightEvent = makeLoadedEvent({
      id: "evt-mid",
      title: "Midnight Walk",
      starts_at: "2026-05-15T19:55:00.000Z", // 23:55 on 15th
      ends_at: "2026-05-15T20:05:00.000Z", // 00:05 on 16th
    });
    const allDayEvent = makeLoadedEvent({
      id: "evt-all",
      title: "School Holiday",
      all_day: true,
      starts_at: "2026-05-16T00:00:00.000Z",
      ends_at: "2026-05-17T00:00:00.000Z",
    });
    const nextEvent = makeLoadedEvent({
      id: "evt-next",
      title: "Morning Tea",
      starts_at: "2026-05-15T20:42:00.000Z", // 00:42 (+40 min)
      ends_at: "2026-05-15T21:15:00.000Z",
    });
    const futureEvent = makeLoadedEvent({
      id: "evt-fut",
      title: "Next Week",
      starts_at: "2026-05-18T06:00:00.000Z",
      ends_at: "2026-05-18T07:00:00.000Z",
    });

    const groups = classifyTimelineOccurrences(
      [
        makeOccurrence(futureEvent, "2026-05-18"),
        makeOccurrence(nextEvent, "2026-05-16"),
        makeOccurrence(midnightEvent, "2026-05-15"),
        makeOccurrence(allDayEvent, "2026-05-16"),
      ],
      { nowMs, today, zone },
    );

    expect(groups.allDay.map((o) => o.event.id)).toEqual(["evt-all"]);
    expect(groups.now.map((o) => o.event.id)).toEqual(["evt-mid"]);
    expect(groups.next?.occurrence.event.id).toBe("evt-next");
    expect(formatInCountdown(groups.next!.startsInMs, (k) => en[k])).toBe("in 40 min");
    expect(formatInCountdown(130 * 60_000, (k) => en[k])).toBe("in 2 h 10 min");
    expect(groups.upcoming.map((o) => o.event.id)).toEqual(["evt-fut"]);
  });

  it("resolves nickname over first name, computes Today remaining vs All done (excluding earlier), and picks max 2 Ayla chips", () => {
    expect(resolveGreetingName("Kamran Əliyev", null)).toBe("Kamran");
    expect(resolveGreetingName("Kamran Əliyev", "  Kami  ")).toBe("Kami");
    expect(resolveGreetingName("   ", "")).toBe("");

    const remainingStatus = getTodayHeaderStatus({
      allDay: [],
      now: [makeOccurrence(makeLoadedEvent({ id: "n" }), "2026-05-15")],
      next: null,
      later: [makeOccurrence(makeLoadedEvent({ id: "l" }), "2026-05-15")],
      earlier: [
        makeOccurrence(makeLoadedEvent({ id: "e1" }), "2026-05-15"),
        makeOccurrence(makeLoadedEvent({ id: "e2" }), "2026-05-15"),
      ],
      upcoming: [],
      hasAnyToday: true,
    });
    expect(remainingStatus).toEqual({ kind: "count", remainingCount: 2 });

    const allDoneStatus = getTodayHeaderStatus({
      allDay: [],
      now: [],
      next: null,
      later: [],
      earlier: [makeOccurrence(makeLoadedEvent({ id: "e1" }), "2026-05-15")],
      upcoming: [],
      hasAnyToday: true,
    });
    expect(allDoneStatus).toEqual({ kind: "all_done", remainingCount: 0 });

    const emptyStatus = getTodayHeaderStatus({
      allDay: [],
      now: [],
      next: null,
      later: [],
      earlier: [],
      upcoming: [],
      hasAnyToday: false,
    });
    expect(emptyStatus).toEqual({ kind: "empty", remainingCount: 0 });

    // Evening after 17:00 + empty groceries -> max 2 chips with Plan tomorrow & Add to groceries
    const eveningChips = getContextualAylaSuggestions({
      isYouth: false,
      hour: 18,
      groceriesLoadedAndEmpty: true,
      openTasksCount: 2,
    });
    expect(eveningChips).toHaveLength(2);
    expect(eveningChips.map((c) => c.id)).toEqual(["plan_tomorrow", "add_groceries"]);

    // Youth evening -> max 2 chips
    const youthChips = getContextualAylaSuggestions({
      isYouth: true,
      hour: 19,
      groceriesLoadedAndEmpty: false,
      openTasksCount: 0,
    });
    expect(youthChips).toHaveLength(2);
  });
});

describe("RealHome cleanup & interaction suite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    clearHomeDeviceMemoryForTests();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // 2026-05-15 10:00:00 Asia/Baku (+04:00) == 2026-05-15T06:00:00.000Z
    vi.setSystemTime(new Date("2026-05-15T06:00:00.000Z"));

    mockOrganizerAction.mockResolvedValue({ ok: true });
    mockOrganizerData.lists = [
      {
        id: "list-weekly",
        family_id: "fam-aliyev-real",
        name: "Weekly",
        kind: "weekly",
        archived_at: null,
        created_by: "user-kamran",
      },
    ];
    mockOrganizerData.events = [
      makeLoadedEvent({
        id: "evt-allday",
        title: "Family Picnic",
        all_day: true,
        starts_at: "2026-05-15T00:00:00.000Z",
        ends_at: "2026-05-16T00:00:00.000Z",
      }),
      makeLoadedEvent({
        id: "evt-earlier",
        title: "Morning Dropoff",
        starts_at: "2026-05-15T04:00:00.000Z", // 08:00
        ends_at: "2026-05-15T05:00:00.000Z", // 09:00
      }),
      makeLoadedEvent({
        id: "evt-now",
        title: "Dentist Visit",
        category: "health",
        starts_at: "2026-05-15T05:30:00.000Z", // 09:30
        ends_at: "2026-05-15T06:30:00.000Z", // 10:30
      }),
      makeLoadedEvent({
        id: "evt-next",
        title: "Team Lunch",
        starts_at: "2026-05-15T06:40:00.000Z", // 10:40 (+40 min)
        ends_at: "2026-05-15T07:30:00.000Z",
      }),
      makeLoadedEvent({
        id: "evt-later",
        title: "Guitar Lesson",
        starts_at: "2026-05-15T10:00:00.000Z", // 14:00
        ends_at: "2026-05-15T11:00:00.000Z",
      }),
    ];
    mockOrganizerData.tasks = [
      {
        id: "t1",
        family_id: "fam-aliyev-real",
        created_by: "user-kamran",
        assigned_member_id: "mem-kamran",
        title: "Task One",
        notes: null,
        due_at: null,
        status: "open",
        visibility: "family",
      },
      {
        id: "t2",
        family_id: "fam-aliyev-real",
        created_by: "user-kamran",
        assigned_member_id: "mem-kamran",
        title: "Task Two",
        notes: null,
        due_at: null,
        status: "open",
        visibility: "family",
      },
      {
        id: "t3",
        family_id: "fam-aliyev-real",
        created_by: "user-kamran",
        assigned_member_id: "mem-kamran",
        title: "Task Three",
        notes: null,
        due_at: null,
        status: "open",
        visibility: "family",
      },
      {
        id: "t4",
        family_id: "fam-aliyev-real",
        created_by: "user-kamran",
        assigned_member_id: "mem-kamran",
        title: "Task Four Hidden",
        notes: null,
        due_at: null,
        status: "open",
        visibility: "family",
      },
    ];
    mockOrganizerData.items = [
      {
        id: "g1",
        list_id: "list-weekly",
        family_id: "fam-aliyev-real",
        name: "Milk",
        quantity: "2L",
        category: "dairy",
        note: null,
        is_checked: false,
        assigned_member_id: null,
      },
      {
        id: "g2",
        list_id: "list-weekly",
        family_id: "fam-aliyev-real",
        name: "Bread",
        quantity: "1",
        category: "bakery",
        note: null,
        is_checked: false,
        assigned_member_id: null,
      },
      {
        id: "g3",
        list_id: "list-weekly",
        family_id: "fam-aliyev-real",
        name: "Apples",
        quantity: "1kg",
        category: "produce",
        note: null,
        is_checked: false,
        assigned_member_id: null,
      },
      {
        id: "g4",
        list_id: "list-weekly",
        family_id: "fam-aliyev-real",
        name: "Hidden Coffee",
        quantity: "250g",
        category: "pantry",
        note: null,
        is_checked: false,
        assigned_member_id: null,
      },
    ];
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    cleanup();
    document.querySelectorAll("[data-sheet-exit]").forEach((el) => el.remove());
  });

  it("renders Hero Now ('now until HH:MM') and Hero Next when Now is absent, hides Coming up, and keeps Earlier today strictly at the end", async () => {
    renderWithProviders(
      <RealHome account={makeAccount({ role: "owner" })} onCalendar={vi.fn()} onGoToAi={vi.fn()} />,
    );

    expect(await screen.findByTestId("timeline-now")).toBeTruthy();
    expect(screen.getByTestId("timeline-now").textContent).toContain("Dentist Visit");
    expect(screen.getByTestId("timeline-now").textContent).toContain("09:30–10:30");
    expect(screen.getByTestId("timeline-now").textContent).toContain(
      en["real.home.timeline.nowUntil"].replace("{time}", "10:30"),
    );

    // Next becomes part of remaining rows (All day + Now + Next + Later = 4 remaining, NOT counting earlier)
    expect(screen.getByTestId("home-timeline-count").textContent).toContain(
      en["real.home.remainingCount"].replace("{n}", "4"),
    );
    expect(screen.queryByText(en["home.calendar"])).toBeNull();

    expect(screen.getByTestId("timeline-all-day")).toBeTruthy();
    expect(screen.getByTestId("timeline-later").textContent).toContain("Team Lunch");
    expect(screen.getByTestId("timeline-later").textContent).toContain("Guitar Lesson");

    // Earlier today collapsed by default and placed strictly after later rows
    const toggle = screen.getByTestId("earlier-today-toggle");
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Morning Dropoff")).toBeNull();
    const laterEl = screen.getByTestId("timeline-later");
    const earlierEl = screen.getByTestId("timeline-earlier");
    expect(
      laterEl.compareDocumentPosition(earlierEl) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Morning Dropoff")).toBeTruthy();
    expect(screen.getByTestId("event-passed-badge-evt-earlier:2026-05-15").textContent).toBe(
      en["real.home.timeline.passed"],
    );
  });

  it("renders Hero Next with live countdown when no event is happening now, updating on 60s tick", async () => {
    mockOrganizerData.events = mockOrganizerData.events.filter((e) => e.id !== "evt-now");
    renderWithProviders(
      <RealHome account={makeAccount({ role: "owner" })} onCalendar={vi.fn()} onGoToAi={vi.fn()} />,
    );

    const heroNext = await screen.findByTestId("timeline-next");
    expect(heroNext.textContent).toContain("Team Lunch");
    expect(heroNext.textContent).toContain("in 40 min");
    expect(heroNext.textContent).toContain("10:40");

    await act(async () => {
      vi.advanceTimersByTime(60_000);
    });
    expect(screen.getByTestId("timeline-next").textContent).toContain("in 39 min");
  });

  it("toggles done via click & Enter/Space without showing a Done toast, persists locally same day, never mutates organizerAction", async () => {
    const account = makeAccount({ role: "owner" });
    const { unmount } = renderWithProviders(
      <RealHome account={account} onCalendar={vi.fn()} onGoToAi={vi.fn()} />,
    );

    const circle = await screen.findByTestId("event-done-toggle-evt-now:2026-05-15");
    expect(circle.getAttribute("aria-checked")).toBe("false");

    fireEvent.click(circle);
    expect(circle.getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("timeline-row-evt-now:2026-05-15").className).toContain("opacity-55");
    expect(screen.queryByTestId("home-done-toast")).toBeNull();
    expect(screen.getByTestId("home-device-done-note")).toBeTruthy();
    expect(mockOrganizerAction).not.toHaveBeenCalled();

    // Tapping circle again clears done state immediately
    fireEvent.click(circle);
    expect(circle.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByTestId("home-done-toast")).toBeNull();

    // Keyboard Enter toggles done without toast; Space toggles off and back on
    fireEvent.keyDown(circle, { key: "Enter" });
    expect(circle.getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByTestId("home-done-toast")).toBeNull();

    fireEvent.keyDown(circle, { key: " " });
    expect(circle.getAttribute("aria-checked")).toBe("false");
    fireEvent.keyDown(circle, { key: " " });
    expect(circle.getAttribute("aria-checked")).toBe("true");

    // Remount same day -> stays checked
    unmount();
    renderWithProviders(<RealHome account={account} onCalendar={vi.fn()} />);
    const remountCircle = await screen.findByTestId("event-done-toggle-evt-now:2026-05-15");
    expect(remountCircle.getAttribute("aria-checked")).toBe("true");
  });

  it("opens EventDetails on short tap, opens EventEditor on 1200ms hold & '...' button, and cancels hold on early release or >10px move", async () => {
    const vibrateMock = vi.fn();
    Object.defineProperty(navigator, "vibrate", {
      value: vibrateMock,
      configurable: true,
    });

    renderWithProviders(<RealHome account={makeAccount({ role: "owner" })} onCalendar={vi.fn()} />);

    const bodyBtn = await screen.findByTestId("event-body-evt-now:2026-05-15");

    // 1. Short tap opens EventDetails (not done, not EventEditor)
    fireEvent.click(bodyBtn);
    expect(await screen.findByRole("dialog", { name: "Dentist Visit" })).toBeTruthy();
    expect(
      screen.getByTestId("event-done-toggle-evt-now:2026-05-15").getAttribute("aria-checked"),
    ).toBe("false");
    fireEvent.keyDown(document, { key: "Escape" });

    // 2. Early release (< 1200ms) does NOT open EventEditor
    fireEvent.pointerDown(bodyBtn, { button: 0, clientX: 50, clientY: 50, pointerType: "touch" });
    await act(async () => {
      vi.advanceTimersByTime(800);
    });
    fireEvent.pointerUp(bodyBtn);
    expect(screen.queryByRole("dialog", { name: en["m2.edit"] })).toBeNull();

    // 3. Moving > 10px cancels hold & click
    fireEvent.pointerDown(bodyBtn, { button: 0, clientX: 50, clientY: 50, pointerType: "touch" });
    fireEvent.pointerMove(bodyBtn, { clientX: 65, clientY: 50 }); // dx = 15 > 10
    await act(async () => {
      vi.advanceTimersByTime(LONG_PRESS_MS + 50);
    });
    expect(screen.queryByRole("dialog", { name: en["m2.edit"] })).toBeNull();

    // 4. Holding for 1200ms opens EventEditor directly and vibrates
    fireEvent.pointerDown(bodyBtn, { button: 0, clientX: 50, clientY: 50, pointerType: "touch" });
    await act(async () => {
      vi.advanceTimersByTime(LONG_PRESS_MS);
    });
    expect(vibrateMock).toHaveBeenCalledWith(15);
    expect(await screen.findByRole("dialog", { name: en["m2.edit"] })).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });

    // 5. Clicking "..." button opens EventEditor cleanly
    const settingsBtn = screen.getByTestId("event-settings-btn-evt-now:2026-05-15");
    fireEvent.click(settingsBtn);
    expect(await screen.findByRole("dialog", { name: en["m2.edit"] })).toBeTruthy();
  });

  it("prevents non-editors (child and adult on another's family event) from seeing '...' or holding to edit and renders Youth Home with Ayla strip + ChildMoneyHomeCard", async () => {
    mockOrganizerData.events = mockOrganizerData.events.map((evt) =>
      evt.id === "evt-now"
        ? {
            ...evt,
            event_participants: [
              ...evt.event_participants,
              { member_id: "mem-fidan", response: "accepted" },
            ],
          }
        : evt,
    );

    // Child test (Youth Home)
    const childView = renderWithProviders(
      <RealHome
        account={makeAccount({ role: "child" })}
        onCalendar={vi.fn()}
        onOpenChildMoney={vi.fn()}
        onGoToAi={vi.fn()}
      />,
    );
    const childBody = await screen.findByTestId("event-body-evt-now:2026-05-15");
    expect(screen.getByTestId("real-youth-home")).toBeTruthy();
    expect(screen.queryByRole("tab", { name: en["seg.ourFamily"] })).toBeNull();
    expect(screen.getByTestId("child-money-home-card")).toBeTruthy();
    if (AYLA_ENABLED_FOR_YOUTH) {
      expect(screen.getByTestId("home-ayla-strip")).toBeTruthy();
    }
    expect(screen.getByTestId("home-floating-add-btn")).toBeTruthy();
    expect(screen.queryByTestId("home-hold-edit-hint")).toBeNull();
    expect(screen.queryByTestId("event-settings-btn-evt-now:2026-05-15")).toBeNull();
    // Child can still tap check circle
    fireEvent.click(screen.getByTestId("event-done-toggle-evt-now:2026-05-15"));
    expect(
      screen.getByTestId("event-done-toggle-evt-now:2026-05-15").getAttribute("aria-checked"),
    ).toBe("true");
    // Child cannot hold to open EventEditor
    fireEvent.pointerDown(childBody, { button: 0, clientX: 10, clientY: 10 });
    await act(async () => {
      vi.advanceTimersByTime(LONG_PRESS_MS + 100);
    });
    expect(screen.queryByRole("dialog", { name: en["m2.edit"] })).toBeNull();
    childView.unmount();

    // Adult viewing owner's event in Family mode
    mockOrganizerData.events = [
      makeLoadedEvent({
        id: "evt-owner-only",
        created_by: "user-kamran",
        title: "Owner Created Event",
        visibility: "family",
        starts_at: "2026-05-15T05:30:00.000Z",
        ends_at: "2026-05-15T06:30:00.000Z",
      }),
    ];
    renderWithProviders(
      <RealHome
        account={makeAccount({ role: "adult", userId: "user-gunel" })}
        onCalendar={vi.fn()}
      />,
    );
    fireEvent.click(await screen.findByRole("tab", { name: en["seg.ourFamily"] }));
    const adultBody = await screen.findByTestId("event-body-evt-owner-only:2026-05-15");
    expect(screen.queryByTestId("event-settings-btn-evt-owner-only:2026-05-15")).toBeNull();
    fireEvent.pointerDown(adultBody, { button: 0, clientX: 10, clientY: 10 });
    await act(async () => {
      vi.advanceTimersByTime(LONG_PRESS_MS + 100);
    });
    expect(screen.queryByRole("dialog", { name: en["m2.edit"] })).toBeNull();
  });

  it("enforces single-line nickname/first-name truncation, Ayla strip + max 2 chips pre-fill, hidden Moments, max 3 tasks/groceries, and hides 52px FAB when a sheet opens", async () => {
    expect(MOMENTS_ENABLED).toBe(false);
    const onGoToAi = vi.fn();
    const longAccount = makeAccount({
      role: "owner",
      displayName: "VeryLongFirstNameWithoutAnySpacesExceedingFortyCharacters Surname",
    });

    renderWithProviders(
      <RealHome account={longAccount} onCalendar={vi.fn()} onGoToAi={onGoToAi} />,
    );

    // Single-line truncate on first name & family name
    const nameEl = await screen.findByTestId("home-greeting-name");
    expect(nameEl.textContent).toBe("VeryLongFirstNameWithoutAnySpacesExceedingFortyCharacters");
    expect(nameEl.className).toContain("truncate");
    expect(screen.getByTestId("home-family-chip").className).toContain("truncate");

    // Moments hidden on Home
    expect(screen.queryByTestId("real-moments-section")).toBeNull();

    // Ayla 56px strip + max 2 non-wrapping chips
    const aylaStrip = screen.getByTestId("home-ayla-strip");
    expect(aylaStrip.className).toContain("h-14");
    fireEvent.click(aylaStrip);
    expect(onGoToAi).toHaveBeenCalledWith();

    const chipsRow = screen.getByTestId("home-ayla-chips-row");
    const chipButtons = chipsRow.querySelectorAll("button");
    expect(chipButtons.length).toBeGreaterThanOrEqual(1);
    expect(chipButtons.length).toBeLessThanOrEqual(2);
    expect(chipButtons[0]!.className).toContain("whitespace-nowrap");
    fireEvent.click(chipButtons[0]!);
    expect(onGoToAi).toHaveBeenLastCalledWith(expect.any(String));

    // Tasks capped at 3
    expect(screen.getByText("Task One")).toBeTruthy();
    expect(screen.getByText("Task Two")).toBeTruthy();
    expect(screen.getByText("Task Three")).toBeTruthy();
    expect(screen.queryByText("Task Four Hidden")).toBeNull();

    // Switch to Family -> Groceries capped at 3
    fireEvent.click(screen.getByRole("tab", { name: en["seg.ourFamily"] }));
    expect(await screen.findByTestId("home-groceries-card")).toBeTruthy();
    expect(screen.getByText("Milk")).toBeTruthy();
    expect(screen.getByText("Bread")).toBeTruthy();
    expect(screen.getByText("Apples")).toBeTruthy();
    expect(screen.queryByText("Hidden Coffee")).toBeNull();

    // Scroll container keeps >=96px bottom padding (pb-28)
    expect(screen.getByTestId("real-adult-home").className).toContain("pb-28");

    // 52px floating "+" button hides when QuickAdd opens
    const fab = screen.getByTestId("home-floating-add-btn");
    expect(fab.className).toContain("size-[52px]");
    fireEvent.click(fab);
    expect(screen.queryByTestId("home-floating-add-btn")).toBeNull();

    const askAylaBtn = await screen.findByTestId("quick-add-ask-ayla");
    fireEvent.click(askAylaBtn);
    expect(onGoToAi).toHaveBeenCalledTimes(3);
  });

  it("renders calm time-of-day Hero empty card, All done status when only earlier events exist, and 1-row 48px empty states for Tasks and Groceries", async () => {
    // Only an earlier event exists -> "All done", Hero empty card shown, and Earlier today collapsed at end
    mockOrganizerData.events = [
      makeLoadedEvent({
        id: "evt-earlier",
        title: "Morning Dropoff",
        starts_at: "2026-05-15T04:00:00.000Z", // 08:00
        ends_at: "2026-05-15T05:00:00.000Z", // 09:00
      }),
    ];
    mockOrganizerData.tasks = [];
    mockOrganizerData.items = [];

    renderWithProviders(<RealHome account={makeAccount({ role: "owner" })} onCalendar={vi.fn()} />);

    expect(await screen.findByTestId("home-timeline-empty")).toBeTruthy();
    expect(screen.getByTestId("home-timeline-count").textContent).toContain(
      en["real.home.allDone"],
    );
    expect(screen.getByText(en["real.home.emptyEvents.morning"])).toBeTruthy();
    expect(screen.getByTestId("home-empty-add-event")).toBeTruthy();
    expect(screen.getByTestId("timeline-earlier")).toBeTruthy();

    // Hero empty card precedes Earlier today
    expect(
      screen
        .getByTestId("home-timeline-empty")
        .compareDocumentPosition(screen.getByTestId("timeline-earlier")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // 48px 1-row Tasks empty card
    const tasksEmpty = screen.getByTestId("home-tasks-empty");
    expect(tasksEmpty.className).toContain("min-h-12");
    expect(tasksEmpty.textContent).toContain(en["real.home.emptyTasksShort"]);
    expect(screen.getByTestId("home-empty-add-task").textContent).toContain(
      en["real.home.addShort"],
    );

    // 48px 1-row Groceries empty card
    fireEvent.click(screen.getByRole("tab", { name: en["seg.ourFamily"] }));
    const grocEmpty = await screen.findByTestId("home-groceries-empty");
    expect(grocEmpty.className).toContain("min-h-12");
    expect(grocEmpty.textContent).toContain(en["real.home.emptyGroceriesShort"]);
    expect(screen.getByTestId("home-empty-add-grocery").textContent).toContain(
      en["real.home.addShort"],
    );
  });

  it("respects prefers-reduced-motion (no vibrate, no scale/pop-in classes)", async () => {
    const vibrateMock = vi.fn();
    Object.defineProperty(navigator, "vibrate", { value: vibrateMock, configurable: true });
    const origMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    try {
      renderWithProviders(
        <RealHome account={makeAccount({ role: "owner" })} onCalendar={vi.fn()} />,
      );
      const circle = await screen.findByTestId("event-done-toggle-evt-now:2026-05-15");
      fireEvent.click(circle);
      expect(circle.innerHTML).not.toContain("pop-in");

      const bodyBtn = screen.getByTestId("event-body-evt-now:2026-05-15");
      fireEvent.pointerDown(bodyBtn, { button: 0, clientX: 20, clientY: 20 });
      expect(screen.getByTestId("timeline-row-evt-now:2026-05-15").className).not.toContain(
        "scale-[0.98]",
      );
      await act(async () => {
        vi.advanceTimersByTime(LONG_PRESS_MS);
      });
      expect(vibrateMock).not.toHaveBeenCalled();
    } finally {
      window.matchMedia = origMatchMedia;
    }
  });

  it("renders all new real.home.* UI labels in az, en, ru, and tr without missing translations", async () => {
    const dicts = { az, en, ru, tr } as const;
    for (const lang of ["az", "en", "ru", "tr"] as const) {
      const view = renderWithProviders(
        <RealHome
          account={makeAccount({ role: "owner" })}
          onCalendar={vi.fn()}
          onGoToAi={vi.fn()}
        />,
        lang,
      );
      expect(await screen.findByTestId("timeline-now")).toBeTruthy();
      expect(screen.getByText(dicts[lang]["real.home.aylaPlaceholder"])).toBeTruthy();
      expect(screen.getByText(dicts[lang]["real.home.holdEditHint"])).toBeTruthy();
      expect(screen.getByText(dicts[lang]["cal.today"])).toBeTruthy();
      view.unmount();
    }
  });
});
