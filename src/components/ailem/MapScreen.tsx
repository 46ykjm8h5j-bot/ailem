import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, Toggle } from "@/components/ailem/primitives";
import { FullScreenMapView } from "@/features/location/FullScreenMapView";
import type { MapMemberView } from "@/features/location/mapHelpers";
import type { HistoryResult } from "@/features/location/history";
import {
  canSendPingPreset,
  checkPingRateLimits,
  filterDeliverableIncomingPings,
  shouldSuppressPingBanner,
  type CooldownSnapshot,
  type RateLimitSnapshot,
} from "@/features/location/pings";
import type { SendPingResult } from "@/features/location/pings.functions";
import { PingMuteSection } from "@/features/location/PingUI";
import { useT } from "@/i18n";
import type {
  PingRow,
  PingSettingsRow,
  PingType,
  SavedPlaceRow,
} from "@/integrations/firebase/types";
import type { PreviewRole } from "@/lib/previewRoles";
import * as sample from "@/lib/sampleData";

const SAMPLE_NOW = Date.parse("2026-04-12T14:30:00Z");

const DEMO_PLACES: SavedPlaceRow[] = [
  {
    id: "demo-home",
    family_id: "demo",
    created_by: "demo",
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
    id: "demo-school",
    family_id: "demo",
    created_by: "demo",
    name: "School",
    kind: "school",
    lat: 40.3915,
    lng: 49.8692,
    radius_m: 200,
    address_text: "Heydar Aliyev Ave 76, Baku",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
  {
    id: "demo-work",
    family_id: "demo",
    created_by: "demo",
    name: "Office",
    kind: "work",
    lat: 40.3698,
    lng: 49.8358,
    radius_m: 160,
    address_text: "Neftchilar Ave 153, Baku",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
  },
];

const DEMO_TRIPS: HistoryResult = {
  ok: true,
  more: false,
  week: { count: 2, distance: 12400, duration: 2220, partial: false },
  trips: [
    {
      id: "demo-trip-1",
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
    {
      id: "demo-trip-2",
      status: "completed",
      startedAt: "2026-04-12T12:40:00Z",
      endedAt: "2026-04-12T12:55:00Z",
      startPlace: "Office",
      endPlace: "Home",
      startLat: 40.3698,
      startLng: 49.8358,
      endLat: 40.3777,
      endLng: 49.8516,
      distance: 6600,
      duration: 900,
      averageSpeed: 7.3,
      maxSpeed: 14.5,
      reason: "stopped",
    },
  ],
};

/** Local preview Map tab in /demo: uses isolated in-memory sample data (never Firebase). */
export function MapScreen({
  active = true,
  role = "adult",
  onPendingDotChange,
}: {
  active?: boolean;
  role?: PreviewRole;
  onPendingDotChange?: ((hasDot: boolean) => void) | undefined;
}) {
  const { t } = useT();
  const [sharingState, setSharingState] = useState<"sharing" | "paused" | "off">("sharing");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [placesOpen, setPlacesOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [sosOpen, setSosOpen] = useState(false);

  const places = useMemo(
    () =>
      DEMO_PLACES.map((p) => ({
        ...p,
        name:
          p.kind === "home"
            ? t("map.place.home")
            : p.kind === "school"
              ? t("map.place.school")
              : t("map.place.work"),
      })),
    [t],
  );

  const members: MapMemberView[] = useMemo(() => {
    const p1 = sample.family[0];
    const p2 = sample.family[1];
    const p3 = sample.family[2];
    const homeName = t("map.place.home");
    const schoolName = t("map.place.school");
    return [
      {
        id: p1?.id ?? "leyla",
        name: p1?.name ?? "Emma",
        role: "owner",
        status: sharingState === "off" ? "not_shared" : sharingState,
        lat: sharingState === "off" ? null : 40.3777,
        lng: sharingState === "off" ? null : 49.8516,
        accuracy: 18,
        updatedAt: new Date(SAMPLE_NOW - 45_000).toISOString(), // live (< 2 min)
        batteryLevel: 84,
        batteryCharging: true,
        hereSince: new Date(SAMPLE_NOW - 45 * 60_000).toISOString(),
        placeEventsToday: [
          {
            id: "demo-ev-1",
            placeName: homeName,
            kind: "arrived",
            occurredAt: new Date(SAMPLE_NOW - 45 * 60_000).toISOString(),
          },
        ],
      },
      {
        id: p2?.id ?? "rashad",
        name: p2?.name ?? "James",
        role: "adult",
        status: "sharing",
        lat: 40.3702,
        lng: 49.8362,
        accuracy: 25,
        updatedAt: new Date(SAMPLE_NOW - 18 * 60_000).toISOString(), // stale (> 10 min)
        batteryLevel: 46,
        batteryCharging: false,
      },
      {
        id: "nigar",
        name: "Nigar",
        role: "teen",
        status: "sharing",
        lat: 40.386,
        lng: 49.862,
        accuracy: 22,
        updatedAt: new Date(SAMPLE_NOW - 30_000).toISOString(), // live + moving
        batteryLevel: 63,
        batteryCharging: false,
        speedMps: 5.2,
        placeEventsToday: [
          {
            id: "demo-ev-2",
            placeName: schoolName,
            kind: "left",
            occurredAt: new Date(SAMPLE_NOW - 12 * 60_000).toISOString(),
          },
        ],
      },
      {
        id: p3?.id ?? "ali",
        name: p3?.name ?? "Oliver",
        role: "child",
        status: "paused",
        lat: 40.3915,
        lng: 49.8692,
        accuracy: 30,
        updatedAt: new Date(SAMPLE_NOW - 35 * 60_000).toISOString(), // paused
        batteryLevel: 16,
        batteryCharging: false,
      },
    ];
  }, [sharingState, t]);

  // Pick preview identity based on selected preview role (in-memory only)
  const meMember = useMemo(() => {
    if (role === "teen") return members.find((m) => m.role === "teen") ?? members[0]!;
    if (role === "child") return members.find((m) => m.role === "child") ?? members[0]!;
    return members[0]!;
  }, [members, role]);
  const meId = meMember.id;
  const meRole = meMember.role;

  // In-memory demo pings state (never touches Firebase)
  const [pingSettings, setPingSettings] = useState<PingSettingsRow>({
    memberId: meId,
    muteAll: false,
    mutedMemberIds: [],
    updatedAt: "",
  });
  const [outgoingPings, setOutgoingPings] = useState<PingRow[]>([]);
  const [incomingPings, setIncomingPings] = useState<PingRow[]>([]);
  const [sentToastVisible, setSentToastVisible] = useState(false);
  const [snowballNonce, setSnowballNonce] = useState(0);
  const rateLimitRef = useRef<RateLimitSnapshot>(null);
  const cooldownMapRef = useRef<Map<string, CooldownSnapshot>>(new Map());
  const timersRef = useRef<Array<ReturnType<typeof setTimeout>>>([]);

  useEffect(
    () => () => {
      timersRef.current.forEach((id) => clearTimeout(id));
      timersRef.current = [];
    },
    [],
  );

  const deliverableIncoming = useMemo(
    () => filterDeliverableIncomingPings(incomingPings, meId, pingSettings),
    [incomingPings, meId, pingSettings],
  );
  const movingFast = shouldSuppressPingBanner(meMember.speedMps);
  const incomingBannerPing = movingFast ? null : (deliverableIncoming[0] ?? null);
  const hasPendingDot = movingFast && deliverableIncoming.length > 0;

  useEffect(() => {
    onPendingDotChange?.(hasPendingDot);
  }, [hasPendingDot, onPendingDotChange]);

  const handleSendDemoPing = useCallback(
    async (toMemberId: string, type: PingType): Promise<SendPingResult> => {
      const target = members.find((m) => m.id === toMemberId);
      if (
        !target ||
        !canSendPingPreset(
          { id: meId, familyId: "demo", role: meRole, status: "active" },
          { id: target.id, familyId: "demo", role: target.role, status: "active" },
          type,
          target.role === "owner" || target.role === "adult",
        )
      ) {
        return { ok: false, error: "forbidden" };
      }

      const nowMs = Date.now();
      const cooldown = cooldownMapRef.current.get(toMemberId) ?? null;
      const check = checkPingRateLimits(rateLimitRef.current, cooldown, nowMs);
      if (!check.ok) {
        return { ok: false, error: "rate_limited" };
      }

      rateLimitRef.current = {
        windowStartMs: check.nextWindowStartMs,
        count: check.nextCount,
      };
      cooldownMapRef.current.set(toMemberId, { lastSentAtMs: nowMs });

      const pingId = `demo-ping-${nowMs}`;
      const newPing: PingRow = {
        id: pingId,
        fromMemberId: meId,
        toMemberId,
        type,
        createdAt: new Date(nowMs).toISOString(),
        seenAt: null,
      };
      setOutgoingPings((prev) => [newPing, ...prev]);
      setSentToastVisible(true);
      if (type === "snowball") setSnowballNonce((n) => n + 1);

      const toastTimer = setTimeout(() => setSentToastVisible(false), 2100);
      // Mark preview ping as Seen after a brief pause to demonstrate Seen state locally
      const seenTimer = setTimeout(() => {
        setOutgoingPings((prev) =>
          prev.map((p) => (p.id === pingId ? { ...p, seenAt: new Date().toISOString() } : p)),
        );
      }, 1500);
      timersRef.current.push(toastTimer, seenTimer);

      return { ok: true, pingId };
    },
    [members, meId, meRole],
  );

  const handleDismissDemoPing = useCallback((pingId: string) => {
    setIncomingPings((prev) =>
      prev.map((p) => (p.id === pingId ? { ...p, seenAt: new Date().toISOString() } : p)),
    );
  }, []);

  return (
    <div className="relative h-full w-full" data-testid="map-screen">
      <FullScreenMapView
        active={active}
        familyName={t("map.family")}
        familyId="demo"
        userId="demo"
        loading={false}
        dataError={false}
        meId={meId}
        meRole={meRole}
        isAdult={role === "adult"}
        permitted
        serverNowMs={SAMPLE_NOW}
        settings={{
          state: sharingState,
          audience: "family",
          pausedUntil:
            sharingState === "paused" ? new Date(SAMPLE_NOW + 3600_000).toISOString() : null,
          history: true,
        }}
        members={members}
        places={places}
        permissionDenied={false}
        sampleTrips={DEMO_TRIPS}
        resolveAddress={async () => t("map.addressPlaceholder")}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenPlacesSheet={() => setPlacesOpen(true)}
        onOpenHistorySheet={() => setHistoryOpen(true)}
        onStartSharing={() => setSharingState("sharing")}
        onPauseSharing={() => setSharingState("paused")}
        onOpenCheckIn={() => setCheckInOpen(true)}
        onOpenAlerts={() => setAlertsOpen(true)}
        onSosHoldComplete={() => setSosOpen(true)}
        unreadAlertsCount={1}
        outgoingPings={outgoingPings}
        incomingBannerPing={incomingBannerPing}
        sentToastVisible={sentToastVisible}
        snowballNonce={snowballNonce}
        onSendPing={handleSendDemoPing}
        onDismissPing={handleDismissDemoPing}
      />

      <BottomSheet
        open={settingsOpen && active}
        onClose={() => setSettingsOpen(false)}
        label={t("map.settings")}
        initial="full"
      >
        <div className="space-y-4 pb-6">
          <h2 className="text-xl font-extrabold text-ink">{t("loc.mySharing")}</h2>
          <div className="flex items-center justify-between rounded-2xl bg-surface p-4">
            <span className="text-sm font-semibold text-ink">
              {sharingState === "paused"
                ? t("loc.state.paused")
                : sharingState === "sharing"
                  ? t("loc.state.sharing")
                  : t("loc.state.off")}
            </span>
            <Toggle
              checked={sharingState === "sharing"}
              onChange={(checked) => setSharingState(checked ? "sharing" : "paused")}
              label={t("loc.mySharing")}
            />
          </div>
          <div className="flex gap-2">
            <Button variant="soft" className="flex-1" onClick={() => setSharingState("paused")}>
              {t("loc.pause1h")}
            </Button>
            <Button variant="soft" className="flex-1" onClick={() => setSharingState("off")}>
              {t("loc.turnOff")}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">{t("loc.foreground")}</p>

          <PingMuteSection
            members={members}
            meId={meId}
            settings={pingSettings}
            onToggleMuteAll={(muteAll) => setPingSettings((prev) => ({ ...prev, muteAll }))}
            onToggleMuteMember={(memberId, muted) =>
              setPingSettings((prev) => ({
                ...prev,
                mutedMemberIds: muted
                  ? Array.from(new Set([...prev.mutedMemberIds, memberId]))
                  : prev.mutedMemberIds.filter((id) => id !== memberId),
              }))
            }
          />
        </div>
      </BottomSheet>

      <BottomSheet
        open={placesOpen && active}
        onClose={() => setPlacesOpen(false)}
        label={t("map.places")}
        initial="half"
      >
        <div className="space-y-3">
          <h2 className="text-xl font-extrabold text-ink">{t("map.places")}</h2>
          <p className="text-sm text-muted-foreground">{t("map.previewNote")}</p>
        </div>
      </BottomSheet>

      <BottomSheet
        open={historyOpen && active}
        onClose={() => setHistoryOpen(false)}
        label={t("loc.history")}
        initial="half"
      >
        <div className="space-y-3">
          <h2 className="text-xl font-extrabold text-ink">{t("loc.history")}</h2>
          <p className="text-xs text-muted-foreground">{t("loc.tripApprox")}</p>
          <p className="text-sm text-muted-foreground">{t("map.previewNote")}</p>
        </div>
      </BottomSheet>

      <BottomSheet
        open={checkInOpen && active}
        onClose={() => setCheckInOpen(false)}
        label={t("m6.checkin.title")}
        initial="half"
      >
        <div className="space-y-3 pb-4">
          <h2 className="text-xl font-extrabold text-ink">{t("m6.checkin.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("map.previewNote")}</p>
        </div>
      </BottomSheet>

      <BottomSheet
        open={alertsOpen && active}
        onClose={() => setAlertsOpen(false)}
        label={t("m6.alerts.title")}
        initial="half"
      >
        <div className="space-y-3 pb-4">
          <h2 className="text-xl font-extrabold text-ink">{t("m6.alerts.title")}</h2>
          <p className="text-sm text-muted-foreground">{t("map.previewNote")}</p>
        </div>
      </BottomSheet>

      <BottomSheet
        open={sosOpen && active}
        onClose={() => setSosOpen(false)}
        label={t("m6.sos.confirmTitle")}
        initial="half"
      >
        <div className="space-y-3 pb-4">
          <h2 className="text-xl font-extrabold text-ink">{t("m6.sos.confirmTitle")}</h2>
          <a
            href="tel:112"
            className="pressable inline-flex min-h-11 w-full items-center justify-center rounded-full bg-amber-800 px-4 text-sm font-bold text-white"
          >
            {t("m6.honesty.call112")}
          </a>
          <p className="text-sm text-muted-foreground">{t("map.previewNote")}</p>
        </div>
      </BottomSheet>
    </div>
  );
}
