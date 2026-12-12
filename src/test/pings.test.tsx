import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, LANGUAGE_STORAGE_KEY } from "@/i18n";
import { az } from "@/i18n/az";
import { en } from "@/i18n/en";
import { ru } from "@/i18n/ru";
import { tr } from "@/i18n/tr";
import type { PingRow, PingSettingsRow, PingType } from "@/integrations/firebase/types";
import {
  allowedPingPresetsForTarget,
  canSendPingPreset,
  checkPingRateLimits,
  FAST_MOVING_MPS,
  filterDeliverableIncomingPings,
  isPingMuted,
  latestOutgoingPingTo,
  PING_COOLDOWN_MS,
  PING_DAILY_LIMIT,
  PING_DAY_MS,
  PING_PRESETS,
  shouldSuppressPingBanner,
  YOUTH_ALLOWED_PINGS,
  type PingActor,
} from "@/features/location/pings";
import {
  FullScreenMapView,
  type FullScreenMapViewProps,
} from "@/features/location/FullScreenMapView";
import { IncomingPingBanner, PingMuteSection } from "@/features/location/PingUI";
import type { MapMemberView } from "@/features/location/mapHelpers";

vi.mock("@/features/location/maplibre.client", () => {
  class FakeMarker {
    el: HTMLElement;
    constructor(opts?: { element?: HTMLElement }) {
      this.el = opts?.element ?? document.createElement("div");
    }
    setLngLat() {
      return this;
    }
    addTo(map: { container: HTMLElement }) {
      map.container.appendChild(this.el);
      return this;
    }
    remove() {
      this.el.remove();
    }
  }
  class FakeLngLatBounds {
    extend() {
      return this;
    }
  }
  class FakeMap {
    container: HTMLElement;
    constructor(opts: { container: HTMLElement }) {
      this.container = opts.container;
    }
    on(event: string, cb: (payload?: unknown) => void) {
      if (event === "load" || event === "style.load") cb();
    }
    isStyleLoaded() {
      return true;
    }
    getSource() {
      return undefined;
    }
    addSource() {}
    addLayer() {}
    setStyle() {}
    resize() {}
    getZoom() {
      return 12;
    }
    easeTo() {}
    fitBounds() {}
    remove() {}
  }
  return {
    maplibregl: { Map: FakeMap, Marker: FakeMarker, LngLatBounds: FakeLngLatBounds },
  };
});

const FAM = "fam-1";
const OWNER: PingActor = { id: "m-owner", familyId: FAM, role: "owner", status: "active" };
const ADULT: PingActor = { id: "m-adult", familyId: FAM, role: "adult", status: "active" };
const TEEN: PingActor = { id: "m-teen", familyId: FAM, role: "teen", status: "active" };
const CHILD: PingActor = { id: "m-child", familyId: FAM, role: "child", status: "active" };
const OUTSIDER: PingActor = { id: "m-out", familyId: "fam-other", role: "adult", status: "active" };
const REMOVED: PingActor = { id: "m-rem", familyId: FAM, role: "adult", status: "removed" };

const NOW_MS = Date.parse("2026-04-12T14:30:00Z");

const MEMBERS: MapMemberView[] = [
  {
    id: OWNER.id,
    name: "Leyla",
    role: "owner",
    status: "sharing",
    lat: 40.3777,
    lng: 49.8516,
    accuracy: 15,
    updatedAt: new Date(NOW_MS - 30_000).toISOString(),
  },
  {
    id: ADULT.id,
    name: "Rashad",
    role: "adult",
    status: "sharing",
    lat: 40.372,
    lng: 49.84,
    accuracy: 20,
    updatedAt: new Date(NOW_MS - 45_000).toISOString(),
  },
  {
    id: TEEN.id,
    name: "Nigar",
    role: "teen",
    status: "sharing",
    lat: 40.425,
    lng: 49.91,
    accuracy: 22,
    updatedAt: new Date(NOW_MS - 40_000).toISOString(),
  },
  {
    id: CHILD.id,
    name: "Ali",
    role: "child",
    status: "sharing",
    lat: 40.391,
    lng: 49.869,
    accuracy: 25,
    updatedAt: new Date(NOW_MS - 50_000).toISOString(),
  },
];

