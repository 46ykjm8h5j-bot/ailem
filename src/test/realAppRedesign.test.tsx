import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { I18nProvider, LANGUAGE_STORAGE_KEY, type Lang } from "@/i18n";
import { az } from "@/i18n/az";
import { en } from "@/i18n/en";
import { ru } from "@/i18n/ru";
import { tr } from "@/i18n/tr";
import type { AccountData } from "@/features/account/functions";
import type { LoadedEvent, TaskRow } from "@/features/organizer/data";
import type { SafetyAlert, SavedPlaceGeo } from "@/features/safety/types";
import type { PingRow } from "@/integrations/firebase/types";

const {
  mockNavigate,
  mockSaveProfile,
  mockSavePreferences,
  mockActOnFamily,
  mockOrganizerAction,
  mockOrganizerData,
  mockProfileRepo,
} = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockSaveProfile: vi.fn(),
  mockSavePreferences: vi.fn(),
  mockActOnFamily: vi.fn(),
  mockOrganizerAction: vi.fn(),
  mockOrganizerData: {
    events: [] as LoadedEvent[],
    tasks: [] as TaskRow[],
  },
  mockProfileRepo: {
    getMyProfile: vi.fn(),
    updateMyProfile: vi.fn(),
    setAvatar: vi.fn(),
    removeAvatar: vi.fn(),
    getMember: vi.fn(),
    listFamilyMembers: vi.fn(),
    addEmergencyContact: vi.fn(),
    updateEmergencyContact: vi.fn(),
    deleteEmergencyContact: vi.fn(),
    isPersistent: () => true,
    subscribe: () => () => {},
    dispose: vi.fn(),
  },
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => mockNavigate,
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("firebase/auth", () => ({
  signOut: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/integrations/firebase/firebase", () => ({
  auth: { currentUser: { uid: "user-kamran" } },
  db: {},
}));

vi.mock("@/features/account/functions", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/account/functions")>();
  return {
    ...actual,
    saveProfile: (...args: unknown[]) => mockSaveProfile(...args),
    savePreferences: (...args: unknown[]) => mockSavePreferences(...args),
    actOnFamily: (...args: unknown[]) => mockActOnFamily(...args),
  };
});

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
        lists: [],
        items: [],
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

vi.mock("@/features/safety/FamilySafetySettings", () => ({
  FamilySafetySettings: () => <div data-testid="family-safety-settings">Safety Settings</div>,
}));

vi.mock("@/features/profile/firebaseRepository", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/profile/firebaseRepository")>();
  return {
    ...actual,
    createFirebaseProfileRepository: () => mockProfileRepo,
  };
});

import { AccountAppHeader } from "@/features/account/AccountApp";
import { RealHome } from "@/features/organizer/Home";
import { Calendar } from "@/features/organizer/Calendar";
import { RealInboxSheet } from "@/features/account/RealInboxSheet";
import { RealMessagesSheet } from "@/features/account/RealMessagesSheet";
import { RealSchoolScreen } from "@/features/account/RealSchoolScreen";
import { ProfileSheet } from "@/features/account/ProfileSheet";

function makeAccount(role: "owner" | "adult" | "teen" | "child" = "owner"): AccountData {
  const memberId =
    role === "child"
      ? "mem-fidan"
      : role === "teen"
        ? "mem-tural"
        : role === "adult"
          ? "mem-gunel"
          : "mem-kamran";
  const displayName =
    role === "child"
      ? "Fidan Əliyeva"
      : role === "teen"
        ? "Tural Əliyev"
        : role === "adult"
          ? "Günel Əliyeva"
          : "Kamran Əliyev";

  return {
    profile: {
      id: "user-kamran",
      display_name: displayName,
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
      user_id: "user-kamran",
      role,
      status: "active",
      display_name: displayName,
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
      {
        id: "mem-removed",
        family_id: "fam-aliyev-real",
        user_id: "user-old",
        role: "adult",
        status: "removed",
        display_name: "Köhnə Üzv",
      },
    ],
    invitations: [],
    guardians: [],
    preferences: {
      user_id: "user-kamran",
      notification_settings: { family: true, reminders: true },
      quiet_hours_start: "22:00",
      quiet_hours_end: "08:00",
    },
    privacy: {
      user_id: "user-kamran",
      location_sharing_enabled: true,
    },
  };
}

