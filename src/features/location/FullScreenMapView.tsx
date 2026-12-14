import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClientOnlyFn } from "@tanstack/react-start";
import type { GeoJSONSource, Map as MlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  History,
  Layers,
  LocateFixed,
  MapPinOff,
  Maximize2,
  RefreshCw,
  Route,
  Settings,
  ShieldCheck,
  Users,
  WifiOff,
} from "lucide-react";
import { BottomSheet, type Snap } from "@/components/ailem/BottomSheet";
import { Button, Skeleton } from "@/components/ailem/primitives";
import { SosHoldButton } from "@/features/safety/SafetyMapControls";
import type { SafetyAlert, SosEvent } from "@/features/safety/types";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import type { PingRow, PingType, PlaceKind, SavedPlaceRow } from "@/integrations/firebase/types";
import { cn } from "@/lib/utils";
import { stickerDataUri } from "@/features/stickers/ailemStickers";
import { classifyMapError, type MapFailure } from "./mapErrors";
import type { HistoryResult, TripSummary } from "./history";
import {
  allowedPingPresetsForTarget,
  canSendPingPreset,
  getPingPreset,
  latestOutgoingPingTo,
  orderQuickPingPresets,
  PING_COOLDOWN_MS,
  type PingIntensity,
} from "./pings";
import type { SendPingResult } from "./pings.functions";
import {
  IncomingPingBanner,
  PingBurst,
  PingPresetSheet,
  PingSentToast,
  QuickPingRow,
} from "./PingUI";
import {
  buildTodayTrailGeoJson,
  clusterMembers,
  computeClientHeading,
  createCirclePolygon,
  findContainingPlace,
  formatFreshnessLabel,
  getMemberCornerEmoji,
  getMemberCornerStatusKey,
  initialsFromName,
  interpolateLngLat,
  isSustainedMoving,
  memberVisualState,
  recordMemberFix,
  resolveStadiaStyleUrl,
  reverseGeocodeCacheKey,
  type FixSample,
  type MapLayerStyle,
  type MapMemberView,
  type MemberPlaceEventSummary,
} from "./mapHelpers";
import { MapSheetContent, type FullTab } from "./MapSheetContent";

const loadMapLibre = createClientOnlyFn(() => import("./maplibre.client"));

const PLACES_SOURCE_ID = "ailem-saved-places";
const PLACES_FILL_LAYER_ID = "ailem-saved-places-fill";
const PLACES_LINE_LAYER_ID = "ailem-saved-places-line";

const TRAIL_SOURCE_ID = "ailem-today-trail";
const TRAIL_CASING_LAYER_ID = "ailem-today-trail-casing";
const TRAIL_LINE_LAYER_ID = "ailem-today-trail-line";

const SHEET_SNAPS: Record<Snap, number> = { peek: 0.36, half: 0.56, full: 0.92 };

const PLACE_SVG_PATHS: Record<PlaceKind, string> = {
  home: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  school:
    '<path d="M14 22v-4a2 2 0 1 0-4 0v4"/><path d="m18 10 3.447 1.724a1 1 0 0 1 .553.894V20a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-7.382a1 1 0 0 1 .553-.894L6 10"/><path d="M18 5v17"/><path d="m4 6 7.106-3.553a2 2 0 0 1 1.788 0L20 6"/><path d="M6 5v17"/><circle cx="12" cy="9" r="2"/>',
  work: '<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><rect width="20" height="14" x="2" y="6" rx="2"/>',
  other:
    '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/>',
};

type AnimatedMarkerRecord = {
  marker: Marker;
  el: HTMLButtonElement;
  lngLat: [number, number];
  rafId: number | null;
};

export type FullScreenMapViewProps = {
  active: boolean;
  familyName: string;
  userId: string;
  loading: boolean;
  dataError: boolean;
  meId: string;
  isAdult: boolean;
  permitted: boolean;
  serverNowMs: number;
  settings: {
    state: "off" | "sharing" | "paused";
    audience: "family" | "adults" | "guardians";
    pausedUntil: string | null;
    history: boolean;
  } | null;
  members: MapMemberView[];
  places: SavedPlaceRow[];
  permissionDenied: boolean;
  offlineOverride?: boolean;
  forcedMapError?: MapFailure | null;
  sampleTrips?: HistoryResult;
  trips?: readonly TripSummary[] | undefined;
  todayAlerts?: readonly SafetyAlert[] | undefined;
  resolveAddress?: (lat: number, lng: number) => Promise<string | null>;
  onOpenSettings: () => void;
  onOpenPlacesSheet: () => void;
  onOpenHistorySheet: (memberId: string) => void;
  onStartSharing: () => void;
  onPauseSharing?: ((preset: "1h" | "until_morning") => Promise<void> | void) | undefined;
  onTrailToggle?: ((enabled: boolean, memberId: string) => void) | undefined;
  onRetryPermission?: () => void;
  onRetryData?: () => void;
  familyId?: string | undefined;
  meRole?: string | undefined;
  guardianIds?: string[] | undefined;
  outgoingPings?: PingRow[] | undefined;
  incomingBannerPing?: PingRow | null | undefined;
  sentToastVisible?: boolean | undefined;
  snowballNonce?: number | undefined;
  onSendPing?: ((toMemberId: string, type: PingType) => Promise<SendPingResult>) | undefined;
  onDismissPing?: ((pingId: string) => Promise<void> | void) | undefined;
  activeOwnSos?: SosEvent | null | undefined;
  onSosHoldComplete?: (() => void) | undefined;
  onOpenActiveSos?: (() => void) | undefined;
  onOpenCheckIn?: (() => void) | undefined;
  onOpenAlerts?: (() => void) | undefined;
  unreadAlertsCount?: number | undefined;
  focusTarget?: { lat: number; lng: number; memberId?: string; nonce: number } | null | undefined;
};

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function detectDarkTheme(): boolean {
  if (typeof document === "undefined") return false;
  return document.documentElement.classList.contains("dark");
}