function renderMapWithPings(overrides: Partial<FullScreenMapViewProps> = {}, lang = "en") {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props: FullScreenMapViewProps = {
    active: true,
    familyId: FAM,
    familyName: "Mammadov",
    userId: "u-1",
    loading: false,
    dataError: false,
    meId: OWNER.id,
    meRole: "owner",
    isAdult: true,
    permitted: true,
    serverNowMs: NOW_MS,
    settings: { state: "sharing", audience: "family", pausedUntil: null, history: true },
    members: MEMBERS,
    places: [],
    permissionDenied: false,
    onOpenSettings: vi.fn(),
    onOpenPlacesSheet: vi.fn(),
    onOpenHistorySheet: vi.fn(),
    onStartSharing: vi.fn(),
    onSendPing: vi.fn(async () => ({ ok: true as const, pingId: "p-1" })),
    onDismissPing: vi.fn(),
    ...overrides,
  };
  return {
    props,
    ...render(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <FullScreenMapView {...props} />
        </I18nProvider>
      </QueryClientProvider>,
    ),
  };
}

describe("Family Pings — role & target permissions", () => {
  it("allows adults and owners to send all 6 presets to any other family member (including children)", () => {
    const ownerToChild = allowedPingPresetsForTarget(OWNER, CHILD);
    const adultToTeen = allowedPingPresetsForTarget(ADULT, TEEN);
    const adultToOwner = allowedPingPresetsForTarget(ADULT, OWNER);

    expect(ownerToChild.map((p) => p.type)).toEqual(PING_PRESETS.map((p) => p.type));
    expect(adultToTeen).toHaveLength(6);
    expect(adultToOwner).toHaveLength(6);
    expect(canSendPingPreset(OWNER, CHILD, "slow_down")).toBe(true);
    expect(canSendPingPreset(OWNER, CHILD, "snowball")).toBe(true);
  });

  it("allows child/teen to ping adults and guardians ONLY with thinking_of_you, call_me, and snowball", () => {
    const childToAdult = allowedPingPresetsForTarget(CHILD, ADULT);
    expect(childToAdult.map((p) => p.type)).toEqual(["thinking_of_you", "call_me", "snowball"]);
    expect(YOUTH_ALLOWED_PINGS.size).toBe(3);

    expect(canSendPingPreset(CHILD, ADULT, "thinking_of_you")).toBe(true);
    expect(canSendPingPreset(CHILD, ADULT, "call_me")).toBe(true);
    expect(canSendPingPreset(CHILD, ADULT, "snowball")).toBe(true);
    expect(canSendPingPreset(CHILD, ADULT, "are_you_ok")).toBe(false);
    expect(canSendPingPreset(CHILD, ADULT, "arrived_safely")).toBe(false);
    expect(canSendPingPreset(CHILD, ADULT, "slow_down")).toBe(false);

    // Explicitly assigned guardian
    expect(canSendPingPreset(TEEN, { ...CHILD, id: "m-guard" }, "call_me", true)).toBe(true);
    expect(canSendPingPreset(TEEN, { ...CHILD, id: "m-guard" }, "slow_down", true)).toBe(false);
  });

  it("denies child-to-child, teen-to-child, child-to-teen, and self pings", () => {
    expect(allowedPingPresetsForTarget(CHILD, TEEN)).toEqual([]);
    expect(allowedPingPresetsForTarget(TEEN, CHILD)).toEqual([]);
    expect(canSendPingPreset(CHILD, TEEN, "thinking_of_you")).toBe(false);
    expect(canSendPingPreset(OWNER, OWNER, "thinking_of_you")).toBe(false);
    expect(canSendPingPreset(CHILD, CHILD, "snowball")).toBe(false);
  });

  it("denies outsiders from another family and inactive/removed members", () => {
    expect(allowedPingPresetsForTarget(OUTSIDER, CHILD)).toEqual([]);
    expect(allowedPingPresetsForTarget(OWNER, OUTSIDER)).toEqual([]);
    expect(allowedPingPresetsForTarget(REMOVED, CHILD)).toEqual([]);
    expect(allowedPingPresetsForTarget(OWNER, REMOVED)).toEqual([]);
    expect(canSendPingPreset(OUTSIDER, ADULT, "thinking_of_you")).toBe(false);
  });
});

