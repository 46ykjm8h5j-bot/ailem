import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/integrations/firebase/firebase";
import {
  fetchMemberAvatarOnce,
  getCachedMemberAvatar,
  subscribeMemberAvatarCache,
} from "./avatarCache";
import { isValidAvatarJpegDataUrl } from "./photoPipeline";

export interface UseMemberAvatarResult {
  dataUrl: string | null;
  loading: boolean;
  error: Error | null;
}

/**
 * Lazily fetches a single member's 256x256 JPEG avatar document using `getDoc`
 * (never `list` / `getDocs`), backed by a two-tier memory + localStorage cache
 * keyed by `familyId + memberId + photoVersion`.
 *
 * Returns `dataUrl: null` immediately with zero Firestore calls when `photoVersion`
 * is absent or invalid (e.g. initials/sticker avatars or demo mode).
 */
export function useMemberAvatar(
  familyId: string | null | undefined,
  memberId: string | null | undefined,
  photoVersion: number | null | undefined,
): UseMemberAvatarResult {
  const isValidRequest =
    Boolean(familyId) &&
    Boolean(memberId) &&
    typeof photoVersion === "number" &&
    Number.isInteger(photoVersion) &&
    photoVersion >= 1;

  const [state, setState] = useState<UseMemberAvatarResult>(() => {
    if (!isValidRequest) {
      return { dataUrl: null, loading: false, error: null };
    }
    const cached = getCachedMemberAvatar(familyId!, memberId!, photoVersion!);
    return {
      dataUrl: cached,
      loading: !cached,
      error: null,
    };
  });

  useEffect(() => {
    if (!isValidRequest) {
      setState({ dataUrl: null, loading: false, error: null });
      return;
    }

    const fid = familyId!;
    const mid = memberId!;
    const ver = photoVersion!;

    let active = true;

    const cached = getCachedMemberAvatar(fid, mid, ver);
    if (cached) {
      setState({ dataUrl: cached, loading: false, error: null });
    } else {
      setState((prev) => ({ dataUrl: prev.dataUrl, loading: true, error: null }));
      void fetchMemberAvatarOnce(fid, mid, ver, async () => {
        const snap = await getDoc(doc(db, "families", fid, "memberAvatars", mid));
        if (!snap.exists()) return null;
        const data = snap.data();
        const rawUrl = data["dataUrl"];
        return isValidAvatarJpegDataUrl(rawUrl) ? rawUrl : null;
      })
        .then((url) => {
          if (!active) return;
          setState({ dataUrl: url, loading: false, error: null });
        })
        .catch((err: unknown) => {
          if (!active) return;
          const error = err instanceof Error ? err : new Error(String(err));
          setState({ dataUrl: null, loading: false, error });
        });
    }

    const unsubscribe = subscribeMemberAvatarCache(() => {
      if (!active) return;
      const latest = getCachedMemberAvatar(fid, mid, ver);
      if (latest) {
        setState({ dataUrl: latest, loading: false, error: null });
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [isValidRequest, familyId, memberId, photoVersion]);

  return state;
}
