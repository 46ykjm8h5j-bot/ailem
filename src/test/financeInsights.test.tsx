import { Timestamp } from "firebase/firestore";
import { cleanup, render, screen } from "@testing-library/react";
import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { I18nProvider, LANGUAGE_STORAGE_KEY, languages } from "@/i18n";
import { calculateInsights, type RecordedMonth } from "@/features/money/financeInsights";
import { monthSummary, previousMonth } from "@/features/money/financeCalculations";
import { RecordedInsights } from "@/features/money/RecordedInsights";
import type { Entry } from "@/features/money/financeTransactions";
import type { FinancePlans } from "@/features/money/financeModel";
import {
  buildCompactContextSnapshot,
  loadPermittedAylaContext,
} from "@/features/ayla/context.server";
const reads = vi.hoisted(() => ({ doc: vi.fn(), query: vi.fn() }));
vi.mock("@/features/ayla/firestoreRest.server", () => ({
  firestoreGetDoc: reads.doc,
  firestoreRunQuery: reads.query,
}));
const today = "2028-02-22";
const period = { scope: "personal", monthKey: "2028-02" } as const;
function make(): RecordedMonth {
  const stamp = Timestamp.fromMillis(0);
  const audit = { createdBy: "m", version: 1, createdAt: stamp, updatedAt: stamp };
  const item = {
    ...audit,
    title: "Recorded",
    voidedBy: null,
    voidedAt: null,
    ...period,
    type: "expense",
    voided: false,
    category: "housing",
    date: today,
    amountQepik: 8000,
  } as const;
  const rows: Entry[] = [
    { ...item, id: "a" },
    { ...item, id: "b", date: "2028-02-29", category: "transport", amountQepik: 2000 },
    { ...item, id: "income", type: "income", amountQepik: 90000 },
    { ...item, id: "void", voided: true },
    { ...item, id: "family", scope: "family" },
    {
      ...item,
      id: "bill_z_202802",
      billId: "z",
      voided: false,
      category: "transport",
      amountQepik: 1000,
    },
  ];
  const bill = {
    ...audit,
    amountQepik: 1000,
    category: "housing",
    scope: "personal",
    recurrence: "none",
    archived: false,
    dueDate: "2028-02-21",
  } as const;
  const plans: FinancePlans = {
    budgets: [
      { ...audit, id: "housing_2028-02", ...period, category: "housing", limitQepik: 10000 },
      { ...audit, id: "transport_2028-02", ...period, category: "transport", limitQepik: 2000 },
    ],
    goals: [
      {
        ...audit,
        id: "g",
        name: "Books",
        scope: "personal",
        status: "active",
        savedQepik: 123,
        targetQepik: 300,
      },
      {
        ...audit,
        id: "closed",
        savedQepik: 0,
        targetQepik: 100,
        scope: "personal",
        status: "closed",
        name: "Closed",
      },
    ],
    bills: [
      { ...bill, id: "x", name: "Water" },
      { ...bill, id: "y", name: "Rent", dueDate: "2028-02-29" },
      { ...bill, id: "z", name: "Already paid" },
    ],
    contributions: [],
  };
  return {
    status: "ready",
    rows,
    plans,
    totals: monthSummary(period, rows),
    previous: { expensesQepik: 10000, capReached: false },
  };
}
beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
      unobserve() {}
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  if (!("fonts" in document))
    Object.defineProperty(document, "fonts", {
      value: { ready: Promise.resolve() },
      configurable: true,
    });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
});
it("uses only the selected month's nonvoid expenses, local calendar days and qualifying plans", () => {
  const stats = calculateInsights(make(), today)!;
  expect(stats.breakdown).toEqual([
    { category: "housing", amount: 8000 },
    { category: "transport", amount: 3000 },
  ]);
  expect(stats.limits.map((x) => x.status)).toEqual(["near", "over"]);
  expect(stats.bills.map((x) => [x.status, x.name])).toEqual([
    ["overdue", "Water"],
    ["dueSoon", "Rent"],
  ]);
  expect(stats.goals.map((x) => x.name)).toEqual(["Books"]);
  expect(stats.trend).toHaveLength(29);
  expect(stats.trend[21]).toBe(9000);
  expect(stats.trend[28]).toBe(2000);
  expect(stats.changePercent).toBe(10);
  expect(stats.difference).toBe(1000);
  expect(previousMonth("2027-01")).toBe("2026-12");
  expect(previousMonth("0001-01")).toBeNull();
});
it("withholds incomplete results and avoids a fabricated percentage with insufficient data", () => {
  const data = make();
  data.previous = { expensesQepik: 20000, capReached: true };
  expect(calculateInsights(data, today)?.changePercent).toBeNull();
  data.previous.capReached = false;
  expect(calculateInsights(data, today)?.changePercent).toBe(-45);
  data.previous.expensesQepik = 0;
  expect(calculateInsights(data, today)?.changePercent).toBeNull();
  data.totals.capReached = true;
  expect(calculateInsights(data, today)).toBeNull();
});
it.each(["az", "en", "ru", "tr"] as const)(
  "labels calculated insights and empty states in %s",
  (lang) => {
    const t = languages[lang];
    localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
    const data = make();
    const page = render(
      <I18nProvider>
        <RecordedInsights today={today} data={data} />
      </I18nProvider>,
    );
    expect(screen.getByText(t["fin.insightSource"])).toBeInTheDocument();
    expect(screen.getByText(t["fin.calculated"])).toBeInTheDocument();
    expect(screen.queryByText(t["fin.insights"])).toBeNull();
    expect(screen.queryByText(t["sample.label"])).toBeNull();
    expect(screen.getByText(/Books/)).toBeInTheDocument();
    expect(screen.queryByText(/Already paid/)).toBeNull();
    expect(screen.getByText(/Water/)).toBeInTheDocument();
    data.rows = [];
    data.plans = { budgets: [], bills: [], goals: [], contributions: [] };
    data.totals = monthSummary(period, []);
    page.rerender(
      <I18nProvider>
        <RecordedInsights data={data} today={today} />
      </I18nProvider>,
    );
    expect(screen.getByText(t["fin.noInsights"])).toBeInTheDocument();
    expect(screen.getByText(t["fin.emptySpending"])).toBeInTheDocument();
  },
);
it("the actual Ayla context loader never fetches or emits manual finance or children's money", async () => {
  const d = {
    family_id: "f",
    role: "adult",
    status: "active",
    member_id: "m",
    display_name: "Test",
    financeTransactions: ["PRIVATE"],
    moneyAccounts: "PRIVATE",
    incomeQepik: 987654,
  };
  reads.doc.mockResolvedValue({ data: d });
  reads.query.mockImplementation(async (_p: string, key: string) =>
    key === "members" ? [{ id: "m", data: d }] : [],
  );
  const ctx = await loadPermittedAylaContext({ uid: "test", idToken: "synthetic" });
  expect(reads.doc.mock.calls.map((x) => x[0])).toEqual([
    "profiles/test",
    "families/f/memberByUid/test",
  ]);
  expect(new Set(reads.query.mock.calls.map((x) => x[1]))).toEqual(
    new Set(["members", "tasks", "events", "groceryLists", "groceryItems"]),
  );
  expect(JSON.stringify([ctx, buildCompactContextSnapshot(ctx)])).not.toMatch(
    /finance|moneyAccounts|PRIVATE|incomeQepik|987654/i,
  );
});
