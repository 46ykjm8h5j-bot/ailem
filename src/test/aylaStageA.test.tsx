import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, LANGUAGE_STORAGE_KEY, type Lang } from "@/i18n";
import { az } from "@/i18n/az";
import { en } from "@/i18n/en";
import { ru } from "@/i18n/ru";
import { tr } from "@/i18n/tr";
import type { AccountData } from "@/features/account/functions";
import { resolveAccountTabIds } from "@/features/account/tabs";
import { isAylaYouthEnabled } from "@/features/ayla/config";
import {
  buildCompactContextSnapshot,
  buildFilteredContextPayload,
  type AylaUserContext,
} from "@/features/ayla/context.server";
import {
  createAylaChatHandler,
  createAylaConfigHandler,
  formatAylaUsageLog,
  toProposal,
} from "@/features/ayla/chatHandler.server";
import { createAylaTranscribeHandler } from "@/features/ayla/transcribeHandler.server";
import {
  buildAylaSystemPrompt,
  detectDominantTextLang,
  resolveLocalNowInfo,
} from "@/features/ayla/safety";
import { localFields } from "@/features/organizer/time";
import type {
  EventRow,
  ItemRow,
  ListRow,
  FamilyRole as MemberRole,
  TaskRow,
} from "@/integrations/firebase/types";

const sendAylaChatTurnMock = vi.fn(
  async (_params?: unknown): Promise<{ ok: true } | { ok: false; code: string }> => ({ ok: true }),
);

vi.mock("@/integrations/firebase/firebase", () => ({
  auth: {
    authStateReady: vi.fn(async () => {}),
    currentUser: {
      uid: "youth-uid",
      getIdToken: vi.fn(async () => "fake-firebase-token"),
    },
  },
}));

vi.mock("@/features/ayla/confirmAction", () => ({
  fetchAylaMessages: vi.fn(async () => []),
  saveAylaMessage: vi.fn(async () => {}),
  clearAylaHistory: vi.fn(async () => {}),
  confirmAylaProposal: vi.fn(async () => ({ ok: true, error: null })),
  setAylaProposalStatus: vi.fn(async () => {}),
}));

vi.mock("@/features/ayla/chat", () => ({
  sendAylaChatTurn: (params: unknown) => sendAylaChatTurnMock(params),
  fetchAylaYouthEnabled: vi.fn(async () => true),
}));

import { RealAiScreen } from "@/features/ayla/RealAiScreen";

function makeEvent(
  partial: Partial<EventRow> & { id: string; title: string; created_by: string },
): EventRow {
  return {
    family_id: "fam-1",
    description: "",
    location_text: "",
    category: "family",
    starts_at: "2026-12-13T07:00:00Z",
    ends_at: "2026-12-13T08:00:00Z",
    all_day: false,
    timezone: "Asia/Baku",
    visibility: "family",
    recurrence: null,
    followup_enabled: false,
    participant_member_ids: [],
    participant_responses: {},
    skipped_dates: [],
    completions: {},
    event_participants: [],
    event_exceptions: [],
    event_completions: [],
    created_at: "2026-12-01T08:00:00Z",
    updated_at: "2026-12-01T08:00:00Z",
    ...partial,
  };
}

function makeTask(
  partial: Partial<TaskRow> & { id: string; title: string; created_by: string },
): TaskRow {
  return {
    family_id: "fam-1",
    notes: "",
    assigned_member_id: null,
    due_at: null,
    visibility: "family",
    linked_event_id: null,
    status: "open",
    completed_at: null,
    completed_by_member_id: null,
    created_at: "2026-12-01T08:00:00Z",
    updated_at: "2026-12-01T08:00:00Z",
    ...partial,
  };
}

function makeContext(overrides: Partial<AylaUserContext> = {}): AylaUserContext {
  return {
    uid: "adult-uid",
    familyId: "fam-1",
    memberId: "mem-adult",
    role: "adult",
    displayName: "Parent One",
    language: "az",
    timezone: "Asia/Baku",
    todayIso: "2026-12-13",
    members: [
      { member_id: "mem-adult", display_name: "Parent One", role: "adult" },
      { member_id: "mem-child", display_name: "Child One", role: "child" },
    ],
    events: [
      {
        title: "Dentist visit",
        date: "2026-12-13",
        start_local: "11:00",
        end_local: "12:00",
        cat: "health",
        loc: "City Clinic",
      },
    ],
    tasks: [],
    groceryLists: [{ id: "list-1", name: "Weekly", kind: "weekly" }],
    groceryItems: [],
    ...overrides,
  };
}

