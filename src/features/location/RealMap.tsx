import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, SegmentedControl } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import { distanceM } from "./geo";
import { reverseGeocode } from "./geocoding.functions";
import { readHistory } from "./history.functions";
import { HistorySheet } from "./HistorySheet";
import { PlacesSheet } from "./PlacesSheet";
import { readMap, setSharing } from "./location.functions";
import { useLocationService } from "./locationService";
import { effectiveSharing, isAdultLocationViewer, mayEnableLocation } from "./rules";
import { FullScreenMapView } from "./FullScreenMapView";
import type { MapMemberView } from "./mapHelpers";
import { PingMuteSection } from "./PingUI";
import { useFamilyPings, type FamilyPingsController } from "./useFamilyPings";
import type { SafetyAlert, SosEvent } from "@/features/safety/types";

type SharingInput = {
  state: "off" | "sharing" | "paused";
  audience?: "family" | "adults" | "guardians";
  pausedUntil?: string;
  history?: boolean;
};

type BatteryManagerLike = {
  level: number;
  charging: boolean;
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
};

const key = (s: string) => s as keyof Dict;

export function RealMap({
  active,
  familyId,
  familyName,
  userId,
  pings: externalPings,
  onSpeedChange,
  activeOwnSos = null,
  onSosHoldComplete,
  onOpenActiveSos,
  onOpenCheckIn,
  onOpenAlerts,
  unreadAlertsCount = 0,
  alerts = [],
  focusTarget = null,
}: {
  active: boolean;
  familyId: string;
  familyName?: string;
  userId: string;
  pings?: FamilyPingsController | undefined;
  onSpeedChange?: ((speedMps: number | null) => void) | undefined;
  activeOwnSos?: SosEvent | null | undefined;
  onSosHoldComplete?: (() => void) | undefined;
  onOpenActiveSos?: (() => void) | undefined;
  onOpenCheckIn?: (() => void) | undefined;
  onOpenAlerts?: (() => void) | undefined;
  unreadAlertsCount?: number | undefined;
  alerts?: readonly SafetyAlert[] | undefined;
  focusTarget?: { lat: number; lng: number; memberId?: string; nonce: number } | null | undefined;
}) {
  const { t } = useT();
  const qc = useQueryClient();
  const [audience, setAudience] = useState<SharingInput["audience"]>();
  const q = useQuery({
    queryKey: ["location", userId, "map", audience ?? "current"],
    queryFn: () => readMap(audience ? { audience } : {}),
    refetchInterval: 15000,
  });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [placesOpen, setPlacesOpen] = useState(false);
  const [historyMemberId, setHistoryMemberId] = useState<string | null>(null);
  const [trailMemberId, setTrailMemberId] = useState<string | null>(null);
  const [myBattery, setMyBattery] = useState<{ level: number; charging: boolean } | null>(null);
  const [mySpeedMps, setMySpeedMps] = useState<number | null>(null);
  const prevMyFixRef = useRef<{ lat: number; lng: number; at: number } | null>(null);

  const data = q.data?.ok ? q.data : null;
  const ownRole = data?.members.find((m) => m.id === data.meId)?.role ?? "";
  const isAdult = isAdultLocationViewer(ownRole);
  const permitted = mayEnableLocation(ownRole);
  const sharing =
    permitted &&
    !!data &&
    effectiveSharing(data.settings.state, data.settings.pausedUntil, Date.parse(data.serverNow));
  const geo = useLocationService(sharing, familyId, userId, isAdult);
  const internalPings = useFamilyPings({
    familyId,
    memberId: data?.meId ?? "",
    mySpeedMps,
    enabled: !externalPings && Boolean(familyId && data?.meId),
  });
  const pings = externalPings ?? internalPings;

  const trailQuery = useQuery({
    queryKey: ["location", userId, "trail", trailMemberId],
    queryFn: () => readHistory({ memberId: trailMemberId!, days: 7, offset: 0 }),
    enabled: Boolean(active && trailMemberId && permitted),
    staleTime: 30000,
  });

  useEffect(() => {
    onSpeedChange?.(mySpeedMps);
  }, [mySpeedMps, onSpeedChange]);

  // Read own device battery honestly when browser exposes Battery Status API
  useEffect(() => {
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (!active || typeof nav.getBattery !== "function") return;
    let disposed = false;
    let bat: BatteryManagerLike | null = null;
    const sync = () => {
      if (disposed || !bat) return;
      setMyBattery({
        level: Math.round(bat.level * 100),
        charging: Boolean(bat.charging),
      });
    };
    void nav
      .getBattery()
      .then((b) => {
        if (disposed) return;
        bat = b;
        sync();
        b.addEventListener("levelchange", sync);
        b.addEventListener("chargingchange", sync);
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (bat) {
        bat.removeEventListener("levelchange", sync);
        bat.removeEventListener("chargingchange", sync);
      }
    };
  }, [active]);

  // Estimate own speed from consecutive server-stored fixes without altering Firestore schema
  const myMember = data?.members.find((m) => m.id === data.meId);
  useEffect(() => {
    if (!myMember || myMember.lat === null || myMember.lng === null || !myMember.updatedAt) {
      prevMyFixRef.current = null;
      setMySpeedMps(null);
      return;
    }
    const at = Date.parse(myMember.updatedAt);
    if (!Number.isFinite(at)) return;
    const prev = prevMyFixRef.current;
    if (prev && at > prev.at) {
      const dt = (at - prev.at) / 1000;
      const dist = distanceM(prev.lat, prev.lng, myMember.lat, myMember.lng);
      if (dt > 0 && dt <= 180) {
        const speed = dist / dt;
        setMySpeedMps(speed <= 70 ? speed : null);
      }
    }
    prevMyFixRef.current = { lat: myMember.lat, lng: myMember.lng, at };
  }, [myMember]);

  const membersWithClientExtras: MapMemberView[] = useMemo(() => {
    if (!data) return [];
    return data.members.map((m) =>
      m.id === data.meId
        ? {
            ...m,
            ...(myBattery
              ? { batteryLevel: myBattery.level, batteryCharging: myBattery.charging }
              : {}),
            ...(mySpeedMps !== null ? { speedMps: mySpeedMps } : {}),
          }
        : m,
    );
  }, [data, myBattery, mySpeedMps]);

  const resolveAddress = useCallback(async (lat: number, lng: number): Promise<string | null> => {
    const res = await reverseGeocode({ data: { lat, lng } });
    if (!res.ok || res.results.length === 0) return null;
    const first = res.results[0];
    return first ? first.label || first.name : null;
  }, []);

  async function change(input: SharingInput) {
    setBusy(true);
    setError(false);
    try {
      const r = await setSharing(input);
      if (!r.ok) setError(true);
      await qc.invalidateQueries({ queryKey: ["location", userId] });
    } catch {
      setError(true);
    } finally {
      setBusy(false);
      setConfirm(false);
      setAudience(undefined);
    }
  }

  const pause = (ms: number) =>
    change({ state: "paused", pausedUntil: new Date(Date.now() + ms).toISOString() });

  const untilMorning = () => {
    const d = new Date();
    d.setHours(7, 0, 0, 0);
    if (d.getTime() <= Date.now()) d.setDate(d.getDate() + 1);
    return change({ state: "paused", pausedUntil: d.toISOString() });
  };

  const names = new Map((data?.members ?? []).map((m) => [m.id, m.name]));
  const youth = data?.members.find((m) => m.id === data.meId);
  const isYouth = youth?.role === "child" || youth?.role === "teen";

  return (
    <div className="relative h-full w-full">
      <FullScreenMapView
        active={active}
        familyName={familyName || t("map.family")}
        userId={userId}
        loading={q.isPending}
        dataError={Boolean(q.isError || q.data?.ok === false)}
        meId={data?.meId ?? ""}
        isAdult={isAdult}
        permitted={permitted}
        serverNowMs={data ? Date.parse(data.serverNow) : Date.now()}
        settings={data?.settings ?? null}
        members={membersWithClientExtras}
        places={data?.places ?? []}
        trips={trailQuery.data?.ok ? trailQuery.data.trips : undefined}
        todayAlerts={alerts}
        permissionDenied={geo.denied}
        resolveAddress={resolveAddress}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenPlacesSheet={() => setPlacesOpen(true)}
        onOpenHistorySheet={(memberId) => setHistoryMemberId(memberId || data?.meId || null)}
        onStartSharing={() => {
          setConfirm(true);
          setSettingsOpen(true);
        }}
        onPauseSharing={(preset) => (preset === "1h" ? pause(3600000) : untilMorning())}
        onTrailToggle={(enabled, memberId) => {
          setTrailMemberId(enabled ? memberId : null);
        }}
        onRetryPermission={() => {
          void qc.invalidateQueries({ queryKey: ["location", userId] });
          setSettingsOpen(true);
        }}
        onRetryData={() => {
          void q.refetch();
        }}
        familyId={familyId}
        meRole={ownRole}
        guardianIds={data?.guardians ?? []}
        outgoingPings={pings.outgoingPings}
        incomingBannerPing={pings.incomingBannerPing}
        sentToastVisible={pings.sentToastVisible}
        snowballNonce={pings.snowballNonce}
        onSendPing={pings.send}
        onDismissPing={pings.dismissIncoming}
        activeOwnSos={activeOwnSos}
        onSosHoldComplete={onSosHoldComplete}
        onOpenActiveSos={onOpenActiveSos}
        onOpenCheckIn={onOpenCheckIn}
        onOpenAlerts={onOpenAlerts}
        unreadAlertsCount={unreadAlertsCount}
        focusTarget={focusTarget}
      />

      {data && (
        <>
          <BottomSheet
            open={settingsOpen && active}
            onClose={() => {
              setSettingsOpen(false);
              setConfirm(false);
              setAudience(undefined);
            }}
            label={t("map.settings")}
            initial="full"
          >
            <section className="space-y-3 px-5 pb-8">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="font-bold text-ink">{t("loc.mySharing")}</h2>
                  <p className="text-sm text-muted-foreground">
                    {t(key(`loc.state.${data.settings.state}`))}
                    {data.settings.state === "paused" && data.settings.pausedUntil
                      ? ` · ${t("loc.until")} ${new Date(data.settings.pausedUntil).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                      : ""}
                  </p>
                </div>
                {sharing ? (
                  <Button variant="soft" disabled={busy} onClick={() => change({ state: "off" })}>
                    {t("loc.turnOff")}
                  </Button>
                ) : (
                  <Button
                    disabled={busy || !permitted || q.isFetching}
                    onClick={() => setConfirm(true)}
                  >
                    {t("loc.turnOn")}
                  </Button>
                )}
              </div>
              {!isYouth && (
                <div className="mt-3">
                  <p className="mb-1.5 text-xs text-muted-foreground">{t("loc.audience")}</p>
                  <SegmentedControl
                    options={(["family", "adults", "guardians"] as const).map((v) => ({
                      value: v,
                      label: t(key(`loc.aud.${v}`)),
                    }))}
                    value={audience ?? data.settings.audience}
                    disabled={busy}
                    onChange={(v) => {
                      setAudience(v);
                      setConfirm(true);
                    }}
                  />
                </div>
              )}
              {confirm && (
                <div className="mt-3 rounded-[18px] bg-mint/50 p-3 text-sm">
                  <p className="font-semibold text-ink">{t("loc.whoSees")}</p>
                  <p className="mt-1 text-muted-foreground">
                    {data.viewers.length
                      ? data.viewers.map((v) => names.get(v) ?? "").join(", ")
                      : t("loc.nobody")}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">{t("loc.privacy")}</p>
                  <div className="mt-3 flex gap-2">
                    <Button
                      disabled={busy || q.isFetching || !permitted}
                      onClick={() =>
                        change({ state: "sharing", ...(audience ? { audience } : {}) })
                      }
                    >
                      {t("loc.confirm")}
                    </Button>
                    <Button variant="soft" onClick={() => setConfirm(false)}>
                      {t("loc.cancel")}
                    </Button>
                  </div>
                </div>
              )}
              {sharing && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="soft" disabled={busy} onClick={() => pause(15 * 60000)}>
                    {t("loc.pause15")}
                  </Button>
                  <Button variant="soft" disabled={busy} onClick={() => pause(3600000)}>
                    {t("loc.pause1h")}
                  </Button>
                  <Button variant="soft" disabled={busy} onClick={untilMorning}>
                    {t("loc.pauseMorning")}
                  </Button>
                </div>
              )}
              {data.settings.state === "paused" && (
                <Button
                  className="mt-3"
                  disabled={busy || !permitted}
                  onClick={() => setConfirm(true)}
                >
                  {t("loc.resume")}
                </Button>
              )}
              {geo.denied && sharing && (
                <p className="mt-2 text-sm text-destructive">{t("loc.denied")}</p>
              )}
              {(error || geo.failed) && (
                <p role="alert" className="mt-2 text-sm text-destructive">
                  {t("loc.saveError")}
                </p>
              )}
              {isYouth && (
                <div>
                  <h3 className="font-bold text-ink">{t("loc.myGuardians")}</h3>
                  <p className="text-sm text-muted-foreground">
                    {data.guardians.map((id) => names.get(id)).join(", ") || t("loc.nobody")}
                  </p>
                </div>
              )}
              <p className="mt-3 text-xs text-muted-foreground">{t("loc.foreground")}</p>
              <PingMuteSection
                members={membersWithClientExtras}
                meId={data.meId}
                settings={pings.settings}
                busy={pings.settingsBusy}
                onToggleMuteAll={(muteAll) => {
                  void pings.toggleMuteAll(muteAll);
                }}
                onToggleMuteMember={(memberId, muted) => {
                  void pings.toggleMuteMember(memberId, muted);
                }}
              />
            </section>
          </BottomSheet>

          <PlacesSheet
            open={placesOpen && active}
            close={() => setPlacesOpen(false)}
            places={data.places}
            isAdult={isAdult}
            userId={userId}
          />

          <HistorySheet
            open={historyMemberId !== null && active}
            close={() => setHistoryMemberId(null)}
            memberId={historyMemberId ?? data.meId}
            userId={userId}
          />
        </>
      )}
    </div>
  );
}
