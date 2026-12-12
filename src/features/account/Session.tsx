import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/integrations/firebase/firebase";

const SessionContext = createContext<{
  user: User | null;
  loading: boolean;
  recovery: boolean;
}>({
  user: null,
  loading: true,
  recovery: false,
});

export function AccountSession({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const identity = useRef<string | null | undefined>(undefined);
  const queryClient = useQueryClient();
  const router = useRouter();

  useEffect(() => {
    let alive = true;
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      if (!alive) return;
      const prevUid = identity.current;
      const nextUid = nextUser?.uid ?? null;
      identity.current = nextUid;
      if (prevUid !== undefined && prevUid !== null && prevUid !== nextUid) {
        void queryClient.cancelQueries(undefined, { silent: true }).catch(() => {});
        queryClient.clear();
        void router.invalidate();
      }
      setUser(nextUser);
      setLoading(false);
    });

    return () => {
      alive = false;
      unsubscribe();
    };
  }, [queryClient, router]);

  return (
    <SessionContext.Provider value={{ user, loading, recovery: false }}>
      {children}
    </SessionContext.Provider>
  );
}

export const useAccountSession = () => useContext(SessionContext);
