import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { collection, limit, onSnapshot, query, where } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "@/integrations/firebase/firebase";
import { sendLocation } from "./location.functions";
import { usableFix } from "./rules";

export function useLocationService(
  enabled: boolean,
  familyId: string,
  userId: string,
  isAdult = true,
) {
  const qc = useQueryClient();
  const [denied, setDenied] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!enabled) return;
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
            const r = await sendLocation({
              lat: p.coords.latitude,
              lng: p.coords.longitude,
              accuracy: p.coords.accuracy,
              ...(p.coords.speed !== null && p.coords.speed >= 0 && p.coords.speed <= 100
                ? { speed: p.coords.speed }
                : {}),
            });
            if (!disposed) {
              setDenied(false);
              setFailed(!r.ok);
              void qc.invalidateQueries({ queryKey: ["location", userId] });
            }
          } catch {
            if (!disposed) setFailed(true);
          } finally {
            pending = false;
          }
        },
        () => {
          if (!disposed) setDenied(true);
        },
        { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 },
      );
    };

    start();
    document.addEventListener("visibilitychange", start);
    return () => {
      disposed = true;
      stop();
      document.removeEventListener("visibilitychange", start);
    };
  }, [enabled, qc, userId]);

  useEffect(() => {
    if (!familyId || !userId) return;
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: ["location", userId] });
    };

    let initLocs = true;
    let initSettings = true;

    const locFilter = isAdult ? where("audience", "==", "family") : where("user_id", "==", userId);
    const settingsFilter = isAdult
      ? where("audience", "==", "family")
      : where("user_id", "==", userId);

    const unsubLocs = onSnapshot(
      query(collection(db, "families", familyId, "memberLocations"), locFilter, limit(100)),
      () => {
        if (initLocs) {
          initLocs = false;
          return;
        }
        refresh();
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `families/${familyId}/memberLocations`);
      },
    );

    const unsubSettings = onSnapshot(
      query(collection(db, "families", familyId, "locationSettings"), settingsFilter, limit(100)),
      () => {
        if (initSettings) {
          initSettings = false;
          return;
        }
        refresh();
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `families/${familyId}/locationSettings`);
      },
    );

    return () => {
      unsubLocs();
      unsubSettings();
    };
  }, [familyId, userId, isAdult, qc]);

  return { denied: enabled && denied, failed: enabled && failed };
}
