import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  where,
  type Firestore,
  type QueryDocumentSnapshot,
  type QueryConstraint,
} from "firebase/firestore";
import { z } from "zod";
import {
  FINANCE_CATEGORIES,
  FINANCE_MONTH_CAP,
  MAX_FINANCE_QEPIK,
  type FinanceScope,
  type FinanceTransaction,
  type FinancePlans,
  type BillRow,
  type BudgetRow,
  type GoalRow,
  type Movement,
} from "./financeModel";
import { financeRoot } from "./financePlans";
import { financeMonthKey, monthSummary, monthBounds, previousMonth } from "./financeCalculations";

export type FinanceAccess = {
  uid: string;
  familyId: string;
  memberId: string;
  role: "owner" | "adult";
  scope: FinanceScope;
};

export type Entry = FinanceTransaction & { id: string };
export type EntryDraft = Pick<
  FinanceTransaction,
  "type" | "date" | "title" | "category" | "amountQepik"
> & { note: string };
export type EntryChange =
  | { kind: "create"; id: string; draft: EntryDraft }
  | { kind: "edit"; id: string; version: number; draft: EntryDraft }
  | { kind: "void" | "restore"; id: string; version: number };

const draftSchema = z.object({
  type: z.enum(["expense", "income"]),
  amountQepik: z.number().int().min(1).max(MAX_FINANCE_QEPIK),
  category: z.enum(FINANCE_CATEGORIES),
  title: z.string().trim().min(1).max(80),
  note: z.string().max(300).default(""),
  date: z.string(),
});
const storedSchema = draftSchema.extend({
  scope: z.enum(["personal", "family"]),
  monthKey: z.string(),
  version: z.number().int().positive(),
  createdBy: z.string().min(1),
  voided: z.boolean(),
  billId: z.string().optional(),
  goalId: z.string().optional(),
});

export function canCorrect(access: FinanceAccess, entry: Entry) {
  return (
    entry.scope === access.scope &&
    (access.scope === "personal" || access.role === "owner" || entry.createdBy === access.memberId)
  );
}

function entries(store: Firestore, a: FinanceAccess) {
  if (!a.memberId || !a.uid || !a.familyId || !["adult", "owner"].includes(a.role))
    throw Error("denied");
  return a.scope === "personal"
    ? collection(store, "profiles", a.uid, "financeTransactions")
    : collection(store, "families", a.familyId, "financeTransactions");
}

function decode(id: string, raw: unknown, a: FinanceAccess): Entry {
  const row = storedSchema.parse(raw);
  if (row.scope !== a.scope || financeMonthKey(row.date) !== row.monthKey)
    throw Error("invalid_entry");
  return { ...(raw as FinanceTransaction), id };
}

export type MonthState =
  | { status: "loading" | "offline" | "denied" | "failed" }
  | {
      status: "ready";
      rows: Entry[];
      plans: FinancePlans;
      previous?: { expensesQepik: number; capReached: boolean } | null;
      totals: ReturnType<typeof monthSummary>;
    };

export function isDenied(error: unknown) {
  return (
    (error instanceof Error && error.message === "denied") ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error.code === "permission-denied" || error.code === "unauthenticated"))
  );
}

