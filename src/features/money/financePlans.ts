import {
  doc,
  runTransaction,
  getDocFromServer,
  type DocumentReference,
  type Transaction,
  type DocumentSnapshot,
  serverTimestamp,
  type Firestore,
  type DocumentData,
} from "firebase/firestore";
import { z } from "zod";
import {
  FINANCE_CATEGORIES,
  MAX_FINANCE_QEPIK,
  type BillRow,
  type Movement,
  type FinanceBill,
  type FinanceBudget,
  type FinanceGoal,
  type FinanceContribution,
} from "./financeModel";
import { billDueDate, billPaymentId, budgetId, financeMonthKey } from "./financeCalculations";
import type { FinanceAccess, Entry } from "./financeTransactions";

// Rules may see the competing commit before Firestore checks its version
// precondition. Retry only when a fresh, authorized read proves that race.
async function withVersionCheck(
  store: Firestore,
  watched: DocumentReference,
  apply: (tx: Transaction, before: DocumentSnapshot) => Promise<void>,
) {
  for (let attempt = 0; ; attempt++) {
    let seen: number | undefined;
    try {
      await runTransaction(store, async (tx) => {
        const before = await tx.get(watched);
        seen = before.exists() ? before.get("version") : 0;
        await apply(tx, before);
      });
      return;
    } catch (error) {
      if (
        attempt >= 2 ||
        seen === undefined ||
        (error as { code?: string })?.code !== "permission-denied"
      )
        throw error;
      const live = await getDocFromServer(watched);
      if ((live.exists() ? live.get("version") : 0) === seen) throw error;
    }
  }
}

export function financeRoot(a: FinanceAccess) {
  if (!a.memberId || !a.uid || !a.familyId || !["adult", "owner"].includes(a.role))
    throw Error("denied");
  return a.scope === "personal" ? "profiles/" + a.uid : "families/" + a.familyId;
}
export function editable(a: FinanceAccess, row: { createdBy: string }) {
  return a.scope === "personal" || a.role === "owner" || a.memberId === row.createdBy;
}
const amount = z.number().int().min(1).max(MAX_FINANCE_QEPIK);
const category = z.enum(FINANCE_CATEGORIES),
  name = z.string().trim().min(1).max(80);
const planSchemas = {
  financeBudgets: z.object({ category, limitQepik: amount, monthKey: z.string() }),
  financeBills: z.object({
    name,
    amountQepik: amount,
    dueDate: z.string(),
    category,
    recurrence: z.enum(["none", "monthly", "yearly"]),
    archived: z.boolean(),
  }),
  financeGoals: z.object({ name, targetQepik: amount, status: z.enum(["active", "closed"]) }),
};
export type PlanChange = { id: string; version: number } & (
  | {
      collection: "financeBudgets";
      fields: Pick<FinanceBudget, "category" | "monthKey" | "limitQepik"> | null;
    }
  | {
      collection: "financeBills";
      fields: Pick<
        FinanceBill,
        "name" | "amountQepik" | "category" | "dueDate" | "recurrence" | "archived"
      >;
    }
  | { collection: "financeGoals"; fields: Pick<FinanceGoal, "name" | "targetQepik" | "status"> }
);
function audit(a: FinanceAccess) {
  return {
    scope: a.scope,
    createdBy: a.memberId,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    version: 1,
  };
}
function checkEdit(a: FinanceAccess, row: DocumentData | undefined, version: number) {
  if (!row || row["version"] !== version) throw Error("conflict");
  if (!editable(a, { createdBy: row["createdBy"] })) throw Error("denied");
}
export async function savePlan(store: Firestore, a: FinanceAccess, change: PlanChange) {
  const target = doc(store, financeRoot(a), change.collection, change.id);
  const fields = change.fields && planSchemas[change.collection].parse(change.fields);
  if (fields && "dueDate" in fields) financeMonthKey(fields.dueDate);
  if (fields && "limitQepik" in fields && budgetId(fields.category, fields.monthKey) !== change.id)
    throw Error("invalid");
  await runTransaction(store, async (tx) => {
    const snap = await tx.get(target);
    if (!change.version && fields) {
      if (snap.exists()) {
        if (
          snap.get("version") === 1 &&
          snap.get("createdBy") === a.memberId &&
          Object.entries(fields).every(([k, v]) => snap.get(k) === v)
        )
          return;
        throw Error("conflict");
      }
      tx.set(target, { ...audit(a), ...fields });
      return;
    }
    checkEdit(a, snap.data(), change.version);
    if (!fields) tx.delete(target);
    else
      tx.update(target, { ...fields, updatedAt: serverTimestamp(), version: change.version + 1 });
  });
}

