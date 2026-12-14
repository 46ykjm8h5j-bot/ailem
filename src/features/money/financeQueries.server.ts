// Deliberately has no route, provider dependency or Ayla import.
// The caller supplies a Firebase ID token, never a trusted role or UID.
import type { Auth } from "firebase-admin/auth";
import type { Firestore, DocumentReference, Transaction, Query } from "firebase-admin/firestore";
import { z } from "zod";
import {
  billDueDate,
  billPaymentId,
  budgetId,
  isFinanceAmount,
  monthBounds,
} from "./financeCalculations";
import {
  FINANCE_CATEGORIES,
  FINANCE_MONTH_CAP,
  type FinanceCategory,
  type FinanceBill,
} from "./financeModel";

const id = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const scopeSchema = z.discriminatedUnion("scope", [
  z.object({ scope: z.literal("personal") }).strict(),
  z.object({ scope: z.literal("family"), familyId: id }).strict(),
  z.object({ scope: z.literal("child"), familyId: id, childMemberId: id }).strict(),
]);
type Scope = z.infer<typeof scopeSchema>;
type AdultScope = Exclude<Scope, { scope: "child" }>;
type Services = { db: Firestore; auth: Pick<Auth, "verifyIdToken"> };
function check(valid: unknown): asserts valid {
  if (!valid) throw Error("forbidden");
}
function safe(n: number) {
  if (!Number.isSafeInteger(n)) throw Error("invalid_amount");
  return n;
}
function amount(n: number) {
  if (!isFinanceAmount(n)) throw Error("invalid_amount");
  return n;
}
function label(value: unknown) {
  if (typeof value !== "string" || !value.trim()) throw Error("invalid_name");
  return value;
}
function category(value: unknown) {
  return z.enum(FINANCE_CATEGORIES).parse(value);
}

type Read = {
  root: DocumentReference;
  tx: Transaction;
  page: (q: Query) => Promise<FirebaseFirestore.QueryDocumentSnapshot[]>;
};
async function authorized<T>(
  { auth, db }: Services,
  token: string,
  request: Scope,
  allowChild: boolean,
  read: (context: Read) => Promise<T>,
) {
  const parsed = scopeSchema.safeParse(request);
  check(parsed.success);
  const scope = parsed.data;
  check(scope.scope !== "child" || allowChild);
  const claims = await auth.verifyIdToken(token, true).catch(() => null);
  check(claims?.email_verified && id.safeParse(claims.uid).success);
  const uid = claims.uid;
  return db.runTransaction(
    async (tx) => {
      const profile = db.collection("profiles").doc(uid);
      const familyId = (await tx.get(profile)).get("family_id");
      check(
        id.safeParse(familyId).success &&
          (scope.scope === "personal" || scope.familyId === familyId),
      );
      const family = db.collection("families").doc(familyId);
      check((await tx.get(family)).exists);
      for (const path of [
        "accountClosures/" + uid,
        "familyClosures/" + familyId,
        ...(scope.scope === "personal" ? ["financeDepartures/" + uid] : []),
      ])
        check(!(await tx.get(db.doc(path))).exists);
      const active = async (user: string, roles: string[]) => {
        const index = await tx.get(family.collection("memberByUid").doc(user));
        const memberId = index.get("member_id");
        check(
          index.get("status") === "active" &&
            index.get("user_id") === user &&
            index.get("family_id") === familyId &&
            roles.includes(index.get("role")) &&
            id.safeParse(memberId).success,
        );
        const member = await tx.get(family.collection("members").doc(memberId));
        check(
          member.get("user_id") === user &&
            member.get("family_id") === familyId &&
            member.get("status") === "active" &&
            member.get("role") === index.get("role"),
        );
        return memberId as string;
      };
      const actor = await active(uid, ["owner", "adult"]);
      if (scope.scope === "child") {
        const target = scope.childMemberId;
        const pair = await tx.get(family.collection("guardians").doc(actor + "_" + target));
        check(
          pair.get("guardian_member_id") === actor &&
            pair.get("child_member_id") === target &&
            id.safeParse(pair.get("assigned_by")).success &&
            pair.get("assigned_by") !== uid,
        );
        const childUid = (await tx.get(family.collection("members").doc(target))).get("user_id");
        check(
          id.safeParse(childUid).success &&
            !(await tx.get(db.collection("accountClosures").doc(childUid))).exists,
        );
        check((await active(childUid, ["child", "teen"])) === target);
      }
      let remaining = FINANCE_MONTH_CAP;
      const page = async (q: Query) => {
        const snapshot = await tx.get(q.limit(remaining));
        remaining -= snapshot.size;
        if (!remaining) throw Error("finance_month_cap");
        return snapshot.docs;
      };
      return read({ tx, root: scope.scope === "personal" ? profile : family, page });
    },
    { readOnly: true },
  );
}