describe("Family Pings — abuse rate limits (1/30s per recipient, 20/day per sender)", () => {
  it("blocks a second ping to the same recipient within 30 seconds and allows after 30s", () => {
    const t0 = 1_700_000_000_000;
    const blocked1 = checkPingRateLimits(
      { windowStartMs: t0, count: 1 },
      { lastSentAtMs: t0 },
      t0 + 10_000,
    );
    expect(blocked1).toEqual({ ok: false, reason: "cooldown" });

    const blocked2 = checkPingRateLimits(
      { windowStartMs: t0, count: 1 },
      { lastSentAtMs: t0 },
      t0 + PING_COOLDOWN_MS - 1,
    );
    expect(blocked2).toEqual({ ok: false, reason: "cooldown" });

    const allowed = checkPingRateLimits(
      { windowStartMs: t0, count: 1 },
      { lastSentAtMs: t0 },
      t0 + PING_COOLDOWN_MS,
    );
    expect(allowed).toEqual({ ok: true, nextCount: 2, nextWindowStartMs: t0 });
  });

  it("blocks after 20 pings within 24 hours and resets after 24 hours", () => {
    const t0 = 1_700_000_000_000;
    const blocked = checkPingRateLimits(
      { windowStartMs: t0, count: PING_DAILY_LIMIT },
      { lastSentAtMs: t0 + 60_000 },
      t0 + 2 * 60_000,
    );
    expect(blocked).toEqual({ ok: false, reason: "daily_limit" });

    const reset = checkPingRateLimits(
      { windowStartMs: t0, count: PING_DAILY_LIMIT },
      { lastSentAtMs: t0 + 60_000 },
      t0 + PING_DAY_MS,
    );
    expect(reset).toEqual({ ok: true, nextCount: 1, nextWindowStartMs: t0 + PING_DAY_MS });
  });
});

describe("Family Pings — mute & driving safety suppression", () => {
  const samplePings: PingRow[] = [
    {
      id: "p-1",
      fromMemberId: ADULT.id,
      toMemberId: CHILD.id,
      type: "thinking_of_you",
      createdAt: "2026-04-12T14:28:00Z",
      seenAt: null,
    },
    {
      id: "p-2",
      fromMemberId: OWNER.id,
      toMemberId: CHILD.id,
      type: "snowball",
      createdAt: "2026-04-12T14:29:00Z",
      seenAt: null,
    },
    {
      id: "p-3",
      fromMemberId: OWNER.id,
      toMemberId: CHILD.id,
      type: "call_me",
      createdAt: "2026-04-12T14:20:00Z",
      seenAt: "2026-04-12T14:21:00Z",
    },
  ];

  it("suppresses all pings when muteAll is enabled and specific senders when muted individually", () => {
    const muteAll: PingSettingsRow = {
      memberId: CHILD.id,
      muteAll: true,
      mutedMemberIds: [],
      updatedAt: "",
    };
    expect(isPingMuted(samplePings[0]!, muteAll)).toBe(true);
    expect(filterDeliverableIncomingPings(samplePings, CHILD.id, muteAll)).toEqual([]);

    const muteOwner: PingSettingsRow = {
      memberId: CHILD.id,
      muteAll: false,
      mutedMemberIds: [OWNER.id],
      updatedAt: "",
    };
    const delivered = filterDeliverableIncomingPings(samplePings, CHILD.id, muteOwner);
    expect(delivered.map((p) => p.id)).toEqual(["p-1"]);
  });

  it("suppresses banner when recipient speed exceeds ~5 m/s and restores when stopped", () => {
    expect(FAST_MOVING_MPS).toBe(5.0);
    expect(shouldSuppressPingBanner(null)).toBe(false);
    expect(shouldSuppressPingBanner(0)).toBe(false);
    expect(shouldSuppressPingBanner(5.0)).toBe(false);
    expect(shouldSuppressPingBanner(5.1)).toBe(true);
    expect(shouldSuppressPingBanner(14.0)).toBe(true);
  });

  it("finds latest outgoing ping to a recipient for Seen indicator", () => {
    const out: PingRow[] = [
      {
        id: "o-1",
        fromMemberId: OWNER.id,
        toMemberId: CHILD.id,
        type: "thinking_of_you",
        createdAt: "2026-04-12T14:10:00Z",
        seenAt: "2026-04-12T14:11:00Z",
      },
      {
        id: "o-2",
        fromMemberId: OWNER.id,
        toMemberId: CHILD.id,
        type: "call_me",
        createdAt: "2026-04-12T14:25:00Z",
        seenAt: null,
      },
    ];
    expect(latestOutgoingPingTo(out, OWNER.id, CHILD.id)?.id).toBe("o-2");
    expect(latestOutgoingPingTo([out[0]!], OWNER.id, CHILD.id)?.seenAt).not.toBeNull();
  });
});

