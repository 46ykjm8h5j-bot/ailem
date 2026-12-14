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
import { authorizeLocation, stampKey } from "./consent";
import { readMap, setSharing } from "./location.functions";
import { useLocationService } from "./locationService";
import { effectiveSharing, isAdultLocationViewer, mayEnableLocation } from "./rules";
import { FullScreenMapView } from "./FullScreenMapView";
import type { MapMemberView } from "./mapHelpers";
import { PingMuteSection } from "./PingUI";
import { useFamilyPings, type FamilyPingsController } from "./useFamilyPings";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/integrations/firebase/firebase";
import type { MemberRow } from "@/integrations/firebase/types";
import {
  fetchMemberAvatarOnce,
  getCachedMemberAvatar,
  subscribeMemberAvatarCache,
} from "@/features/profile/avatarCache";
import { normalizeMapColor, normalizeStickerKey } from "@/features/profile/firebaseRepository";
import { MAP_COLOR_PALETTES } from "@/features/profile/MemberAvatar";
import { isValidAvatarJpegDataUrl } from "@/features/profile/photoPipeline";
import { stickerDataUri } from "@/features/stickers/ailemStickers";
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
  accountMembers,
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
  accountMembers?: readonly MemberRow[] | undefined;
}) {
  const { t } = useT();
  const qc = useQueryClient();
  const [audience, setAudience] = useState<SharingInput["audience"]>();
  const q = useQuery({
    queryKey: ["location", userId, "map", familyId, audience ?? "current"],
    queryFn: () => readMap(audience ? { audience } : {}),
    refetchInterval: 15000,
    gcTime: 0,
    retry: false,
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

  const [stopping, setStopping] = useState(false);
  const [deviceSession, setDeviceSession] = useState("");
  const [permissionRequired, setPermissionRequired] = useState(false);
  const [revision, setRevision] = useState(0);
  const revokeView = useCallback(() => {
    setHistoryMemberId(null);
    setTrailMemberId(null);
    setRevision((n) => n + 1);
    setConfirm(false);
    void qc.resetQueries({ queryKey: ["location", userId] });
  }, [qc, userId]);
  const data = !q.isError && q.data?.ok && q.data.familyId === familyId ? q.data : null;
  const ownRole = data?.members.find((m) => m.id === data.meId)?.role ?? "";
  const isAdult = isAdultLocationViewer(ownRole);
  const permitted = mayEnableLocation(ownRole) && (isAdult || !!data?.consent?.grantedAt);
  const sharing =
    permitted &&
    !!data &&
    effectiveSharing(data.settings.state, data.settings.pausedUntil, Date.parse(data.serverNow));
  const localSharing =
    !stopping && sharing && (isAdult || (!!deviceSession && deviceSession === data?.session));
  const watched = data
    ? [
        "memberByUid/" + userId,
        "locationSettings/" + data.meId,
        ...(!isAdult
          ? [
              "locationGrants/" + data.meId,
              ...(data.consent?.verifiedAt ? ["locationVerifications/" + data.meId] : []),
            ]
          : []),
        ...data.wards
          .filter((w) => w.guardian === data.meId)
          .flatMap((w) => ["locationVerifications/" + w.member, "locationGrants/" + w.member]),
        ...data.members
          .filter((m) => m.id !== data.meId && m.status === "sharing")
          .map((m) => "locationSettings/" + m.id),
      ]
        .map((path) => {
          const version = data.versions?.[path];
          return version !== undefined ? path + "=" + version : path;
        })
        .join("|")
    : "";
  const geo = useLocationService(
    localSharing,
    familyId,
    userId,
    isAdult ? "" : deviceSession,
    data?.meId ?? "",
    watched,
    revokeView,
  );
  useEffect(() => {
    if (!geo.denied) return;
    setPermissionRequired(true);
    setDeviceSession("");
    void setSharing({ state: "off", expectedUid: userId, expectedFamily: familyId })
      .then((result) => {
        if (!result.ok) setError(true);
      })
      .catch(() => setError(true))
      .finally(revokeView);
  }, [geo.denied, revokeView, userId, familyId]);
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
    staleTime: 0,
    gcTime: 0,
    retry: false,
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

  const [photoUrlsByMember, setPhotoUrlsByMember] = useState<Record<string, string>>({});

  const accountMembersById = useMemo(() => {
    const map = new Map<string, MemberRow>();
    if (!accountMembers) return map;
    for (const m of accountMembers) {
      map.set(m.id, m);
    }
    return map;
  }, [accountMembers]);

  useEffect(() => {
    if (!familyId || !accountMembers?.length) return;
    let cancelled = false;

    const syncFromCache = () => {
      const next: Record<string, string> = {};
      for (const m of accountMembers) {
        if (m.avatar?.kind === "photo" && m.avatar.photo_version && m.avatar.photo_version >= 1) {
          const cached = getCachedMemberAvatar(familyId, m.id, m.avatar.photo_version);
          if (cached) next[m.id] = cached;
        }
      }
      if (!cancelled) {
        setPhotoUrlsByMember((prev) => {
          const prevKeys = Object.keys(prev);
          const nextKeys = Object.keys(next);
          if (prevKeys.length === nextKeys.length && nextKeys.every((k) => prev[k] === next[k])) {
            return prev;
          }
          return next;
        });
      }
    };

    syncFromCache();
    const unsub = subscribeMemberAvatarCache(syncFromCache);

    for (const m of accountMembers) {
      if (m.avatar?.kind !== "photo") continue;
      const version = m.avatar.photo_version;
      if (!version || !Number.isInteger(version) || version < 1) continue;
      if (getCachedMemberAvatar(familyId, m.id, version)) continue;

      void fetchMemberAvatarOnce(familyId, m.id, version, async () => {
        try {
          const snap = await getDoc(doc(db, "families", familyId, "memberAvatars", m.id));
          if (!snap.exists()) return null;
          const raw = snap.data()?.["dataUrl"];
          return typeof raw === "string" && isValidAvatarJpegDataUrl(raw) ? raw : null;
        } catch {
          return null;
        }
      }).then((resolved) => {
        if (!cancelled && resolved) {
          setPhotoUrlsByMember((prev) =>
            prev[m.id] === resolved ? prev : { ...prev, [m.id]: resolved },
          );
        }
      });
    }

    return () => {
      cancelled = true;
      unsub();
    };
  }, [accountMembers, familyId]);

  const membersWithClientExtras: MapMemberView[] = useMemo(() => {
    if (!data) return [];
    return data.members.map((m) => {
      const acctMember = accountMembersById.get(m.id);
      const mapColor = acctMember?.map_color
        ? normalizeMapColor(acctMember.map_color, "forest")
        : null;
      const palette = mapColor ? MAP_COLOR_PALETTES[mapColor] : null;
      const avatarField = acctMember?.avatar;

      let avatarUrl: string | null | undefined;
      let avatarKind: "photo" | "sticker" | "initials" | undefined;
      let discBg: string | null = palette?.discBg ?? null;
      let discText: string | null = palette?.text ?? null;

      if (avatarField?.kind === "photo") {
        const photoUrl = photoUrlsByMember[m.id] ?? null;
        if (photoUrl) {
          avatarUrl = photoUrl;
          avatarKind = "photo";
        } else {
          avatarKind = "initials";
        }
      } else if (avatarField?.kind === "sticker") {
        const stickerKey = normalizeStickerKey(avatarField.sticker);
        const uri = stickerDataUri(stickerKey);
        const stickerColor = normalizeMapColor(avatarField.color ?? mapColor, "forest");
        const stickerPalette = MAP_COLOR_PALETTES[stickerColor];
        discBg = stickerPalette.discBg;
        discText = stickerPalette.text;
        if (uri) {
          avatarUrl = uri;
          avatarKind = "sticker";
        } else {
          avatarKind = "initials";
        }
      } else if (avatarField?.kind === "initials") {
        const initColor = normalizeMapColor(avatarField.color ?? mapColor, "forest");
        const initPalette = MAP_COLOR_PALETTES[initColor];
        discBg = initPalette.discBg;
        discText = initPalette.text;
        avatarKind = "initials";
      }

      const ringColor = palette?.ring ?? null;

      const base: MapMemberView = {
        ...m,
        ...(avatarUrl ? { avatarUrl } : {}),
        ...(avatarKind ? { avatarKind } : {}),
        ...(ringColor ? { mapColorRing: ringColor } : {}),
        ...(discBg ? { mapColorDiscBg: discBg } : {}),
        ...(discText ? { mapColorText: discText } : {}),
      };

      return m.id === data.meId
        ? {
            ...base,
            ...(myBattery
              ? { batteryLevel: myBattery.level, batteryCharging: myBattery.charging }
              : {}),
            ...(mySpeedMps !== null ? { speedMps: mySpeedMps } : {}),
          }
        : base;
    });
  }, [accountMembersById, data, myBattery, mySpeedMps, photoUrlsByMember]);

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
      if (input.state === "sharing") {
        try {
          await new Promise<void>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(() => resolve(), reject, {
              maximumAge: 0,
              timeout: 20000,
            }),
          );
          setPermissionRequired(false);
        } catch {
          setPermissionRequired(true);
          return;
        }
      } else {
        setDeviceSession("");
        setStopping(true);
      }
      const r = await setSharing({
        ...input,
        expectedUid: userId,
        expectedFamily: familyId,
        ...(data?.consent?.grantedAt ? { grantKey: stampKey(data.consent.grantedAt) } : {}),
      });
      if (!r.ok) {
        setError(true);
        setStopping(false);
      } else {
        setDeviceSession(r.session ?? "");
        setStopping(false);
        revokeView();
      }
      await qc.invalidateQueries({ queryKey: ["location", userId] });
    } catch {
      setError(true);
      setStopping(false);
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
        trips={data && trailMemberId && trailQuery.data?.ok ? trailQuery.data.trips : undefined}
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
        {...(!isYouth
          ? {
              onPauseSharing: (preset: "1h" | "until_morning") =>
                preset === "1h" ? pause(3600000) : untilMorning(),
            }
          : {})}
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
              <div className="space-y-2 text-sm" aria-live="polite">
                {isYouth && !permitted && (
                  <p>{t(data.revoked ? "loc.revoked" : "loc.needGrant")}</p>
                )}
                {isYouth && data.revoked && permitted && <p>{t("loc.revoked")}</p>}
                {permissionRequired && <p role="alert">{t("loc.noDevice")}</p>}
                {sharing && (
                  <p>
                    {t("loc.whoSees")}{" "}
                    {data.viewers.map((id) => names.get(id)).join(", ") || t("loc.nobody")}
                  </p>
                )}
                {sharing && isYouth && !localSharing && (
                  <Button disabled={busy} onClick={() => setConfirm(true)}>
                    {t("loc.activateHere")}
                  </Button>
                )}
                {data.wards.map((pair) => (
                  <div key={pair.member} className="space-y-2">
                    <p className="font-semibold">{names.get(pair.member)}</p>
                    {pair.guardian !== data.meId ? (
                      <p>{t("loc.needVerification")}</p>
                    ) : (
                      <>
                        <p>{t("loc.grantNotice")}</p>
                        <Button
                          variant="soft"
                          disabled={busy}
                          onClick={async () => {
                            setBusy(true);
                            setError(false);
                            try {
                              await authorizeLocation(familyId, pair);
                              revokeView();
                            } catch {
                              setError(true);
                            } finally {
                              setBusy(false);
                            }
                          }}
                        >
                          {t(pair.grantedAt ? "loc.revoke" : "loc.authorize")}
                        </Button>
                      </>
                    )}
                  </div>
                ))}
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
              {confirm && permitted && (
                <div className="mt-3 rounded-[18px] bg-mint/50 p-3 text-sm">
                  <p className="font-semibold text-ink">{t("loc.whoSees")}</p>
                  <p className="mt-1 text-muted-foreground">
                    {data.viewers.length
                      ? data.viewers.map((v) => names.get(v) ?? "").join(", ")
                      : t("loc.nobody")}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t(isYouth ? "loc.youthNotice" : "loc.privacy")}
                  </p>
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
              {sharing && isYouth && (
                <Button variant="soft" disabled={busy} onClick={() => change({ state: "paused" })}>
                  {t("loc.pauseNow")}
                </Button>
              )}
              {sharing && !isYouth && (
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
                <Button variant="soft" disabled={busy} onClick={() => change({ state: "off" })}>
                  {t("loc.turnOff")}
                </Button>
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
            key={revision}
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
