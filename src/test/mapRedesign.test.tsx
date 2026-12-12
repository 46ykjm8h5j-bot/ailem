import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, LANGUAGE_STORAGE_KEY, type Lang } from "@/i18n";
import { az } from "@/i18n/az";
import { en, type Dict } from "@/i18n/en";
import { ru } from "@/i18n/ru";
import { tr } from "@/i18n/tr";
import type { SavedPlaceRow } from "@/integrations/firebase/types";
import type { HistoryResult } from "@/features/location/history";
import {
  clusterMembers,
  createCirclePolygon,
  DAY_MS,
  findContainingPlace,
  formatApproxSpeed,
  formatFreshnessLabel,
  initialsFromName,
  interpolateLngLat,
  isSustainedMoving,
  membersInsidePlace,
  memberVisualState,
  resolveStadiaStyleUrl,
  STADIA_STYLES,
  type MapMemberView,
} from "@/features/location/mapHelpers";
import {
  FullScreenMapView,
  type FullScreenMapViewProps,
} from "@/features/location/FullScreenMapView";

const mockMapInstances: Array<{
  setStyle: ReturnType<typeof vi.fn>;
  easeTo: ReturnType<typeof vi.fn>;
  fitBounds: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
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
    private host: HTMLElement | null = null;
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
      this.host = map.container;
      this.host.appendChild(this.el);
      return this;
    }
    remove() {
      this.el.remove();
      this.host = null;
    }
  }

  class FakeMap {
    container: HTMLElement;
    private listeners = new Map<string, Array<(e?: unknown) => void>>();
    private sources = new Map<string, { setData: ReturnType<typeof vi.fn> }>();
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
    addSource(id: string) {
      this.sources.set(id, { setData: vi.fn() });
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

const NOW = Date.parse("2026-04-12T14:30:00Z");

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
  {
    id: "place-school",
    family_id: "fam-1",
    created_by: "u-emma",
    name: "School",
    kind: "school",
    lat: 40.3915,
    lng: 49.8692,
    radius_m: 200,
    address_text: "Heydar Aliyev Ave 76",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const SAMPLE_MEMBERS: MapMemberView[] = [
  {
    id: "m-live",
    name: "Emma",
    role: "owner",
    status: "sharing",
    lat: 40.3777,
    lng: 49.8516,
    accuracy: 15,
    updatedAt: new Date(NOW - 30_000).toISOString(), // live (<2 min)
    batteryLevel: 84,
    batteryCharging: true,
    hereSince: new Date(NOW - 40 * 60_000).toISOString(),
  },
  {
    id: "m-stale",
    name: "James",
    role: "adult",
    status: "sharing",
    lat: 40.365,
    lng: 49.825,
    accuracy: 25,
    updatedAt: new Date(NOW - 18 * 60_000).toISOString(), // stale (>10 min)
    batteryLevel: 42,
    batteryCharging: false,
  },
  {
    id: "m-paused",
    name: "Murad",
    role: "child",
    status: "paused",
    lat: 40.3915,
    lng: 49.8692,
    accuracy: 30,
    updatedAt: new Date(NOW - 35 * 60_000).toISOString(), // paused
    batteryLevel: 16,
    batteryCharging: false,
  },
  {
    id: "m-moving",
    name: "Leyla",
    role: "teen",
    status: "sharing",
    lat: 40.405,
    lng: 49.885,
    accuracy: 20,
    updatedAt: new Date(NOW - 20_000).toISOString(), // live + moving
    batteryLevel: 68,
    batteryCharging: false,
    speedMps: 6.0,
  },
];

const SAMPLE_TRIPS: HistoryResult = {
  ok: true,
  more: false,
  week: { count: 1, distance: 5800, duration: 1320, partial: false },
  trips: [
    {
      id: "trip-1",
      status: "completed",
      startedAt: "2026-04-12T08:10:00Z",
      endedAt: "2026-04-12T08:32:00Z",
      startPlace: "Home",
      endPlace: "School",
      startLat: 40.3777,
      startLng: 49.8516,
      endLat: 40.3915,
      endLng: 49.8692,
      distance: 5800,
      duration: 1320,
      averageSpeed: 4.4,
      maxSpeed: 11.2,
      reason: "stopped",
    },
  ],
};

function renderMapView(overrides: Partial<FullScreenMapViewProps> = {}, lang: Lang = "en") {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props: FullScreenMapViewProps = {
    active: true,
    familyName: "Aliyev Family",
    userId: "u-emma",
    loading: false,
    dataError: false,
    meId: "m-live",
    isAdult: true,
    permitted: true,
    serverNowMs: NOW,
    settings: { state: "sharing", audience: "family", pausedUntil: null, history: true },
    members: SAMPLE_MEMBERS,
    places: SAMPLE_PLACES,
    permissionDenied: false,
    sampleTrips: SAMPLE_TRIPS,
    resolveAddress: vi.fn(async () => "Neftchilar Ave 153, Baku"),
    onOpenSettings: vi.fn(),
    onOpenPlacesSheet: vi.fn(),
    onOpenHistorySheet: vi.fn(),
    onStartSharing: vi.fn(),
    onRetryPermission: vi.fn(),
    onRetryData: vi.fn(),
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

describe("mapHelpers pure logic", () => {
  const tEn = (k: keyof Dict) => en[k];

  it("classifies member visual states and honesty labels accurately", () => {
    expect(memberVisualState(SAMPLE_MEMBERS[0]!, NOW)).toBe("live");
    expect(memberVisualState(SAMPLE_MEMBERS[1]!, NOW)).toBe("stale");
    expect(memberVisualState(SAMPLE_MEMBERS[2]!, NOW)).toBe("paused");
    expect(
      memberVisualState({ ...SAMPLE_MEMBERS[0]!, status: "not_shared", lat: null, lng: null }, NOW),
    ).toBe("off");

    const twoDaysOld: MapMemberView = {
      ...SAMPLE_MEMBERS[1]!,
      updatedAt: new Date(NOW - 2 * DAY_MS - 10_000).toISOString(),
    };
    expect(memberVisualState(twoDaysOld, NOW)).toBe("old");

    expect(formatFreshnessLabel(SAMPLE_MEMBERS[1]!, NOW, tEn)).toBe("Updated 18 min ago");
    expect(formatFreshnessLabel(twoDaysOld, NOW, tEn)).toBe("Last seen 2 d ago");
    expect(formatFreshnessLabel(SAMPLE_MEMBERS[2]!, NOW, tEn)).toBe("Paused");
  });

  it("clusters overlapping markers at low zoom and expands them at high zoom", () => {
    const closePair: MapMemberView[] = [
      { ...SAMPLE_MEMBERS[0]!, id: "a", lat: 40.3777, lng: 49.8516 },
      { ...SAMPLE_MEMBERS[1]!, id: "b", lat: 40.3787, lng: 49.8526 },
    ];
    const clustered = clusterMembers(closePair, 11);
    expect(clustered).toHaveLength(1);
    expect(clustered[0]?.members).toHaveLength(2);

    const expanded = clusterMembers(closePair, 16);
    expect(expanded).toHaveLength(2);
  });

  it("builds ground-accurate place polygons and detects members inside", () => {
    const poly = createCirclePolygon(40.3777, 49.8516, 180, 32);
    expect(poly.geometry.type).toBe("Polygon");
    expect(poly.geometry.coordinates[0]).toHaveLength(33);

    expect(findContainingPlace(40.3777, 49.8516, SAMPLE_PLACES)?.id).toBe("place-home");
    expect(findContainingPlace(40.365, 49.825, SAMPLE_PLACES)).toBeNull();
    const insideHome = membersInsidePlace(SAMPLE_PLACES[0]!, SAMPLE_MEMBERS);
    expect(insideHome.map((m) => m.id)).toEqual(["m-live"]);
  });

  it("checks sustained movement, approximate speed, style URLs, initials, and interpolation", () => {
    expect(isSustainedMoving(1.5)).toBe(true);
    expect(isSustainedMoving(1.2)).toBe(false);
    expect(isSustainedMoving(null)).toBe(false);
    expect(formatApproxSpeed(5, "en", tEn)).toContain("18");
    expect(formatApproxSpeed(5, "en", tEn).toLowerCase()).toContain("approx");

    expect(resolveStadiaStyleUrl("light", false)).toBe(STADIA_STYLES.light);
    expect(resolveStadiaStyleUrl("light", true)).toBe(STADIA_STYLES.dark);
    expect(resolveStadiaStyleUrl("satellite", false)).toBe(STADIA_STYLES.satellite);
    expect(resolveStadiaStyleUrl("satellite", true)).toBe(STADIA_STYLES.satellite);

    expect(initialsFromName("Emma Aliyev")).toBe("EA");
    expect(interpolateLngLat([49.8, 40.3], [49.9, 40.4], 0)).toEqual([49.8, 40.3]);
    expect(interpolateLngLat([49.8, 40.3], [49.9, 40.4], 1)).toEqual([49.9, 40.4]);
  });
});

describe("FullScreenMapView interactions and states", () => {
  beforeEach(() => {
    mockMapInstances.length = 0;
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders markers for live, stale, and paused states without recreating the map on updates", async () => {
    const { rerender, props } = renderMapView();

    await waitFor(() => {
      expect(screen.getByTestId("map-marker-m-live")).toBeInTheDocument();
      expect(screen.getByTestId("map-marker-m-stale")).toBeInTheDocument();
      expect(screen.getByTestId("map-marker-m-paused")).toBeInTheDocument();
    });

    expect(screen.getByTestId("map-marker-m-live")).toHaveAttribute("data-marker-state", "live");
    expect(screen.getByTestId("map-marker-m-stale")).toHaveAttribute("data-marker-state", "stale");
    expect(screen.getByTestId("map-marker-m-stale")).toHaveTextContent("Updated 18 min ago");
    expect(screen.getByTestId("map-marker-m-paused")).toHaveAttribute(
      "data-marker-state",
      "paused",
    );
    expect(screen.getByTestId("map-marker-m-paused")).toHaveTextContent("Paused");
    expect(mockMapInstances).toHaveLength(1);

    // Update position — map instance must NOT be recreated
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const movedMembers = SAMPLE_MEMBERS.map((m) =>
      m.id === "m-live" ? { ...m, lat: 40.379, lng: 49.853 } : m,
    );
    rerender(
      <QueryClientProvider client={queryClient}>
        <I18nProvider>
          <FullScreenMapView {...props} members={movedMembers} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    expect(mockMapInstances).toHaveLength(1);
  });

  it("selects a person from a peek chip AND from a map marker, opening the half sheet card", async () => {
    const { props } = renderMapView();

    await waitFor(() => expect(screen.getByTestId("map-marker-m-stale")).toBeInTheDocument());

    // 1) Select from peek chip (Leyla, moving + outside saved places -> reverse geocode)
    fireEvent.click(screen.getByTestId("member-chip-m-moving"));
    await waitFor(() => expect(screen.getByTestId("person-card-m-moving")).toBeInTheDocument());
    expect(screen.getByTestId("people-sheet")).toHaveAttribute("data-snap", "half");
    await waitFor(() => expect(screen.getByText("Neftchilar Ave 153, Baku")).toBeInTheDocument());
    expect(screen.getByText(/approx/i)).toBeInTheDocument();

    const pingBtn = screen.getByRole("button", { name: en["loc.ping"] });
    expect(pingBtn).toBeInTheDocument();

    // 2) Select from map marker (James, stale >10m)
    fireEvent.click(screen.getByTestId("map-marker-m-stale"));
    await waitFor(() => expect(screen.getByTestId("person-card-m-stale")).toBeInTheDocument());
    expect(screen.getByTestId("person-card-m-stale")).toHaveTextContent(/Updated 18 min ago/);

    // 3) Select saved place pin on map -> opens Place Card
    fireEvent.click(screen.getByTestId("map-place-place-home"));
    await waitFor(() => expect(screen.getByTestId("place-card-place-home")).toBeInTheDocument());
    expect(screen.getByTestId("place-card-place-home")).toHaveTextContent("Emma");

    // 4) Clicking sharing status line in peek opens settings sheet
    const handle = screen.getByRole("slider", { name: en["loc.map"] });
    fireEvent.keyDown(handle, { key: "ArrowDown" });
    await waitFor(() =>
      expect(screen.getByTestId("people-sheet")).toHaveAttribute("data-snap", "peek"),
    );
    fireEvent.click(screen.getByTestId("sharing-status-line"));
    expect(props.onOpenSettings).toHaveBeenCalledOnce();
  });

  it("snaps between peek, half, and full with People / Places / Trips tabs", async () => {
    renderMapView();
    const sheet = screen.getByTestId("people-sheet");
    const handle = screen.getByRole("slider", { name: en["loc.map"] });

    expect(sheet).toHaveAttribute("data-snap", "peek");
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    await waitFor(() => expect(sheet).toHaveAttribute("data-snap", "half"));
    fireEvent.keyDown(handle, { key: "ArrowUp" });
    await waitFor(() => expect(sheet).toHaveAttribute("data-snap", "full"));
    expect(screen.getByTestId("sheet-full-content")).toBeInTheDocument();

    // People tab lists members with status badges
    expect(screen.getAllByText(en["loc.status.live"]).length).toBeGreaterThan(0);
    expect(screen.getAllByText(en["loc.status.stale"]).length).toBeGreaterThan(0);
    expect(screen.getAllByText(en["loc.status.paused"]).length).toBeGreaterThan(0);

    // Places tab shows who is inside
    fireEvent.click(screen.getByRole("tab", { name: en["loc.tab.places"] }));
    await waitFor(() =>
      expect(screen.getByText(`${en["loc.insidePlace"]}: Emma`)).toBeInTheDocument(),
    );

    // Trips tab shows existing trip data with approximate label
    fireEvent.click(screen.getByRole("tab", { name: en["loc.tab.trips"] }));
    await waitFor(() => expect(screen.getByText(/Home → School/)).toBeInTheDocument());
    expect(screen.getByText(en["loc.tripApprox"])).toBeInTheDocument();
  });

  it("renders empty (nobody sharing), permission denied, offline, map error, and loading states", async () => {
    // 1) Empty state
    const empty = renderMapView({
      members: SAMPLE_MEMBERS.map((m) => ({ ...m, status: "not_shared", lat: null, lng: null })),
      settings: { state: "off", audience: "family", pausedUntil: null, history: false },
    });
    expect(screen.getByTestId("map-empty-state")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: en["loc.startSharing"] }));
    expect(empty.props.onStartSharing).toHaveBeenCalledOnce();
    cleanup();

    // 2) Permission denied
    const denied = renderMapView({ permissionDenied: true });
    expect(screen.getByTestId("map-denied-banner")).toBeInTheDocument();
    expect(screen.getByText(en["loc.deniedHelp"])).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: en["loc.retry"] }));
    expect(denied.props.onRetryPermission).toHaveBeenCalledOnce();
    cleanup();

    // 3) Offline
    renderMapView({ offlineOverride: true });
    expect(screen.getByTestId("map-offline-banner")).toBeInTheDocument();
    expect(screen.getByText(en["loc.offlineBody"])).toBeInTheDocument();
    cleanup();

    // 4) Map failed to load
    const failed = renderMapView({ forcedMapError: "network" });
    expect(screen.getByTestId("map-error-banner")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: en["loc.retry"] }));
    expect(failed.props.onRetryData).toHaveBeenCalledOnce();
    cleanup();

    // 5) Loading skeletons
    renderMapView({ loading: true });
    expect(screen.getByTestId("map-loading-overlay")).toBeInTheDocument();
    expect(screen.getByTestId("map-sheet-skeleton")).toBeInTheDocument();
  });

  it("has complete translations in all 4 languages and renders localized UI for each", () => {
    const dicts: Record<Lang, Dict> = { az, en, ru, tr };
    const enKeys = Object.keys(en) as Array<keyof Dict>;
    for (const [code, dict] of Object.entries(dicts)) {
      for (const k of enKeys) {
        expect(dict[k], `Missing or empty translation ${code}.${k}`).toBeTruthy();
      }
    }

    for (const lang of ["az", "en", "ru", "tr"] as const) {
      const dict = dicts[lang];
      renderMapView({}, lang);
      expect(screen.getByText(dict["loc.updatesWhileOpen"])).toBeInTheDocument();
      expect(screen.getByText(dict["m6.honesty.call112"])).toBeInTheDocument();
      cleanup();
    }
  });
});