describe("Family Pings — UI integration", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    window.localStorage.clear();
  });

  it("adult opens Ping sheet for child, sees all 6 presets, sends snowball, sees Sent toast and Seen label", async () => {
    const onSendPing = vi.fn(async (_to: string, _type: PingType) => ({
      ok: true as const,
      pingId: "p-snow",
    }));
    const { rerender, props } = renderMapWithPings({
      meId: OWNER.id,
      meRole: "owner",
      onSendPing,
      sentToastVisible: false,
    });

    fireEvent.click(screen.getByTestId(`member-chip-${CHILD.id}`));
    await waitFor(() => expect(screen.getByTestId(`person-card-${CHILD.id}`)).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("open-ping-sheet-btn"));
    await waitFor(() => expect(screen.getByTestId("ping-preset-sheet")).toBeInTheDocument());

    // All 6 presets present
    for (const preset of PING_PRESETS) {
      expect(screen.getByTestId(`ping-preset-${preset.type}`)).toBeInTheDocument();
    }
    expect(screen.getByText(en["ping.whileOpen"])).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("ping-preset-snowball"));
    await waitFor(() => expect(onSendPing).toHaveBeenCalledWith(CHILD.id, "snowball"));

    // Simulate Sent toast + snowball animation + Seen receipt
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <FullScreenMapView
            {...props}
            sentToastVisible
            snowballNonce={1}
            outgoingPings={[
              {
                id: "p-snow",
                fromMemberId: OWNER.id,
                toMemberId: CHILD.id,
                type: "snowball",
                createdAt: new Date(NOW_MS).toISOString(),
                seenAt: new Date(NOW_MS + 1000).toISOString(),
              },
            ]}
          />
        </I18nProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId("ping-sent-toast")).toHaveTextContent(en["ping.sent"]);
    expect(screen.getByTestId("snowball-animation")).toBeInTheDocument();
    expect(screen.getByTestId("ping-seen-label")).toHaveTextContent(en["ping.seen"]);
  });

  it("child sees only 3 presets for adult and is blocked from pinging another youth member", async () => {
    renderMapWithPings({
      meId: CHILD.id,
      meRole: "child",
      isAdult: false,
    });

    // Select adult -> only 3 presets allowed
    fireEvent.click(screen.getByTestId(`member-chip-${ADULT.id}`));
    await waitFor(() => expect(screen.getByTestId(`person-card-${ADULT.id}`)).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("open-ping-sheet-btn"));
    await waitFor(() => expect(screen.getByTestId("ping-preset-sheet")).toBeInTheDocument());

    expect(screen.getByTestId("ping-preset-thinking_of_you")).toBeInTheDocument();
    expect(screen.getByTestId("ping-preset-call_me")).toBeInTheDocument();
    expect(screen.getByTestId("ping-preset-snowball")).toBeInTheDocument();
    expect(screen.queryByTestId("ping-preset-slow_down")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ping-preset-are_you_ok")).not.toBeInTheDocument();
    expect(screen.queryByTestId("ping-preset-arrived_safely")).not.toBeInTheDocument();

    // Close sheet and select teen -> Ping button disabled + notAllowed note
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(screen.getByTestId(`map-marker-${TEEN.id}`)).toBeInTheDocument());
    fireEvent.click(screen.getByTestId(`map-marker-${TEEN.id}`));
    await waitFor(() => expect(screen.getByTestId(`person-card-${TEEN.id}`)).toBeInTheDocument());

    expect(screen.getByTestId("open-ping-sheet-btn")).toBeDisabled();
    expect(screen.getByTestId("ping-not-allowed-note")).toHaveTextContent(en["ping.notAllowed"]);
  });

  it("displays clean localized 'Too many pings, try later' when rate limited", async () => {
    renderMapWithPings({
      meId: OWNER.id,
      meRole: "owner",
      onSendPing: vi.fn(async () => ({ ok: false as const, error: "rate_limited" as const })),
    });

    fireEvent.click(screen.getByTestId(`member-chip-${ADULT.id}`));
    await waitFor(() => expect(screen.getByTestId(`person-card-${ADULT.id}`)).toBeInTheDocument());
    fireEvent.click(screen.getByTestId("open-ping-sheet-btn"));
    await waitFor(() => expect(screen.getByTestId("ping-preset-sheet")).toBeInTheDocument());

    fireEvent.click(screen.getByTestId("ping-preset-call_me"));
    await waitFor(() =>
      expect(screen.getByTestId("ping-error-message")).toHaveTextContent(en["ping.tooMany"]),
    );
  });

  it("shows incoming ping banner when stopped, supports dismiss & Send heart back, and hides when suppressed", async () => {
    const incoming: PingRow = {
      id: "in-1",
      fromMemberId: OWNER.id,
      toMemberId: CHILD.id,
      type: "thinking_of_you",
      createdAt: new Date(NOW_MS).toISOString(),
      seenAt: null,
    };
    const onDismiss = vi.fn();
    const onSend = vi.fn(async () => ({ ok: true as const, pingId: "reply-1" }));

    // Moving fast -> controller passes null to incomingBannerPing
    const { rerender, props } = renderMapWithPings({
      meId: CHILD.id,
      meRole: "child",
      isAdult: false,
      incomingBannerPing: shouldSuppressPingBanner(8.5) ? null : incoming,
      onDismissPing: onDismiss,
      onSendPing: onSend,
    });
    expect(screen.queryByTestId("incoming-ping-banner")).not.toBeInTheDocument();

    // Stopped -> banner renders
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    rerender(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <FullScreenMapView
            {...props}
            incomingBannerPing={shouldSuppressPingBanner(0) ? null : incoming}
          />
        </I18nProvider>
      </QueryClientProvider>,
    );

    const banner = screen.getByTestId("incoming-ping-banner");
    expect(banner).toHaveTextContent("Leyla");
    expect(banner).toHaveTextContent(en["ping.preset.thinking_of_you.sentence"]);

    fireEvent.click(screen.getByTestId("ping-reply-heart"));
    await waitFor(() => {
      expect(onDismiss).toHaveBeenCalledWith("in-1");
      expect(onSend).toHaveBeenCalledWith(OWNER.id, "thinking_of_you");
    });
  });

  it("renders PingMuteSection and toggles Mute all & per-person mute", () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    const onToggleAll = vi.fn();
    const onToggleMember = vi.fn();
    render(
      <I18nProvider>
        <PingMuteSection
          members={MEMBERS}
          meId={OWNER.id}
          settings={{ muteAll: false, mutedMemberIds: [CHILD.id] }}
          onToggleMuteAll={onToggleAll}
          onToggleMuteMember={onToggleMember}
        />
      </I18nProvider>,
    );

    expect(screen.getByText(en["ping.mute.allHelp"])).toBeInTheDocument();
    const allSwitch = screen.getByRole("switch", { name: en["ping.mute.all"] });
    fireEvent.click(allSwitch);
    expect(onToggleAll).toHaveBeenCalledWith(true);

    const adultSwitch = screen.getByRole("switch", {
      name: `${en["ping.mute.byPerson"]}: Rashad`,
    });
    fireEvent.click(adultSwitch);
    expect(onToggleMember).toHaveBeenCalledWith(ADULT.id, true);
  });

  it("supports all 4 languages (az, en, ru, tr) with complete ping translations", () => {
    const dicts = { az, en, ru, tr } as const;
    const pingKeys = Object.keys(en).filter((k) => k.startsWith("ping.")) as Array<keyof typeof en>;
    expect(pingKeys.length).toBeGreaterThanOrEqual(25);

    for (const [code, dict] of Object.entries(dicts)) {
      for (const k of pingKeys) {
        expect(dict[k], `${code}:${k}`).toBeTruthy();
      }
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, code);
      const { unmount } = render(
        <I18nProvider>
          <IncomingPingBanner
            ping={{
              id: `p-${code}`,
              fromMemberId: OWNER.id,
              toMemberId: ADULT.id,
              type: "snowball",
              createdAt: new Date(NOW_MS).toISOString(),
              seenAt: null,
            }}
            sender={MEMBERS[0]!}
            canReplyHeart
            onDismiss={() => {}}
            onReplyHeart={() => {}}
          />
        </I18nProvider>,
      );
      expect(screen.getByTestId("incoming-ping-banner")).toHaveTextContent(
        dict["ping.preset.snowball.label"],
      );
      expect(screen.getByTestId("ping-reply-heart")).toHaveTextContent(dict["ping.sendHeartBack"]);
      unmount();
    }
  });
});