function sameLocalDay(aMs: number, bMs: number): boolean {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function buildPlaceGeoJson(places: SavedPlaceRow[], focusedPlaceId: string | null) {
  return {
    type: "FeatureCollection" as const,
    features: places.map((p) => {
      const poly = createCirclePolygon(p.lat, p.lng, p.radius_m);
      return {
        ...poly,
        properties: {
          id: p.id,
          name: p.name,
          kind: p.kind,
          focused: p.id === focusedPlaceId ? 1 : 0,
        },
      };
    }),
  };
}

function syncPlaceLayers(map: MlMap, places: SavedPlaceRow[], focusedPlaceId: string | null) {
  if (!map.isStyleLoaded()) return;
  const fc = buildPlaceGeoJson(places, focusedPlaceId);
  const existing = map.getSource(PLACES_SOURCE_ID) as GeoJSONSource | undefined;
  if (existing) {
    existing.setData(fc);
    return;
  }
  map.addSource(PLACES_SOURCE_ID, {
    type: "geojson",
    data: fc,
  });
  map.addLayer({
    id: PLACES_FILL_LAYER_ID,
    type: "fill",
    source: PLACES_SOURCE_ID,
    paint: {
      "fill-color": "#2e6b3a",
      "fill-opacity": ["case", ["==", ["get", "focused"], 1], 0.28, 0.14],
    },
  });
  map.addLayer({
    id: PLACES_LINE_LAYER_ID,
    type: "line",
    source: PLACES_SOURCE_ID,
    paint: {
      "line-color": "#2e6b3a",
      "line-opacity": ["case", ["==", ["get", "focused"], 1], 0.8, 0.45],
      "line-width": ["case", ["==", ["get", "focused"], 1], 2.5, 1.5],
    },
  });
}

function emptyTrailGeoJson() {
  return {
    type: "FeatureCollection" as const,
    features: [],
  };
}

function syncTrailLayers(
  map: MlMap,
  enabled: boolean,
  fc: ReturnType<typeof buildTodayTrailGeoJson> | ReturnType<typeof emptyTrailGeoJson>,
) {
  if (!map.isStyleLoaded()) return;
  const existing = map.getSource(TRAIL_SOURCE_ID) as GeoJSONSource | undefined;
  if (!enabled) {
    if (existing) existing.setData(emptyTrailGeoJson());
    return;
  }
  if (existing) {
    existing.setData(fc);
    return;
  }
  map.addSource(TRAIL_SOURCE_ID, {
    type: "geojson",
    data: fc,
  });
  map.addLayer({
    id: TRAIL_CASING_LAYER_ID,
    type: "line",
    source: TRAIL_SOURCE_ID,
    layout: {
      "line-cap": "round",
      "line-join": "round",
    },
    paint: {
      "line-color": "rgba(22, 52, 34, 0.34)",
      "line-width": 7,
    },
  });
  map.addLayer({
    id: TRAIL_LINE_LAYER_ID,
    type: "line",
    source: TRAIL_SOURCE_ID,
    layout: {
      "line-cap": "round",
      "line-join": "round",
    },
    paint: {
      "line-color": "#ffffff",
      "line-width": 3.5,
    },
  });
}

function createMemberMarkerButton(
  member: MapMemberView,
  opts: {
    isMe: boolean;
    selected: boolean;
    dimmed: boolean;
    isFresh: boolean;
    headingDeg: number | null;
    cornerKey: string | null;
    cornerEmoji?: string | null;
    serverNowMs: number;
  },
  t: (k: keyof Dict) => string,
  onClick: () => void,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset["testid"] = `map-marker-${member.id}`;
  updateMemberMarkerButton(btn, member, opts, t);
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

export function updateMemberMarkerButton(
  btn: HTMLButtonElement,
  member: MapMemberView,
  opts: {
    isMe: boolean;
    selected: boolean;
    dimmed: boolean;
    isFresh: boolean;
    headingDeg: number | null;
    cornerKey: string | null;
    cornerEmoji?: string | null;
    serverNowMs: number;
  },
  t: (k: keyof Dict) => string,
) {
  const { isMe, selected, dimmed, isFresh, headingDeg, serverNowMs } = opts;
  const cornerKey = opts.cornerKey ?? opts.cornerEmoji ?? null;
  const state = memberVisualState(member, serverNowMs);
  const moving = state === "live" && isSustainedMoving(member.speedMps);
  const freshness = formatFreshnessLabel(member, serverNowMs, t);

  btn.className = cn(
    "map-marker-btn",
    `map-marker-${state}`,
    isMe && "map-marker-me",
    selected && "map-marker-selected",
    dimmed && "map-marker-dimmed",
    isFresh && state === "live" && "map-marker-fresh",
  );
  btn.setAttribute("aria-pressed", String(selected));
  btn.setAttribute("aria-label", `${member.name}${isMe ? ` (${t("map.you")})` : ""}, ${freshness}`);
  btn.dataset["markerState"] = state;

  btn.replaceChildren();

  const shell = document.createElement("span");
  shell.className = "map-marker-shell";

  const glow = document.createElement("span");
  glow.className = "map-marker-glow";
  glow.setAttribute("aria-hidden", "true");
  shell.appendChild(glow);

  if (headingDeg !== null && Number.isFinite(headingDeg) && state === "live") {
    const beam = document.createElement("span");
    beam.className = "map-marker-beam";
    beam.setAttribute("aria-hidden", "true");
    beam.dataset["testid"] = `map-marker-beam-${member.id}`;
    beam.style.transform = `translate(-50%, -50%) rotate(${Math.round(headingDeg)}deg)`;
    shell.appendChild(beam);
  }

  const avatar = document.createElement("span");
  avatar.className = "map-marker-avatar";
  if (state === "live" && member.mapColorRing) {
    avatar.style.boxShadow = `0 0 0 2.5px ${member.mapColorRing}, var(--shadow-float)`;
    avatar.dataset["mapColorRing"] = member.mapColorRing;
  }
  if (member.avatarUrl) {
    const img = document.createElement("img");
    img.src = member.avatarUrl;
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.className = "map-marker-photo";
    if (member.avatarKind === "sticker") {
      if (member.mapColorDiscBg) {
        avatar.style.background = member.mapColorDiscBg;
      }
      img.style.objectFit = "contain";
      img.style.padding = "5px";
    }
    avatar.appendChild(img);
  } else {
    if (state === "live" && !isMe && member.mapColorDiscBg) {
      avatar.style.background = member.mapColorDiscBg;
      if (member.mapColorText) {
        avatar.style.color = member.mapColorText;
      }
    }
    avatar.textContent = initialsFromName(member.name);
  }
  shell.appendChild(avatar);

  if (cornerKey) {
    const corner = document.createElement("span");
    corner.className = "map-marker-corner-emoji";
    corner.setAttribute("aria-hidden", "true");
    const uri = stickerDataUri(cornerKey);
    if (uri) {
      const img = document.createElement("img");
      img.src = uri;
      img.alt = "";
      img.className = "map-marker-sticker-corner";
      img.draggable = false;
      corner.appendChild(img);
    } else {
      corner.textContent = cornerKey;
    }
    shell.appendChild(corner);
  }

  if (moving) {
    const moveBadge = document.createElement("span");
    moveBadge.className = "map-marker-moving";
    moveBadge.setAttribute("aria-hidden", "true");
    const moveKey = (member.speedMps ?? 0) >= 5.0 ? "status_moving_fast" : "status_walking";
    const uri = stickerDataUri(moveKey);
    if (uri) {
      const img = document.createElement("img");
      img.src = uri;
      img.alt = "";
      img.className = "map-marker-sticker-moving";
      img.draggable = false;
      moveBadge.appendChild(img);
    } else {
      moveBadge.textContent = (member.speedMps ?? 0) >= 5.0 ? "🚗" : "🚶";
    }
    shell.appendChild(moveBadge);
  }

  if (typeof member.batteryLevel === "number") {
    const bat = document.createElement("span");
    bat.className = cn(
      "map-marker-battery",
      member.batteryLevel < 20 && !member.batteryCharging && "map-marker-battery-low",
    );
    bat.setAttribute("aria-hidden", "true");
    const pct = Math.max(0, Math.min(100, Math.round(member.batteryLevel)));
    bat.innerHTML = member.batteryCharging
      ? `<svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg><span>${pct}%</span>`
      : `<span>${pct}%</span>`;
    shell.appendChild(bat);
  }

  btn.appendChild(shell);

  const pointer = document.createElement("span");
  pointer.className = "map-marker-pointer";
  pointer.setAttribute("aria-hidden", "true");
  btn.appendChild(pointer);

  if (state === "stale" || state === "old" || state === "paused") {
    const tag = document.createElement("span");
    tag.className = "map-marker-tag";
    tag.textContent = freshness;
    btn.appendChild(tag);
  } else if (isMe) {
    const tag = document.createElement("span");
    tag.className = "map-marker-tag map-marker-you-tag";
    tag.textContent = t("map.you");
    btn.appendChild(tag);
  }
}

function createClusterMarkerButton(
  count: number,
  label: string,
  onClick: () => void,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "map-cluster-btn";
  btn.dataset["testid"] = "map-cluster-marker";
  btn.setAttribute("aria-label", label);
  btn.textContent = String(count);
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

function createPlaceMarkerButton(
  place: SavedPlaceRow,
  selected: boolean,
  onClick: () => void,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset["testid"] = `map-place-${place.id}`;
  btn.className = cn("map-place-pin", selected && "map-place-pin-selected");
  btn.setAttribute("aria-label", place.name);
  btn.setAttribute("aria-pressed", String(selected));
  btn.innerHTML = `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PLACE_SVG_PATHS[place.kind]}</svg>`;
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

export function FullScreenMapView({
  active,
  familyName,
  userId,
  loading,
  dataError,
  meId,
  isAdult,
  permitted,
  serverNowMs,
  settings,
  members,
  places,
  permissionDenied,
  offlineOverride,
  forcedMapError,
  sampleTrips,
  trips,
  todayAlerts,
  resolveAddress,
  onOpenSettings,
  onOpenPlacesSheet,
  onOpenHistorySheet,
  onStartSharing,
  onPauseSharing,
  onTrailToggle,
  onRetryPermission,
  onRetryData,
  familyId = "family",
  meRole,
  guardianIds = [],
  outgoingPings = [],
  incomingBannerPing = null,
  sentToastVisible = false,
  snowballNonce = 0,
  onSendPing,
  onDismissPing,
  activeOwnSos = null,
  onSosHoldComplete,
  onOpenActiveSos,
  onOpenCheckIn,
  onOpenAlerts,
  unreadAlertsCount = 0,
  focusTarget = null,
}: FullScreenMapViewProps) {
  const { t } = useT();
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MlMap | null>(null);
  const mlRef = useRef<typeof import("maplibre-gl") | null>(null);
  const memberMarkersRef = useRef<Map<string, AnimatedMarkerRecord>>(new Map());
  const placeMarkersRef = useRef<Map<string, { marker: Marker; el: HTMLButtonElement }>>(new Map());
  const hasAutoFitRef = useRef(false);
  const throttleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastReconcileRef = useRef(0);
  const addressCacheRef = useRef<Map<string, string>>(new Map());

  // Fix history + fresh update pulse + direction beam refs (client-only)
  const memberFixHistoryRef = useRef<Map<string, FixSample[]>>(new Map());
  const lastMemberFixKeyRef = useRef<Map<string, string>>(new Map());
  const freshUntilRef = useRef<Map<string, number>>(new Map());
  const freshCleanupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const memberClickHandlersRef = useRef<Map<string, () => void>>(new Map());
  const clusterClickHandlersRef = useRef<Map<string, () => void>>(new Map());
  const placeClickHandlersRef = useRef<Map<string, () => void>>(new Map());

  // Focus Mode camera preservation & gesture cancellation
  const savedCameraRef = useRef<{ center: [number, number] | null; zoom: number } | null>(null);
  const autoFlyCancelledRef = useRef(false);
  const prevSnowballNonceRef = useRef(snowballNonce);

  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(11);
  const [mapRetryKey, setMapRetryKey] = useState(0);
  const [runtimeMapError, setRuntimeMapError] = useState<MapFailure | null>(null);
  const [layerStyle, setLayerStyle] = useState<MapLayerStyle>("light");
  const [trailOn, setTrailOn] = useState(false);
  const [isDark, setIsDark] = useState(detectDarkTheme);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  const [snap, setSnap] = useState<Snap>("peek");
  const [fullTab, setFullTab] = useState<FullTab>("people");
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [focusedMemberId, setFocusedMemberId] = useState<string | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [resolvedAddress, setResolvedAddress] = useState<string | null>(null);
  const [addressLoading, setAddressLoading] = useState(false);
  const [pingTargetId, setPingTargetId] = useState<string | null>(null);
  const [pingSending, setPingSending] = useState(false);
  const [pingError, setPingError] = useState<string | null>(null);
  const [quickPingError, setQuickPingError] = useState<string | null>(null);
  const [cooldownUntilByMember, setCooldownUntilByMember] = useState<Record<string, number>>({});
  const [nowTickMs, setNowTickMs] = useState(() => Date.now());
  const [replyBusy, setReplyBusy] = useState(false);
  const [burstState, setBurstState] = useState<{
    type: PingType | string | null;
    intensity: PingIntensity;
    nonce: number;
  }>({ type: null, intensity: "big", nonce: 0 });
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [freshTick, setFreshTick] = useState(0);

  const effectiveOffline = offlineOverride ?? isOffline;
  const mapError = forcedMapError ?? runtimeMapError;

  // Derive real today arrived/left events per member if todayAlerts passed and member doesn't already include them
  const enrichedMembers = useMemo<MapMemberView[]>(() => {
    if (!todayAlerts || todayAlerts.length === 0) return members;
    const placeMap = new Map(places.map((p) => [p.id, p.name]));
    const byMember = new Map<string, MemberPlaceEventSummary[]>();
    for (const alert of todayAlerts) {
      if (alert.kind !== "arrived" && alert.kind !== "left") continue;
      if (!alert.createdAt || !alert.placeId) continue;
      const ms = Date.parse(alert.createdAt);
      if (!Number.isFinite(ms) || !sameLocalDay(ms, serverNowMs)) continue;
      const placeName = placeMap.get(alert.placeId);
      if (!placeName) continue;
      const list = byMember.get(alert.subjectMemberId) ?? [];
      list.push({
        id: alert.id,
        placeName,
        kind: alert.kind,
        occurredAt: alert.createdAt,
      });
      byMember.set(alert.subjectMemberId, list);
    }
    if (byMember.size === 0) return members;
    return members.map((m) =>
      m.placeEventsToday || !byMember.has(m.id)
        ? m
        : { ...m, placeEventsToday: byMember.get(m.id)! },
    );
  }, [members, todayAlerts, places, serverNowMs]);

  // Record accepted coordinates & detect genuine position updates for fresh pulse & client heading
  const headingsByMember = useMemo(() => {
    const map = new Map<string, number | null>();
    const now = Date.now();
    let newestFreshDeadline = 0;

    for (const id of lastMemberFixKeyRef.current.keys()) {
      if (!enrichedMembers.some((m) => m.id === id && m.lat !== null && m.lng !== null)) {
        lastMemberFixKeyRef.current.delete(id);
        memberFixHistoryRef.current.delete(id);
        freshUntilRef.current.delete(id);
        addressCacheRef.current.clear();
        savedCameraRef.current = null;
      }
    }
    for (const m of enrichedMembers) {
      const state = memberVisualState(m, serverNowMs);
      if (state === "live" && m.lat !== null && m.lng !== null && m.updatedAt) {
        const at = Date.parse(m.updatedAt);
        const fixKey = `${m.lat.toFixed(5)},${m.lng.toFixed(5)},${m.updatedAt}`;
        const prevKey = lastMemberFixKeyRef.current.get(m.id);
        if (prevKey && prevKey !== fixKey) {
          freshUntilRef.current.set(m.id, now + 1300);
          newestFreshDeadline = Math.max(newestFreshDeadline, now + 1300);
        }
        lastMemberFixKeyRef.current.set(m.id, fixKey);

        if (Number.isFinite(at)) {
          const prevHist = memberFixHistoryRef.current.get(m.id) ?? [];
          const nextHist = recordMemberFix(prevHist, { lat: m.lat, lng: m.lng, at });
          memberFixHistoryRef.current.set(m.id, nextHist);
        }
      }
      const clientHeading = computeClientHeading(
        memberFixHistoryRef.current.get(m.id) ?? [],
        serverNowMs,
      );
      map.set(m.id, clientHeading ?? (typeof m.headingDeg === "number" ? m.headingDeg : null));
    }

    if (newestFreshDeadline > 0 && !prefersReducedMotion()) {
      if (freshCleanupTimerRef.current) clearTimeout(freshCleanupTimerRef.current);
      freshCleanupTimerRef.current = setTimeout(() => {
        setFreshTick((k) => k + 1);
      }, 1350);
    }
    return map;
  }, [enrichedMembers, serverNowMs]);

  useEffect(
    () => () => {
      if (freshCleanupTimerRef.current) clearTimeout(freshCleanupTimerRef.current);
    },
    [],
  );

  const resolvedMeRole = useMemo(() => {
    if (meRole) return meRole;
    return enrichedMembers.find((m) => m.id === meId)?.role ?? (isAdult ? "adult" : "child");
  }, [meRole, enrichedMembers, meId, isAdult]);

  const meActor = useMemo(
    () => ({ id: meId, familyId, role: resolvedMeRole, status: "active" }),
    [meId, familyId, resolvedMeRole],
  );

  const allowedPresetsFor = useCallback(
    (target: MapMemberView | null | undefined) => {
      if (!target) return [];
      const isGuardian = guardianIds.includes(target.id);
      return allowedPingPresetsForTarget(
        meActor,
        { id: target.id, familyId, role: target.role, status: "active" },
        isGuardian,
      );
    },
    [meActor, familyId, guardianIds],
  );

  const canPingMember = useCallback(
    (member: MapMemberView) => allowedPresetsFor(member).length > 0,
    [allowedPresetsFor],
  );

  const latestPingToMember = useCallback(
    (memberId: string) => latestOutgoingPingTo(outgoingPings, meId, memberId),
    [outgoingPings, meId],
  );

  const pingTarget = useMemo(
    () => (pingTargetId ? (enrichedMembers.find((m) => m.id === pingTargetId) ?? null) : null),
    [pingTargetId, enrichedMembers],
  );

  const pingTargetPresets = useMemo(
    () => allowedPresetsFor(pingTarget),
    [allowedPresetsFor, pingTarget],
  );

  const selectedMember = useMemo(
    () =>
      selectedMemberId ? (enrichedMembers.find((m) => m.id === selectedMemberId) ?? null) : null,
    [selectedMemberId, enrichedMembers],
  );

  // Cooldown timer tick whenever any recipient still has active cooldown
  const hasActiveCooldown = useMemo(
    () => Object.values(cooldownUntilByMember).some((until) => until > nowTickMs),
    [cooldownUntilByMember, nowTickMs],
  );

  useEffect(() => {
    if (!hasActiveCooldown) return;
    const id = setInterval(() => setNowTickMs(Date.now()), 500);
    return () => clearInterval(id);
  }, [hasActiveCooldown]);

  const cooldownFor = useCallback(
    (memberId: string | null | undefined) => {
      if (!memberId) return 0;
      const until = cooldownUntilByMember[memberId] ?? 0;
      return Math.max(0, until - nowTickMs);
    },
    [cooldownUntilByMember, nowTickMs],
  );

  const quickPingPresets = useMemo(() => {
    if (!selectedMember || selectedMember.id === meId || selectedPlaceId) return [];
    const allowed = allowedPresetsFor(selectedMember);
    if (allowed.length === 0) return [];
    const state = memberVisualState(selectedMember, serverNowMs);
    const movingFast = state === "live" && isSustainedMoving(selectedMember.speedMps);
    const staleOrOld = state === "stale" || state === "old";
    const justArrived = Boolean(
      selectedMember.hereSince &&
      Number.isFinite(Date.parse(selectedMember.hereSince)) &&
      serverNowMs - Date.parse(selectedMember.hereSince) < 10 * 60_000,
    );
    return orderQuickPingPresets(allowed, { movingFast, staleOrOld, justArrived });
  }, [selectedMember, meId, selectedPlaceId, allowedPresetsFor, serverNowMs]);

  // Sync external snowballNonce prop into reusable PingBurst
  useEffect(() => {
    if (snowballNonce > 0 && snowballNonce !== prevSnowballNonceRef.current) {
      prevSnowballNonceRef.current = snowballNonce;
      setBurstState((prev) => ({
        type: "snowball",
        intensity: "big",
        nonce: prev.nonce + 1,
      }));
    } else {
      prevSnowballNonceRef.current = snowballNonce;
    }
  }, [snowballNonce]);

  const sendPingToMember = useCallback(
    async (recipientId: string, type: PingType, source: "quick" | "sheet") => {
      if (!onSendPing || pingSending) return;
      setPingSending(true);
      if (source === "sheet") setPingError(null);
      else setQuickPingError(null);
      try {
        const res = await onSendPing(recipientId, type);
        if (res.ok) {
          const preset = getPingPreset(type);
          const now = Date.now();
          setNowTickMs(now);
          setCooldownUntilByMember((prev) => ({ ...prev, [recipientId]: now + PING_COOLDOWN_MS }));
          setBurstState((prev) => ({
            type,
            intensity: preset.intensity,
            nonce: prev.nonce + 1,
          }));
          if (source === "sheet") setPingTargetId(null);
        } else {
          const msg =
            res.error === "rate_limited"
              ? t("ping.tooMany")
              : res.error === "forbidden"
                ? t("ping.notAllowed")
                : t("ping.sendError");
          if (source === "sheet") setPingError(msg);
          else setQuickPingError(msg);
        }
      } catch {
        if (source === "sheet") setPingError(t("ping.sendError"));
        else setQuickPingError(t("ping.sendError"));
      } finally {
        setPingSending(false);
      }
    },
    [onSendPing, pingSending, t],
  );

  const handleSendPreset = useCallback(
    async (type: PingType) => {
      if (!pingTargetId) return;
      await sendPingToMember(pingTargetId, type, "sheet");
    },
    [pingTargetId, sendPingToMember],
  );

  const incomingSender = useMemo(
    () =>
      incomingBannerPing
        ? (enrichedMembers.find((m) => m.id === incomingBannerPing.fromMemberId) ?? null)
        : null,
    [incomingBannerPing, enrichedMembers],
  );

  const canReplyHeartToIncoming = useMemo(() => {
    if (!incomingBannerPing || !onSendPing) return false;
    const senderActor = incomingSender
      ? { id: incomingSender.id, familyId, role: incomingSender.role, status: "active" }
      : { id: incomingBannerPing.fromMemberId, familyId, role: "adult", status: "active" };
    return canSendPingPreset(
      meActor,
      senderActor,
      "thinking_of_you",
      guardianIds.includes(senderActor.id),
    );
  }, [incomingBannerPing, incomingSender, onSendPing, familyId, meActor, guardianIds]);

  const handleReplyHeart = useCallback(async () => {
    if (!incomingBannerPing || !onSendPing || replyBusy) return;
    setReplyBusy(true);
    try {
      await onDismissPing?.(incomingBannerPing.id);
      await onSendPing(incomingBannerPing.fromMemberId, "thinking_of_you");
    } finally {
      setReplyBusy(false);
    }
  }, [incomingBannerPing, onSendPing, onDismissPing, replyBusy]);

  const positionedMembers = useMemo(
    () => enrichedMembers.filter((m) => m.lat !== null && m.lng !== null),
    [enrichedMembers],
  );
  const nobodySharing = !loading && !dataError && positionedMembers.length === 0;

  // Watch browser online/offline state
  useEffect(() => {
    const goOnline = () => setIsOffline(false);
    const goOffline = () => setIsOffline(true);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);

  // Watch app dark theme class changes on <html>
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return;
    const observer = new MutationObserver(() => {
      setIsDark(detectDarkTheme());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });
    return () => observer.disconnect();
  }, []);

  // Focused member's containing saved place (to highlight zone fill/line cleanly)
  const focusedContainingPlaceId = useMemo(() => {
    if (selectedPlaceId) return selectedPlaceId;
    const focusTargetMember = focusedMemberId
      ? enrichedMembers.find((m) => m.id === focusedMemberId)
      : null;
    if (!focusTargetMember) return null;
    return findContainingPlace(focusTargetMember.lat, focusTargetMember.lng, places)?.id ?? null;
  }, [selectedPlaceId, focusedMemberId, enrichedMembers, places]);

  const focusedContainingPlaceIdRef = useRef<string | null>(focusedContainingPlaceId);
  focusedContainingPlaceIdRef.current = focusedContainingPlaceId;

  const placesRef = useRef(places);
  placesRef.current = places;

  // Compute today's GeoJSON trail (with gaps kept as gaps)
  const activeTrips = useMemo(() => trips ?? sampleTrips?.trips ?? [], [trips, sampleTrips]);
  const todayTrailGeoJson = useMemo(() => {
    const focusM =
      (selectedMemberId ? enrichedMembers.find((m) => m.id === selectedMemberId) : null) ??
      enrichedMembers.find((m) => m.id === meId) ??
      null;
    const livePoint: [number, number] | null =
      focusM &&
      memberVisualState(focusM, serverNowMs) === "live" &&
      focusM.lat !== null &&
      focusM.lng !== null
        ? [focusM.lng, focusM.lat]
        : null;
    return buildTodayTrailGeoJson(activeTrips, serverNowMs, livePoint);
  }, [activeTrips, serverNowMs, enrichedMembers, selectedMemberId, meId]);

  const trailOnRef = useRef(trailOn);
  trailOnRef.current = trailOn;
  const todayTrailGeoJsonRef = useRef(todayTrailGeoJson);
  todayTrailGeoJsonRef.current = todayTrailGeoJson;

  // Initialize MapLibre ONCE when tab becomes active (or on explicit retry)
  useEffect(() => {
    if (!active || !mapContainerRef.current || mapRef.current) return;
    let cancelled = false;
    setRuntimeMapError(null);
    setReady(false);

    void loadMapLibre()
      .then(({ maplibregl: ml }) => {
        if (cancelled || !mapContainerRef.current) return;
        mlRef.current = ml;
        const styleUrl = resolveStadiaStyleUrl(layerStyle, detectDarkTheme());
        const m = new ml.Map({
          container: mapContainerRef.current,
          style: styleUrl,
          center: [49.867, 40.409],
          zoom: 11,
          attributionControl: { compact: true },
        });
        mapRef.current = m;
        // Start with the compact (i) attribution button collapsed so it never sits behind the bottom dock;
        // users can still tap (i) at any time to view full Stadia/OSM credits.
        requestAnimationFrame(() => {
          mapContainerRef.current
            ?.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show")
            ?.classList.remove("maplibregl-compact-show");
        });
        m.on("error", (event) => {
          if (!cancelled) setRuntimeMapError(classifyMapError(event.error));
        });
        m.on("zoomend", () => {
          if (!cancelled) setZoom(m.getZoom());
        });
        m.on("dragstart", () => {
          autoFlyCancelledRef.current = true;
        });
        m.on("load", () => {
          if (!cancelled) {
            setReady(true);
            mapContainerRef.current
              ?.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show")
              ?.classList.remove("maplibregl-compact-show");
          }
        });
        m.on("style.load", () => {
          if (!cancelled) {
            syncPlaceLayers(m, placesRef.current, focusedContainingPlaceIdRef.current);
            syncTrailLayers(m, trailOnRef.current, todayTrailGeoJsonRef.current);
            mapContainerRef.current
              ?.querySelector(".maplibregl-ctrl-attrib.maplibregl-compact-show")
              ?.classList.remove("maplibregl-compact-show");
          }
        });
        // Mark ready right away so markers mount even if tile network is slow/offline
        setReady(true);
      })
      .catch((err: unknown) => {
        if (!cancelled) setRuntimeMapError(classifyMapError(err));
      });

    return () => {
      cancelled = true;
    };
    // Intentionally excludes layerStyle/places so changing styles/data never recreates the map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, mapRetryKey]);

  // Cleanup map instance on unmount or retry
  useEffect(
    () => () => {
      if (throttleTimerRef.current) clearTimeout(throttleTimerRef.current);
      memberMarkersRef.current.forEach((rec) => {
        if (rec.rafId !== null) cancelAnimationFrame(rec.rafId);
        rec.marker.remove();
      });
      memberMarkersRef.current.clear();
      placeMarkersRef.current.forEach((rec) => rec.marker.remove());
      placeMarkersRef.current.clear();
      mapRef.current?.remove();
      mapRef.current = null;
      hasAutoFitRef.current = false;
    },
    [mapRetryKey],
  );

  // Resize map smoothly when tab becomes active
  useEffect(() => {
    if (active && ready) {
      mapRef.current?.resize();
    }
  }, [active, ready]);

  // Switch Stadia style cleanly without recreating map
  const appliedStyleRef = useRef<string | null>(null);
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    const nextUrl = resolveStadiaStyleUrl(layerStyle, isDark);
    if (appliedStyleRef.current === null) {
      appliedStyleRef.current = nextUrl;
      return;
    }
    if (appliedStyleRef.current !== nextUrl) {
      appliedStyleRef.current = nextUrl;
      m.setStyle(nextUrl);
    }
  }, [layerStyle, isDark, ready]);

  // Sync trail GeoJSON cleanly whenever trail toggle or trips change
  useEffect(() => {
    const m = mapRef.current;
    if (!m || !ready) return;
    syncTrailLayers(m, trailOn, todayTrailGeoJson);
  }, [trailOn, todayTrailGeoJson, ready]);

  const flyToPoint = useCallback((lng: number, lat: number, targetZoom = 14) => {
    const m = mapRef.current;
    if (!m) return;
    autoFlyCancelledRef.current = false;
    const reduced = prefersReducedMotion();
    m.easeTo({
      center: [lng, lat],
      zoom: Math.max(m.getZoom(), targetZoom),
      duration: reduced ? 0 : 450,
    });
  }, []);

  const captureCameraBeforeFocus = useCallback(() => {
    if (savedCameraRef.current) return;
    const m = mapRef.current as (MlMap & { getCenter?: () => { lng: number; lat: number } }) | null;
    if (!m) {
      savedCameraRef.current = { center: null, zoom: 11 };
      return;
    }
    const centerObj = typeof m.getCenter === "function" ? m.getCenter() : null;
    savedCameraRef.current = {
      center: centerObj ? [centerObj.lng, centerObj.lat] : null,
      zoom: m.getZoom(),
    };
  }, []);

  const exitFocusMode = useCallback(() => {
    setFocusedMemberId(null);
    setSelectedMemberId(null);
    setSelectedPlaceId(null);
    setQuickPingError(null);
    setSnap("peek");
    const saved = savedCameraRef.current;
    savedCameraRef.current = null;
    const m = mapRef.current;
    if (m && saved?.center && !autoFlyCancelledRef.current) {
      const reduced = prefersReducedMotion();
      m.easeTo({
        center: saved.center,
        zoom: saved.zoom,
        duration: reduced ? 0 : 450,
      });
    }
  }, []);

  useEffect(() => {
    if (!focusTarget || !active || !ready) return;
    captureCameraBeforeFocus();
    flyToPoint(focusTarget.lng, focusTarget.lat, 15);
    if (focusTarget.memberId) {
      setSelectedMemberId(focusTarget.memberId);
      setFocusedMemberId(focusTarget.memberId);
      setSelectedPlaceId(null);
      setSnap("half");
    }
  }, [focusTarget, active, ready, captureCameraBeforeFocus, flyToPoint]);

  // Escape exits Focus Mode (only when no modal PingPresetSheet is open above it)
  useEffect(() => {
    if (!active || focusedMemberId === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (pingTargetId !== null) return;
      exitFocusMode();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [active, focusedMemberId, pingTargetId, exitFocusMode]);

  const fitWholeFamily = useCallback(() => {
    const m = mapRef.current;
    const ml = mlRef.current;
    if (!m || !ml) return;
    const coords: [number, number][] = [
      ...positionedMembers.map((x) => [x.lng!, x.lat!] as [number, number]),
      ...places.map((p) => [p.lng, p.lat] as [number, number]),
    ];
    if (coords.length === 0) return;
    autoFlyCancelledRef.current = false;
    const reduced = prefersReducedMotion();
    if (coords.length === 1 && coords[0]) {
      m.easeTo({ center: coords[0], zoom: 14, duration: reduced ? 0 : 450 });
      return;
    }
    const bounds = new ml.LngLatBounds();
    coords.forEach((c) => bounds.extend(c));
    m.fitBounds(bounds, {
      padding: { top: 100, right: 68, bottom: 290, left: 68 },
      maxZoom: 15,
      duration: reduced ? 0 : 500,
    });
  }, [positionedMembers, places]);

  const handleSelectMember = useCallback(
    (memberId: string, expandHalf = true) => {
      captureCameraBeforeFocus();
      setFocusedMemberId(memberId);
      setSelectedMemberId(memberId);
      setSelectedPlaceId(null);
      setQuickPingError(null);
      if (expandHalf) setSnap("half");
      const target = enrichedMembers.find((m) => m.id === memberId);
      if (target) {
        setLiveAnnouncement(t("loc.selectedAnnouncement").replace("{name}", target.name));
        if (target.lat !== null && target.lng !== null) {
          flyToPoint(target.lng, target.lat, 14);
        }
      }
      if (trailOn) onTrailToggle?.(true, memberId);
    },
    [captureCameraBeforeFocus, enrichedMembers, flyToPoint, t, trailOn, onTrailToggle],
  );

  const recenterOnMe = useCallback(() => {
    const me = enrichedMembers.find((m) => m.id === meId);
    if (me && me.lat !== null && me.lng !== null) {
      captureCameraBeforeFocus();
      setSelectedMemberId(me.id);
      setFocusedMemberId(me.id);
      setSelectedPlaceId(null);
      flyToPoint(me.lng, me.lat, 15);
    } else {
      onOpenSettings();
    }
  }, [enrichedMembers, meId, captureCameraBeforeFocus, flyToPoint, onOpenSettings]);

  const handleSelectPlace = useCallback(
    (placeId: string, expandHalf = true) => {
      setSelectedPlaceId(placeId);
      setSelectedMemberId(null);
      setFocusedMemberId(null);
      setQuickPingError(null);
      if (expandHalf) setSnap("half");
      const target = places.find((p) => p.id === placeId);
      if (target) {
        setLiveAnnouncement(t("loc.selectedAnnouncement").replace("{name}", target.name));
        flyToPoint(target.lng, target.lat, 15);
      }
    },
    [places, flyToPoint, t],
  );

  // Reverse geocode selected member when outside saved places
  useEffect(() => {
    const member = enrichedMembers.find((m) => m.id === selectedMemberId);
    if (
      snap !== "half" ||
      selectedPlaceId ||
      !member ||
      member.lat === null ||
      member.lng === null ||
      !resolveAddress
    ) {
      setResolvedAddress(null);
      setAddressLoading(false);
      return;
    }
    const containing = findContainingPlace(member.lat, member.lng, places);
    if (containing) {
      setResolvedAddress(null);
      setAddressLoading(false);
      return;
    }
    const cacheKey = reverseGeocodeCacheKey(member.lat, member.lng, member.updatedAt);
    const cached = addressCacheRef.current.get(cacheKey);
    if (cached !== undefined) {
      setResolvedAddress(cached);
      setAddressLoading(false);
      return;
    }
    let cancelled = false;
    setAddressLoading(true);
    void resolveAddress(member.lat, member.lng)
      .then((addr) => {
        if (cancelled) return;
        if (addr) addressCacheRef.current.set(cacheKey, addr);
        setResolvedAddress(addr);
      })
      .catch(() => {
        if (!cancelled) setResolvedAddress(null);
      })
      .finally(() => {
        if (!cancelled) setAddressLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [snap, selectedMemberId, selectedPlaceId, enrichedMembers, places, resolveAddress]);

  // Reconcile Saved Place GeoJSON zones & center icon markers without recreating the map
  useEffect(() => {
    const m = mapRef.current;
    const ml = mlRef.current;
    if (!m || !ml || !ready) return;

    syncPlaceLayers(m, places, focusedContainingPlaceId);

    const nextIds = new Set(places.map((p) => p.id));
    placeMarkersRef.current.forEach((rec, id) => {
      if (!nextIds.has(id)) {
        rec.marker.remove();
        placeMarkersRef.current.delete(id);
        placeClickHandlersRef.current.delete(id);
      }
    });

    for (const p of places) {
      placeClickHandlersRef.current.set(p.id, () => handleSelectPlace(p.id, true));
      const existing = placeMarkersRef.current.get(p.id);
      const isSelected = selectedPlaceId === p.id;
      if (existing) {
        existing.marker.setLngLat([p.lng, p.lat]);
        existing.el.className = cn("map-place-pin", isSelected && "map-place-pin-selected");
        existing.el.setAttribute("aria-pressed", String(isSelected));
      } else {
        const el = createPlaceMarkerButton(p, isSelected, () =>
          placeClickHandlersRef.current.get(p.id)?.(),
        );
        const marker = new ml.Marker({ element: el, anchor: "center" })
          .setLngLat([p.lng, p.lat])
          .addTo(m);
        placeMarkersRef.current.set(p.id, { marker, el });
      }
    }
  }, [places, selectedPlaceId, focusedContainingPlaceId, ready, handleSelectPlace]);

  // Throttled + smoothly animated reconciliation of member markers and clusters
  const reconcileMarkers = useCallback(() => {
    const m = mapRef.current;
    const ml = mlRef.current;
    if (!m || !ml || !ready) return;

    const clusters = clusterMembers(positionedMembers, zoom);
    const nextIds = new Set(clusters.map((c) => c.id));
    const now = Date.now();
    const reduced = prefersReducedMotion();

    memberMarkersRef.current.forEach((rec, id) => {
      if (!nextIds.has(id)) {
        if (rec.rafId !== null) cancelAnimationFrame(rec.rafId);
        rec.marker.remove();
        memberMarkersRef.current.delete(id);
        memberClickHandlersRef.current.delete(id);
        clusterClickHandlersRef.current.delete(id);
      }
    });

    for (const cluster of clusters) {
      const targetLngLat: [number, number] = [cluster.lng, cluster.lat];
      const existing = memberMarkersRef.current.get(cluster.id);

      if (cluster.members.length === 1) {
        const member = cluster.members[0]!;
        const isMe = member.id === meId;
        const isSelected = selectedMemberId === member.id && !selectedPlaceId;
        const dimmed = focusedMemberId !== null && member.id !== focusedMemberId;
        const isFresh = (freshUntilRef.current.get(member.id) ?? 0) > now;
        const state = memberVisualState(member, serverNowMs);
        const containing = findContainingPlace(member.lat, member.lng, places);
        const cornerKey = getMemberCornerStatusKey(member, state, containing);
        const headingDeg = headingsByMember.get(member.id) ?? null;

        memberClickHandlersRef.current.set(member.id, () => handleSelectMember(member.id, true));

        const opts = {
          isMe,
          selected: isSelected,
          dimmed,
          isFresh,
          headingDeg,
          cornerKey,
          cornerEmoji: cornerKey,
          serverNowMs,
        };

        if (existing) {
          updateMemberMarkerButton(existing.el, member, opts, t);
          const [prevLng, prevLat] = existing.lngLat;
          if (
            Math.abs(prevLng - targetLngLat[0]) > 1e-6 ||
            Math.abs(prevLat - targetLngLat[1]) > 1e-6
          ) {
            if (existing.rafId !== null) cancelAnimationFrame(existing.rafId);
            if (reduced) {
              existing.lngLat = targetLngLat;
              existing.marker.setLngLat(targetLngLat);
            } else {
              const startLngLat: [number, number] = [prevLng, prevLat];
              const startTime = performance.now();
              const duration = 450;
              const step = (ts: number) => {
                const progress = Math.min(1, (ts - startTime) / duration);
                const next = interpolateLngLat(startLngLat, targetLngLat, progress);
                existing.lngLat = next;
                existing.marker.setLngLat(next);
                if (progress < 1) {
                  existing.rafId = requestAnimationFrame(step);
                } else {
                  existing.rafId = null;
                }
              };
              existing.rafId = requestAnimationFrame(step);
            }
          }
        } else {
          const el = createMemberMarkerButton(member, opts, t, () =>
            memberClickHandlersRef.current.get(member.id)?.(),
          );
          const marker = new ml.Marker({ element: el, anchor: "center" })
            .setLngLat(targetLngLat)
            .addTo(m);
          memberMarkersRef.current.set(cluster.id, {
            marker,
            el,
            lngLat: targetLngLat,
            rafId: null,
          });
        }
      } else {
        const label = t("loc.clusterLabel").replace("{n}", String(cluster.members.length));
        clusterClickHandlersRef.current.set(cluster.id, () => {
          flyToPoint(cluster.lng, cluster.lat, Math.min(18, Math.ceil(zoom) + 2));
        });
        if (existing) {
          existing.el.textContent = String(cluster.members.length);
          existing.el.setAttribute("aria-label", label);
          existing.lngLat = targetLngLat;
          existing.marker.setLngLat(targetLngLat);
        } else {
          const el = createClusterMarkerButton(cluster.members.length, label, () =>
            clusterClickHandlersRef.current.get(cluster.id)?.(),
          );
          const marker = new ml.Marker({ element: el, anchor: "center" })
            .setLngLat(targetLngLat)
            .addTo(m);
          memberMarkersRef.current.set(cluster.id, {
            marker,
            el,
            lngLat: targetLngLat,
            rafId: null,
          });
        }
      }
    }

    if (!hasAutoFitRef.current && (positionedMembers.length > 0 || places.length > 0)) {
      hasAutoFitRef.current = true;
      fitWholeFamily();
    }
  }, [
    positionedMembers,
    places,
    zoom,
    ready,
    meId,
    selectedMemberId,
    focusedMemberId,
    selectedPlaceId,
    serverNowMs,
    headingsByMember,
    freshTick,
    t,
    handleSelectMember,
    flyToPoint,
    fitWholeFamily,
  ]);

  useEffect(() => {
    const now = Date.now();
    const elapsed = now - lastReconcileRef.current;
    if (elapsed >= 250) {
      lastReconcileRef.current = now;
      reconcileMarkers();
      return;
    }
    if (throttleTimerRef.current) clearTimeout(throttleTimerRef.current);
    throttleTimerRef.current = setTimeout(() => {
      lastReconcileRef.current = Date.now();
      reconcileMarkers();
    }, 250 - elapsed);
  }, [reconcileMarkers]);

  const showFloatingDock = snap !== "full" && active;
  const dockBottomCss = snap === "half" ? "calc(56% + 0.65rem)" : "calc(36% + 0.65rem)";
  const showQuickPingRow =
    Boolean(selectedMember && !selectedPlaceId && selectedMember.id !== meId && onSendPing) &&
    quickPingPresets.length > 0;
  const targetForTrail = selectedMemberId ?? meId;

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-surface-strong"
      data-testid="fullscreen-map-root"
    >
      {/* Live region announcing marker/place selection */}
      <div role="status" aria-live="polite" data-testid="map-live-region" className="sr-only">
        {liveAnnouncement}
      </div>

      {/* Full-bleed MapLibre canvas from top safe area to screen bottom */}
      <div
        ref={mapContainerRef}
        className="absolute inset-0 size-full"
        aria-label={t("loc.map")}
        role="region"
      />

      {/* Subtle AILEM mint tint overlay on light map style only (never blocks map gestures) */}
      {layerStyle === "light" && !isDark && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-bg-top/15 mix-blend-multiply"
        />
      )}

      {/* Initial loading skeleton overlay */}
      {loading && (
        <div
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-surface/65 backdrop-blur-[2px]"
          data-testid="map-loading-overlay"
        >
          <Skeleton className="size-24 rounded-full opacity-70" />
        </div>
      )}

      {/* Floating Top Controls (44px targets, soft blur pills, respects safe-area-inset-top) */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 mx-auto max-w-lg px-3.5 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <div className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-2">
          {focusedMemberId !== null ? (
            <button
              type="button"
              data-testid="map-focus-back-btn"
              aria-label={t("loc.back")}
              onClick={exitFocusMode}
              className="map-float-pill pressable pointer-events-auto inline-flex size-11 items-center justify-center rounded-full text-ink"
            >
              <ArrowLeft className="size-5" strokeWidth={2} aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              data-testid="map-settings-btn"
              aria-label={t("map.settings")}
              onClick={onOpenSettings}
              className="map-float-pill pressable pointer-events-auto inline-flex size-11 items-center justify-center rounded-full text-ink"
            >
              <Settings className="size-5" strokeWidth={1.8} aria-hidden />
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setFullTab("people");
              setSnap((prev) => (prev === "full" ? "peek" : "full"));
            }}
            className="map-float-pill pressable pointer-events-auto mx-auto inline-flex min-h-11 max-w-full items-center gap-2 rounded-full px-4 text-sm font-extrabold text-ink"
          >
            <span className="size-2.5 shrink-0 rounded-full bg-forest" aria-hidden />
            <span className="truncate">{familyName || t("map.family")}</span>
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="map-history-btn"
              aria-label={t("loc.history")}
              disabled={!permitted}
              onClick={() => onOpenHistorySheet(selectedMemberId ?? meId)}
              className="map-float-pill pressable pointer-events-auto inline-flex size-11 items-center justify-center rounded-full text-ink"
            >
              <History className="size-5" strokeWidth={1.8} aria-hidden />
            </button>
            {onOpenAlerts && (
              <button
                type="button"
                data-testid="map-alerts-btn"
                aria-label={t("m6.alerts.openAria")}
                onClick={onOpenAlerts}
                className="map-float-pill pressable pointer-events-auto relative inline-flex size-11 items-center justify-center rounded-full text-ink"
              >
                <Bell className="size-5" strokeWidth={1.8} aria-hidden />
                {unreadAlertsCount > 0 && (
                  <span
                    data-testid="map-alerts-badge"
                    className="absolute right-1 top-1 flex min-w-[18px] items-center justify-center rounded-full bg-forest px-1 text-[10px] font-bold leading-4 text-white ring-2 ring-white"
                  >
                    {unreadAlertsCount > 9 ? "9+" : unreadAlertsCount}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>

        {/* Status banners: Incoming Ping, Offline, Permission Denied, Map Load Error, Empty */}
        <div className="mt-2.5 flex flex-col gap-2">
          {incomingBannerPing && active && (
            <IncomingPingBanner
              ping={incomingBannerPing}
              sender={incomingSender}
              canReplyHeart={canReplyHeartToIncoming}
              replyBusy={replyBusy}
              onDismiss={() => {
                void onDismissPing?.(incomingBannerPing.id);
              }}
              onReplyHeart={() => {
                void handleReplyHeart();
              }}
            />
          )}

          {effectiveOffline && (
            <div
              role="status"
              data-testid="map-offline-banner"
              className="map-float-card pointer-events-auto flex items-start gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs"
            >
              <WifiOff className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-ink">{t("loc.offlineTitle")}</p>
                <p className="text-muted-foreground">{t("loc.offlineBody")}</p>
              </div>
            </div>
          )}

          {permissionDenied && (
            <div
              role="alert"
              data-testid="map-denied-banner"
              className="map-float-card pointer-events-auto flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-xs"
            >
              <MapPinOff className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-ink">{t("loc.deniedTitle")}</p>
                <p className="mt-0.5 text-muted-foreground">{t("loc.deniedHelp")}</p>
                {onRetryPermission && (
                  <Button
                    variant="soft"
                    onClick={onRetryPermission}
                    className="mt-2 min-h-11 px-3.5 text-xs"
                  >
                    {t("loc.retry")}
                  </Button>
                )}
              </div>
            </div>
          )}

          {(mapError || dataError) && (
            <div
              role="alert"
              data-testid="map-error-banner"
              className="map-float-card pointer-events-auto flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-xs"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-ink">
                  {mapError ? t(`loc.mapError.${mapError}` as keyof Dict) : t("loc.error")}
                </p>
                <Button
                  variant="soft"
                  icon={RefreshCw}
                  onClick={() => {
                    setRuntimeMapError(null);
                    setMapRetryKey((k) => k + 1);
                    onRetryData?.();
                  }}
                  className="mt-2 min-h-11 px-3.5 text-xs"
                >
                  {t("loc.retry")}
                </Button>
              </div>
            </div>
          )}

          {nobodySharing && !permissionDenied && !mapError && (
            <div
              data-testid="map-empty-state"
              className="map-float-card pointer-events-auto flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-mint text-forest">
                  <Users className="size-4" aria-hidden />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink">{t("loc.emptyTitle")}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                    {t("loc.emptyBody")}
                  </p>
                </div>
              </div>
              <Button
                variant="primary"
                onClick={onStartSharing}
                className="shrink-0 px-3.5 text-xs whitespace-nowrap"
              >
                {t("loc.startSharing")}
              </Button>
            </div>
          )}
        </div>
      </div>

      {/* Floating Right Column Controls: recenter on me, fit whole family, map layers, today's trail */}
      <div
        className={cn(
          "pointer-events-none absolute right-3.5 z-20 flex flex-col gap-2.5 transition-opacity",
          snap !== "peek" && "opacity-0 [&>button]:pointer-events-none",
        )}
        style={{
          top: "calc(max(0.75rem, env(safe-area-inset-top)) + 4.25rem)",
        }}
      >
        <button
          type="button"
          aria-label={t("loc.recenterMe")}
          title={t("loc.recenterMe")}
          onClick={recenterOnMe}
          className="map-float-pill pressable pointer-events-auto inline-flex size-11 items-center justify-center rounded-full text-ink"
        >
          <LocateFixed className="size-5" strokeWidth={1.8} aria-hidden />
        </button>

        <button
          type="button"
          aria-label={t("loc.fitFamily")}
          title={t("loc.fitFamily")}
          disabled={positionedMembers.length === 0 && places.length === 0}
          onClick={fitWholeFamily}
          className="map-float-pill pressable pointer-events-auto inline-flex size-11 items-center justify-center rounded-full text-ink"
        >
          <Maximize2 className="size-5" strokeWidth={1.8} aria-hidden />
        </button>

        <button
          type="button"
          aria-label={`${t("loc.toggleLayer")}: ${
            layerStyle === "satellite" ? t("loc.layerSatellite") : t("loc.layerLight")
          }`}
          title={layerStyle === "satellite" ? t("loc.layerSatellite") : t("loc.layerLight")}
          aria-pressed={layerStyle === "satellite"}
          onClick={() => setLayerStyle((s) => (s === "light" ? "satellite" : "light"))}
          className={cn(
            "map-float-pill pressable pointer-events-auto inline-flex size-11 items-center justify-center rounded-full",
            layerStyle === "satellite" ? "map-float-pill-active" : "text-ink",
          )}
        >
          <Layers className="size-5" strokeWidth={1.8} aria-hidden />
        </button>

        <button
          type="button"
          data-testid="map-trail-toggle"
          aria-label={t("loc.trailToggle")}
          title={t("loc.trailToggle")}
          aria-pressed={trailOn}
          onClick={() => {
            setTrailOn((prev) => {
              const next = !prev;
              onTrailToggle?.(next, targetForTrail);
              return next;
            });
          }}
          className={cn(
            "map-float-pill pressable pointer-events-auto inline-flex size-11 items-center justify-center rounded-full",
            trailOn ? "map-float-pill-active" : "text-ink",
          )}
        >
          <Route className="size-5" strokeWidth={1.8} aria-hidden />
        </button>
      </div>

      {/* Floating Bottom Controls above BottomSheet (Quick Ping Row + Check in / SOS) */}
      {showFloatingDock && (showQuickPingRow || onOpenCheckIn || onSosHoldComplete) && (
        <div
          className="pointer-events-none absolute inset-x-0 z-20 mx-auto flex max-w-lg flex-col gap-2 px-3.5"
          style={{ bottom: dockBottomCss }}
        >
          {showQuickPingRow && selectedMember && (
            <QuickPingRow
              recipient={selectedMember}
              presets={quickPingPresets}
              sending={pingSending}
              cooldownRemainingMs={cooldownFor(selectedMember.id)}
              errorMessage={quickPingError}
              onSelectPreset={(type) => {
                void sendPingToMember(selectedMember.id, type, "quick");
              }}
              onOpenMore={() => {
                setPingError(null);
                setPingTargetId(selectedMember.id);
              }}
            />
          )}

          {(onOpenCheckIn || onSosHoldComplete) && (
            <div className="flex items-center gap-2">
              {onOpenCheckIn && (
                <button
                  type="button"
                  data-testid="map-checkin-btn"
                  onClick={onOpenCheckIn}
                  className="map-float-pill pressable pointer-events-auto inline-flex min-h-11 items-center gap-1.5 rounded-full bg-mint/90 px-3.5 text-xs font-bold text-forest"
                >
                  <ShieldCheck className="size-4 shrink-0" aria-hidden />
                  <span>{t("m6.checkin.quickBtn")}</span>
                </button>
              )}
              {onSosHoldComplete && (
                <div className="pointer-events-auto">
                  <SosHoldButton
                    activeSos={activeOwnSos}
                    onHoldComplete={onSosHoldComplete}
                    onOpenActive={() => onOpenActiveSos?.()}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Embedded 3-snap BottomSheet (map stays interactive above it; floats cleanly behind nav) */}
      <div className="pointer-events-none absolute inset-0 z-30">
        <BottomSheet
          open={active}
          onClose={() => {
            if (focusedMemberId !== null || selectedMemberId !== null || selectedPlaceId !== null) {
              exitFocusMode();
            } else {
              setSnap("peek");
            }
          }}
          presentation="embedded"
          label={t("loc.map")}
          snapPoints={SHEET_SNAPS}
          snap={snap}
          onSnapChange={setSnap}
        >
          <MapSheetContent
            snap={snap}
            fullTab={fullTab}
            onFullTabChange={setFullTab}
            loading={loading}
            meId={meId}
            userId={userId}
            isAdult={isAdult}
            permitted={permitted}
            serverNowMs={serverNowMs}
            settings={settings}
            members={enrichedMembers}
            places={places}
            selectedMemberId={selectedMemberId}
            selectedPlaceId={selectedPlaceId}
            resolvedAddress={resolvedAddress}
            addressLoading={addressLoading}
            sampleTrips={sampleTrips}
            onSelectMember={handleSelectMember}
            onSelectPlace={handleSelectPlace}
            onClearSelection={exitFocusMode}
            onCenterMember={(id) => {
              const target = enrichedMembers.find((m) => m.id === id);
              if (target && target.lat !== null && target.lng !== null) {
                flyToPoint(target.lng, target.lat, 15);
              }
            }}
            onCenterPlace={(id) => {
              const target = places.find((p) => p.id === id);
              if (target) flyToPoint(target.lng, target.lat, 15);
            }}
            onOpenSettings={onOpenSettings}
            onOpenPlacesSheet={onOpenPlacesSheet}
            onOpenHistorySheet={onOpenHistorySheet}
            onSnapChange={setSnap}
            onPauseSharing={onPauseSharing}
            canPingMember={canPingMember}
            latestPingToMember={latestPingToMember}
            onOpenPingSheet={
              onSendPing
                ? (memberId) => {
                    setPingError(null);
                    setPingTargetId(memberId);
                  }
                : undefined
            }
          />
        </BottomSheet>
      </div>

      <PingPresetSheet
        open={active && pingTargetId !== null}
        onClose={() => {
          setPingTargetId(null);
          setPingError(null);
        }}
        recipient={pingTarget}
        presets={pingTargetPresets}
        sending={pingSending}
        cooldownRemainingMs={cooldownFor(pingTargetId)}
        errorMessage={pingError}
        onSelectPreset={(type) => {
          void handleSendPreset(type);
        }}
      />

      <PingSentToast visible={active && sentToastVisible} />
      <PingBurst
        type={active ? burstState.type : null}
        intensity={burstState.intensity}
        triggerNonce={active ? burstState.nonce : 0}
      />
    </div>
  );
}
