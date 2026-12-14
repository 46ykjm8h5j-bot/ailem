import { Temporal } from "@js-temporal/polyfill";
import type { Lang } from "@/i18n";
import { parseMinorInput } from "@/lib/finance";
import {
  FINANCE_CATEGORIES,
  FINANCE_MONTH_CAP,
  MAX_FINANCE_QEPIK,
  type FinanceScope,
  type FinanceTransaction,
  type FinanceBudget,
  type FinanceBill,
  type FinanceContribution,
  type FinanceCategory,
} from "./financeModel";

type Period = { scope: FinanceScope; monthKey: string };
type Line = Period & { id: string; date: string; amountQepik: number; voided: boolean };
type Transaction = Line & Pick<FinanceTransaction, "category" | "type" | "billId">;
type Contribution = Line & Pick<FinanceContribution, "kind"> & { goalId: string };
type Bill = Pick<FinanceBill, "scope" | "dueDate" | "recurrence" | "archived"> & { id: string };
type Budget = Pick<FinanceBudget, "scope" | "monthKey" | "category" | "limitQepik">;

export function isFinanceAmount(n: number) {
  return Number.isSafeInteger(n) && n >= 1 && n <= MAX_FINANCE_QEPIK;
}

export function parseFinanceAmount(input: string, lang: Lang): number | null {
  const n = parseMinorInput(input, lang);
  if (n === null || n < 1n || n > BigInt(MAX_FINANCE_QEPIK)) return null;
  const amount = Number(n);
  return isFinanceAmount(amount) ? amount : null;
}

function checked(n: number) {
  if (!Number.isSafeInteger(n)) throw new RangeError("unsafe_finance_total");
  return n;
}
function month(key: string) {
  if (!/^[0-9]{4}-(0[1-9]|1[0-2])$/.test(key) || key.startsWith("0000"))
    throw new RangeError("invalid_month");
  return Temporal.PlainYearMonth.from(key);
}
function calendarDay(date: string) {
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(date) || date.startsWith("0000"))
    throw new RangeError("invalid_date");
  return Temporal.PlainDate.from(date);
}

export function financeMonthKey(date: string) {
  calendarDay(date);
  return date.slice(0, 7);
}
export function monthBounds(key: string) {
  const m = month(key);
  return {
    first: m.toPlainDate({ day: 1 }).toString(),
    last: m.toPlainDate({ day: m.daysInMonth }).toString(),
  };
}

export function previousMonth(key: string) {
  const prior = month(key).subtract({ months: 1 });
  return prior.year > 0 ? prior.toString() : null;
}

export function budgetId(category: FinanceCategory, key: string) {
  month(key);
  return category + "_" + key;
}

function included(row: Line, p: Period) {
  if (row.scope !== p.scope || row.monthKey !== p.monthKey) return false;
  if (financeMonthKey(row.date) !== row.monthKey || !isFinanceAmount(row.amountQepik))
    throw new RangeError("invalid_finance_line");
  return true;
}

// Count all documents read, including voids. A full page cannot be assumed
// complete. Do not display its subtotal as a final monthly figure.
export function monthSummary(
  period: Period,
  transactions: readonly Transaction[],
  contributions: readonly Contribution[] = [],
) {
  month(period.monthKey);
  const seen = new Set<string>();
  function counted(path: string) {
    if (seen.has(path)) throw new Error("duplicate_finance_document");
    seen.add(path);
    if (seen.size > FINANCE_MONTH_CAP) throw new RangeError("finance_month_cap");
  }
  const byCategory = Object.fromEntries(FINANCE_CATEGORIES.map((c) => [c, 0])) as Record<
    FinanceCategory,
    number
  >;
  let incomeQepik = 0,
    expensesQepik = 0,
    setAsideQepik = 0;
  for (const t of transactions) {
    if (!included(t, period)) continue;
    counted("transactions/" + t.id);
    if (t.voided) continue;
    if (t.type === "income") incomeQepik = checked(incomeQepik + t.amountQepik);
    else {
      expensesQepik = checked(expensesQepik + t.amountQepik);
      byCategory[t.category] = checked(byCategory[t.category] + t.amountQepik);
    }
  }
  for (const c of contributions) {
    if (!included(c, period)) continue;
    counted("goals/" + c.goalId + "/" + c.id);
    if (c.voided) continue;
    setAsideQepik = checked(setAsideQepik + signedContribution(c));
  }
  const recordedQepik = checked(incomeQepik - expensesQepik);
  return {
    ...period,
    incomeQepik,
    expensesQepik,
    recordedQepik,
    byCategory,
    setAsideQepik,
    availableQepik: checked(recordedQepik - setAsideQepik),
    documents: seen.size,
    capReached: seen.size === FINANCE_MONTH_CAP,
  };
}

