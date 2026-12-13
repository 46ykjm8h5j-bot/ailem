import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import * as firebaseMod from "@/integrations/firebase/firebase";
import type { MemberRow } from "@/integrations/firebase/types";
import type { RoleType } from "@/features/profile/types";
import { FirebaseMessageRepository } from "./firebaseMessageRepository";
import { hasThreadUnread, sortThreadsForDisplay } from "./messagingLogic";
import type {
  RealMessageRepository,
  RealMessageThread,
  RealThreadPref,
  RealThreadRead,
} from "./types";

export interface UseFamilyMessagesOptions {
  familyId: string;
  memberId: string;
  memberRole: RoleType;
  members: readonly MemberRow[];
  guardianChildIds?: readonly string[];
  enabled: boolean;
  repository?: RealMessageRepository;
}

export interface FamilyMessagesState {
  repository: RealMessageRepository | null;
  threads: RealMessageThread[];
  threadsById: Record<string, RealMessageThread>;
  prefsByThreadId: Record<string, RealThreadPref>;
  myReadsByThreadId: Record<string, RealThreadRead>;
  unreadByThreadId: Record<string, boolean>;
  unreadThreadsCount: number;
  loading: boolean;
  recordLocalRead: (threadId: string, read: RealThreadRead) => void;
}

/**
 * Auth-gated live hook for family messaging threads, preferences, and unread indicators.
 * Keeps background listener count strictly bounded (3 total: family thread, direct threads, prefs)
 * and fetches read watermarks lazily only when a thread's latest message is from someone else.
 * Memoizes repository creation on primitive content keys so unstable caller arrays never churn listeners.
 */
export function useFamilyMessages(options: UseFamilyMessagesOptions): FamilyMessagesState {
  const {
    familyId,
    memberId,
    memberRole,
    members,
    guardianChildIds,
    enabled,
    repository: injectedRepo,
  } = options;

  const membersRef = useRef(members);
  membersRef.current = members;
  const guardianRef = useRef(guardianChildIds);
  guardianRef.current = guardianChildIds;

  const repository = useMemo<RealMessageRepository | null>(() => {
    if (injectedRepo) return injectedRepo;
    if (!enabled || !familyId || !memberId) return null;
    return new FirebaseMessageRepository({
      familyId,
      memberId,
      memberRole,
      members: membersRef.current,
      guardianChildIds: guardianRef.current ?? [],
    });
  }, [injectedRepo, enabled, familyId, memberId, memberRole]);

  useEffect(() => {
    if (repository instanceof FirebaseMessageRepository) {
      repository.updateContext(members, guardianChildIds ?? []);
    }
  }, [repository, members, guardianChildIds]);

  const [rawThreads, setRawThreads] = useState<RealMessageThread[]>([]);
  const [prefsByThreadId, setPrefsByThreadId] = useState<Record<string, RealThreadPref>>({});
  const [myReadsByThreadId, setMyReadsByThreadId] = useState<Record<string, RealThreadRead>>({});
  const [loading, setLoading] = useState<boolean>(Boolean(enabled && familyId && memberId));

  const checkedReadKeysRef = useRef<Set<string>>(new Set());

  // Reset state when family or member repository identity changes
  useEffect(() => {
    checkedReadKeysRef.current.clear();
    setRawThreads([]);
    setPrefsByThreadId({});
    setMyReadsByThreadId({});
    setLoading(Boolean(repository && enabled));
  }, [repository, enabled]);

  // Subscribe to live threads and threadPrefs
  useEffect(() => {
    if (!repository || !enabled) return;

    let alive = true;
    const unsubThreads = repository.subscribeThreads(
      (next) => {
        if (!alive) return;
        setRawThreads(next);
        setLoading(false);
      },
      () => {
        if (!alive) return;
        setLoading(false);
      },
    );

    const unsubPrefs = repository.subscribeThreadPrefs((next) => {
      if (!alive) return;
      setPrefsByThreadId(next);
    });

    return () => {
      alive = false;
      unsubThreads();
      unsubPrefs();
    };
  }, [repository, enabled]);

  // Lazily check my read watermark for threads whose latest message is from another member
  useEffect(() => {
    if (!enabled || !familyId || !memberId || injectedRepo) return;

    let cancelled = false;
    const toFetch = rawThreads.filter((th) => {
      const lm = th.lastMessage;
      if (!lm || lm.senderId === memberId) return false;
      const cacheKey = `${th.id}:${lm.id}`;
      return !checkedReadKeysRef.current.has(cacheKey);
    });

    if (toFetch.length === 0) return;

    for (const th of toFetch) {
      checkedReadKeysRef.current.add(`${th.id}:${th.lastMessage!.id}`);
    }

    void Promise.all(
      toFetch.map(async (th) => {
        try {
          const snap = await getDoc(
            doc(firebaseMod.db, "families", familyId, "threads", th.id, "reads", memberId),
          );
          if (cancelled || !snap.exists()) return null;
          const data = snap.data();
          const read: RealThreadRead = {
            memberId,
            lastReadAt: firebaseMod.tsToIsoRequired(data["last_read_at"]),
            lastReadMessageId:
              typeof data["last_read_message_id"] === "string"
                ? data["last_read_message_id"]
                : null,
          };
          return [th.id, read] as const;
        } catch {
          return null;
        }
      }),
    ).then((results) => {
      if (cancelled) return;
      const updates: Record<string, RealThreadRead> = {};
      for (const item of results) {
        if (item) {
          updates[item[0]] = item[1];
        }
      }
      if (Object.keys(updates).length > 0) {
        setMyReadsByThreadId((prev) => ({ ...prev, ...updates }));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [rawThreads, enabled, familyId, memberId, injectedRepo]);

  const recordLocalRead = useCallback((threadId: string, read: RealThreadRead) => {
    setMyReadsByThreadId((prev) => ({ ...prev, [threadId]: read }));
  }, []);

  const threads = useMemo(
    () => sortThreadsForDisplay(rawThreads, prefsByThreadId),
    [rawThreads, prefsByThreadId],
  );

  const threadsById = useMemo(() => {
    const map: Record<string, RealMessageThread> = {};
    for (const th of threads) {
      map[th.id] = th;
    }
    return map;
  }, [threads]);

  const unreadByThreadId = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const th of threads) {
      map[th.id] = hasThreadUnread(th, myReadsByThreadId[th.id], memberId);
    }
    return map;
  }, [threads, myReadsByThreadId, memberId]);

  const unreadThreadsCount = useMemo(() => {
    let count = 0;
    for (const th of threads) {
      if (unreadByThreadId[th.id] && !prefsByThreadId[th.id]?.muted) {
        count += 1;
      }
    }
    return count;
  }, [threads, unreadByThreadId, prefsByThreadId]);

  return {
    repository,
    threads,
    threadsById,
    prefsByThreadId,
    myReadsByThreadId,
    unreadByThreadId,
    unreadThreadsCount,
    loading,
    recordLocalRead,
  };
}