describe("Family Pings — Firestore security rules static audit", () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), "firestore.rules"), "utf8");

  it("enforces default-deny, party-only read, youth restrictions, recipient-only seenAt, no delete, and atomic rate limits", () => {
    expect(rulesText).toMatch(/match \/\{document=\*\*\}[\s\S]*allow read, write: if false;/);
    expect(rulesText).toMatch(/match \/pings\/\{pingId\}/);
    // Party-only read (sender or recipient; NO guardian read override)
    expect(rulesText).toMatch(
      /resource\.data\.fromMemberId == myMemberId\(familyId\)\s*\|\|\s*resource\.data\.toMemberId == myMemberId\(familyId\)/,
    );
    // Youth preset restriction
    expect(rulesText).toMatch(/'thinking_of_you',\s*'call_me',\s*'snowball'/);
    // Recipient can only set seenAt once (from null -> request.time)
    expect(rulesText).toMatch(/resource\.data\.seenAt == null/);
    expect(rulesText).toMatch(/request\.resource\.data\.seenAt == request\.time/);
    expect(rulesText).toMatch(/onlyChangedFields\(\['seenAt'\]\)/);
    // No delete on pings
    expect(rulesText).toMatch(/match \/pings\/\{pingId\}[\s\S]*allow delete: if false;/);
    // Atomic cooldown (30s) and daily cap (20/day) via getAfter
    expect(rulesText).toMatch(/duration\.value\(30,\s*'s'\)/);
    expect(rulesText).toMatch(/duration\.value\(24,\s*'h'\)/);
    expect(rulesText).toMatch(/\.count <= 20/);
    expect(rulesText).toMatch(/pingCooldowns/);
    expect(rulesText).toMatch(/pingRateLimits/);
    expect(rulesText).toMatch(/pingSettings/);
    // Audit log ping_sent support
    expect(rulesText).toMatch(/'ping_sent'/);
  });
});