function makeAccount(role: MemberRole): AccountData {
  return {
    profile: {
      id: "youth-uid",
      display_name: "Member One",
      language: "en",
      birthday: null,
      timezone: "Asia/Baku",
      timezone_initialized: true,
      avatar_url: null,
      family_id: "fam-1",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    family: {
      id: "fam-1",
      name: "Family One",
      created_by: "owner-uid",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    membership: {
      id: "mem-1",
      family_id: "fam-1",
      user_id: "youth-uid",
      display_name: "Member One",
      nickname: null,
      role,
      status: "active",
      relationship: null,
      joined_at: "2026-01-01T00:00:00Z",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    preferences: {
      user_id: "youth-uid",
      quiet_hours_start: "22:00",
      quiet_hours_end: "08:00",
      notification_settings: { family: true, reminders: true },
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    members: [],
    invitations: [],
    guardians: [],
  };
}

describe("Stage A — A1: Local wall-clock times & DST safety", () => {
  it("converts 11:00–12:00 Asia/Baku event to local wall-clock time and omits UTC strings", () => {
    const filtered = buildFilteredContextPayload({
      uid: "adult-uid",
      memberId: "mem-adult",
      timezone: "Asia/Baku",
      todayIso: "2026-12-13",
      members: [{ id: "mem-adult", display_name: "Parent One", role: "adult", status: "active" }],
      events: [
        makeEvent({
          id: "ev-baku",
          title: "Dentist visit",
          created_by: "adult-uid",
          starts_at: "2026-12-13T07:00:00Z",
          ends_at: "2026-12-13T08:00:00Z",
          timezone: "Asia/Baku",
          category: "health",
          location_text: "City Clinic",
        }),
      ],
      tasks: [
        makeTask({
          id: "t-baku",
          title: "Pick up prescription",
          created_by: "adult-uid",
          due_at: "2026-12-14T14:00:00Z",
        }),
      ],
      lists: [],
      items: [],
    });

    expect(filtered.events).toEqual([
      {
        title: "Dentist visit",
        date: "2026-12-13",
        start_local: "11:00",
        end_local: "12:00",
        cat: "health",
        loc: "City Clinic",
      },
    ]);
    expect(filtered.tasks).toEqual([
      {
        title: "Pick up prescription",
        due_local: "2026-12-14 18:00",
      },
    ]);

    const snapshotJson = JSON.stringify(
      buildCompactContextSnapshot(
        makeContext({ events: filtered.events, tasks: filtered.tasks, members: filtered.members }),
      ),
    );
    expect(snapshotJson).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*Z/);
    expect(snapshotJson).not.toContain('"start"');
    expect(snapshotJson).not.toContain('"end"');
    expect(snapshotJson).not.toContain('"due_at"');
  });

  it("handles America/New_York DST cleanly in winter (EST) and summer (EDT)", () => {
    const winter = buildFilteredContextPayload({
      uid: "adult-uid",
      memberId: "mem-adult",
      timezone: "America/New_York",
      todayIso: "2026-01-15",
      members: [],
      events: [
        makeEvent({
          id: "ev-ny-winter",
          title: "Winter checkup",
          created_by: "adult-uid",
          starts_at: "2026-01-15T16:00:00Z",
          ends_at: "2026-01-15T17:00:00Z",
          timezone: "America/New_York",
        }),
      ],
      tasks: [],
      lists: [],
      items: [],
    });
    expect(winter.events[0]).toMatchObject({
      date: "2026-01-15",
      start_local: "11:00",
      end_local: "12:00",
    });

    const summer = buildFilteredContextPayload({
      uid: "adult-uid",
      memberId: "mem-adult",
      timezone: "America/New_York",
      todayIso: "2026-07-15",
      members: [],
      events: [
        makeEvent({
          id: "ev-ny-summer",
          title: "Summer checkup",
          created_by: "adult-uid",
          starts_at: "2026-07-15T15:00:00Z",
          ends_at: "2026-07-15T16:00:00Z",
          timezone: "America/New_York",
        }),
      ],
      tasks: [],
      lists: [],
      items: [],
    });
    expect(summer.events[0]).toMatchObject({
      date: "2026-07-15",
      start_local: "11:00",
      end_local: "12:00",
    });
  });

  it("keeps recurring event local times across DST transition, handles all-day and midnight-crossing events", () => {
    // 2026 US spring-forward DST happens Sunday 2026-03-08
    const recurring = buildFilteredContextPayload({
      uid: "adult-uid",
      memberId: "mem-adult",
      timezone: "America/New_York",
      todayIso: "2026-03-07",
      members: [],
      events: [
        makeEvent({
          id: "ev-rec",
          title: "Piano lesson",
          created_by: "adult-uid",
          starts_at: "2026-03-05T16:00:00Z", // Thu 11:00 EST
          ends_at: "2026-03-05T17:00:00Z", // Thu 12:00 EST
          timezone: "America/New_York",
          recurrence: { freq: "weekly", interval: 1 },
        }),
      ],
      tasks: [],
      lists: [],
      items: [],
    });
    expect(recurring.events.length).toBeGreaterThanOrEqual(2);
    for (const ev of recurring.events) {
      expect(ev.start_local).toBe("11:00");
      expect(ev.end_local).toBe("12:00");
    }

    const edgeEvents = buildFilteredContextPayload({
      uid: "adult-uid",
      memberId: "mem-adult",
      timezone: "Asia/Baku",
      todayIso: "2026-12-13",
      members: [],
      events: [
        makeEvent({
          id: "ev-all-day-single",
          title: "School holiday",
          created_by: "adult-uid",
          starts_at: "2026-12-15T00:00:00Z",
          ends_at: "2026-12-15T23:59:59Z",
          all_day: true,
        }),
        makeEvent({
          id: "ev-all-day-multi",
          title: "Winter trip",
          created_by: "adult-uid",
          starts_at: "2026-12-16T00:00:00Z",
          ends_at: "2026-12-18T23:59:59Z",
          all_day: true,
        }),
        makeEvent({
          id: "ev-midnight",
          title: "Late flight",
          created_by: "adult-uid",
          starts_at: "2026-12-13T19:00:00Z", // 23:00 Baku
          ends_at: "2026-12-13T21:00:00Z", // 01:00 next day Baku
          all_day: false,
        }),
      ],
      tasks: [],
      lists: [],
      items: [],
    });

    const singleAllDay = edgeEvents.events.find((e) => e.title === "School holiday");
    expect(singleAllDay).toEqual({
      title: "School holiday",
      date: "2026-12-15",
      all_day: true,
      cat: "family",
    });

    const multiAllDay = edgeEvents.events.find((e) => e.title === "Winter trip");
    expect(multiAllDay).toEqual({
      title: "Winter trip",
      date: "2026-12-16",
      end_date: "2026-12-18",
      all_day: true,
      cat: "family",
    });

    const midnightEv = edgeEvents.events.find((e) => e.title === "Late flight");
    expect(midnightEv).toEqual({
      title: "Late flight",
      date: "2026-12-13",
      end_date: "2026-12-14",
      start_local: "23:00",
      end_local: "01:00",
      cat: "family",
    });
  });

  it("includes exact local date, time, UTC offset, weekday, tomorrow, and no-conversion rule in system prompt", () => {
    const bakuNow = resolveLocalNowInfo({
      timezone: "Asia/Baku",
      now: new Date("2026-12-13T07:30:00Z"),
    });
    expect(bakuNow).toEqual({
      date: "2026-12-13",
      time: "11:30",
      timezone: "Asia/Baku",
      offset: "+04:00",
      weekday: "Sunday",
      tomorrowDate: "2026-12-14",
    });

    const nyWinter = resolveLocalNowInfo({
      timezone: "America/New_York",
      now: new Date("2026-01-15T16:15:00Z"),
    });
    expect(nyWinter.offset).toBe("-05:00");
    expect(nyWinter.time).toBe("11:15");

    const nySummer = resolveLocalNowInfo({
      timezone: "America/New_York",
      now: new Date("2026-07-15T15:15:00Z"),
    });
    expect(nySummer.offset).toBe("-04:00");
    expect(nySummer.time).toBe("11:15");

    const prompt = buildAylaSystemPrompt({
      language: "en",
      role: "adult",
      displayName: "Parent One",
      memberId: "mem-adult",
      todayIso: "2026-12-13",
      timezone: "Asia/Baku",
      now: new Date("2026-12-13T07:30:00Z"),
    });
    expect(prompt).toContain(
      "Current local date and time: 2026-12-13 11:30, Asia/Baku (UTC+04:00).",
    );
    expect(prompt).toContain("Today is Sunday. Tomorrow is 2026-12-14.");
    expect(prompt).toContain(
      "Every time in the data is already local wall-clock time in this timezone. Never convert times and never mention UTC.",
    );
  });

  it("converts proposal local times to UTC and round-trips back to identical local times for ProposalCard", () => {
    const ctx = makeContext({ timezone: "Asia/Baku", todayIso: "2026-12-13" });
    const prop = toProposal(
      "propose_event",
      {
        title: "Dentist",
        date: "2026-12-13",
        start_time: "11:00",
        end_time: "12:00",
      },
      ctx,
    );
    expect(prop?.kind).toBe("event");
    if (prop?.kind === "event") {
      expect(prop.data.starts_at).toBe("2026-12-13T07:00:00Z");
      expect(prop.data.ends_at).toBe("2026-12-13T08:00:00Z");
      expect(localFields(prop.data.starts_at, prop.data.timezone)).toEqual({
        date: "2026-12-13",
        time: "11:00",
      });
      expect(localFields(prop.data.ends_at, prop.data.timezone)).toEqual({
        date: "2026-12-13",
        time: "12:00",
      });
    }

    const midnightProp = toProposal(
      "propose_event",
      {
        title: "Late flight",
        date: "2026-12-13",
        start_time: "23:00",
        end_time: "01:00",
      },
      ctx,
    );
    expect(midnightProp?.kind).toBe("event");
    if (midnightProp?.kind === "event") {
      expect(localFields(midnightProp.data.starts_at, midnightProp.data.timezone)).toEqual({
        date: "2026-12-13",
        time: "23:00",
      });
      expect(localFields(midnightProp.data.ends_at, midnightProp.data.timezone)).toEqual({
        date: "2026-12-14",
        time: "01:00",
      });
    }
  });
});

describe("Stage A — A2: Per-word reply language detection", () => {
  it("detects everyday English questions even when profile language is az", () => {
    expect(detectDominantTextLang("Do I have a meeting at 5?", "az")).toBe("en");
    expect(detectDominantTextLang("What is on our list?", "az")).toBe("en");
    expect(detectDominantTextLang("Can you check if I am free?", "az")).toBe("en");
    expect(detectDominantTextLang("Dentist appointment Friday?", "az")).toBe("en");
  });

  it("detects az, tr, and ru cleanly", () => {
    expect(detectDominantTextLang("Sabah mənim nə planım var?", "en")).toBe("az");
    expect(detectDominantTextLang("Bu gun bizim ucun ne var?", "en")).toBe("az");
    expect(detectDominantTextLang("Yarın alışveriş listesinde ne var?", "en")).toBe("tr");
    expect(detectDominantTextLang("Bu aksam hangi yemek var?", "en")).toBe("tr");
    expect(detectDominantTextLang("Что у нас запланировано на завтра?", "en")).toBe("ru");
  });

  it("picks >= 50% majority in mixed sentences and falls back on ties or very short neutral messages", () => {
    // 60% Turkish (3 TR words) + 40% English (2 EN words)
    expect(detectDominantTextLang("yarın akşam alışveriş meeting list", "az")).toBe("tr");
    // 60% English (3 EN words) + 40% Azerbaijani (2 AZ words)
    expect(detectDominantTextLang("please check schedule sabah plan", "tr")).toBe("en");

    // Exact 50/50 tie (1 EN word + 1 RU word) falls back to previous user message language, then profile language
    expect(detectDominantTextLang("tomorrow завтра", "az", ["Yarın okul var mı?"])).toBe("tr");
    expect(detectDominantTextLang("tomorrow завтра", "az")).toBe("az");

    // Very short neutral replies fall back to previous user message, then profile language
    expect(detectDominantTextLang("ok", "az", ["Yarın okul var mı?"])).toBe("tr");
    expect(detectDominantTextLang("thanks", "az", ["Что на завтра?"])).toBe("ru");
    expect(detectDominantTextLang("ok", "az")).toBe("az");
  });

  it("passes detected language into chatHandler system prompt instead of profile language", async () => {
    let seenSystemPrompt = "";
    const handler = createAylaChatHandler({
      getApiKey: () => "test-key",
      verifyToken: async () => ({ uid: "adult-uid", idToken: "tok" }),
      loadContext: async () => makeContext({ language: "az" }),
      consumeRateLimit: async () => ({ userCount: 1, familyCount: 1 }),
      logUsage: () => {},
      generateStream: async ({ systemInstruction }) => {
        seenSystemPrompt = systemInstruction;
        async function* gen() {
          yield { text: "You have a dentist visit at 11:00." };
        }
        return gen();
      },
    });

    const res = await handler(
      new Request("http://localhost/api/ayla/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({ message: "Do I have a meeting at 5?", language: "az" }),
      }),
    );
    expect(res.status).toBe(200);
    await res.text();
    expect(seenSystemPrompt).toContain('REQUIRED REPLY LANGUAGE: English (language code: "en")');
  });
});

describe("Stage A — A3: Context compaction & zero-PII token logging", () => {
  it("significantly compacts a 60-event / 50-task / 80-item family payload while enforcing caps and permissions", () => {
    const today = "2026-12-13";
    const longDesc = "Detailed family schedule description ".repeat(10); // > 300 chars
    const longLoc = "Very Long Community Center Address Building Floor Room Number ".repeat(3); // > 160 chars
    const longNotes = "Remember to bring forms and verify schedule details ".repeat(8); // > 300 chars

    const members = [
      {
        id: "mem-1",
        display_name: "Parent One",
        role: "owner" as const,
        status: "active" as const,
      },
      {
        id: "mem-2",
        display_name: "Parent Two",
        role: "adult" as const,
        status: "active" as const,
      },
      { id: "mem-3", display_name: "Child One", role: "child" as const, status: "active" as const },
    ];

    const events: EventRow[] = Array.from({ length: 60 }, (_, idx) => {
      const dayOffset = idx % 20;
      const day = String(13 + dayOffset).padStart(2, "0");
      const hour = 8 + (idx % 10);
      const hh = String(hour).padStart(2, "0");
      const hhEnd = String(hour + 1).padStart(2, "0");
      return makeEvent({
        id: `ev-${idx}`,
        title: `Family Event ${idx + 1}`,
        created_by: idx === 59 ? "other-uid" : "adult-uid",
        visibility: idx === 59 ? "private" : "family",
        starts_at: `2026-12-${day}T${hh}:00:00Z`,
        ends_at: `2026-12-${day}T${hhEnd}:00:00Z`,
        description: idx % 3 === 0 ? longDesc : "",
        location_text: idx % 2 === 0 ? longLoc : "",
        category: "family",
      });
    });

    const tasks: TaskRow[] = Array.from({ length: 50 }, (_, idx) =>
      makeTask({
        id: `task-${idx}`,
        title: `Family Task ${idx + 1}`,
        created_by: "adult-uid",
        assigned_member_id: idx % 2 === 0 ? "mem-1" : null,
        due_at: idx % 2 === 0 ? "2026-12-15T14:00:00Z" : null,
        notes: idx % 3 === 0 ? longNotes : "",
      }),
    );

    const lists: ListRow[] = [
      {
        id: "list-1",
        family_id: "fam-1",
        name: "Weekly",
        kind: "weekly",
        archived_at: null,
        created_by: "adult-uid",
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
      {
        id: "list-2",
        family_id: "fam-1",
        name: "Pharmacy",
        kind: "custom",
        archived_at: null,
        created_by: "adult-uid",
        created_at: "2026-12-01T00:00:00Z",
        updated_at: "2026-12-01T00:00:00Z",
      },
    ];

    const items: ItemRow[] = Array.from({ length: 80 }, (_, idx) => ({
      id: `item-${idx}`,
      list_id: idx % 4 === 0 ? "list-2" : "list-1",
      family_id: "fam-1",
      name: `Grocery Item ${idx + 1}`,
      quantity: idx % 2 === 0 ? "2 pcs" : "",
      note: idx % 5 === 0 ? longNotes : "",
      category: idx % 3 === 0 ? "produce" : "",
      is_checked: false,
      assigned_member_id: null,
      sort_order: idx,
      checked_by_member_id: null,
      checked_at: null,
      created_by: "adult-uid",
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    }));

    // Old verbose snapshot shape (before Stage A3) for the same permitted records
    const oldVerbosePayload = {
      members: members.map((m) => ({
        member_id: m.id,
        display_name: m.display_name,
        role: m.role,
      })),
      events: events
        .filter((e) => e.visibility !== "private")
        .map((e) => ({
          id: e.id,
          title: e.title,
          date: e.starts_at.slice(0, 10),
          start: e.starts_at,
          end: e.ends_at,
          all_day: e.all_day,
          category: e.category,
          visibility: e.visibility,
          location_text: e.location_text,
          description: e.description.slice(0, 300),
        })),
      tasks: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        due_at: t.due_at,
        status: t.status,
        visibility: t.visibility,
        assigned_member_name:
          members.find((m) => m.id === t.assigned_member_id)?.display_name ?? null,
        notes: t.notes.slice(0, 200),
      })),
      grocery_lists: lists.map((l) => ({ id: l.id, name: l.name, kind: l.kind })),
      grocery_items: items.map((i) => ({
        id: i.id,
        list_id: i.list_id,
        list_name: lists.find((l) => l.id === i.list_id)?.name ?? "",
        name: i.name,
        quantity: i.quantity,
        category: i.category,
        note: i.note.slice(0, 120),
      })),
    };

    const filtered = buildFilteredContextPayload({
      uid: "adult-uid",
      memberId: "mem-1",
      timezone: "Asia/Baku",
      todayIso: today,
      members,
      events,
      tasks,
      lists,
      items,
    });

    // Private event from other-uid must still be excluded
    expect(filtered.events.some((e) => e.title === "Family Event 60")).toBe(false);

    const compactSnapshot = buildCompactContextSnapshot(
      makeContext({
        members: filtered.members,
        events: filtered.events,
        tasks: filtered.tasks,
        groceryLists: filtered.groceryLists,
        groceryItems: filtered.groceryItems,
      }),
    );

    const beforeChars = JSON.stringify(oldVerbosePayload).length;
    const afterChars = JSON.stringify(compactSnapshot).length;
    const reductionPct = Math.round(((beforeChars - afterChars) / beforeChars) * 100);

    // Emit observed counts for Stage A verification
    console.log(
      `[StageA-A3-Benchmark] before=${beforeChars} after=${afterChars} reduction=${reductionPct}%`,
    );

    expect(afterChars).toBeLessThan(beforeChars * 0.65);

    const compactJson = JSON.stringify(compactSnapshot);
    expect(compactJson).not.toContain('"visibility"');
    expect(compactJson).not.toContain(":null");
    expect(compactJson).not.toContain('"all_day":false');
    expect(compactJson).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}.*Z/);

    for (const ev of compactSnapshot.events) {
      if (ev.desc) expect(ev.desc.length).toBeLessThanOrEqual(160);
      if (ev.loc) expect(ev.loc.length).toBeLessThanOrEqual(80);
    }
    for (const t of compactSnapshot.tasks) {
      if (t.notes) expect(t.notes.length).toBeLessThanOrEqual(160);
    }
  });

  it("logs ONE JSON line per Gemini call with ONLY model, role, token counts and cost estimate (zero PII)", async () => {
    const usageLine = formatAylaUsageLog({
      model: "gemini-2.5-flash",
      role: "adult",
      usageMetadata: {
        promptTokenCount: 1200,
        candidatesTokenCount: 140,
        thoughtsTokenCount: 64,
      },
    });
    expect(JSON.parse(usageLine)).toEqual({
      event: "ayla_gemini_usage",
      model: "gemini-2.5-flash",
      role: "adult",
      prompt_tokens: 1200,
      candidates_tokens: 140,
      thinking_tokens: 64,
      estimated_usd: null,
    });

    const loggedLines: string[] = [];
    const handler = createAylaChatHandler({
      getApiKey: () => "test-key",
      getModel: () => "gemini-2.5-flash",
      verifyToken: async () => ({ uid: "adult-uid", idToken: "tok" }),
      loadContext: async () =>
        makeContext({
          familyId: "secret-family-id-999",
          displayName: "Confidential Name",
          events: [
            {
              title: "Confidential Therapy Session",
              date: "2026-12-13",
              start_local: "11:00",
              end_local: "12:00",
            },
          ],
        }),
      consumeRateLimit: async () => ({ userCount: 1, familyCount: 1 }),
      logUsage: (line) => loggedLines.push(line),
      generateStream: async () => {
        async function* gen() {
          yield {
            text: "You have an appointment at 11:00.",
            usageMetadata: {
              promptTokenCount: 950,
              candidatesTokenCount: 42,
              thoughtsTokenCount: 18,
            },
          };
        }
        return gen();
      },
    });

    const res = await handler(
      new Request("http://localhost/api/ayla/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({ message: "Secret user question about therapy", language: "en" }),
      }),
    );
    expect(res.status).toBe(200);
    await res.text();

    expect(loggedLines).toHaveLength(1);
    const parsed = JSON.parse(loggedLines[0]!) as Record<string, unknown>;
    expect(Object.keys(parsed).sort()).toEqual([
      "candidates_tokens",
      "estimated_usd",
      "event",
      "model",
      "prompt_tokens",
      "role",
      "thinking_tokens",
    ]);
    expect(parsed).toEqual({
      event: "ayla_gemini_usage",
      model: "gemini-2.5-flash",
      role: "adult",
      prompt_tokens: 950,
      candidates_tokens: 42,
      thinking_tokens: 18,
      estimated_usd: null,
    });
    expect(loggedLines[0]).not.toContain("Secret user question");
    expect(loggedLines[0]).not.toContain("Confidential");
    expect(loggedLines[0]).not.toContain("secret-family-id-999");
  });
});

