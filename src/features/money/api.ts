import { useCallback, useEffect, useRef, useState } from "react";
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import { auth, db, tsToIso, tsToIsoRequired } from "@/integrations/firebase/firebase";
import { MAX_SAFE_MINOR, currentPeriodForFrequency, effectiveRuleStartPeriod } from "./logic";
import type {
  AllowanceFrequency,
  AllowanceRule,
  AllowanceSplit,
  MoneyAccount,
  MoneyBucket,
  MoneyLedgerEntry,
  MoneyLedgerType,
  PurchaseRequest,
  PurchaseRequestKind,
  PurchaseRequestStatus,
  SavingsGoal,
  SettleAllowancesResult,
} from "./types";

function makeClientId(prefix: string): string {
  const raw =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
  // Never contain underscores so allowanceRule IDs satisfy `!ruleId.matches('.*_.*')`
  return `${prefix}${raw.slice(0, 20)}`;
}

async function postMoneyApi<T>(
  endpoint: string,
  payload: Record<string, unknown>,
): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  const user = auth.currentUser;
  if (!user) return { ok: false, error: "unauthorized" };
  let token: string;
  try {
    token = await user.getIdToken();
  } catch {
    return { ok: false, error: "unauthorized" };
  }

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return { ok: false, error: String(json["error"] ?? "money_action_failed") };
    }
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, error: "network_error" };
  }
}

export function addMoneyEntry(params: {
  familyId: string;
  childMemberId: string;
  type: MoneyLedgerType;
  bucket: MoneyBucket;
  amountMinor: number;
  note: string;
}) {
  return postMoneyApi<{ ok: true; entryId: string }>("/api/money/add-entry", params);
}

export function moveBetweenBuckets(params: {
  familyId: string;
  childMemberId: string;
  fromBucket: MoneyBucket;
  toBucket: MoneyBucket;
  amountMinor: number;
  note: string;
  title?: string;
}) {
  return postMoneyApi<{ ok: true; mode: "moved" | "pending_request"; requestId?: string }>(
    "/api/money/move",
    params,
  );
}

export function decidePurchaseRequest(params: {
  familyId: string;
  requestId: string;
  decision: "approved" | "declined";
  decisionNote: string;
}) {
  return postMoneyApi<{ ok: true; status: "approved" | "declined" }>(
    "/api/money/decide-request",
    params,
  );
}

export function settleAllowances(params: { familyId: string; childMemberId: string }) {
  return postMoneyApi<SettleAllowancesResult>("/api/money/settle-allowances", params);
}

export function reverseMoneyEntry(params: { familyId: string; entryId: string; note: string }) {
  return postMoneyApi<{ ok: true; reversalEntryId: string }>("/api/money/reverse-entry", params);
}

export function giveOutMoney(params: {
  familyId: string;
  childMemberId: string;
  recipient: string;
  amountMinor: number;
  note: string;
  mode?: "request" | "direct";
}) {
  return postMoneyApi<{ ok: true; mode: "direct" | "pending_request"; requestId?: string }>(
    "/api/money/give-out",
    params,
  );
}

