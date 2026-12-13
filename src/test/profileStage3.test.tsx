import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { I18nProvider, LANGUAGE_STORAGE_KEY } from "@/i18n";
import { en } from "@/i18n/en";
import type { AccountData } from "@/features/account/functions";
import { clearAllMemberAvatarCaches, setCachedMemberAvatar } from "@/features/profile/avatarCache";
import { MAP_COLOR_PALETTES } from "@/features/profile/MemberAvatar";
import { MemberCard } from "@/features/profile/MemberCard";
import { EmergencyContacts } from "@/features/profile/EmergencyContacts";
import type { FamilyMemberProfile } from "@/features/profile/types";

const SAMPLE_PHOTO_DATA_URL = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAE=";

const { mockProfileRepo } = vi.hoisted(() => ({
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
  useNavigate: () => vi.fn(),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));

vi.mock("firebase/auth", () => ({
  signOut: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("@/integrations/firebase/firebase", () => ({
  auth: { currentUser: { uid: "user-kamran", email: "kamran@example.com" } },
  db: {},
}));

vi.mock("@/features/profile/firebaseRepository", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/profile/firebaseRepository")>();
  return {
    ...actual,
    createFirebaseProfileRepository: () => mockProfileRepo,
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
        events: [],
        tasks: [],
        lists: [],
        items: [],
        nextCursor: null,
      }),
    }),
  };
});

vi.mock("@/features/safety/FamilySafetySettings", () => ({
  FamilySafetySettings: () => <div data-testid="family-safety-settings" />,
}));

import { RealHome } from "@/features/organizer/Home";
import { Calendar } from "@/features/organizer/Calendar";
import { RealInboxSheet } from "@/features/account/RealInboxSheet";
import { RealMessagesSheet } from "@/features/account/RealMessagesSheet";
import { ProfileSheet } from "@/features/account/ProfileSheet";
import { updateMemberMarkerButton } from "@/features/location/FullScreenMapView";
import { MemberAvatarBadge } from "@/features/location/MapSheetContent";
import type { MapMemberView } from "@/features/location/mapHelpers";

