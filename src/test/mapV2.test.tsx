import fs from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/ailem/AppShell";
import {
  FullScreenMapView,
  type FullScreenMapViewProps,
} from "@/features/location/FullScreenMapView";
import type { HistoryResult } from "@/features/location/history";
import type { MapMemberView } from "@/features/location/mapHelpers";
import { PING_PRESETS } from "@/features/location/pings";
import { PingBurst } from "@/features/location/PingUI";
import { I18nProvider, LANGUAGE_STORAGE_KEY, languages, type Lang } from "@/i18n";
import { en } from "@/i18n/en";
import type { SavedPlaceRow } from "@/integrations/firebase/types";

const mockNavigate = vi.fn();
vi.mock("@tanstack/react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("@tanstack/react-router");
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

const mockMapInstances: Array<{
  setStyle: ReturnType<typeof vi.fn>;
  easeTo: ReturnType<typeof vi.fn>;
  fitBounds: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
  sources: Map<string, { setData: ReturnType<typeof vi.fn>; initialData: unknown }>;
}> = [];

vi.mock("@/features/location/maplibre.client", () => {
  class FakeLngLatBounds {
    extend() {
      return this;
    }
  }

  class FakeMarker {
    private el: HTMLElement;
    private lngLat: [number, number] = [0, 0];
    constructor(opts?: { element?: HTMLElement }) {
      this.el = opts?.element ?? document.createElement("div");
    }
    setLngLat(pos: [number, number]) {
      this.lngLat = pos;
      this.el.dataset["lng"] = String(pos[0]);
      this.el.dataset["lat"] = String(pos[1]);
      return this;
    }
    getLngLat() {
      return { lng: this.lngLat[0], lat: this.lngLat[1] };
    }
    addTo(map: FakeMap) {
      map.container.appendChild(this.el);
      return this;
    }
    remove() {
      this.el.remove();
    }
  }

  class FakeMap {
    container: HTMLElement;
    private listeners = new Map<string, Array<(e?: unknown) => void>>();
    sources = new Map<string, { setData: ReturnType<typeof vi.fn>; initialData: unknown }>();
    private currentZoom: number;
    setStyle = vi.fn();
    easeTo = vi.fn((opts?: { zoom?: number }) => {
      if (typeof opts?.zoom === "number") {
        this.currentZoom = opts.zoom;
        this.emit("zoomend");
      }
    });
    fitBounds = vi.fn(() => {
      this.currentZoom = 14;
      this.emit("zoomend");
    });
    getCenter = vi.fn(() => ({ lng: 49.85, lat: 40.37 }));
    resize = vi.fn();
    remove = vi.fn();

    constructor(opts: { container: HTMLElement; zoom?: number }) {
      this.container = opts.container;
      this.currentZoom = opts.zoom ?? 11;
      mockMapInstances.push(this);
    }
    private emit(event: string) {
      for (const cb of this.listeners.get(event) ?? []) {
        cb();
      }
    }
    on(event: string, cb: (e?: unknown) => void) {
      const list = this.listeners.get(event) ?? [];
      list.push(cb);
      this.listeners.set(event, list);
      if (event === "load" || event === "style.load") {
        queueMicrotask(() => cb());
      }
      return this;
    }
    getZoom() {
      return this.currentZoom;
    }
    isStyleLoaded() {
      return true;
    }
    getSource(id: string) {
      return this.sources.get(id);
    }
    addSource(id: string, spec: { data?: unknown }) {
      this.sources.set(id, { setData: vi.fn(), initialData: spec?.data });
      return this;
    }
    addLayer() {
      return this;
    }
  }

  return {
    maplibregl: {
      Map: FakeMap,
      Marker: FakeMarker,
      LngLatBounds: FakeLngLatBounds,
    },
  };
});

const NOW = Date.parse("2026-12-12T14:30:00Z");

const SAMPLE_PLACES: SavedPlaceRow[] = [
  {
    id: "place-home",
    family_id: "fam-1",
    created_by: "u-emma",
    name: "Home",
    kind: "home",
    lat: 40.3777,
    lng: 49.8516,
    radius_m: 180,
    address_text: "Nizami St 42, Baku",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const SAMPLE_MEMBERS: MapMemberView[] = [
  {
    id: "m-me",
    name: "Emma",
    role: "owner",
    status: "sharing",
    lat: 40.3777,
    lng: 49.8516,
    accuracy: 15,
    updatedAt: new Date(NOW - 30_000).toISOString(),
    batteryLevel: 84,
    batteryCharging: true,
    hereSince: new Date(NOW - 40 * 60_000).toISOString(),
  },
  {
    id: "m-leyla",
    name: "Leyla",
    role: "teen",
    status: "sharing",
    lat: 40.405,
    lng: 49.885,
    accuracy: 20,
    updatedAt: new Date(NOW - 20_000).toISOString(),
    batteryLevel: 68,
    batteryCharging: false,
    speedMps: 6.0,
    phone: "+994501112233",
    placeEventsToday: [
      { id: "ev-1", placeName: "Home", kind: "left", occurredAt: "2026-12-12T08:10:00Z" },
      { id: "ev-2", placeName: "School", kind: "arrived", occurredAt: "2026-12-12T08:35:00Z" },
    ],
    alertPrefsEnabled: { placeAlertsEnabled: true, checkInsEnabled: true },
  },
  {
    id: "m-nargiz",
    name: "Nargiz",
    role: "adult",
    status: "sharing",
    lat: 40.391,
    lng: 49.865,
    accuracy: 20,
    updatedAt: new Date(NOW - 16 * 60_000).toISOString(),
    // Intentionally omit batteryLevel and phone to test honesty rules
  },
];

const SAMPLE_TRIPS: HistoryResult = {
  ok: true,
  more: false,
  week: { count: 1, distance: 3400, duration: 900, partial: false },
  trips: [
    {
      id: "trip-today",
      status: "completed",
      startedAt: "2026-12-12T08:10:00Z",
      endedAt: "2026-12-12T08:32:00Z",
      startPlace: "Home",
      endPlace: "School",
      startLat: 40.3777,
      startLng: 49.8516,
      endLat: 40.3915,
      endLng: 49.8692,
      distance: 3400,
      duration: 900,
      averageSpeed: 3.7,
      maxSpeed: 8.5,
      reason: "stopped",
    },
  ],
};

function mockMatchMedia(reduced: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reduced : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

function renderMap(overrides: Partial<FullScreenMapViewProps> = {}, lang: Lang = "en") {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props: FullScreenMapViewProps = {
    active: true,
    familyName: "Aliyev Family",
    userId: "u-emma",
    loading: false,
    dataError: false,
    meId: "m-me",
    isAdult: true,
    permitted: true,
    serverNowMs: NOW,
    settings: { state: "sharing", audience: "family", pausedUntil: null, history: true },
    members: SAMPLE_MEMBERS,
    places: SAMPLE_PLACES,
    permissionDenied: false,
    sampleTrips: SAMPLE_TRIPS,
    trips: SAMPLE_TRIPS.trips,
    resolveAddress: vi.fn(async () => "Neftchilar Ave 153, Baku"),
    onOpenSettings: vi.fn(),
    onOpenPlacesSheet: vi.fn(),
    onOpenHistorySheet: vi.fn(),
    onStartSharing: vi.fn(),
    onPauseSharing: vi.fn(),
    onSendPing: vi.fn(async () => ({ ok: true as const, pingId: "p-1" })),
    ...overrides,
  };
  return {
    props,
    ...render(
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <FullScreenMapView {...props} />
        </I18nProvider>
      </QueryClientProvider>,
    ),
  };
}

describe("Map UI V2 — Focus mode, Quick Pings, Trail, Peek/Half/Full & Guardrails", () => {
  beforeEach(() => {
    mockMapInstances.length = 0;
    mockNavigate.mockReset();
    window.localStorage.clear();
    mockMatchMedia(false);
    if (typeof Element !== "undefined" && !Element.prototype.scrollTo) {
      Element.prototype.scrollTo = vi.fn();
    }
    if (typeof HTMLCanvasElement !== "undefined") {
      HTMLCanvasElement.prototype.getContext = vi.fn(
        () => null,
      ) as unknown as typeof HTMLCanvasElement.prototype.getContext;
    }
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
    if (typeof (document as { fonts?: unknown }).fonts === "undefined") {
      Object.defineProperty(document, "fonts", {
        configurable: true,
        value: { ready: Promise.resolve() },
      });
    }
  });

  afterEach(() => {
    cleanup();
    document.querySelectorAll("[data-sheet-exit]").forEach((el) => el.remove());
    vi.restoreAllMocks();
  });

  it("1. enters Focus Mode on marker click (dims others, swaps Settings->Back, announces) and restores camera on Back & Escape", async () => {
    renderMap();

    await waitFor(() => {
      expect(screen.getByTestId("map-marker-m-leyla")).toBeInTheDocument();
      expect(screen.getByTestId("map-marker-m-me")).toBeInTheDocument();
    });

    expect(screen.getByTestId("map-settings-btn")).toBeInTheDocument();
    expect(screen.queryByTestId("map-focus-back-btn")).toBeNull();

    // Tapping Leyla marker enters Focus Mode
    fireEvent.click(screen.getByTestId("map-marker-m-leyla"));

    await waitFor(() => {
      expect(screen.getByTestId("map-focus-back-btn")).toBeInTheDocument();
      expect(screen.getByTestId("map-marker-m-me").className).toContain("map-marker-dimmed");
    });
    expect(screen.queryByTestId("map-settings-btn")).toBeNull();
    expect(screen.getByTestId("map-live-region")).toHaveTextContent(
      en["loc.selectedAnnouncement"].replace("{name}", "Leyla"),
    );

    const easeCallsBeforeExit = mockMapInstances[0]!.easeTo.mock.calls.length;

    // Escape exits Focus Mode cleanly and restores camera
    fireEvent.keyDown(document, { key: "Escape" });

    await waitFor(() => {
      expect(screen.getByTestId("map-settings-btn")).toBeInTheDocument();
      expect(screen.getByTestId("map-marker-m-me").className).not.toContain("map-marker-dimmed");
    });
    expect(screen.queryByTestId("map-focus-back-btn")).toBeNull();
    expect(mockMapInstances[0]!.easeTo.mock.calls.length).toBeGreaterThan(easeCallsBeforeExit);

    // Re-enter Focus Mode & exit with Back button
    fireEvent.click(screen.getByTestId("map-marker-m-leyla"));
    await waitFor(() => {
      expect(screen.getByTestId("map-focus-back-btn")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("map-focus-back-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("map-settings-btn")).toBeInTheDocument();
    });
  });

  it("2. renders QuickPingRow above sheet when non-me member is selected, triggers PingBurst, shows cooldown ring, and opens grouped PingPresetSheet on More", async () => {
    const onSendPing = vi.fn(async () => ({ ok: true as const, pingId: "ping-1" }));
    renderMap({ onSendPing });

    await waitFor(() => {
      expect(screen.getByTestId("map-marker-m-leyla")).toBeInTheDocument();
    });

    // No QuickPingRow before selecting another person
    expect(screen.queryByTestId("quick-ping-row")).toBeNull();

    // Tap Leyla (moving fast >= 5 m/s) -> first pill is slow_down
    fireEvent.click(screen.getByTestId("map-marker-m-leyla"));

    await waitFor(() => {
      expect(screen.getByTestId("quick-ping-row")).toBeInTheDocument();
    });
    const quickRow = screen.getByTestId("quick-ping-row");
    const firstBtn = quickRow.querySelector("button[data-testid^='quick-ping-']");
    expect(firstBtn).toHaveAttribute("data-testid", "quick-ping-slow_down");

    // Tap slow_down pill -> calls onSendPing, renders PingBurst overlay, shows cooldown ring
    await act(async () => {
      fireEvent.click(screen.getByTestId("quick-ping-slow_down"));
    });
    expect(onSendPing).toHaveBeenCalledWith("m-leyla", "slow_down");
    expect(screen.getByTestId("ping-burst-overlay")).toBeInTheDocument();
    expect(screen.getByTestId("ping-cooldown-indicator")).toBeInTheDocument();

    // Tap "More" -> opens grouped PingPresetSheet
    fireEvent.click(screen.getByTestId("quick-ping-more-btn"));
    expect(screen.getByTestId("ping-preset-sheet")).toBeInTheDocument();
    expect(screen.getByText(en["ping.group.love"])).toBeInTheDocument();
    expect(screen.getByText(en["ping.group.checkin"])).toBeInTheDocument();
    expect(screen.getByText(en["ping.group.seasonal"])).toBeInTheDocument();
  });

  it("3. PingBurst enforces <= 16 particle elements, cleans up after duration, and switches to single static hero under reduced motion", async () => {
    vi.useFakeTimers();
    try {
      const { rerender } = render(
        <PingBurst type="thinking_of_you" intensity="big" triggerNonce={1} />,
      );
      const particles = screen.getAllByTestId("ping-burst-particle");
      expect(particles.length).toBeGreaterThanOrEqual(13);
      expect(particles.length).toBeLessThanOrEqual(16);
      expect(screen.getByTestId("ping-burst-hero")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(2100);
      });
      expect(screen.queryByTestId("ping-burst-overlay")).toBeNull();

      // Reduced motion -> zero particles, single static hero badge for 1.2s
      mockMatchMedia(true);
      rerender(<PingBurst type="snowball" intensity="big" triggerNonce={2} />);
      expect(screen.getByTestId("snowball-animation")).toHaveAttribute(
        "data-reduced-motion",
        "true",
      );
      expect(screen.queryAllByTestId("ping-burst-particle")).toHaveLength(0);
      expect(screen.getByTestId("ping-burst-hero")).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(1300);
      });
      expect(screen.queryByTestId("snowball-animation")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("4. Peek compact selected row shows battery & conditional Call link only when phone exists; Half shows illustration, today events, Directions & Pause; Full searches & sorts members", async () => {
    const onPauseSharing = vi.fn();
    renderMap({ onPauseSharing });

    await waitFor(() => {
      expect(screen.getByTestId("map-marker-m-leyla")).toBeInTheDocument();
    });

    // Click Leyla marker -> expands to Half with illustration, Directions, Call, today events
    fireEvent.click(screen.getByTestId("map-marker-m-leyla"));
    await waitFor(() => {
      expect(screen.getByTestId("member-illustration")).toBeInTheDocument();
    });
    expect(screen.getByTestId("member-today-events")).toBeInTheDocument();
    expect(screen.getByTestId("member-directions-link")).toHaveAttribute(
      "href",
      expect.stringContaining("https://www.google.com/maps/search/?api=1&query="),
    );
    expect(screen.getByTestId("member-call-link")).toHaveAttribute("href", "tel:+994501112233");

    // Drag/step sheet down to Peek -> compact selected row (`peek-selected-person`) with phone link
    const handle = screen.getByRole("slider", { name: en["loc.map"] });
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    await waitFor(() => {
      expect(screen.getByTestId("peek-selected-person")).toBeInTheDocument();
    });
    expect(screen.getByTestId("peek-call-link")).toHaveAttribute("href", "tel:+994501112233");

    // Clear selection via Back -> tap Nargiz chip (no phone, no battery -> no call link)
    fireEvent.click(screen.getByTestId("map-focus-back-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("member-chip-m-nargiz")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("member-chip-m-nargiz"));
    await waitFor(() => {
      expect(screen.getByTestId("member-illustration")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("member-call-link")).toBeNull();

    // Tap Back -> select Emma (self) -> quick Pause buttons visible & trigger callback
    fireEvent.click(screen.getByTestId("map-focus-back-btn"));
    await waitFor(() => {
      expect(screen.getByTestId("member-chip-m-me")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("member-chip-m-me"));
    await waitFor(() => {
      expect(screen.getByTestId("quick-pause-1h")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("quick-pause-1h"));
    expect(onPauseSharing).toHaveBeenCalledWith("1h");

    // Expand to Full -> search people & sort Live first
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    await waitFor(() => {
      expect(screen.getByTestId("map-people-search")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("map-people-sort"));
    fireEvent.change(screen.getByTestId("map-people-search"), { target: { value: "Leyla" } });
    expect(screen.getByTestId("person-row-m-leyla")).toBeInTheDocument();
    expect(screen.queryByTestId("person-row-m-nargiz")).toBeNull();
  });

  it("5. Trail toggle adds/updates ailem-today-trail GeoJSON source on MapLibre", async () => {
    const onTrailToggle = vi.fn();
    renderMap({ onTrailToggle });

    await waitFor(() => {
      expect(screen.getByTestId("map-trail-toggle")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId("map-trail-toggle"));
    expect(onTrailToggle).toHaveBeenCalledWith(true, "m-me");
    await waitFor(() => {
      expect(mockMapInstances[0]?.sources.has("ailem-today-trail")).toBe(true);
    });
  });

  it("6. AppShell Profile sheet excludes Inbox & Messages menu buttons", () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "az");
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <AppShell />
        </I18nProvider>
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: languages.az["profile.open"] }));
    const profileDialog = screen.getByRole("dialog", { name: languages.az["profile.title"] });
    expect(profileDialog).not.toHaveTextContent(languages.az["inb.menuEntry"]);
    expect(profileDialog).not.toHaveTextContent(languages.az["chat.menuEntry"]);
  });

  it("7. contains zero purple/violet/indigo/fuchsia/lavender styling classes in Map V2 modules", () => {
    const filesToCheck = [
      "src/features/location/FullScreenMapView.tsx",
      "src/features/location/MapSheetContent.tsx",
      "src/features/location/PingUI.tsx",
      "src/features/location/mapHelpers.ts",
      "src/features/location/pings.ts",
      "src/styles.css",
    ];
    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.resolve(process.cwd(), rel), "utf8");
      const bad = content.match(
        /\b(?:purple|violet|indigo|fuchsia|lavender)-[0-9]{2,3}\b|bg-pastel-lavender/g,
      );
      expect(bad, `Unexpected purple token/class in ${rel}: ${bad?.join(", ")}`).toBeNull();
    }
    expect(PING_PRESETS.length).toBeGreaterThanOrEqual(6);
  });
});