export function listenToMonth(
  store: Firestore,
  access: FinanceAccess,
  monthKey: string,
  emit: (state: MonthState) => void,
) {
  const root = financeRoot(access);
  const { first, last } = monthBounds(monthKey);
  const prior = previousMonth(monthKey);
  const monthly = [where("monthKey", "==", monthKey), orderBy("date", "desc")];
  type Slot = {
    path: string;
    capacity: number;
    docs?: QueryDocumentSnapshot[];
    cancel: () => void;
  };
  const slots: Slot[] = [];
  let stopped = false;
  let priorPage: QueryDocumentSnapshot[] | undefined;
  let previous: { expensesQepik: number; capReached: boolean } | null = null;
  function trim(count: number) {
    for (const slot of slots.splice(count)) slot.cancel();
  }
  function stop() {
    stopped = true;
    trim(0);
  }
  function fail(error: unknown) {
    if (stopped) return;
    stop();
    emit({ status: isDenied(error) ? "denied" : "failed" });
  }

  // A shared read allowance covers the entire selected view. Reuse each
  // subscription until its path or remaining capacity changes. Never query
  // transaction or contribution history outside the selected month.
  function reconcile() {
    if (stopped) return;
    let remaining = FINANCE_MONTH_CAP,
      index = 0;
    function take(path: string, ...constraints: QueryConstraint[]) {
      if (!remaining) return [];
      const slot = slots[index];
      if (!slot || slot.path !== path || slot.capacity !== remaining) {
        trim(index);
        const q = query(collection(store, root + "/" + path), ...constraints, limit(remaining));
        const next: Slot = { path, capacity: remaining, cancel: () => {} };
        slots.push(next);
        next.cancel = onSnapshot(
          q,
          { includeMetadataChanges: true },
          (snapshot) => {
            if (stopped || !slots.includes(next)) return;
            if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) {
              delete next.docs;
              emit({ status: navigator.onLine ? "loading" : "offline" });
              return;
            }
            next.docs = snapshot.docs;
            reconcile();
          },
          (error) => {
            if (slots.includes(next)) fail(error);
          },
        );
        emit({ status: "loading" });
        return null;
      }
      if (!slot.docs) return null;
      remaining -= slot.docs.length;
      index++;
      return slot.docs;
    }
    function scoped<T>(item: QueryDocumentSnapshot): T {
      if (item.get("scope") !== access.scope) throw Error("invalid_scope");
      return { ...item.data(), id: item.id } as T;
    }
    try {
      // One independent allowance for the comparison month. Only its
      // expense total and completeness flag leave this listener.

      if (prior) {
        const page = take(
          "financeTransactions",
          where("monthKey", "==", prior),
          orderBy("date", "desc"),
        );
        if (!page) return;
        if (page !== priorPage) {
          const { expensesQepik, capReached } = monthSummary(
            { scope: access.scope, monthKey: prior },
            page.map((d) => decode(d.id, d.data(), access)),
          );
          previous = { expensesQepik, capReached };
          priorPage = page;
        }
        remaining = FINANCE_MONTH_CAP;
      }
      const budgets = take("financeBudgets", where("monthKey", "==", monthKey));
      if (!budgets) return;

      // Only recurrence definitions can start before this month. Fetching
      // expired one-time bills would use up the cap for unrelated months.
      const active = where("archived", "==", false);
      const ending = where("dueDate", "<=", last);
      const once = take(
        "financeBills",
        active,
        where("recurrence", "==", "none"),
        where("dueDate", ">=", first),
        ending,
        orderBy("dueDate"),
      );
      if (!once) return;
      const recurring = take(
        "financeBills",
        active,
        where("recurrence", "in", ["monthly", "yearly"]),
        ending,
        orderBy("dueDate"),
      );
      if (!recurring) return;
      const bills = [...once, ...recurring];
      const goals = take("financeGoals");
      if (!goals) return;
      const balances = goals.length ? take("financeGoalBalances") : [];
      if (!balances) return;
      const saved = new Map(balances.map((d) => [d.id, d.get("savedQepik") as number]));
      const plans: FinancePlans = {
        budgets: budgets.map((item) => scoped<BudgetRow>(item)),
        bills: bills.map((item) => scoped<BillRow>(item)),
        goals: goals.map((item) => {
          const savedQepik = saved.get(item.id) ?? 0;
          if (!Number.isSafeInteger(savedQepik) || savedQepik < 0) throw Error("invalid_progress");
          return { ...scoped<GoalRow>(item), savedQepik };
        }),
        contributions: [],
      };
      for (const goal of goals) {
        const docs = take("financeGoals/" + goal.id + "/contributions", ...monthly);
        if (!docs) return;
        for (const item of docs)
          plans.contributions.push({ ...scoped<Movement>(item), goalId: goal.id });
      }
      const transactions = take("financeTransactions", ...monthly);
      if (!transactions) return;
      trim(index);
      const rows = transactions.map((item) => decode(item.id, item.data(), access));
      const totals = monthSummary({ scope: access.scope, monthKey }, rows, plans.contributions);
      emit({
        status: "ready",
        rows,
        plans,
        previous,
        totals: { ...totals, capReached: remaining === 0 },
      });
    } catch (error) {
      fail(error);
    }
  }
  reconcile();
  return stop;
}

// Generate the key once in the sheet opener. Even an ambiguous network retry
// uses that same key. Compare the version the user saw on every SDK retry.
export async function commitEntry(store: Firestore, a: FinanceAccess, change: EntryChange) {
  const target = doc(entries(store, a), change.id);
  const fields = "draft" in change ? draftSchema.parse(change.draft) : null;
  const values = fields && { ...fields, monthKey: financeMonthKey(fields.date) };
  await runTransaction(store, async (transaction) => {
    const snapshot = await transaction.get(target);
    if (change.kind === "create" && values) {
      if (snapshot.exists()) {
        const row = decode(snapshot.id, snapshot.data(), a);
        if (
          row.version === 1 &&
          row.createdBy === a.memberId &&
          !row.voided &&
          Object.entries(values).every(([key, value]) => snapshot.get(key) === value)
        )
          return;
        throw Error("conflict");
      }
      transaction.set(target, {
        ...values,
        scope: a.scope,
        createdBy: a.memberId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        version: 1,
        voided: false,
        voidedBy: null,
        voidedAt: null,
      });
      return;
    }
    if (change.kind === "create" || !snapshot.exists()) throw Error("conflict");
    const row = decode(snapshot.id, snapshot.data(), a);
    if (!canCorrect(a, row)) throw Error("denied");
    if (row.version !== change.version || row.voided !== (change.kind === "restore"))
      throw Error("conflict");
    const audit = { version: row.version + 1, updatedAt: serverTimestamp() };
    if (change.kind === "edit" && values) {
      if (row.billId && (values.type !== "expense" || values.monthKey !== row.monthKey))
        throw Error("invalid_entry");
      transaction.update(target, { ...values, ...audit });
    } else {
      transaction.update(target, {
        ...audit,
        voided: change.kind === "void",
        voidedBy: a.memberId,
        voidedAt: serverTimestamp(),
      });
    }
  });
}