// The requested state is explicit: replaying a payment cannot toggle it off.
// A correction after undo can change the amount without creating a second row.
export async function setBillPaid(
  store: Firestore,
  a: FinanceAccess,
  bill: BillRow,
  month: string,
  previous: Entry | undefined,
  paid: boolean,
  amountQepik: number,
) {
  const root = financeRoot(a);
  const id = billPaymentId(bill.id, month);
  const target = doc(store, root, "financeTransactions", id);
  const due = billDueDate(bill, month);
  if (!due || !amount.safeParse(amountQepik).success) throw Error("invalid");
  await withVersionCheck(store, target, async (tx, snap) => {
    const parent = await tx.get(doc(store, root, "financeBills", bill.id));
    if (!parent.exists() || parent.get("version") !== bill.version || parent.get("archived"))
      throw Error("conflict");
    if (!snap.exists()) {
      if (!paid || previous) throw Error("conflict");
      tx.set(target, {
        ...audit(a),
        billId: bill.id,
        title: parent.get("name"),
        category: parent.get("category"),
        amountQepik,
        date: due,
        monthKey: month,
        type: "expense",
        voided: false,
        voidedAt: null,
        voidedBy: null,
      });
      return;
    }
    if (snap.get("billId") !== bill.id || snap.get("type") !== "expense") throw Error("conflict");
    if (snap.get("voided") === !paid) {
      if (paid && snap.get("amountQepik") !== amountQepik) throw Error("conflict");
      return;
    }
    if (!previous || previous.id !== id) throw Error("conflict");
    checkEdit(a, snap.data(), previous.version);
    tx.update(target, {
      ...(paid ? { amountQepik } : {}),
      voided: !paid,
      voidedBy: a.memberId,
      voidedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      version: previous.version + 1,
    });
  });
}

type Deposit = Pick<FinanceContribution, "date" | "kind" | "amountQepik">;
export type MovementChange = { goalId: string; id: string; version: number } & (
  { action: "save"; fields: Deposit } | { action: "void" | "restore" }
);
function signed(row: Deposit & { voided: boolean }) {
  return row.voided ? 0 : row.kind === "deposit" ? row.amountQepik : -row.amountQepik;
}
export async function saveMovement(store: Firestore, a: FinanceAccess, change: MovementChange) {
  const root = financeRoot(a);
  const goal = doc(store, root, "financeGoals", change.goalId);
  const target = doc(goal, "contributions", change.id);
  const progress = doc(store, root, "financeGoalBalances", change.goalId);
  await withVersionCheck(store, progress, async (tx, total) => {
    const parent = await tx.get(goal);
    const snap = await tx.get(target);

    if (parent.get("status") !== "active") throw Error("conflict");
    const old = snap.data() as Movement | undefined;
    const saved = total.exists() ? total.get("savedQepik") : 0;
    if (!Number.isSafeInteger(saved) || saved < 0 || (old && !total.exists()))
      throw Error("invalid");
    let delta: number;
    if (change.action === "save") {
      const { kind, amountQepik, date } = change.fields;
      amount.parse(amountQepik);
      const fields = { kind, amountQepik, date, monthKey: financeMonthKey(date) };
      if (change.version) {
        checkEdit(a, old, change.version);
        if (!old || old.voided) throw Error("conflict");
        tx.update(target, { ...fields, version: change.version + 1, updatedAt: serverTimestamp() });
      } else {
        if (old) {
          if (
            old.version === 1 &&
            old.createdBy === a.memberId &&
            old.date === date &&
            old.kind === kind &&
            old.amountQepik === amountQepik
          )
            return;
          throw Error("conflict");
        }
        tx.set(target, { ...audit(a), ...fields, voided: false, voidedAt: null, voidedBy: null });
      }
      delta = signed({ ...fields, voided: false }) - (old ? signed(old) : 0);
    } else {
      checkEdit(a, old, change.version);
      const voided = change.action === "void";
      if (!old || old.voided === voided) throw Error("conflict");
      delta = signed({ ...old, voided }) - signed(old);
      tx.update(target, {
        voided,
        voidedAt: serverTimestamp(),
        voidedBy: a.memberId,
        version: change.version + 1,
        updatedAt: serverTimestamp(),
      });
    }
    const next = saved + delta;
    if (!Number.isSafeInteger(next)) throw Error("invalid");
    if (next < 0) throw Error("insufficient");
    tx.set(progress, {
      savedQepik: next,
      contributionId: change.id,
      updatedAt: serverTimestamp(),
      version: total.exists() ? total.get("version") + 1 : 1,
    });
  });
}