function renderWithProviders(ui: ReactNode, lang: Lang = "en") {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider>{ui}</I18nProvider>
    </QueryClientProvider>,
  );
}

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectSourceFiles(full));
    } else if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("Real app redesign & hard data boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    // The synthetic account's calendar crosses midnight four hours before UTC.
    const todayIso = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Baku",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    mockOrganizerData.events = [
      {
        id: "evt-real-1",
        family_id: "fam-aliyev-real",
        created_by: "user-kamran",
        title: "Dentist Visit Baku",
        description: null,
        location_text: "Nizami Clinic",
        category: "health",
        starts_at: `${todayIso}T10:00:00.000Z`,
        ends_at: `${todayIso}T11:00:00.000Z`,
        all_day: false,
        timezone: "Asia/Baku",
        visibility: "family",
        recurrence: null,
        followup_enabled: false,
        event_participants: [{ member_id: "mem-kamran", response: "accepted" }],
        event_exceptions: [],
        event_completions: [],
      },
    ];
    mockOrganizerData.tasks = [
      {
        id: "task-real-1",
        family_id: "fam-aliyev-real",
        created_by: "user-kamran",
        assigned_member_id: "mem-kamran",
        title: "Pay utility bill",
        notes: null,
        due_at: null,
        status: "open",
        visibility: "family",
      },
    ];
    mockSaveProfile.mockResolvedValue({ ok: true });
    mockSavePreferences.mockResolvedValue({ ok: true });
    mockActOnFamily.mockResolvedValue({ ok: true });
    mockOrganizerAction.mockResolvedValue({ ok: true });
    const defaultProfile = {
      id: "mem-kamran",
      displayName: "Kamran Əliyev",
      nickname: "Kamran",
      aboutMe: "At work",
      phone: "+994 50 111 22 33",
      email: "kamran@example.com",
      birthday: "1989-04-12",
      role: "owner" as const,
      familyId: "fam-aliyev-real",
      familyName: "Əliyev Ailəsi",
      mapColor: "forest" as const,
      avatar: { kind: "initials" as const, color: "forest" as const },
      emergencyContacts: [
        { id: "ec-1", name: "Nənə", relationship: "Grandmother", phone: "+994 50 222 33 44" },
      ],
      preferences: {
        language: "en" as const,
        appearance: "system" as const,
        units: "kmh" as const,
        timeFormat: "24h" as const,
        locationAudience: "family" as const,
      },
    };
    mockProfileRepo.getMyProfile.mockResolvedValue(defaultProfile);
    mockProfileRepo.updateMyProfile.mockImplementation(async (patch: Record<string, unknown>) => ({
      ...defaultProfile,
      ...patch,
    }));
    mockProfileRepo.setAvatar.mockResolvedValue(defaultProfile);
    mockProfileRepo.removeAvatar.mockResolvedValue(defaultProfile);
    mockProfileRepo.listFamilyMembers.mockResolvedValue([]);
    mockProfileRepo.addEmergencyContact.mockResolvedValue({
      id: "ec-2",
      name: "Babam",
      relationship: "Grandfather",
      phone: "+994 50 333 44 55",
    });
    mockProfileRepo.updateEmergencyContact.mockResolvedValue({
      id: "ec-1",
      name: "Nənə",
      relationship: "Grandmother",
      phone: "+994 50 222 33 44",
    });
    mockProfileRepo.deleteEmergencyContact.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    document.querySelectorAll("[data-sheet-exit]").forEach((el) => el.remove());
  });

  it("HARD DATA RULE: no file under src/features/account, src/features/organizer, or src/features/ayla imports sampleData or demo repositories", () => {
    const roots = [
      path.resolve(process.cwd(), "src/features/account"),
      path.resolve(process.cwd(), "src/features/organizer"),
      path.resolve(process.cwd(), "src/features/ayla"),
    ];
    const forbiddenImport =
      /^\s*import\b[^;\n]*from\s+["'][^"']*(sampleData|profileRepository|messageRepository)[^"']*["']/m;

    for (const root of roots) {
      const files = collectSourceFiles(root);
      expect(files.length).toBeGreaterThan(0);
      for (const file of files) {
        const content = fs.readFileSync(file, "utf8");
        expect(
          forbiddenImport.test(content),
          `Forbidden demo import found in ${path.relative(process.cwd(), file)}`,
        ).toBe(false);
      }
    }
  });

  it("AccountAppHeader + RealHome (Adult) render header controls, single-line first name, real events/tasks, hidden Moments, and zero sample people", async () => {
    const onOpenInbox = vi.fn();
    const onOpenMessages = vi.fn();
    const onOpenProfile = vi.fn();
    const account = makeAccount("owner");
    renderWithProviders(
      <>
        <AccountAppHeader
          account={account}
          unreadAlertsCount={3}
          onOpenInbox={onOpenInbox}
          onOpenMessages={onOpenMessages}
          onOpenProfile={onOpenProfile}
        />
        <RealHome account={account} onCalendar={vi.fn()} onGoToAi={vi.fn()} />
      </>,
    );

    expect(await screen.findByTestId("real-adult-home")).toBeTruthy();
    expect(screen.getByTestId("home-greeting-name").textContent).toBe("Kamran");
    expect(screen.getByText("Əliyev Ailəsi")).toBeTruthy();
    expect(await screen.findByText("Dentist Visit Baku")).toBeTruthy();
    expect(await screen.findByText("Pay utility bill")).toBeTruthy();
    // Moments hidden on Home in Stage 1
    expect(screen.queryByTestId("real-moments-section")).toBeNull();

    // Bell badge + messages + profile live in AccountAppHeader (only once!)
    expect(screen.getAllByTestId("inbox-bell-button")).toHaveLength(1);
    expect(screen.getByTestId("inbox-bell-badge").textContent).toBe("3");
    fireEvent.click(screen.getByTestId("inbox-bell-button"));
    expect(onOpenInbox).toHaveBeenCalledOnce();

    expect(screen.getAllByTestId("header-messages-btn")).toHaveLength(1);
    fireEvent.click(screen.getByTestId("header-messages-btn"));
    expect(onOpenMessages).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByTestId("header-profile-btn"));
    expect(onOpenProfile).toHaveBeenCalledOnce();

    // No demo/sample names anywhere in the DOM
    const bodyText = document.body.textContent ?? "";
    for (const sampleName of ["Leyla", "Rəşad", "Murad", "Nərmin"]) {
      expect(bodyText).not.toContain(sampleName);
    }
  });

  it("RealHome (Youth) & RealSchoolScreen render real youth layout with honest coming-soon School tab", async () => {
    const onOpenChildMoney = vi.fn();
    renderWithProviders(
      <>
        <RealHome
          account={makeAccount("child")}
          onCalendar={vi.fn()}
          onOpenChildMoney={onOpenChildMoney}
          onGoToAi={vi.fn()}
        />
        <RealSchoolScreen child onGoToAi={vi.fn()} />
      </>,
    );

    expect(await screen.findByTestId("real-youth-home")).toBeTruthy();
    expect(screen.getByTestId("home-greeting-name").textContent).toBe("Fidan");
    expect(await screen.findByTestId("child-money-home-card")).toBeTruthy();
    expect(screen.getByTestId("real-school-screen")).toBeTruthy();
    expect(screen.getByText(en["real.school.comingSoonTitle"])).toBeTruthy();
    expect(screen.queryByTestId("real-moments-section")).toBeNull();

    const bodyText = document.body.textContent ?? "";
    for (const sampleName of ["Leyla", "Rəşad", "Murad", "Nərmin"]) {
      expect(bodyText).not.toContain(sampleName);
    }
  });

  it("RealInboxSheet shows real safety alerts and live ping, marks read via callback, and shows empty state when filtered empty", async () => {
    const onMarkRead = vi.fn().mockResolvedValue(undefined);
    const onDismissPing = vi.fn().mockResolvedValue(undefined);
    const account = makeAccount("owner");
    const alerts: SafetyAlert[] = [
      {
        id: "alert-sos-1",
        familyId: "fam-aliyev-real",
        subjectMemberId: "mem-fidan",
        kind: "sos",
        placeId: null,
        note: "Need pickup near school gate",
        createdAt: new Date().toISOString(),
        readAt: null,
      },
      {
        id: "alert-arr-1",
        familyId: "fam-aliyev-real",
        subjectMemberId: "mem-tural",
        kind: "arrived",
        placeId: "place-home",
        note: null,
        createdAt: new Date().toISOString(),
        readAt: null,
      },
    ];
    const places: SavedPlaceGeo[] = [
      {
        id: "place-home",
        familyId: "fam-aliyev-real",
        name: "Baku Home",
        lat: 40.4093,
        lng: 49.8671,
        radiusM: 150,
        icon: "home",
        notifyOnArrive: true,
        notifyOnLeave: true,
        createdAt: new Date().toISOString(),
      },
    ];
    const ping: PingRow = {
      id: "ping-1",
      familyId: "fam-aliyev-real",
      fromMemberId: "mem-gunel",
      toMemberId: "mem-kamran",
      preset: "thinking_of_you",
      createdAt: new Date().toISOString(),
      seenAt: null,
    };

    renderWithProviders(
      <RealInboxSheet
        open
        onClose={vi.fn()}
        alerts={alerts}
        members={account.members}
        places={places}
        onMarkRead={onMarkRead}
        incomingPing={ping}
        onDismissPing={onDismissPing}
      />,
    );

    expect(screen.getByTestId("real-inbox-sheet")).toBeTruthy();
    expect(screen.getByText("Need pickup near school gate")).toBeTruthy();
    expect(screen.getByText("Baku Home")).toBeTruthy();
    expect(screen.getByTestId("real-inbox-ping-card")).toBeTruthy();

    // Mark SOS alert read
    const markReadButtons = screen.getAllByRole("button", { name: en["m6.alerts.markRead"] });
    fireEvent.click(markReadButtons[0]!);
    await waitFor(() => {
      expect(onMarkRead).toHaveBeenCalledWith("alert-sos-1");
    });

    // Filter by a member with zero alerts -> friendly empty state
    fireEvent.click(screen.getByRole("button", { name: /Kamran Əliyev/ }));
    expect(screen.getByTestId("real-inbox-empty")).toBeTruthy();
  });

  it("RealMessagesSheet lists active real family members + Family group with live active composer and no Preview chip", () => {
    const account = makeAccount("owner");
    const stubRepo = {
      ensureFamilyThread: vi.fn(),
      ensureDirectThread: vi.fn(),
      listThreads: vi.fn(async () => []),
      subscribeThreads: vi.fn((cb) => {
        cb([]);
        return () => {};
      }),
      listMessages: vi.fn(async () => ({ messages: [], oldestCursor: null, hasMore: false })),
      loadOlderMessages: vi.fn(async () => ({ messages: [], oldestCursor: null, hasMore: false })),
      subscribeMessages: vi.fn((_tid, cb) => {
        cb({ messages: [], oldestCursor: null, hasMore: false });
        return () => {};
      }),
      sendMessage: vi.fn(),
      toggleReaction: vi.fn(),
      softDeleteMessage: vi.fn(),
      markRead: vi.fn(async () => {}),
      subscribeReads: vi.fn((_tid, cb) => {
        cb({});
        return () => {};
      }),
      listThreadPrefs: vi.fn(async () => ({})),
      subscribeThreadPrefs: vi.fn((cb) => {
        cb({});
        return () => {};
      }),
      setThreadPref: vi.fn(),
    };

    renderWithProviders(
      <RealMessagesSheet open onClose={vi.fn()} account={account} repository={stubRepo} />,
    );

    expect(screen.getByTestId("real-messages-thread-list")).toBeTruthy();
    expect(screen.queryByTestId("messages-preview-badge")).toBeNull();

    // Real active members appear (excluding self and removed member)
    expect(screen.getByTestId("real-chat-row-family")).toBeTruthy();
    expect(screen.getByTestId("real-chat-row-mem-gunel")).toBeTruthy();
    expect(screen.getByTestId("real-chat-row-mem-tural")).toBeTruthy();
    expect(screen.getByTestId("real-chat-row-mem-fidan")).toBeTruthy();
    expect(screen.queryByTestId("real-chat-row-mem-kamran")).toBeNull();
    expect(screen.queryByTestId("real-chat-row-mem-removed")).toBeNull();

    // Open a conversation -> honest empty state + active composer (no sync notice)
    fireEvent.click(screen.getByTestId("real-chat-row-mem-gunel"));
    expect(screen.getByTestId("real-messages-conversation")).toBeTruthy();
    expect(screen.getByText(en["real.messages.emptyTitle"])).toBeTruthy();

    const composer = screen.getByTestId("real-messages-composer-input") as HTMLTextAreaElement;
    expect(composer.disabled).toBe(false);
    expect(composer.readOnly).toBe(false);
    expect(screen.queryByTestId("real-messages-sync-notice")).toBeNull();
  });

  it("ProfileSheet wires real FirebaseProfileRepository, savePreferences, family rename, and enables all three account privacy actions", async () => {
    const account = makeAccount("owner");
    renderWithProviders(<ProfileSheet open onClose={vi.fn()} account={account} />);

    const profileSheet = screen.getByTestId("real-profile-sheet");
    expect(profileSheet).toBeTruthy();
    expect(within(profileSheet).getByRole("heading", { name: "Kamran Əliyev" })).toBeTruthy();

    // Verify Contact details and Emergency contacts are now real interactive buttons
    expect(screen.getByTestId("real-profile-row-contact").tagName).toBe("BUTTON");
    expect(screen.getByTestId("real-profile-row-emergency").tagName).toBe("BUTTON");

    // Task 005 connects these rows to the authenticated lifecycle API and public policy.
    for (const name of [
      en["profile.row.downloadData"],
      en["profile.row.privacyPolicy"],
      en["profile.row.deleteAccount"],
    ]) {
      const control = within(profileSheet).getByRole("button", { name });
      expect(control).toBeEnabled();
      expect(control).not.toHaveAttribute("aria-disabled", "true");
    }

    // Open real AvatarEditor -> switching to initials calls repo.setAvatar
    fireEvent.click(
      screen.getByRole("button", {
        name: en["real.profile.editAvatarAria"].replace("{name}", "Kamran Əliyev"),
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: en["profile.avatar.useInitials"] }));
    await waitFor(() => {
      expect(mockProfileRepo.setAvatar).toHaveBeenCalledWith({
        kind: "initials",
        color: "forest",
      });
    });

    // Edit Profile -> opens EditProfile sheet and saves via repo.updateMyProfile
    fireEvent.click(screen.getByTestId("real-profile-row-edit"));
    const nameInput = await screen.findByDisplayValue("Kamran Əliyev");
    fireEvent.change(nameInput, { target: { value: "Kamran Ə." } });
    fireEvent.click(screen.getByRole("button", { name: en["m2.save"] }));
    await waitFor(() => {
      expect(mockProfileRepo.updateMyProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          displayName: "Kamran Ə.",
        }),
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: en["profile.edit"] })).toBeNull();
    });

    // Notifications/Preferences -> calls real savePreferences
    fireEvent.click(screen.getByTestId("real-profile-row-preferences"));
    expect(screen.getByTestId("real-profile-preferences-panel")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: en["acct.save"] }));
    await waitFor(() => {
      expect(mockSavePreferences).toHaveBeenCalledWith({
        family: true,
        reminders: true,
        start: "22:00",
        end: "08:00",
      });
    });

    // Go back -> My Family -> rename family calls real actOnFamily
    fireEvent.click(screen.getByRole("button", { name: en["m2.back"] }));
    fireEvent.click(screen.getByTestId("real-profile-row-family"));
    expect(screen.getByTestId("real-profile-family-panel")).toBeTruthy();
    const famInput = screen.getByLabelText(en["acct.familyName"]) as HTMLInputElement;
    fireEvent.change(famInput, { target: { value: "Əliyevlər" } });
    fireEvent.click(screen.getByRole("button", { name: en["acct.save"] }));
    await waitFor(() => {
      expect(mockActOnFamily).toHaveBeenCalledWith({
        action: "rename",
        familyId: "fam-aliyev-real",
        name: "Əliyevlər",
      });
    });
  });

  it("Calendar renders real events, switches views, and filters by real active family member", async () => {
    const account = makeAccount("owner");
    renderWithProviders(<Calendar account={account} />);

    expect(screen.getByTestId("real-calendar-screen")).toBeTruthy();
    expect(await screen.findByText("Dentist Visit Baku")).toBeTruthy();

    // Switch to Month view and Agenda view
    fireEvent.click(screen.getByRole("tab", { name: en["cal.month"] }));
    expect(await screen.findByText("Dentist Visit Baku")).toBeTruthy();

    fireEvent.click(screen.getByRole("tab", { name: en["cal.agenda"] }));
    expect(await screen.findByText("Dentist Visit Baku")).toBeTruthy();

    // Filter by a member who is not creator or participant -> empty calendar state
    fireEvent.click(screen.getByRole("button", { name: /Fidan Əliyeva/ }));
    expect(screen.getByText(en["m2.emptyCalendar"])).toBeTruthy();

    // Back to All -> event reappears
    fireEvent.click(screen.getByRole("button", { name: en["m2.all"] }));
    expect(screen.getByText("Dentist Visit Baku")).toBeTruthy();
  });

  it("all real.* i18n keys exist and are non-empty across az, en, ru, and tr, and render in Azerbaijani default", () => {
    const realKeys = Object.keys(en).filter((k) => k.startsWith("real.")) as Array<keyof typeof en>;
    expect(realKeys.length).toBeGreaterThanOrEqual(25);
    for (const key of realKeys) {
      expect(az[key]?.trim().length, `Missing az.${key}`).toBeGreaterThan(0);
      expect(en[key]?.trim().length, `Missing en.${key}`).toBeGreaterThan(0);
      expect(ru[key]?.trim().length, `Missing ru.${key}`).toBeGreaterThan(0);
      expect(tr[key]?.trim().length, `Missing tr.${key}`).toBeGreaterThan(0);
    }

    // Verify az (default), ru, and tr render localized strings in RealSchoolScreen
    const { unmount } = renderWithProviders(<RealSchoolScreen child />, "az");
    expect(screen.getByText(az["real.school.comingSoonTitle"])).toBeTruthy();
    unmount();

    const r2 = renderWithProviders(<RealSchoolScreen child />, "ru");
    expect(screen.getByText(ru["real.school.comingSoonTitle"])).toBeTruthy();
    r2.unmount();

    renderWithProviders(<RealSchoolScreen child />, "tr");
    expect(screen.getByText(tr["real.school.comingSoonTitle"])).toBeTruthy();
  });

  it("respects prefers-reduced-motion in RealInboxSheet and RealHome", () => {
    const originalMatchMedia = window.matchMedia;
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
      const account = makeAccount("owner");
      renderWithProviders(
        <>
          <RealHome account={account} onCalendar={vi.fn()} />
          <RealInboxSheet
            open
            onClose={vi.fn()}
            alerts={[]}
            members={account.members}
            places={[]}
            onMarkRead={vi.fn()}
          />
        </>,
      );
      const tablist = screen.getByRole("tablist", { name: en["inb.title"] });
      const indicator = tablist.querySelector("span[aria-hidden='true']") as HTMLElement | null;
      expect(indicator?.style.transition).toBe("none");
    } finally {
      window.matchMedia = originalMatchMedia;
    }
  });
});
