import { useEffect, useRef, useState, type ReactNode, type ComponentProps } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw, Plus, Trash2 } from "lucide-react";
import { collection, limit, onSnapshot, query, where } from "firebase/firestore";
import { db, handleFirestoreError, OperationType } from "@/integrations/firebase/firebase";
import { Button, Checkbox, IconButton, Skeleton } from "@/components/ailem/primitives";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { useT } from "@/i18n";
import { organizerAction } from "./functions";
import type { Action } from "./schemas";

export function RecordCheckbox(props: ComponentProps<typeof Checkbox>) {
  return (
    <div className="min-w-0 [&_button]:max-w-full [&_button>span:first-child]:shrink-0 [&_button>span:last-child]:min-w-0 [&_button>span:last-child]:break-words [&_button>span:last-child]:[overflow-wrap:anywhere]">
      <Checkbox {...props} />
    </div>
  );
}

export function useOrganizerAction(familyId: string) {
  const qc = useQueryClient();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<"save" | "invalid" | "forbidden" | null>(null);

  const run = async (action: Action, id: string, payload: unknown, onSaved?: () => void) => {
    if (busy.current) return false;
    busy.current = true;
    setPending(true);
    setError(null);
    try {
      const r = await organizerAction({ familyId, action, id, payload });
      if (!r.ok) {
        setError(
          r.error === "forbidden" ? "forbidden" : r.error === "invalid" ? "invalid" : "save",
        );
        return false;
      }
      await qc.invalidateQueries({ queryKey: ["organizer"] });
      onSaved?.();
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setError(msg.includes("permission-denied") ? "forbidden" : "save");
      return false;
    } finally {
      busy.current = false;
      setPending(false);
    }
  };

  return { run, pending, error, setError };
}

export function useLiveFamily(familyId: string, userId: string) {
  const qc = useQueryClient();

  useEffect(() => {
    if (!familyId || !userId) return;
    let alive = true;
    const refresh = () => {
      if (!alive || !familyId || !userId) return;
      void qc.invalidateQueries({ queryKey: ["organizer", userId] });
      void qc.invalidateQueries({ queryKey: ["account", "shell"] });
    };

    let initTasksFamily = true;
    let initTasksOwn = true;
    let initItems = true;

    const unsubTasksFamily = onSnapshot(
      query(
        collection(db, "families", familyId, "tasks"),
        where("visibility", "==", "family"),
        limit(50),
      ),
      () => {
        if (initTasksFamily) {
          initTasksFamily = false;
          return;
        }
        refresh();
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `families/${familyId}/tasks`);
      },
    );

    const unsubTasksOwn = onSnapshot(
      query(
        collection(db, "families", familyId, "tasks"),
        where("created_by", "==", userId),
        limit(50),
      ),
      () => {
        if (initTasksOwn) {
          initTasksOwn = false;
          return;
        }
        refresh();
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `families/${familyId}/tasks`);
      },
    );

    const unsubItems = onSnapshot(
      query(collection(db, "families", familyId, "groceryItems"), limit(100)),
      () => {
        if (initItems) {
          initItems = false;
          return;
        }
        refresh();
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `families/${familyId}/groceryItems`);
      },
    );

    const visible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", refresh);
    window.addEventListener("online", refresh);
    document.addEventListener("visibilitychange", visible);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, 30000);

    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("online", refresh);
      document.removeEventListener("visibilitychange", visible);
      unsubTasksFamily();
      unsubTasksOwn();
      unsubItems();
    };
  }, [familyId, userId, qc]);
}

export function ErrorNotice({ error, onRetry }: { error?: string | null; onRetry?: () => void }) {
  const { t } = useT();
  if (!error) return null;
  return (
    <div role="alert" className="my-3 rounded-2xl bg-pastel-peach p-3 text-sm text-ink">
      <p>
        {t(
          error === "invalid"
            ? "m2.error.invalid"
            : error === "forbidden"
              ? "m2.error.forbidden"
              : error === "save"
                ? "m2.error.save"
                : "m2.error",
        )}
      </p>
      {onRetry && (
        <Button variant="soft" className="mt-2" onClick={onRetry}>
          {t("m2.retry")}
        </Button>
      )}
    </div>
  );
}

export function LoadingRows() {
  return (
    <div className="flex flex-col gap-3 py-5">
      <Skeleton className="h-16" />
      <Skeleton className="h-16" />
      <Skeleton className="h-16" />
    </div>
  );
}

export function SectionHeader({
  title,
  onAdd,
  onRefresh,
}: {
  title: string;
  onAdd?: () => void;
  onRefresh?: () => void;
}) {
  const { t } = useT();
  return (
    <div className="mb-5 flex items-center justify-between gap-2">
      <h1 className="min-w-0 break-words text-[26px] font-extrabold text-ink">{title}</h1>
      <div className="flex shrink-0 gap-2">
        {onRefresh && <IconButton icon={RefreshCw} label={t("m2.refresh")} onClick={onRefresh} />}{" "}
        {onAdd && <IconButton icon={Plus} label={t("m2.quickAdd")} onClick={onAdd} />}
      </div>
    </div>
  );
}

export function SelectField({
  label,
  value,
  onChange,
  children,
  disabled = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <label className="flex flex-col gap-2 text-sm font-semibold text-ink">
      {label}
      <select
        aria-label={label}
        className="min-h-14 w-full rounded-full bg-surface px-4 text-base font-medium text-ink"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
      >
        {children}
      </select>
    </label>
  );
}

export function DeleteConfirmation({
  open,
  onClose,
  onDelete,
  pending,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onDelete: () => void;
  pending: boolean;
  children?: ReactNode;
}) {
  const { t } = useT();
  return (
    <BottomSheet open={open} onClose={onClose} label={t("m2.confirmDelete")}>
      <h2 className="mb-5 text-xl font-bold text-ink">{t("m2.confirmDelete")}</h2>
      {children}
      <div className="mt-5 flex flex-wrap gap-3">
        <Button icon={Trash2} disabled={pending} onClick={onDelete}>
          {t("m2.delete")}
        </Button>
        <Button variant="soft" disabled={pending} onClick={onClose}>
          {t("m2.cancel")}
        </Button>
      </div>
    </BottomSheet>
  );
}
