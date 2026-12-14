import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/integrations/firebase/firebase";
import { clearLocationMemory, sendLocation } from "./location.functions";
import { stampKey } from "./consent";
import { usableFix } from "./rules";

export function useLocationService(
  enabled: boolean,
  familyId: string,
  userId: string,
  session: string,
  meId: string,
  watched: string,
  revokeView: () => void,
) {
  const qc = useQueryClient();
  const [denied, setDenied] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setDenied(false);
      return;
    }
    const controller = new AbortController();
    let watch: number | null = null;
    let pending = false;
    let lastSent = 0;
    let disposed = false;

    const stop = () => {
      if (watch !== null) navigator.geolocation?.clearWatch(watch);
      watch = null;
    };

    const start = () => {
      stop();
      if (disposed || document.visibilityState !== "visible") return;
      if (!navigator.geolocation) {
        setDenied(true);
        return;
      }
      watch = navigator.geolocation.watchPosition(
        async (p) => {
          const now = Date.now();
          if (
            disposed ||
            pending ||
            document.visibilityState !== "visible" ||
            now - lastSent < 30000
          )
            return;
          if (
            !usableFix(
              {
                lat: p.coords.latitude,
                lng: p.coords.longitude,
                accuracy: p.coords.accuracy,
                at: p.timestamp,
              },
              now,
            )
          ) {
            return;
          }
          pending = true;
          lastSent = now;
          try {
            const r = await sendLocation(
              {
                session,
                expectedUid: userId,
                expectedFamily: familyId,
                lat: p.coords.latitude,
                lng: p.coords.longitude,
                accuracy: p.coords.accuracy,
                ...(p.coords.speed !== null && p.coords.speed >= 0 && p.coords.speed <= 100
                  ? { speed: p.coords.speed }
                  : {}),
              },
              controller.signal,
            );
            if (!disposed) {
              setDenied(false);
              setFailed(!r.ok);
              if (!r.ok) stop();
              void qc.invalidateQueries({ queryKey: ["location", userId] });
            }
          } catch {
            if (!disposed) {
              stop();
              setFailed(true);
              revokeView();
            }
          } finally {
            pending = false;
          }
        },
        (error) => {
          if (!disposed && error.code === 1) {
            stop();
            setDenied(true);
          } else if (!disposed) setFailed(true);
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      );
    };

    setDenied(false);
    setFailed(false);
    start();
    document.addEventListener("visibilitychange", start);
    return () => {
      disposed = true;
      controller.abort();
      clearLocationMemory(familyId, meId);
      stop();
      document.removeEventListener("visibilitychange", start);
    };
  }, [enabled, qc, userId, familyId, meId, session, revokeView]);

  useEffect(() => {
    if (!familyId || !meId) return;
    const unsubs = watched
      .split("|")
      .filter(Boolean)
      .map((entry) => {
        const [path, version] = entry.split("=");
        let first = true;
        return onSnapshot(
          doc(db, "families/" + familyId + "/" + path),
          { includeMetadataChanges: true },
          (snap) => {
            if (snap.metadata.hasPendingWrites) return;
            if (snap.metadata.fromCache) {
              if (!first || !navigator.onLine) revokeView();
              return;
            }
            if (first) {
              first = false;
              if (version !== undefined && stampKey(snap.data()?.["updated_at"]) !== version)
                revokeView();
              return;
            }
            revokeView();
          },
          () => revokeView(),
        );
      });
    window.addEventListener("offline", revokeView);
    return () => {
      unsubs.forEach((unsub) => unsub());
      window.removeEventListener("offline", revokeView);
    };
  }, [familyId, meId, watched, revokeView]);

  return { denied: enabled && denied, failed: enabled && failed };
}