function makeAccountWithPhotos(): AccountData {
  return {
    profile: {
      id: "user-kamran",
      display_name: "Kamran Əliyev",
      language: "en",
      birthday: "1989-04-12",
      timezone: "Asia/Baku",
    },
    family: {
      id: "fam-photo-test",
      name: "Əliyev Ailəsi",
      created_by: "user-kamran",
    },
    membership: {
      id: "mem-kamran",
      family_id: "fam-photo-test",
      user_id: "user-kamran",
      role: "owner",
      status: "active",
      display_name: "Kamran Əliyev",
      map_color: "sky",
      avatar: { kind: "photo", photo_version: 1734000001 },
    },
    members: [
      {
        id: "mem-kamran",
        family_id: "fam-photo-test",
        user_id: "user-kamran",
        role: "owner",
        status: "active",
        display_name: "Kamran Əliyev",
        map_color: "sky",
        avatar: { kind: "photo", photo_version: 1734000001 },
      },
      {
        id: "mem-gunel",
        family_id: "fam-photo-test",
        user_id: "user-gunel",
        role: "adult",
        status: "active",
        display_name: "Günel Əliyeva",
        map_color: "coral",
        avatar: { kind: "photo", photo_version: 1734000002 },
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

function renderWithProviders(ui: ReactNode) {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider>{ui}</I18nProvider>
    </QueryClientProvider>,
  );
}

describe("Stage 3 Profile UI wiring & MemberAvatar across all 7 real surfaces", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    clearAllMemberAvatarCaches();
    setCachedMemberAvatar("fam-photo-test", "mem-kamran", 1734000001, SAMPLE_PHOTO_DATA_URL);
    setCachedMemberAvatar("fam-photo-test", "mem-gunel", 1734000002, SAMPLE_PHOTO_DATA_URL);

    mockProfileRepo.getMyProfile.mockResolvedValue({
      id: "mem-kamran",
      displayName: "Kamran Əliyev",
      role: "owner",
      familyId: "fam-photo-test",
      familyName: "Əliyev Ailəsi",
      mapColor: "sky",
      avatar: { kind: "photo", photoVersion: 1734000001 },
      emergencyContacts: [],
      preferences: {
        language: "en",
        appearance: "system",
        units: "kmh",
        timeFormat: "24h",
        locationAudience: "family",
      },
    });
    mockProfileRepo.listFamilyMembers.mockResolvedValue([]);
  });

  afterEach(() => {
    cleanup();
    clearAllMemberAvatarCaches();
    document.querySelectorAll("[data-sheet-exit]").forEach((el) => el.remove());
  });

  it("MemberCard gates phone & Call button for child/teen viewing peers while allowing child/teen to call adults", () => {
    const peerChild: FamilyMemberProfile = {
      id: "mem-fidan",
      displayName: "Fidan Əliyeva",
      role: "child",
      phone: "+994 50 999 00 11",
      mapColor: "rose",
      avatar: { kind: "initials", color: "rose" },
    };
    const adultMember: FamilyMemberProfile = {
      id: "mem-gunel",
      displayName: "Günel Əliyeva",
      role: "adult",
      phone: "+994 50 555 44 33",
      mapColor: "coral",
      avatar: { kind: "photo", photoVersion: 1734000002 },
    };

    // Teen viewing child -> phone and Call button MUST be hidden
    const { rerender } = renderWithProviders(
      <MemberCard
        open
        onClose={vi.fn()}
        member={peerChild}
        myRole="teen"
        myMemberId="mem-tural"
        familyId="fam-photo-test"
      />,
    );
    expect(screen.queryByText("+994 50 999 00 11")).toBeNull();
    expect(
      screen.queryByRole("link", { name: new RegExp(en["profile.member.call"], "i") }),
    ).toBeNull();

    // Child viewing child -> phone and Call button MUST be hidden
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <MemberCard
            open
            onClose={vi.fn()}
            member={peerChild}
            myRole="child"
            myMemberId="mem-other-child"
            familyId="fam-photo-test"
          />
        </I18nProvider>
      </QueryClientProvider>,
    );
    expect(screen.queryByText("+994 50 999 00 11")).toBeNull();

    // Child viewing adult -> phone and tel: Call button + real photo MUST appear
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <MemberCard
            open
            onClose={vi.fn()}
            member={adultMember}
            myRole="child"
            myMemberId="mem-fidan"
            familyId="fam-photo-test"
          />
        </I18nProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText("+994 50 555 44 33")).toBeTruthy();
    const callLink = screen.getByRole("link", {
      name: new RegExp(en["profile.member.call"], "i"),
    }) as HTMLAnchorElement;
    expect(callLink.getAttribute("href")).toBe("tel:+994505554433");
    const imgs = document.querySelectorAll(`img[src="${SAMPLE_PHOTO_DATA_URL}"]`);
    expect(imgs.length).toBeGreaterThanOrEqual(1);
  });

  it("EmergencyContacts readOnly mode shows contacts with tel: call links and hides add/edit/delete for youth", () => {
    renderWithProviders(
      <EmergencyContacts
        open
        onClose={vi.fn()}
        readOnly
        contacts={[
          { id: "ec-1", name: "Nənə", relationship: "Grandmother", phone: "+994 50 222 33 44" },
        ]}
        onAdd={vi.fn()}
        onUpdate={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getByText("Nənə")).toBeTruthy();
    expect(screen.getByText(en["profile.emergency.adultsOnly"])).toBeTruthy();
    const callLink = screen.getByRole("link", {
      name: new RegExp(en["profile.member.call"], "i"),
    }) as HTMLAnchorElement;
    expect(callLink.getAttribute("href")).toBe("tel:+994502223344");
    expect(screen.queryByRole("button", { name: en["profile.emergency.add"] })).toBeNull();
  });

  it("renders real cached photo avatar across Home strip, Inbox, Messages, Family list, Calendar chips, and Map markers", async () => {
    const account = makeAccountWithPhotos();

    const clearSheets = () => {
      cleanup();
      document.querySelectorAll("[data-sheet-exit]").forEach((el) => el.remove());
    };

    // 1. Home greeting + Home members strip (on Family scope)
    renderWithProviders(
      <RealHome
        account={account}
        onCalendar={vi.fn()}
        unreadAlertsCount={0}
        onOpenInbox={vi.fn()}
        onOpenMessages={vi.fn()}
        onGoToAi={vi.fn()}
      />,
    );
    await screen.findByTestId("real-adult-home");
    fireEvent.click(await screen.findByRole("tab", { name: en["seg.ourFamily"] }));
    const homeStrip = await screen.findByTestId("home-members-strip");
    expect(homeStrip.querySelectorAll(`img[src="${SAMPLE_PHOTO_DATA_URL}"]`).length).toBe(2);
    clearSheets();

    // 2. Inbox member chips
    renderWithProviders(
      <RealInboxSheet
        open
        onClose={vi.fn()}
        alerts={[]}
        members={account.members}
        places={[]}
        familyId={account.family!.id}
        onMarkRead={vi.fn()}
      />,
    );
    const inboxSheet = screen.getByTestId("real-inbox-sheet");
    expect(inboxSheet.querySelectorAll(`img[src="${SAMPLE_PHOTO_DATA_URL}"]`).length).toBe(2);
    clearSheets();

    // 3. Messages thread list
    renderWithProviders(<RealMessagesSheet open onClose={vi.fn()} account={account} />);
    const msgList = screen.getByTestId("real-messages-thread-list");
    expect(
      msgList.querySelectorAll(`img[src="${SAMPLE_PHOTO_DATA_URL}"]`).length,
    ).toBeGreaterThanOrEqual(2);
    clearSheets();

    // 4. Family list inside ProfileSheet -> clicking a member opens MemberCard
    renderWithProviders(
      <ProfileSheet open onClose={vi.fn()} account={account} initialView="family" />,
    );
    const familyPanel = screen.getByTestId("real-profile-family-panel");
    expect(familyPanel.querySelectorAll(`img[src="${SAMPLE_PHOTO_DATA_URL}"]`).length).toBe(2);
    fireEvent.click(screen.getByTestId("real-family-member-mem-gunel"));
    const memberDialog = screen.getByRole("dialog", { name: "Günel Əliyeva" });
    expect(memberDialog.querySelectorAll(`img[src="${SAMPLE_PHOTO_DATA_URL}"]`).length).toBe(1);
    clearSheets();

    // 5. Calendar member filter chips
    renderWithProviders(<Calendar account={account} />);
    const calScreen = screen.getByTestId("real-calendar-screen");
    expect(calScreen.querySelectorAll(`img[src="${SAMPLE_PHOTO_DATA_URL}"]`).length).toBe(2);
    clearSheets();

    // 6. Map markers (DOM marker button + MapSheetContent MemberAvatarBadge)
    const nowIso = new Date().toISOString();
    const mapMember: MapMemberView = {
      id: "mem-kamran",
      name: "Kamran Əliyev",
      role: "owner",
      status: "sharing",
      lat: 40.4093,
      lng: 49.8671,
      accuracyM: 12,
      updatedAt: nowIso,
      avatarUrl: SAMPLE_PHOTO_DATA_URL,
      avatarKind: "photo",
      mapColorRing: MAP_COLOR_PALETTES.sky.ring,
      mapColorDiscBg: MAP_COLOR_PALETTES.sky.discBg,
      mapColorText: MAP_COLOR_PALETTES.sky.text,
    };

    const btn = document.createElement("button");
    updateMemberMarkerButton(
      btn,
      mapMember,
      {
        isMe: true,
        selected: false,
        dimmed: false,
        isFresh: true,
        headingDeg: null,
        cornerKey: null,
        serverNowMs: Date.now(),
      },
      (k) => en[k],
    );
    const markerImg = btn.querySelector("img.map-marker-photo") as HTMLImageElement | null;
    expect(markerImg?.src).toBe(SAMPLE_PHOTO_DATA_URL);
    const avatarSpan = btn.querySelector(".map-marker-avatar") as HTMLSpanElement | null;
    expect(avatarSpan?.dataset["mapColorRing"]).toBe(MAP_COLOR_PALETTES.sky.ring);

    renderWithProviders(<MemberAvatarBadge member={mapMember} state="live" isMe size={40} />);
    expect(document.querySelector(`img[src="${SAMPLE_PHOTO_DATA_URL}"]`)).toBeTruthy();
  });
});
