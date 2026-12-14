import { billOccurrence, budgetProgress, monthBounds } from "./financeCalculations";
import { FINANCE_CATEGORIES } from "./financeModel";
import type { MonthState } from "./financeTransactions";
export type RecordedMonth = Extract<MonthState, { status: "ready" }>;

export function calculateInsights({ totals, plans, rows, previous }: RecordedMonth, today: string) {
  if (totals.capReached) return null;
  const breakdown = FINANCE_CATEGORIES.map((category) => ({
    category,
    amount: totals.byCategory[category],
  }))
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const trend = Array<number>(Number(monthBounds(totals.monthKey).last.slice(-2))).fill(0);
  for (const row of rows) {
    if (
      row.voided ||
      row.type !== "expense" ||
      row.monthKey !== totals.monthKey ||
      row.scope !== totals.scope
    )
      continue;
    const day = Number(row.date.slice(-2)) - 1;
    const sum = trend[day]! + row.amountQepik;
    if (!Number.isSafeInteger(sum)) throw Error("invalid_daily_total");
    trend[day] = sum;
  }
  const limits = plans.budgets
    .map((b) => ({ ...budgetProgress(totals, b), category: b.category }))
    .filter((b) => b.status !== "onTrack");
  const goals = plans.goals.filter((g) => g.status === "active" && g.scope === totals.scope);
  const bills = plans.bills
    .flatMap((b) => {
      const occ = billOccurrence(totals, b, today, rows);
      return occ && (occ.status === "dueSoon" || occ.status === "overdue")
        ? [{ ...occ, name: b.name }]
        : [];
    })
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const base = previous?.expensesQepik;
  // Round only the displayed rate. Keep the difference in exact minor units.
  const difference =
    base && !previous?.capReached && breakdown.length ? totals.expensesQepik - base : null;
  const changePercent =
    difference !== null && base
      ? (Math.sign(difference) *
          Number((1000n * BigInt(Math.abs(difference)) + BigInt(base) / 2n) / BigInt(base))) /
        10
      : null;
  return {
    breakdown,
    trend,
    limits,
    goals,
    bills,
    difference,
    changePercent,
    previousCapped: previous?.capReached ?? false,
  };
}
