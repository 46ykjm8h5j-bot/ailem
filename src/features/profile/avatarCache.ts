/**
 * Two-tier cache (in-memory Map + localStorage) and in-flight deduplication
 * for lazy member photo avatars (`families/{familyId}/memberAvatars/{memberId}`).
 *
 * Cache key includes familyId + memberId + photoVersion so uploading a new photo
 * immediately invalidates stale entries without extra Firestore reads.
 */

import { isValidAvatarJpegDataUrl } from "./photoPipeline";

const STORAGE_PREFIX = "ailem:avatar:v1:";
const MAX_LOCAL_STORAGE_ENTRIES = 24;

const memoryCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();

export function buildMemberAvatarCacheKey(
  familyId: string,
  memberId: string,
  photoVersion: number,
): string {
  return `${STORAGE_PREFIX}${familyId}:${memberId}:${photoVersion}`;
}

function memberKeyPrefix(familyId: string, memberId: string): string {
  return `${STORAGE_PREFIX}${familyId}:${memberId}:`;
}

function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function notifyCacheListeners(): void {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  });
}

export function subscribeMemberAvatarCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getCachedMemberAvatar(
  familyId: string,
  memberId: string,
  photoVersion: number,
): string | null {
  if (!familyId || !memberId || !Number.isInteger(photoVersion) || photoVersion < 1) {
    return null;
  }
  const key = buildMemberAvatarCacheKey(familyId, memberId, photoVersion);
  const memHit = memoryCache.get(key);
  if (memHit && isValidAvatarJpegDataUrl(memHit)) {
    return memHit;
  }

  const storage = getSafeLocalStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(key);
    if (raw && isValidAvatarJpegDataUrl(raw)) {
      memoryCache.set(key, raw);
      return raw;
    }
    if (raw !== null) {
      // Clean corrupt entry
      storage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function evictOtherVersionsForMember(familyId: string, memberId: string, keepKey?: string): void {
  const prefix = memberKeyPrefix(familyId, memberId);
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(prefix) && key !== keepKey) {
      memoryCache.delete(key);
    }
  }

  const storage = getSafeLocalStorage();
  if (!storage) return;

  try {
    const keysToRemove: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(prefix) && k !== keepKey) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      storage.removeItem(k);
    }
  } catch {
    // ignore storage errors
  }
}

function pruneExcessLocalStorageEntries(storage: Storage): void {
  try {
    const avatarKeys: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) {
        avatarKeys.push(k);
      }
    }
    if (avatarKeys.length >= MAX_LOCAL_STORAGE_ENTRIES) {
      const removeCount = avatarKeys.length - MAX_LOCAL_STORAGE_ENTRIES + 4;
      for (const k of avatarKeys.slice(0, removeCount)) {
        storage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export function setCachedMemberAvatar(
  familyId: string,
  memberId: string,
  photoVersion: number,
  dataUrl: string,
): void {
  if (
    !familyId ||
    !memberId ||
    !Number.isInteger(photoVersion) ||
    photoVersion < 1 ||
    !isValidAvatarJpegDataUrl(dataUrl)
  ) {
    return;
  }

  const key = buildMemberAvatarCacheKey(familyId, memberId, photoVersion);
  evictOtherVersionsForMember(familyId, memberId, key);
  memoryCache.set(key, dataUrl);

  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      pruneExcessLocalStorageEntries(storage);
      storage.setItem(key, dataUrl);
    } catch {
      // Handle QuotaExceededError cleanly: evict older avatar entries and retry once
      try {
        const avatarKeys: string[] = [];
        for (let i = 0; i < storage.length; i += 1) {
          const k = storage.key(i);
          if (k && k.startsWith(STORAGE_PREFIX) && k !== key) {
            avatarKeys.push(k);
          }
        }
        for (const k of avatarKeys) {
          storage.removeItem(k);
        }
        storage.setItem(key, dataUrl);
      } catch {
        // Memory cache still holds the avatar; never crash on storage quota
      }
    }
  }

  notifyCacheListeners();
}

export function evictMemberAvatarCache(familyId: string, memberId: string): void {
  if (!familyId || !memberId) return;
  evictOtherVersionsForMember(familyId, memberId);
  const prefix = memberKeyPrefix(familyId, memberId);
  for (const key of Array.from(inFlightRequests.keys())) {
    if (key.startsWith(prefix)) {
      inFlightRequests.delete(key);
    }
  }
  notifyCacheListeners();
}

export function fetchMemberAvatarOnce(
  familyId: string,
  memberId: string,
  photoVersion: number,
  fetcher: () => Promise<string | null>,
): Promise<string | null> {
  const cached = getCachedMemberAvatar(familyId, memberId, photoVersion);
  if (cached) {
    return Promise.resolve(cached);
  }

  const key = buildMemberAvatarCacheKey(familyId, memberId, photoVersion);
  const existingPromise = inFlightRequests.get(key);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = (async () => {
    try {
      const result = await fetcher();
      if (result && isValidAvatarJpegDataUrl(result)) {
        setCachedMemberAvatar(familyId, memberId, photoVersion, result);
        return result;
      }
      return null;
    } finally {
      inFlightRequests.delete(key);
    }
  })();

  inFlightRequests.set(key, promise);
  return promise;
}

export function clearAllMemberAvatarCaches(): void {
  memoryCache.clear();
  inFlightRequests.clear();
  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const k = storage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) {
          keysToRemove.push(k);
        }
      }
      for (const k of keysToRemove) {
        storage.removeItem(k);
      }
    } catch {
      // ignore
    }
  }
  notifyCacheListeners();
}