function signedContribution(c: Contribution) {
  return c.kind === "deposit" ? c.amountQepik : -c.amountQepik;
}

// Pass a verified prior goal subtotal when folding month-sized pages. A
// missing prior subtotal must never be presented as known lifetime progress.
export function goalProgress(
  period: Period,
  goalId: string,
  priorQepik: number,
  contributions: readonly Contribution[],
) {
  if (checked(priorQepik) < 0) throw new RangeError("invalid_goal_subtotal");
  const part = monthSummary(
    period,
    [],
    contributions.filter((c) => c.goalId === goalId),
  );
  const net = checked(priorQepik + part.setAsideQepik);
  return { savedQepik: Math.max(0, net), overdrawn: net < 0, capReached: part.capReached };
}

export function budgetProgress(summary: ReturnType<typeof monthSummary>, budget: Budget) {
  if (summary.monthKey !== budget.monthKey || summary.scope !== budget.scope)
    throw new Error("budget_scope_mismatch");
  const spentQepik = checked(summary.byCategory[budget.category]);
  const limit = budget.limitQepik;
  if (!isFinanceAmount(limit)) throw new RangeError("invalid_budget_limit");
  const status: "over" | "near" | "onTrack" =
    spentQepik > limit
      ? "over"
      : BigInt(spentQepik) * 5n >= BigInt(limit) * 4n
        ? "near"
        : "onTrack";
  return {
    spentQepik,
    remainingQepik: checked(limit - spentQepik),
    status,
    capReached: summary.capReached,
  };
}

export function billPaymentId(id: string, key: string) {
  month(key);
  return "bill_" + id + "_" + key.replace("-", "");
}

export function billDueDate(bill: Bill, key: string) {
  const m = month(key);
  const anchor = calendarDay(bill.dueDate);
  const first = bill.dueDate.slice(0, 7);
  if (
    bill.archived ||
    key < first ||
    (bill.recurrence === "none" && key !== first) ||
    (bill.recurrence === "yearly" && anchor.month !== m.month)
  )
    return null;
  return m.toPlainDate({ day: Math.min(anchor.day, m.daysInMonth) }).toString();
}

// Caller supplies today's local calendar date. A voided payment must be
// restored with a version check instead of creating another expense.
export function billOccurrence(
  period: Period,
  bill: Bill,
  today: string,
  transactions: readonly Transaction[],
) {
  if (period.scope !== bill.scope) return null;
  const dueDate = billDueDate(bill, period.monthKey);
  if (!dueDate) return null;
  const id = billPaymentId(bill.id, period.monthKey);
  const payment = transactions.find(
    (t) => t.id === id && included(t, period) && t.type === "expense" && t.billId === bill.id,
  );
  const days = calendarDay(today).until(calendarDay(dueDate)).days;
  const paid = payment !== undefined && !payment.voided;
  return {
    dueDate,
    occurrenceKey: period.monthKey.replace("-", ""),
    paymentId: id,
    status: (paid ? "paid" : days < 0 ? "overdue" : days <= 7 ? "dueSoon" : "upcoming") as
      "paid" | "overdue" | "dueSoon" | "upcoming",
    paymentAction: paid ? "void" : payment ? "restore" : "create",
  };
}
