import { describe, it, expect } from "vitest";
import { formatMinor } from "@/lib/finance";
import {
  billDueDate,
  billOccurrence,
  billPaymentId,
  budgetId,
  budgetProgress,
  financeMonthKey,
  goalProgress,
  isFinanceAmount,
  monthBounds,
  monthSummary,
  parseFinanceAmount,
} from "@/features/money/financeCalculations";
import { MAX_FINANCE_QEPIK, FINANCE_MONTH_CAP } from "@/features/money/financeModel";

const period = { scope: "personal", monthKey: "2028-02" } as const;
const line = { ...period, id: "a", date: "2028-02-29", amountQepik: 500, voided: false };
const expense = { ...line, type: "expense", category: "groceries" } as const;
const income = { ...expense, id: "b", type: "income", amountQepik: 1200 } as const;
const deposit = { ...line, goalId: "g", kind: "deposit", amountQepik: 300 } as const;
const withdrawal = { ...deposit, id: "d", kind: "withdrawal", amountQepik: 175 } as const;
const budget = { ...period, category: "groceries", limitQepik: 100 } as const;
const bill = {
  scope: "personal",
  id: "b",
  dueDate: "2028-01-31",
  recurrence: "monthly",
  archived: false,
} as const;
const payment = { ...expense, id: billPaymentId(bill.id, period.monthKey), billId: bill.id };
describe("AZN in exact integer qəpik", () => {
  it.each(["az", "en", "ru", "tr"] as const)(
    "parses the exact maximum and rejects another qəpik in %s",
    (lang) => {
      for (const n of [1, 101, MAX_FINANCE_QEPIK, MAX_FINANCE_QEPIK + 1]) {
        const text = formatMinor(n, lang).replace("₼", "").trim();
        expect(parseFinanceAmount(text, lang)).toBe(n > MAX_FINANCE_QEPIK ? null : n);
      }
    },
  );
  it("rejects invalid single amounts without rounding", () => {
    for (const n of [NaN, 0, -1, 0.1, Infinity, Number.MAX_SAFE_INTEGER + 1])
      expect(isFinanceAmount(n)).toBe(false);
    for (const text of ["-1", "0.00", "1.005", "", "999999999999999999999"])
      expect(parseFinanceAmount(text, "en")).toBeNull();
    expect(() => monthSummary(period, [{ ...expense, amountQepik: 1.5 }])).toThrow();
    expect(() =>
      monthSummary(period, [], [{ ...deposit, amountQepik: MAX_FINANCE_QEPIK + 1 }]),
    ).toThrow();
  });
  it("counts all 1000 maximum entries exactly and signals an incomplete month", () => {
    const entries = Array.from({ length: FINANCE_MONTH_CAP }, (_, i) => ({
      ...expense,
      id: String(i),
      amountQepik: MAX_FINANCE_QEPIK,
    }));
    const summary = monthSummary(period, entries);
    expect(summary.expensesQepik).toBe(10_000_000_000_000);
    expect(summary.capReached).toBe(true);
    expect(() => monthSummary(period, entries, [deposit])).toThrow("finance_month_cap");
    expect(() => monthSummary(period, [expense, expense])).toThrow("duplicate_finance_document");
  });
  it("rejects unsafe carried totals and unsafe sums", () => {
    expect(() => goalProgress(period, "g", Number.MAX_SAFE_INTEGER + 1, [])).toThrow();
    expect(() => goalProgress(period, "g", Number.MAX_SAFE_INTEGER, [deposit])).toThrow();
  });
});
describe("Calendar months and scoped recorded totals", () => {
  it("uses local dates across year boundaries, including Gregorian century rules", () => {
    expect(financeMonthKey("2027-12-31")).toBe("2027-12");
    expect(financeMonthKey("2028-01-01")).toBe("2028-01");
    expect(monthBounds("2028-02")).toEqual({ first: "2028-02-01", last: "2028-02-29" });
    expect(monthBounds("2100-02").last).toBe("2100-02-28");
    expect(monthBounds("2000-02").last).toBe("2000-02-29");
    for (const day of ["2027-02-29", "2028-04-31", "2028-2-1", "2028-02-01Z", "0000-01-01"])
      expect(() => financeMonthKey(day)).toThrow();
    for (const m of ["2028-00", "2028-13", "0000-01", "2028-1"])
      expect(() => monthBounds(m)).toThrow();
    expect(() => monthSummary(period, [{ ...expense, date: "2028-03-01" }])).toThrow();
  });
  it("has no opening balance or implied activity for empty months", () => {
    expect(monthSummary(period, [])).toMatchObject({
      documents: 0,
      capReached: false,
      incomeQepik: 0,
      expensesQepik: 0,
      recordedQepik: 0,
      availableQepik: 0,
      setAsideQepik: 0,
    });
  });
  it("isolates month and scope, excludes voids and keeps savings outside income and expense", () => {
    const result = monthSummary(
      period,
      [
        expense,
        income,
        { ...expense, scope: "family" },
        { ...income, date: "2028-03-01", monthKey: "2028-03" },
        { ...expense, id: "x", voided: true },
      ],
      [deposit, withdrawal, { ...deposit, id: "z", voided: true }, { ...deposit, scope: "family" }],
    );
    expect(result).toMatchObject({
      incomeQepik: 1200,
      expensesQepik: 500,
      recordedQepik: 700,
      setAsideQepik: 125,
      availableQepik: 575,
      byCategory: { groceries: 500, housing: 0 },
    });
    expect(monthSummary(period, [expense]).recordedQepik).toBe(-500);
    expect(monthSummary(period, [], [withdrawal])).toMatchObject({
      recordedQepik: 0,
      availableQepik: 175,
      setAsideQepik: -175,
    });
  });
  it("applies the goal-specific net movement to a known subtotal and flags overdraws", () => {
    expect(
      goalProgress(period, "g", 25, [
        deposit,
        withdrawal,
        { ...deposit, goalId: "other" },
        { ...deposit, voided: true, id: "v" },
      ]),
    ).toMatchObject({ savedQepik: 150, overdrawn: false });
    expect(goalProgress(period, "g", 100, [withdrawal])).toMatchObject({
      savedQepik: 0,
      overdrawn: true,
    });
    expect(goalProgress(period, "g", 175, [withdrawal])).toMatchObject({
      savedQepik: 0,
      overdrawn: false,
    });
  });
  it("matches budget limits at both boundaries and ignores income and other categories", () => {
    expect(budgetId("groceries", "2028-02")).toBe("groceries_2028-02");
    for (const [spent, status] of [
      [0, "onTrack"],
      [79, "onTrack"],
      [80, "near"],
      [100, "near"],
      [101, "over"],
    ] as const) {
      const summary = monthSummary(period, [
        income,
        { ...expense, id: "rent", category: "housing" },
        ...(spent ? [{ ...expense, amountQepik: spent }] : []),
      ]);
      expect(budgetProgress(summary, budget)).toMatchObject({
        status,
        spentQepik: spent,
        remainingQepik: 100 - spent,
      });
    }
    const summary = monthSummary(period, []);
    expect(() => budgetProgress(summary, { ...budget, limitQepik: 0 })).toThrow();
    expect(() => budgetProgress(summary, { ...budget, scope: "family" })).toThrow();
  });
});
describe("Manual bill bookkeeping", () => {
  it("clamps each occurrence independently to the original day", () => {
    expect(billDueDate(bill, "2027-12")).toBeNull();
    expect(billDueDate(bill, "2028-01")).toBe("2028-01-31");
    expect(billDueDate(bill, "2028-02")).toBe("2028-02-29");
    expect(billDueDate(bill, "2028-03")).toBe("2028-03-31");
    expect(billDueDate(bill, "2029-02")).toBe("2029-02-28");
    expect(billDueDate(bill, "2029-04")).toBe("2029-04-30");
  });
  it("handles leap-day anniversaries, one-offs and archives", () => {
    const yearly = { ...bill, dueDate: "2028-02-29", recurrence: "yearly" } as const;
    expect(billDueDate(yearly, "2029-02")).toBe("2029-02-28");
    expect(billDueDate(yearly, "2032-02")).toBe("2032-02-29");
    expect(billDueDate(yearly, "2029-03")).toBeNull();
    expect(billDueDate({ ...bill, recurrence: "none" }, "2028-02")).toBeNull();
    expect(billDueDate({ ...bill, recurrence: "none" }, "2028-01")).toBe("2028-01-31");
    expect(billDueDate({ ...bill, archived: true }, "2028-02")).toBeNull();
  });
  it("uses inclusive seven-day status and the local due date", () => {
    for (const [today, status] of [
      ["2028-02-21", "upcoming"],
      ["2028-02-22", "dueSoon"],
      ["2028-02-29", "dueSoon"],
      ["2028-03-01", "overdue"],
    ] as const) {
      expect(billOccurrence(period, bill, today, [])).toMatchObject({
        status,
        occurrenceKey: "202802",
        paymentId: "bill_b_202802",
        paymentAction: "create",
      });
    }
  });
  it("derives paid, void and restore from a single scoped expense", () => {
    const today = "2028-02-01";
    expect(billOccurrence(period, bill, today, [payment])).toMatchObject({
      status: "paid",
      paymentAction: "void",
    });
    const undone = { ...payment, voided: true };
    expect(billOccurrence(period, bill, today, [undone])).toMatchObject({
      status: "upcoming",
      paymentAction: "restore",
    });
    expect(monthSummary(period, [undone]).expensesQepik).toBe(0);
    expect(
      billOccurrence(period, bill, today, [expense, { ...payment, scope: "family" }])
        ?.paymentAction,
    ).toBe("create");
    expect(billOccurrence(period, { ...bill, scope: "family" }, today, [])).toBeNull();
  });
});
