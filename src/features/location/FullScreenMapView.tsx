import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createClientOnlyFn } from "@tanstack/react-start";
import type { GeoJSONSource, Map as MlMap, Marker } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  AlertTriangle,
  History,
  Layers,
  LocateFixed,
  MapPinOff,
  Maximize2,
  RefreshCw,
  Settings,
  Users,
  WifiOff,
} from "lucide-react";
import { BottomSheet, type Snap } from "@/components/ailem/BottomSheet";
import { Button, Skeleton } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import type { PingRow, PingType, PlaceKind, SavedPlaceRow } from "@/integrations/firebase/types";
import type { SosEvent } from "@/features/safety/types";
import { cn } from "@/lib/utils";
import { classifyMapError, type MapFailure } from "./mapErrors";
import type { HistoryResult } from "./history";
import { allowedPingPresetsForTarget, canSendPingPreset, latestOutgoingPingTo } from "./pings";
import type { SendPingResult } from "./pings.functions";
import { IncomingPingBanner, PingPresetSheet, PingSentToast, SnowballBurstOverlay } from "./PingUI";
import {
  clusterMembers,
  createCirclePolygon,
  findContainingPlace,
  formatFreshnessLabel,
  initialsFromName,
  interpolateLngLat,
  isSustainedMoving,
  memberVisualState,
  resolveStadiaStyleUrl,
  type MapLayerStyle,
  type MapMemberView,
} from "./mapHelpers";
import { MapSheetContent, type FullTab } from "./MapSheetContent";

const loadMapLibre = createClientOnlyFn(() => import("./maplibre.client"));

const PLACES_SOURCE_ID = "ailem-saved-places";
const PLACES_FILL_LAYER_ID = "ailem-saved-places-fill";
const PLACES_LINE_LAYER_ID = "ailem-saved-places-line";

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
  resolveAddress?: (lat: number, lng: number) => Promise<string | null>;
  onOpenSettings: () => void;
  onOpenPlacesSheet: () => void;
  onOpenHistorySheet: (memberId: string) => void;
  onStartSharing: () => void;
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
  if (document.documentElement.classList.contains("dark")) return true;
  return false;
}

function buildPlaceGeoJson(places: SavedPlaceRow[]) {
  return {
    type: "FeatureCollection" as const,
    features: places.map((p) => {
      const poly = createCirclePolygon(p.lat, p.lng, p.radius_m);
      return {
        ...poly,
        properties: { id: p.id, name: p.name, kind: p.kind },
      };
    }),
  };
}

function syncPlaceLayers(map: MlMap, places: SavedPlaceRow[]) {
  if (!map.isStyleLoaded()) return;
  const fc = buildPlaceGeoJson(places);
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
      "fill-opacity": 0.14,
    },
  });
  map.addLayer({
    id: PLACES_LINE_LAYER_ID,
    type: "line",
    source: PLACES_SOURCE_ID,
    paint: {
      "line-color": "#2e6b3a",
      "line-opacity": 0.45,
      "line-width": 1.5,
    },
  });
}

function createMemberMarkerButton(
  member: MapMemberView,
  isMe: boolean,
  selected: boolean,
  serverNowMs: number,
  t: (k: keyof Dict) => string,
  onClick: () => void,
): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.dataset["testid"] = `map-marker-${member.id}`;
  updateMemberMarkerButton(btn, member, isMe, selected, serverNowMs, t);
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    onClick();
  });
  return btn;
}

