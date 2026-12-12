import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PingRow, PingSettingsRow, PingType } from "@/integrations/firebase/types";
import { filterDeliverableIncomingPings, shouldSuppressPingBanner } from "./pings";
import {
  markPingSeen,
  readPingSettings,
  savePingSettings,
  sendPing,
  subscribeMyPings,
  type SendPingResult,
} from "./pings.functions";

export type FamilyPingsController = {
  settings: PingSettingsRow;
  settingsBusy: boolean;
  outgoingPings: PingRow[];
  incomingBannerPing: PingRow | null;
  hasPendingDot: boolean;
  sentToastVisible: boolean;
  snowballNonce: number;
  send: (toMemberId: string, type: PingType) => Promise<SendPingResult>;
  dismissIncoming: (pingId: string) => Promise<void>;
  toggleMuteAll: (muteAll: boolean) => Promise<void>;
  toggleMuteMember: (memberId: string, muted: boolean) => Promise<void>;
};

export function useFamilyPings({
  familyId,
  memberId,
  mySpeedMps,
  enabled = true,
}: {
  familyId: string;
  memberId: string;
  mySpeedMps: number | null;
  enabled?: boolean;
}): FamilyPingsController {
  const [settings, setSettings] = useState<PingSettingsRow>({
    memberId,
    muteAll: false,
    mutedMemberIds: [],
    updatedAt: "",
  });
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);
  const [incomingRaw, setIncomingRaw] = useState<PingRow[]>([]);
  const [outgoingPings, setOutgoingPings] = useState<PingRow[]>([]);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [sentToastVisible, setSentToastVisible] = useState(false);
  const [snowballNonce, setSnowballNonce] = useState(0);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const celebratedIdsRef = useRef<Set<string>>(new Set());

  // Load saved mute settings once family/member are known
  useEffect(() => {
    if (!enabled || !familyId || !memberId) {
      setSettingsLoaded(false);
      return;
    }
    let cancelled = false;
    setSettingsLoaded(false);
    void readPingSettings(familyId, memberId)
      .then((loaded) => {
        if (!cancelled) {
          setSettings(loaded);
          setSettingsLoaded(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setSettings({ memberId, muteAll: false, mutedMemberIds: [], updatedAt: "" });
          setSettingsLoaded(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, familyId, memberId]);

  // Real-time Firestore listener while AILEM is open (skips incoming stream when muteAll is on)
  useEffect(() => {
    if (!enabled || !familyId || !memberId || !settingsLoaded) return;
    return subscribeMyPings({
      familyId,
      memberId,
      muteAll: settings.muteAll,
      onIncoming: (rows) => setIncomingRaw(rows),
      onOutgoing: (rows) => setOutgoingPings(rows),
    });
  }, [enabled, familyId, memberId, settingsLoaded, settings.muteAll]);

  useEffect(
    () => () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    },
    [],
  );

  const deliverable = useMemo(() => {
    const filtered = filterDeliverableIncomingPings(incomingRaw, memberId, settings);
    return filtered.filter((p) => !dismissedIds.includes(p.id));
  }, [incomingRaw, memberId, settings, dismissedIds]);

  const movingFast = shouldSuppressPingBanner(mySpeedMps);
  const incomingBannerPing = movingFast ? null : (deliverable[0] ?? null);
  const hasPendingDot = movingFast && deliverable.length > 0;

  // Trigger brief 1-second snowball animation when an unmuted snowball arrives & is shown
  useEffect(() => {
    if (
      incomingBannerPing &&
      incomingBannerPing.type === "snowball" &&
      !celebratedIdsRef.current.has(incomingBannerPing.id)
    ) {
      celebratedIdsRef.current.add(incomingBannerPing.id);
      setSnowballNonce((n) => n + 1);
    }
  }, [incomingBannerPing]);

  const flashSentToast = useCallback(() => {
    setSentToastVisible(true);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setSentToastVisible(false), 2100);
  }, []);

  const send = useCallback(
    async (toMemberId: string, type: PingType): Promise<SendPingResult> => {
      if (!familyId) return { ok: false, error: "forbidden" };
      const res = await sendPing({ familyId, toMemberId, type });
      if (res.ok) {
        flashSentToast();
        if (type === "snowball") setSnowballNonce((n) => n + 1);
      }
      return res;
    },
    [familyId, flashSentToast],
  );

  const dismissIncoming = useCallback(
    async (pingId: string) => {
      setDismissedIds((prev) => (prev.includes(pingId) ? prev : [...prev, pingId]));
      if (familyId) {
        await markPingSeen(familyId, pingId);
      }
    },
    [familyId],
  );

  const persistSettings = useCallback(
    async (nextMuteAll: boolean, nextMutedIds: string[]) => {
      if (!familyId || !memberId) return;
      const previous = settings;
      const optimistic: PingSettingsRow = {
        memberId,
        muteAll: nextMuteAll,
        mutedMemberIds: nextMutedIds,
        updatedAt: new Date().toISOString(),
      };
      setSettings(optimistic);
      setSettingsBusy(true);
      try {
        const res = await savePingSettings({
          familyId,
          memberId,
          muteAll: nextMuteAll,
          mutedMemberIds: nextMutedIds,
        });
        if (!res.ok) setSettings(previous);
      } catch {
        setSettings(previous);
      } finally {
        setSettingsBusy(false);
      }
    },
    [familyId, memberId, settings],
  );

  const toggleMuteAll = useCallback(
    async (muteAll: boolean) => {
      await persistSettings(muteAll, settings.mutedMemberIds);
    },
    [persistSettings, settings.mutedMemberIds],
  );

  const toggleMuteMember = useCallback(
    async (targetId: string, muted: boolean) => {
      const next = muted
        ? Array.from(new Set([...settings.mutedMemberIds, targetId]))
        : settings.mutedMemberIds.filter((id) => id !== targetId);
      await persistSettings(settings.muteAll, next);
    },
    [persistSettings, settings.muteAll, settings.mutedMemberIds],
  );

  return {
    settings,
    settingsBusy,
    outgoingPings,
    incomingBannerPing,
    hasPendingDot,
    sentToastVisible,
    snowballNonce,
    send,
    dismissIncoming,
    toggleMuteAll,
    toggleMuteMember,
  };
}