describe("Family Pings — useFamilyPings driving-dot & mute lifecycle", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("suppresses banner and sets hasPendingDot while moving >5 m/s, then shows banner on stop", async () => {
    const funcs = await import("@/features/location/pings.functions");
    const { useFamilyPings } = await import("@/features/location/useFamilyPings");

    vi.spyOn(funcs, "readPingSettings").mockResolvedValue({
      memberId: CHILD.id,
      muteAll: false,
      mutedMemberIds: [],
      updatedAt: "",
    });
    vi.spyOn(funcs, "subscribeMyPings").mockImplementation((opts) => {
      opts.onIncoming([
        {
          id: "drive-p1",
          fromMemberId: OWNER.id,
          toMemberId: CHILD.id,
          type: "arrived_safely",
          createdAt: new Date(NOW_MS).toISOString(),
          seenAt: null,
        },
      ]);
      opts.onOutgoing([]);
      return () => {};
    });

    function Probe({ speed }: { speed: number | null }) {
      const ctrl = useFamilyPings({
        familyId: FAM,
        memberId: CHILD.id,
        mySpeedMps: speed,
      });
      return (
        <div>
          <span data-testid="probe-banner">{ctrl.incomingBannerPing?.id ?? "none"}</span>
          <span data-testid="probe-dot">{ctrl.hasPendingDot ? "dot" : "nodot"}</span>
        </div>
      );
    }

    const { rerender } = render(<Probe speed={9.2} />);
    await waitFor(() => expect(screen.getByTestId("probe-dot")).toHaveTextContent("dot"));
    expect(screen.getByTestId("probe-banner")).toHaveTextContent("none");

    rerender(<Probe speed={0.5} />);
    await waitFor(() => expect(screen.getByTestId("probe-banner")).toHaveTextContent("drive-p1"));
    expect(screen.getByTestId("probe-dot")).toHaveTextContent("nodot");
  });
});