async function spending({ root, page }: Read, monthKey: string) {
  monthBounds(monthKey);
  const expenses = await page(
    root
      .collection("financeTransactions")
      .where("monthKey", "==", monthKey)
      .where("type", "==", "expense")
      .select("category", "amountQepik", "voided"),
  );
  const totals = new Map<
    FinanceCategory,
    { category: FinanceCategory; totalQepik: number; count: number }
  >();
  for (const row of expenses) {
    if (row.get("voided") !== false) continue;
    const key = category(row.get("category"));
    const total = totals.get(key) ?? { category: key, totalQepik: 0, count: 0 };
    total.totalQepik = safe(total.totalQepik + amount(row.get("amountQepik")));
    total.count++;
    totals.set(key, total);
  }
  return totals;
}

export function spendingByCategory(
  services: Services,
  token: string,
  scope: AdultScope,
  monthKey: string,
) {
  return authorized(services, token, scope, false, async (ctx) => ({
    monthKey,
    categories: [...(await spending(ctx, monthKey)).values()],
  }));
}
export function budgetRemaining(
  services: Services,
  token: string,
  scope: AdultScope,
  monthKey: string,
  key: FinanceCategory,
) {
  return authorized(services, token, scope, false, async ({ root, page }) => {
    const path = budgetId(category(key), monthKey);
    const [budget] = await page(
      root
        .collection("financeBudgets")
        .where("monthKey", "==", monthKey)
        .where("category", "==", key)
        .select("limitQepik"),
    );
    if (!budget || budget.id !== path) return null;
    const rows = await page(
      root
        .collection("financeTransactions")
        .where("monthKey", "==", monthKey)
        .where("type", "==", "expense")
        .where("category", "==", key)
        .select("amountQepik", "voided"),
    );
    let remainingQepik = amount(budget.get("limitQepik"));
    for (const r of rows)
      if (r.get("voided") === false)
        remainingQepik = safe(remainingQepik - amount(r.get("amountQepik")));
    return { monthKey, category: key, remainingQepik };
  });
}
export function nextBillsDue(
  services: Services,
  token: string,
  scope: AdultScope,
  monthKey: string,
) {
  return authorized(services, token, scope, false, async ({ root, page }) => {
    const { first, last } = monthBounds(monthKey);
    const bills = root
      .collection("financeBills")
      .where("archived", "==", false)
      .where("dueDate", "<=", last)
      .select("dueDate", "recurrence", "name", "amountQepik");
    const schedules = [
      ...(await page(bills.where("recurrence", "==", "none").where("dueDate", ">=", first))),
      ...(await page(bills.where("recurrence", "in", ["monthly", "yearly"]))),
    ];
    const expenses = await page(
      root
        .collection("financeTransactions")
        .where("monthKey", "==", monthKey)
        .where("type", "==", "expense")
        .select("billId", "voided"),
    );
    const paid = new Set(
      expenses
        .filter(
          (e) =>
            e.get("billId") &&
            e.get("voided") === false &&
            e.id === billPaymentId(e.get("billId"), monthKey),
        )
        .map((e) => e.get("billId")),
    );
    return schedules
      .flatMap((b) => {
        if (paid.has(b.id)) return [];
        const dueDate = billDueDate(
          {
            id: b.id,
            scope: scope.scope,
            dueDate: b.get("dueDate"),
            recurrence: b.get("recurrence") as FinanceBill["recurrence"],
            archived: false,
          },
          monthKey,
        );
        return dueDate
          ? [{ name: label(b.get("name")), dueDate, amountQepik: amount(b.get("amountQepik")) }]
          : [];
      })
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  });
}
export function savingsProgress(services: Services, token: string, scope: Scope) {
  // Capture the strict scope once so a mutable request cannot switch targets
  // between the authorization checks and the read.
  const parsed = scopeSchema.safeParse(scope);
  if (!parsed.success) return Promise.reject(Error("forbidden"));
  const target = parsed.data;
  return authorized(services, token, target, true, async ({ root, page }) => {
    if (target.scope === "child") {
      const goals = await page(
        root
          .collection("savingsGoals")
          .where("childMemberId", "==", target.childMemberId)
          .select("title", "savedMinor", "targetMinor"),
      );
      return goals.map((g) => ({
        name: label(g.get("title")),
        savedQepik: safe(g.get("savedMinor")),
        targetQepik: safe(g.get("targetMinor")),
      }));
    }
    const goals = await page(
      root.collection("financeGoals").where("status", "==", "active").select("name", "targetQepik"),
    );
    if (!goals.length) return [];
    const balances = await page(root.collection("financeGoalBalances").select("savedQepik"));
    const progress = new Map(balances.map((b) => [b.id, safe(b.get("savedQepik"))]));
    return goals.map((g) => ({
      name: label(g.get("name")),
      savedQepik: progress.get(g.id) ?? 0,
      targetQepik: amount(g.get("targetQepik")),
    }));
  });
}