export async function createPurchaseRequestClient(params: {
  familyId: string;
  childMemberId: string;
  title: string;
  amountMinor: number;
  note: string;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const title = params.title.trim().slice(0, 80);
  const note = params.note.trim().slice(0, 200);
  if (
    !title ||
    !Number.isSafeInteger(params.amountMinor) ||
    params.amountMinor <= 0 ||
    params.amountMinor > MAX_SAFE_MINOR
  ) {
    return { ok: false, error: "invalid_input" };
  }
  const id = makeClientId("req");
  try {
    await setDoc(doc(db, "families", params.familyId, "purchaseRequests", id), {
      childMemberId: params.childMemberId,
      kind: "purchase",
      title,
      amountMinor: params.amountMinor,
      note,
      fromBucket: "spend",
      toBucket: null,
      status: "pending",
      decidedBy: null,
      decisionNote: null,
      decidedAt: null,
      createdAt: serverTimestamp(),
    });
    return { ok: true, id };
  } catch {
    return { ok: false, error: "save_failed" };
  }
}

export async function cancelPurchaseRequestClient(params: {
  familyId: string;
  requestId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await updateDoc(doc(db, "families", params.familyId, "purchaseRequests", params.requestId), {
      status: "cancelled",
    });
    return { ok: true };
  } catch {
    return { ok: false, error: "save_failed" };
  }
}

export async function saveAllowanceRuleClient(params: {
  familyId: string;
  ruleId?: string;
  existingRule?: Pick<
    AllowanceRule,
    "frequency" | "startPeriod" | "lastSettledPeriod" | "createdAt"
  >;
  childMemberId: string;
  createdBy: string;
  amountMinor: number;
  frequency: AllowanceFrequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  split: AllowanceSplit;
  active: boolean;
  pausedUntilIso: string | null;
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const pausedTs = params.pausedUntilIso
    ? Timestamp.fromDate(new Date(`${params.pausedUntilIso}T00:00:00Z`))
    : null;
  const now = new Date();
  try {
    if (params.ruleId) {
      const freqChanged =
        params.existingRule !== undefined && params.existingRule.frequency !== params.frequency;
      const updatePayload: Record<string, unknown> = {
        amountMinor: params.amountMinor,
        frequency: params.frequency,
        dayOfWeek: params.frequency === "weekly" ? params.dayOfWeek : null,
        dayOfMonth: params.frequency === "monthly" ? params.dayOfMonth : null,
        split: {
          spendPct: params.split.spendPct,
          savePct: params.split.savePct,
          givePct: params.split.givePct,
        },
        active: params.active,
        pausedUntil: pausedTs,
        updatedAt: serverTimestamp(),
      };
      if (freqChanged) {
        updatePayload["startPeriod"] = currentPeriodForFrequency(params.frequency, now);
        updatePayload["lastSettledPeriod"] = null;
      } else if (params.existingRule) {
        updatePayload["startPeriod"] = effectiveRuleStartPeriod(params.existingRule, now);
      }
      await updateDoc(
        doc(db, "families", params.familyId, "allowanceRules", params.ruleId),
        updatePayload,
      );
      return { ok: true, id: params.ruleId };
    }
    const id = makeClientId("rule");
    await setDoc(doc(db, "families", params.familyId, "allowanceRules", id), {
      childMemberId: params.childMemberId,
      amountMinor: params.amountMinor,
      frequency: params.frequency,
      dayOfWeek: params.frequency === "weekly" ? params.dayOfWeek : null,
      dayOfMonth: params.frequency === "monthly" ? params.dayOfMonth : null,
      split: {
        spendPct: params.split.spendPct,
        savePct: params.split.savePct,
        givePct: params.split.givePct,
      },
      active: params.active,
      pausedUntil: pausedTs,
      createdBy: params.createdBy,
      startPeriod: currentPeriodForFrequency(params.frequency, now),
      lastSettledPeriod: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, id };
  } catch {
    return { ok: false, error: "save_failed" };
  }
}

export async function deleteAllowanceRuleClient(params: {
  familyId: string;
  ruleId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await deleteDoc(doc(db, "families", params.familyId, "allowanceRules", params.ruleId));
    return { ok: true };
  } catch {
    return { ok: false, error: "save_failed" };
  }
}

export async function saveSavingsGoalClient(params: {
  familyId: string;
  goalId?: string;
  childMemberId: string;
  title: string;
  targetMinor: number;
  savedMinor: number;
  bucket: "save" | "give";
}): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const title = params.title.trim().slice(0, 80);
  if (
    !title ||
    !Number.isSafeInteger(params.targetMinor) ||
    params.targetMinor <= 0 ||
    !Number.isSafeInteger(params.savedMinor) ||
    params.savedMinor < 0
  ) {
    return { ok: false, error: "invalid_input" };
  }
  try {
    if (params.goalId) {
      await updateDoc(doc(db, "families", params.familyId, "savingsGoals", params.goalId), {
        title,
        targetMinor: params.targetMinor,
        savedMinor: params.savedMinor,
        bucket: params.bucket,
        updatedAt: serverTimestamp(),
      });
      return { ok: true, id: params.goalId };
    }
    const id = makeClientId("goal");
    await setDoc(doc(db, "families", params.familyId, "savingsGoals", id), {
      childMemberId: params.childMemberId,
      title,
      targetMinor: params.targetMinor,
      savedMinor: params.savedMinor,
      bucket: params.bucket,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true, id };
  } catch {
    return { ok: false, error: "save_failed" };
  }
}

export async function deleteSavingsGoalClient(params: {
  familyId: string;
  goalId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await deleteDoc(doc(db, "families", params.familyId, "savingsGoals", params.goalId));
    return { ok: true };
  } catch {
    return { ok: false, error: "save_failed" };
  }
}

// ============================================================================
// Decoders
// ============================================================================

function decodeAccount(childMemberId: string, data?: Record<string, unknown>): MoneyAccount {
  if (!data) {
    return {
      childMemberId,
      currency: "AZN",
      spendMinor: 0,
      saveMinor: 0,
      giveMinor: 0,
      lastLedgerIds: [],
      createdAt: null,
      updatedAt: null,
    };
  }
  return {
    childMemberId,
    currency: "AZN",
    spendMinor: Number(data["spendMinor"] ?? 0),
    saveMinor: Number(data["saveMinor"] ?? 0),
    giveMinor: Number(data["giveMinor"] ?? 0),
    lastLedgerIds: Array.isArray(data["lastLedgerIds"]) ? (data["lastLedgerIds"] as string[]) : [],
    createdAt: tsToIso(data["createdAt"]),
    updatedAt: tsToIso(data["updatedAt"]),
  };
}

function decodeLedgerEntry(id: string, data: Record<string, unknown>): MoneyLedgerEntry {
  return {
    id,
    accountMemberId: String(data["accountMemberId"] ?? ""),
    bucket: (data["bucket"] as MoneyBucket) ?? "spend",
    type: (data["type"] as MoneyLedgerType) ?? "adjustment",
    amountMinor: Number(data["amountMinor"] ?? 0),
    note: String(data["note"] ?? ""),
    createdBy: String(data["createdBy"] ?? ""),
    createdAt: tsToIsoRequired(data["createdAt"]),
    relatedRequestId:
      typeof data["relatedRequestId"] === "string" ? data["relatedRequestId"] : null,
    reversalOf: typeof data["reversalOf"] === "string" ? data["reversalOf"] : null,
  };
}

function decodeAllowanceRule(id: string, data: Record<string, unknown>): AllowanceRule {
  const splitRaw = (data["split"] as Record<string, unknown> | undefined) ?? {};
  const frequency = (data["frequency"] as AllowanceFrequency) ?? "weekly";
  const lastSettledPeriod =
    typeof data["lastSettledPeriod"] === "string" ? data["lastSettledPeriod"] : null;
  const createdAt = tsToIsoRequired(data["createdAt"]);
  const startPeriod = effectiveRuleStartPeriod({
    frequency,
    startPeriod: typeof data["startPeriod"] === "string" ? data["startPeriod"] : null,
    lastSettledPeriod,
    createdAt,
  });
  return {
    id,
    childMemberId: String(data["childMemberId"] ?? ""),
    amountMinor: Number(data["amountMinor"] ?? 0),
    frequency,
    dayOfWeek:
      data["dayOfWeek"] === null || data["dayOfWeek"] === undefined
        ? null
        : Number(data["dayOfWeek"]),
    dayOfMonth:
      data["dayOfMonth"] === null || data["dayOfMonth"] === undefined
        ? null
        : Number(data["dayOfMonth"]),
    split: {
      spendPct: Number(splitRaw["spendPct"] ?? 70),
      savePct: Number(splitRaw["savePct"] ?? 20),
      givePct: Number(splitRaw["givePct"] ?? 10),
    },
    active: Boolean(data["active"]),
    pausedUntil: tsToIso(data["pausedUntil"]),
    createdBy: String(data["createdBy"] ?? ""),
    startPeriod,
    lastSettledPeriod,
    createdAt,
    updatedAt: tsToIsoRequired(data["updatedAt"]),
  };
}

function decodePurchaseRequest(id: string, data: Record<string, unknown>): PurchaseRequest {
  return {
    id,
    childMemberId: String(data["childMemberId"] ?? ""),
    kind: (data["kind"] as PurchaseRequestKind) ?? "purchase",
    title: String(data["title"] ?? ""),
    amountMinor: Number(data["amountMinor"] ?? 0),
    note: String(data["note"] ?? ""),
    fromBucket: (data["fromBucket"] as MoneyBucket | null) ?? null,
    toBucket: (data["toBucket"] as MoneyBucket | null) ?? null,
    status: (data["status"] as PurchaseRequestStatus) ?? "pending",
    decidedBy: typeof data["decidedBy"] === "string" ? data["decidedBy"] : null,
    decisionNote: typeof data["decisionNote"] === "string" ? data["decisionNote"] : null,
    decidedAt: tsToIso(data["decidedAt"]),
    createdAt: tsToIsoRequired(data["createdAt"]),
  };
}

function decodeSavingsGoal(id: string, data: Record<string, unknown>): SavingsGoal {
  return {
    id,
    childMemberId: String(data["childMemberId"] ?? ""),
    title: String(data["title"] ?? ""),
    targetMinor: Number(data["targetMinor"] ?? 0),
    savedMinor: Number(data["savedMinor"] ?? 0),
    bucket: data["bucket"] === "give" ? "give" : "save",
    createdAt: tsToIsoRequired(data["createdAt"]),
    updatedAt: tsToIsoRequired(data["updatedAt"]),
  };
}

// ============================================================================
// React Hooks (Online state, Pending Requests badge, Child & Adult data)
// ============================================================================

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    setOnline(navigator.onLine);
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return online;
}

export function usePendingMoneyRequestsCount(familyId: string, childIds: string[]): number {
  const scope = JSON.stringify([familyId, childIds]);
  const [badge, setBadge] = useState({ scope, count: 0 });
  useEffect(() => {
    if (!familyId || !childIds.length) return;
    const counts = new Map<string, number>();
    const stops = childIds.map((id) => {
      function update(count: number) {
        counts.set(id, count);
        setBadge({ scope, count: [...counts.values()].reduce((a, b) => a + b, 0) });
      }
      return onSnapshot(
        query(
          collection(db, "families", familyId, "purchaseRequests"),
          where("childMemberId", "==", id),
        ),
        { includeMetadataChanges: true },
        (snap) =>
          update(
            snap.metadata.fromCache
              ? 0
              : snap.docs.filter((d) => d.get("status") === "pending").length,
          ),
        () => update(0),
      );
    });
    return () => stops.forEach((stop) => stop());
  }, [scope, familyId, childIds]);
  return badge.scope === scope ? badge.count : 0;
}

export interface ChildMoneySnapshot {
  account: MoneyAccount;
  ledger: MoneyLedgerEntry[];
  rules: AllowanceRule[];
  requests: PurchaseRequest[];
  goals: SavingsGoal[];
  loading: boolean;
  error: string | null;
  refreshing: boolean;
  refresh: () => Promise<void>;
}

export function useChildMoneyData(
  familyId: string,
  childMemberId: string,
  enabled: boolean,
): ChildMoneySnapshot {
  const [account, setAccount] = useState<MoneyAccount>(() => decodeAccount(childMemberId));
  const [ledger, setLedger] = useState<MoneyLedgerEntry[]>([]);
  const [rules, setRules] = useState<AllowanceRule[]>([]);
  const [requests, setRequests] = useState<PurchaseRequest[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settledOnceRef = useRef<string>("");

  const loadAll = useCallback(
    async (opts?: { settle?: boolean; silent?: boolean }) => {
      if (!enabled || !familyId || !childMemberId) return;
      if (!opts?.silent) setRefreshing(true);
      try {
        if (opts?.settle && navigator.onLine) {
          await settleAllowances({ familyId, childMemberId }).catch(() => {});
        }
        const [accSnap, ledSnap, ruleSnap, reqSnap, goalSnap] = await Promise.all([
          getDoc(doc(db, "families", familyId, "moneyAccounts", childMemberId)),
          getDocs(
            query(
              collection(db, "families", familyId, "moneyLedger"),
              where("accountMemberId", "==", childMemberId),
            ),
          ),
          getDocs(
            query(
              collection(db, "families", familyId, "allowanceRules"),
              where("childMemberId", "==", childMemberId),
            ),
          ),
          getDocs(
            query(
              collection(db, "families", familyId, "purchaseRequests"),
              where("childMemberId", "==", childMemberId),
            ),
          ),
          getDocs(
            query(
              collection(db, "families", familyId, "savingsGoals"),
              where("childMemberId", "==", childMemberId),
            ),
          ),
        ]);
        setAccount(
          decodeAccount(
            childMemberId,
            accSnap.exists() ? (accSnap.data() as Record<string, unknown>) : undefined,
          ),
        );
        setLedger(
          ledSnap.docs
            .map((d) => decodeLedgerEntry(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
        );
        setRules(
          ruleSnap.docs.map((d) => decodeAllowanceRule(d.id, d.data() as Record<string, unknown>)),
        );
        setRequests(
          reqSnap.docs
            .map((d) => decodePurchaseRequest(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
        );
        setGoals(
          goalSnap.docs
            .map((d) => decodeSavingsGoal(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)),
        );
        setError(null);
      } catch {
        setError("load_failed");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [enabled, familyId, childMemberId],
  );

  useEffect(() => {
    if (!enabled || !familyId || !childMemberId) return;
    const key = `${familyId}:${childMemberId}`;
    const shouldSettle = settledOnceRef.current !== key;
    if (shouldSettle) settledOnceRef.current = key;
    setLoading(true);
    void loadAll({ settle: shouldSettle, silent: true });
  }, [enabled, familyId, childMemberId, loadAll]);

  const refresh = useCallback(async () => {
    await loadAll({ settle: true, silent: false });
  }, [loadAll]);

  return { account, ledger, rules, requests, goals, loading, error, refreshing, refresh };
}

export interface FamilyMoneySnapshot {
  accounts: Record<string, MoneyAccount>;
  ledgerByChild: Record<string, MoneyLedgerEntry[]>;
  rulesByChild: Record<string, AllowanceRule[]>;
  allRequests: PurchaseRequest[];
  goalsByChild: Record<string, SavingsGoal[]>;
  loading: boolean;
  refreshing: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

export function useAdultFamilyMoneyData(familyId: string, childIds: string[]): FamilyMoneySnapshot {
  const enabled = Boolean(familyId);
  const [accounts, setAccounts] = useState<Record<string, MoneyAccount>>({});
  const [ledgerByChild, setLedgerByChild] = useState<Record<string, MoneyLedgerEntry[]>>({});
  const [rulesByChild, setRulesByChild] = useState<Record<string, AllowanceRule[]>>({});
  const [allRequests, setAllRequests] = useState<PurchaseRequest[]>([]);
  const [goalsByChild, setGoalsByChild] = useState<Record<string, SavingsGoal[]>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const settledOnceRef = useRef<string>("");

  const loadAll = useCallback(
    async (opts?: { settle?: boolean; silent?: boolean }) => {
      if (!enabled || !familyId) return;
      if (!opts?.silent) setRefreshing(true);
      try {
        if (opts?.settle && navigator.onLine) {
          await Promise.all(
            childIds.map((childMemberId) =>
              settleAllowances({ familyId, childMemberId }).catch(() => {}),
            ),
          );
        }
        const scoped = async (name: string, field = "childMemberId") => {
          const results = await Promise.all(
            childIds.map((id) =>
              getDocsFromServer(
                query(collection(db, "families", familyId, name), where(field, "==", id)),
              ),
            ),
          );
          return { docs: results.flatMap((s) => s.docs) };
        };
        const [accounts, ledSnap, ruleSnap, reqSnap, goalSnap] = await Promise.all([
          Promise.all(
            childIds.map((id) =>
              getDocFromServer(doc(db, "families", familyId, "moneyAccounts", id)),
            ),
          ),
          scoped("moneyLedger", "accountMemberId"),
          scoped("allowanceRules"),
          scoped("purchaseRequests"),
          scoped("savingsGoals"),
        ]);
        const nextAcc: Record<string, MoneyAccount> = {};
        for (const d of accounts) {
          if (!d.exists()) continue;
          nextAcc[d.id] = decodeAccount(d.id, d.data() as Record<string, unknown>);
        }

        const nextLed: Record<string, MoneyLedgerEntry[]> = {};
        for (const d of ledSnap.docs) {
          const item = decodeLedgerEntry(d.id, d.data() as Record<string, unknown>);
          (nextLed[item.accountMemberId] ??= []).push(item);
        }
        for (const list of Object.values(nextLed)) {
          list.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
        }

        const nextRules: Record<string, AllowanceRule[]> = {};
        for (const d of ruleSnap.docs) {
          const item = decodeAllowanceRule(d.id, d.data() as Record<string, unknown>);
          (nextRules[item.childMemberId] ??= []).push(item);
        }

        const nextReqs = reqSnap.docs
          .map((d) => decodePurchaseRequest(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => {
            if (a.status === "pending" && b.status !== "pending") return -1;
            if (a.status !== "pending" && b.status === "pending") return 1;
            return Date.parse(b.createdAt) - Date.parse(a.createdAt);
          });

        const nextGoals: Record<string, SavingsGoal[]> = {};
        for (const d of goalSnap.docs) {
          const item = decodeSavingsGoal(d.id, d.data() as Record<string, unknown>);
          (nextGoals[item.childMemberId] ??= []).push(item);
        }

        setAccounts(nextAcc);
        setLedgerByChild(nextLed);
        setRulesByChild(nextRules);
        setAllRequests(nextReqs);
        setGoalsByChild(nextGoals);
        setError(null);
      } catch {
        setError("load_failed");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [enabled, familyId, childIds],
  );

  useEffect(() => {
    if (!enabled || !familyId) return;
    const shouldSettle = settledOnceRef.current !== familyId;
    if (shouldSettle) settledOnceRef.current = familyId;
    setLoading(true);
    void loadAll({ settle: shouldSettle, silent: true });
  }, [enabled, familyId, loadAll]);

  const refresh = useCallback(async () => {
    await loadAll({ settle: true, silent: false });
  }, [loadAll]);

  return {
    accounts,
    ledgerByChild,
    rulesByChild,
    allRequests,
    goalsByChild,
    loading,
    refreshing,
    error,
    refresh,
  };
}