function updateMemberMarkerButton(
  btn: HTMLButtonElement,
  member: MapMemberView,
  isMe: boolean,
  selected: boolean,
  serverNowMs: number,
  t: (k: keyof Dict) => string,
) {
  const state = memberVisualState(member, serverNowMs);
  const moving = state === "live" && isSustainedMoving(member.speedMps);
  const freshness = formatFreshnessLabel(member, serverNowMs, t);

  btn.className = cn(
    "map-marker-btn",
    `map-marker-${state}`,
    isMe && "map-marker-me",
    selected && "map-marker-selected",
  );
  btn.setAttribute("aria-pressed", String(selected));
  btn.setAttribute("aria-label", `${member.name}${isMe ? ` (${t("map.you")})` : ""}, ${freshness}`);
  btn.dataset["markerState"] = state;

  btn.replaceChildren();

  const shell = document.createElement("span");
  shell.className = "map-marker-shell";

  const avatar = document.createElement("span");
  avatar.className = "map-marker-avatar";
  if (member.avatarUrl) {
    const img = document.createElement("img");
    img.src = member.avatarUrl;
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    img.className = "map-marker-photo";
    avatar.appendChild(img);
  } else {
    avatar.textContent = initialsFromName(member.name);
  }
  shell.appendChild(avatar);

  if (moving) {
    const moveBadge = document.createElement("span");
    moveBadge.className = "map-marker-moving";
    moveBadge.setAttribute("aria-hidden", "true");
    moveBadge.innerHTML =
      '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>';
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

  if (state === "stale" || state === "old" || state === "paused") {
    const tag = document.createElement("span");
    tag.className = "map-marker-tag";
    tag.textContent = freshness;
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
  resolveAddress,
  onOpenSettings,
  onOpenPlacesSheet,
  onOpenHistorySheet,
  onStartSharing,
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

  const [ready, setReady] = useState(false);
  const [zoom, setZoom] = useState(11);
  const [mapRetryKey, setMapRetryKey] = useState(0);
  const [runtimeMapError, setRuntimeMapError] = useState<MapFailure | null>(null);
  const [layerStyle, setLayerStyle] = useState<MapLayerStyle>("light");
  const [isDark, setIsDark] = useState(detectDarkTheme);
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== "undefined" ? !navigator.onLine : false,
  );
  const [snap, setSnap] = useState<Snap>("peek");
  const [fullTab, setFullTab] = useState<FullTab>("people");
  const [selectedMemberId, setSelectedMemberId] = useState<string | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [resolvedAddress, setResolvedAddress] = useState<string | null>(null);
  const [addressLoading, setAddressLoading] = useState(false);
  const [pingTargetId, setPingTargetId] = useState<string | null>(null);
  const [pingSending, setPingSending] = useState(false);
  const [pingError, setPingError] = useState<string | null>(null);
  const [replyBusy, setReplyBusy] = useState(false);

  const effectiveOffline = offlineOverride ?? isOffline;
  const mapError = forcedMapError ?? runtimeMapError;

  const resolvedMeRole = useMemo(() => {
    if (meRole) return meRole;
    return members.find((m) => m.id === meId)?.role ?? (isAdult ? "adult" : "child");
  }, [meRole, members, meId, isAdult]);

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
    () => (pingTargetId ? (members.find((m) => m.id === pingTargetId) ?? null) : null),
    [pingTargetId, members],
  );

  const pingTargetPresets = useMemo(
    () => allowedPresetsFor(pingTarget),
    [allowedPresetsFor, pingTarget],
  );

  const incomingSender = useMemo(
    () =>
      incomingBannerPing
        ? (members.find((m) => m.id === incomingBannerPing.fromMemberId) ?? null)
        : null,
    [incomingBannerPing, members],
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

  const handleSendPreset = useCallback(
    async (type: PingType) => {
      if (!pingTargetId || !onSendPing || pingSending) return;
      setPingSending(true);
      setPingError(null);
      try {
        const res = await onSendPing(pingTargetId, type);
        if (res.ok) {
          setPingTargetId(null);
        } else if (res.error === "rate_limited") {
          setPingError(t("ping.tooMany"));
        } else if (res.error === "forbidden") {
          setPingError(t("ping.notAllowed"));
        } else {
          setPingError(t("ping.sendError"));
        }
      } catch {
        setPingError(t("ping.sendError"));
      } finally {
        setPingSending(false);
      }
    },
    [pingTargetId, onSendPing, pingSending, t],
  );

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
    () => members.filter((m) => m.lat !== null && m.lng !== null),
    [members],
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
        m.on("error", (event) => {
          if (!cancelled) setRuntimeMapError(classifyMapError(event.error));
        });
        m.on("zoomend", () => {
          if (!cancelled) setZoom(m.getZoom());
        });
        m.on("load", () => {
          if (!cancelled) {
            setReady(true);
          }
        });
        m.on("style.load", () => {
          if (!cancelled) {
            syncPlaceLayers(m, placesRef.current);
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

  const placesRef = useRef(places);
  placesRef.current = places;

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

  const flyToPoint = useCallback((lng: number, lat: number, targetZoom = 14) => {
    const m = mapRef.current;
    if (!m) return;
    const reduced = prefersReducedMotion();
    m.easeTo({
      center: [lng, lat],
      zoom: Math.max(m.getZoom(), targetZoom),
      duration: reduced ? 0 : 450,
    });
  }, []);

  useEffect(() => {
    if (!focusTarget || !active || !ready) return;
    flyToPoint(focusTarget.lng, focusTarget.lat, 15);
    if (focusTarget.memberId) {
      setSelectedMemberId(focusTarget.memberId);
      setSelectedPlaceId(null);
      setSnap("half");
    }
  }, [focusTarget, active, ready, flyToPoint]);

  const fitWholeFamily = useCallback(() => {
    const m = mapRef.current;
    const ml = mlRef.current;
    if (!m || !ml) return;
    const coords: [number, number][] = [
      ...positionedMembers.map((x) => [x.lng!, x.lat!] as [number, number]),
      ...places.map((p) => [p.lng, p.lat] as [number, number]),
    ];
    if (coords.length === 0) return;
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

  const recenterOnMe = useCallback(() => {
    const me = members.find((m) => m.id === meId);
    if (me && me.lat !== null && me.lng !== null) {
      setSelectedMemberId(me.id);
      setSelectedPlaceId(null);
      flyToPoint(me.lng, me.lat, 15);
    } else {
      onOpenSettings();
    }
  }, [members, meId, flyToPoint, onOpenSettings]);

  const handleSelectMember = useCallback(
    (memberId: string, expandHalf = true) => {
      setSelectedMemberId(memberId);
      setSelectedPlaceId(null);
      if (expandHalf) setSnap("half");
      const target = members.find((m) => m.id === memberId);
      if (target && target.lat !== null && target.lng !== null) {
        flyToPoint(target.lng, target.lat, 14);
      }
    },
    [members, flyToPoint],
  );

  const handleSelectPlace = useCallback(
    (placeId: string, expandHalf = true) => {
      setSelectedPlaceId(placeId);
      setSelectedMemberId(null);
      if (expandHalf) setSnap("half");
      const target = places.find((p) => p.id === placeId);
      if (target) {
        flyToPoint(target.lng, target.lat, 15);
      }
    },
    [places, flyToPoint],
  );

  // Reverse geocode selected member when outside saved places
  useEffect(() => {
    const member = members.find((m) => m.id === selectedMemberId);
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
    const cacheKey = `${member.lat.toFixed(3)},${member.lng.toFixed(3)}`;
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
  }, [snap, selectedMemberId, selectedPlaceId, members, places, resolveAddress]);

  // Reconcile Saved Place GeoJSON zones & center icon markers without recreating the map
  useEffect(() => {
    const m = mapRef.current;
    const ml = mlRef.current;
    if (!m || !ml || !ready) return;

    syncPlaceLayers(m, places);

    const nextIds = new Set(places.map((p) => p.id));
    placeMarkersRef.current.forEach((rec, id) => {
      if (!nextIds.has(id)) {
        rec.marker.remove();
        placeMarkersRef.current.delete(id);
      }
    });

    for (const p of places) {
      const existing = placeMarkersRef.current.get(p.id);
      const isSelected = selectedPlaceId === p.id;
      if (existing) {
        existing.marker.setLngLat([p.lng, p.lat]);
        existing.el.className = cn("map-place-pin", isSelected && "map-place-pin-selected");
        existing.el.setAttribute("aria-pressed", String(isSelected));
      } else {
        const el = createPlaceMarkerButton(p, isSelected, () => handleSelectPlace(p.id, true));
        const marker = new ml.Marker({ element: el, anchor: "center" })
          .setLngLat([p.lng, p.lat])
          .addTo(m);
        placeMarkersRef.current.set(p.id, { marker, el });
      }
    }
  }, [places, selectedPlaceId, ready, handleSelectPlace]);

  // Throttled + smoothly animated reconciliation of member markers and clusters
  const reconcileMarkers = useCallback(() => {
    const m = mapRef.current;
    const ml = mlRef.current;
    if (!m || !ml || !ready) return;

    const clusters = clusterMembers(positionedMembers, zoom);
    const nextIds = new Set(clusters.map((c) => c.id));

    memberMarkersRef.current.forEach((rec, id) => {
      if (!nextIds.has(id)) {
        if (rec.rafId !== null) cancelAnimationFrame(rec.rafId);
        rec.marker.remove();
        memberMarkersRef.current.delete(id);
      }
    });

    const reduced = prefersReducedMotion();

    for (const cluster of clusters) {
      const targetLngLat: [number, number] = [cluster.lng, cluster.lat];
      const existing = memberMarkersRef.current.get(cluster.id);

      if (cluster.members.length === 1) {
        const member = cluster.members[0]!;
        const isMe = member.id === meId;
        const isSelected = selectedMemberId === member.id && !selectedPlaceId;

        if (existing) {
          updateMemberMarkerButton(existing.el, member, isMe, isSelected, serverNowMs, t);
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
              const step = (now: number) => {
                const progress = Math.min(1, (now - startTime) / duration);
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
          const el = createMemberMarkerButton(member, isMe, isSelected, serverNowMs, t, () =>
            handleSelectMember(member.id, true),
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
        if (existing) {
          existing.el.textContent = String(cluster.members.length);
          existing.el.setAttribute("aria-label", label);
          existing.lngLat = targetLngLat;
          existing.marker.setLngLat(targetLngLat);
        } else {
          const el = createClusterMarkerButton(cluster.members.length, label, () => {
            flyToPoint(cluster.lng, cluster.lat, Math.min(18, Math.ceil(zoom) + 2));
          });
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
    selectedPlaceId,
    serverNowMs,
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

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-surface-strong"
      data-testid="fullscreen-map-root"
    >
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
        <div className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2.5">
          <button
            type="button"
            aria-label={t("map.settings")}
            onClick={onOpenSettings}
            className="map-float-pill pressable pointer-events-auto inline-flex size-11 items-center justify-center rounded-full text-ink"
          >
            <Settings className="size-5" strokeWidth={1.8} aria-hidden />
          </button>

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

          <button
            type="button"
            aria-label={t("loc.history")}
            disabled={!permitted}
            onClick={() => onOpenHistorySheet(selectedMemberId ?? meId)}
            className="map-float-pill pressable pointer-events-auto inline-flex size-11 items-center justify-center rounded-full text-ink"
          >
            <History className="size-5" strokeWidth={1.8} aria-hidden />
          </button>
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

      {/* Floating Right Column Controls: recenter on me, fit whole family, map layers */}
      <div
        className={cn(
          "pointer-events-none absolute right-3.5 z-20 flex flex-col gap-2.5 transition-opacity",
          snap === "full" && "opacity-0",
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
            layerStyle === "satellite" ? "bg-forest text-white" : "text-ink",
          )}
        >
          <Layers className="size-5" strokeWidth={1.8} aria-hidden />
        </button>
      </div>

      {/* Embedded 3-snap BottomSheet (map stays interactive above it; floats cleanly behind nav) */}
      <div className="pointer-events-none absolute inset-0 z-30">
        <BottomSheet
          open={active}
          onClose={() => setSnap("peek")}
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
            members={members}
            places={places}
            selectedMemberId={selectedMemberId}
            selectedPlaceId={selectedPlaceId}
            resolvedAddress={resolvedAddress}
            addressLoading={addressLoading}
            sampleTrips={sampleTrips}
            onSelectMember={handleSelectMember}
            onSelectPlace={handleSelectPlace}
            onCenterMember={(id) => {
              const target = members.find((m) => m.id === id);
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
            activeOwnSos={activeOwnSos}
            onSosHoldComplete={onSosHoldComplete}
            onOpenActiveSos={onOpenActiveSos}
            onOpenCheckIn={onOpenCheckIn}
            onOpenAlerts={onOpenAlerts}
            unreadAlertsCount={unreadAlertsCount}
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
        errorMessage={pingError}
        onSelectPreset={(type) => {
          void handleSendPreset(type);
        }}
      />

      <PingSentToast visible={active && sentToastVisible} />
      <SnowballBurstOverlay triggerNonce={active ? snowballNonce : 0} />
    </div>
  );
}