describe("Stage A — A4: AYLA_YOUTH_ENABLED toggle (server + client)", () => {
  afterEach(() => {
    cleanup();
    sendAylaChatTurnMock.mockReset();
    sendAylaChatTurnMock.mockResolvedValue({ ok: true });
  });

  beforeEach(() => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
  });

  it("parses AYLA_YOUTH_ENABLED defaulting to false and disabling on 'false' or '0'", () => {
    const prev = process.env["AYLA_YOUTH_ENABLED"];
    try {
      delete process.env["AYLA_YOUTH_ENABLED"];
      expect(isAylaYouthEnabled()).toBe(false);
      process.env["AYLA_YOUTH_ENABLED"] = "true";
      expect(isAylaYouthEnabled()).toBe(true);
      process.env["AYLA_YOUTH_ENABLED"] = "false";
      expect(isAylaYouthEnabled()).toBe(false);
      process.env["AYLA_YOUTH_ENABLED"] = "FALSE";
      expect(isAylaYouthEnabled()).toBe(false);
      process.env["AYLA_YOUTH_ENABLED"] = "0";
      expect(isAylaYouthEnabled()).toBe(false);
    } finally {
      if (prev === undefined) delete process.env["AYLA_YOUTH_ENABLED"];
      else process.env["AYLA_YOUTH_ENABLED"] = prev;
    }
  });

  it("blocks child and teen on /api/ayla/chat and /api/ayla/transcribe when disabled, while allowing adults and when enabled", async () => {
    const consumeRateLimit = vi.fn(async () => ({ userCount: 1, familyCount: 1 }));
    const generateStream = vi.fn(async () => {
      async function* gen() {
        yield { text: "Hello!" };
      }
      return gen();
    });

    for (const role of ["child", "teen"] as const) {
      const chatHandler = createAylaChatHandler({
        getApiKey: () => "test-key",
        isYouthEnabled: () => false,
        verifyToken: async () => ({ uid: `${role}-uid`, idToken: "tok" }),
        loadContext: async () => makeContext({ role }),
        consumeRateLimit,
        generateStream,
        logUsage: () => {},
      });
      const res = await chatHandler(
        new Request("http://localhost/api/ayla/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
          body: JSON.stringify({ message: "Hi Ayla", language: "en" }),
        }),
      );
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ code: "ayla_unavailable_for_role" });

      const transcribeAudio = vi.fn(async () => ({ text: "hello" }));
      const transcribeHandler = createAylaTranscribeHandler({
        getApiKey: () => "test-key",
        isYouthEnabled: () => false,
        verifyToken: async () => ({ uid: `${role}-uid`, idToken: "tok" }),
        loadContext: async () => makeContext({ role }),
        consumeRateLimit,
        transcribeAudio,
      });
      const tRes = await transcribeHandler(
        new Request("http://localhost/api/ayla/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
          body: JSON.stringify({
            audioBase64: Buffer.from("audio-bytes").toString("base64"),
            mimeType: "audio/webm",
            durationMs: 2000,
          }),
        }),
      );
      expect(tRes.status).toBe(403);
      expect(await tRes.json()).toEqual({ code: "ayla_unavailable_for_role" });
      expect(transcribeAudio).not.toHaveBeenCalled();
    }

    expect(consumeRateLimit).not.toHaveBeenCalled();
    expect(generateStream).not.toHaveBeenCalled();

    // Adult still succeeds when youth is disabled
    const adultChatHandler = createAylaChatHandler({
      getApiKey: () => "test-key",
      isYouthEnabled: () => false,
      verifyToken: async () => ({ uid: "adult-uid", idToken: "tok" }),
      loadContext: async () => makeContext({ role: "adult" }),
      consumeRateLimit,
      generateStream,
      logUsage: () => {},
    });
    const adultRes = await adultChatHandler(
      new Request("http://localhost/api/ayla/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({ message: "Hi Ayla", language: "en" }),
      }),
    );
    expect(adultRes.status).toBe(200);
    await adultRes.text();

    // Child succeeds only with an explicit test override
    const childEnabledHandler = createAylaChatHandler({
      getApiKey: () => "test-key",
      isYouthEnabled: () => true,
      verifyToken: async () => ({ uid: "child-uid", idToken: "tok" }),
      loadContext: async () => makeContext({ role: "child" }),
      consumeRateLimit,
      generateStream,
      logUsage: () => {},
    });
    const childEnabledRes = await childEnabledHandler(
      new Request("http://localhost/api/ayla/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({ message: "Hi Ayla", language: "en" }),
      }),
    );
    expect(childEnabledRes.status).toBe(200);
    await childEnabledRes.text();
  });

  it("exposes /api/ayla/config and hides the AI tab for youth when disabled", async () => {
    const enabledRes = await createAylaConfigHandler({ isYouthEnabled: () => true })(
      new Request("http://localhost/api/ayla/config", { method: "GET" }),
    );
    expect(enabledRes.status).toBe(200);
    expect(await enabledRes.json()).toEqual({ youthEnabled: true });

    const disabledRes = await createAylaConfigHandler({ isYouthEnabled: () => false })(
      new Request("http://localhost/api/ayla/config", { method: "GET" }),
    );
    expect(disabledRes.status).toBe(200);
    expect(await disabledRes.json()).toEqual({ youthEnabled: false });

    expect(resolveAccountTabIds("child", false)).not.toContain("ai");
    expect(resolveAccountTabIds("teen", false)).not.toContain("ai");
    expect(resolveAccountTabIds("adult", false)).toContain("ai");
    expect(resolveAccountTabIds("owner", false)).toContain("ai");

    expect(resolveAccountTabIds("child", true)).toContain("ai");
    expect(resolveAccountTabIds("teen", true)).toContain("ai");
  });

  it("renders a friendly localized message in RealAiScreen when youth access is disabled or returns 403", async () => {
    const dicts: Record<Lang, Record<string, string>> = { az, en, ru, tr };
    for (const lang of ["az", "en", "ru", "tr"] as const) {
      expect(dicts[lang]["ayla.error.unavailableForRole"]?.length ?? 0).toBeGreaterThan(10);
    }

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <RealAiScreen account={makeAccount("child")} youthAvailable={false} />
        </I18nProvider>
      </QueryClientProvider>,
    );

    const unavailable = screen.getByTestId("ayla-youth-unavailable");
    expect(unavailable.textContent).toContain(en["ayla.error.unavailableForRole"]);
    expect(screen.queryByTestId("ayla-landing-grid")).toBeNull();

    // Also verify runtime 403 fallback if server disables youth mid-session
    sendAylaChatTurnMock.mockResolvedValueOnce({
      ok: false,
      code: "ayla_unavailable_for_role",
    });
    rerender(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <RealAiScreen account={makeAccount("teen")} youthAvailable={true} />
        </I18nProvider>
      </QueryClientProvider>,
    );

    fireEvent.click(screen.getByTestId("ayla-card-today"));
    await waitFor(() => {
      expect(screen.getByTestId("ayla-youth-unavailable").textContent).toContain(
        en["ayla.error.unavailableForRole"],
      );
    });
  });
});
