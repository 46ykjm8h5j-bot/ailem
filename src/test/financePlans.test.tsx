import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { I18nProvider, LANGUAGE_STORAGE_KEY, languages, type Lang } from "@/i18n";
import { PlanSections } from "@/features/money/PlanSections";
import type { BillRow, GoalRow, FinancePlans } from "@/features/money/financeModel";
import { monthSummary } from "@/features/money/financeCalculations";
import type { Entry, FinanceAccess } from "@/features/money/financeTransactions";
const mocks = vi.hoisted(() => ({ plan: vi.fn(), paid: vi.fn(), movement: vi.fn() }));
vi.mock("@/integrations/firebase/firebase", () => ({ db: {} }));
vi.mock("@/features/money/financePlans", async (original) => ({
  ...(await original<typeof import("@/features/money/financePlans")>()),
  savePlan: mocks.plan,
  setBillPaid: mocks.paid,
  saveMovement: mocks.movement,
}));
vi.mock("@/components/ailem/BottomSheet", () => ({
  BottomSheet: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
}));
vi.mock("@/components/ailem/MoneyAmount", () => ({
  MoneyAmount: ({ amount }: { amount: number }) => <span>{amount}</span>,
}));
const access: FinanceAccess = {
  uid: "alex",
  memberId: "m1",
  familyId: "f",
  scope: "family",
  role: "adult",
};
const t = languages.en;
const bill = {
  scope: "family",
  createdBy: "m2",
  version: 1,
  id: "b",
  name: "Water",
  amountQepik: 5400,
  category: "housing",
  archived: false,
  recurrence: "monthly",
  dueDate: "2027-01-31",
} as BillRow;
const goal = {
  scope: "family",
  createdBy: "m2",
  version: 1,
  id: "g",
  name: "Books",
  targetQepik: 3200,
  savedQepik: 500,
  status: "active",
} as GoalRow;
function mount(plans: Partial<FinancePlans> = {}, rows: Entry[] = [], lang: Lang = "en") {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  const onSaved = vi.fn(),
    onDenied = vi.fn();
  const totals = monthSummary({ scope: "family", monthKey: "2027-02" }, rows);
  render(
    <I18nProvider>
      <PlanSections
        access={access}
        today="2027-02-01"
        author={(id) => id}
        onSaved={onSaved}
        onDenied={onDenied}
        data={{
          status: "ready",
          totals,
          rows,
          plans: { budgets: [], bills: [], goals: [], contributions: [], ...plans },
        }}
      />
    </I18nProvider>,
  );
  return { onSaved, onDenied };
}
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const input = (key: string, value: string) =>
  fireEvent.change(screen.getByLabelText(key), { target: { value } });
afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  localStorage.clear();
});
describe("Budget, bill and goal sheets", () => {
  it.each(["az", "en", "ru", "tr"] as const)(
    "saves localized budget amounts and refuses an ambiguous decimal in %s",
    async (lang) => {
      const tr = languages[lang],
        { onSaved } = mount({}, [], lang);
      click(tr["fin.addBudget"]);
      click(tr["fin.transport"]);
      input(tr["fin.limit"], lang === "en" ? "33,01" : "33.01");
      click(tr["fin.save"]);
      expect(screen.getByRole("alert")).toHaveTextContent(tr["fin.amountRange"]);
      expect(mocks.plan).not.toHaveBeenCalled();
      input(tr["fin.limit"], lang === "en" ? "33.01" : "33,01");
      click(tr["fin.save"]);
      await waitFor(() => expect(onSaved).toHaveBeenCalledWith("2027-02"));
      expect(mocks.plan).toHaveBeenCalledWith({}, access, {
        collection: "financeBudgets",
        id: "transport_2027-02",
        version: 0,
        fields: { category: "transport", monthKey: "2027-02", limitQepik: 3301 },
      });
    },
  );
  it("requires separate-expense confirmation for a similar manual payment and keeps the bill read-only for a peer", async () => {
    const expense = {
      scope: "family",
      monthKey: "2027-02",
      id: "x",
      type: "expense",
      title: "Water",
      amountQepik: 5120,
      category: "housing",
      date: "2027-02-01",
      voided: false,
    } as Entry;
    const { onSaved } = mount({ bills: [bill] }, [expense]);
    click(bill.name);
    expect(screen.queryByText(t["m2.edit"])).toBeNull();
    const mark = () => fireEvent.click(screen.getByRole("switch", { name: t["fin.markPaid"] }));
    mark();
    click(t["acct.cancel"]);
    expect(mocks.paid).not.toHaveBeenCalled();
    mark();
    click(t["fin.separateExpense"]);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mocks.paid).toHaveBeenCalledWith({}, access, bill, "2027-02", undefined, true, 5400);
  });
  it("blocks retries with a different ID and shows conflicts after uncertain saves", async () => {
    mocks.plan.mockRejectedValueOnce(Error("offline")).mockRejectedValueOnce(Error("conflict"));
    mount();
    click(t["fin.addBill"]);
    input(t["fin.title"], "Bill");
    input(t["fin.amount"], "500");
    click(t["fin.save"]);
    await screen.findByText(t["fin.writeFailed"]);
    click(t["fin.save"]);
    await screen.findByText(t["fin.conflict"]);
    expect(mocks.plan.mock.calls[0]?.[2].id).toBe(mocks.plan.mock.calls[1]?.[2].id);
    expect(screen.getByRole("button", { name: t["fin.save"] })).toBeDisabled();
  });
  it("lets a peer record a movement without editing another adult's goal and handles insufficient savings", async () => {
    mocks.movement.mockRejectedValueOnce(Error("insufficient"));
    const { onSaved } = mount({ goals: [goal] });
    fireEvent.click(screen.getByText(goal.name));
    expect(screen.queryByText(t["m2.edit"])).toBeNull();
    expect(screen.queryByText(t["fin.closeGoal"])).toBeNull();
    click(t["fin.recordMovement"]);
    fireEvent.click(screen.getByRole("tab", { name: t["fin.withdrawal"] }));
    input(t["fin.amount"], "6");
    click(t["fin.save"]);
    await screen.findByText(t["fin.insufficient"]);
    input(t["fin.amount"], "1.99");
    click(t["fin.save"]);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(mocks.movement).toHaveBeenLastCalledWith(
      {},
      access,
      expect.objectContaining({
        goalId: "g",
        action: "save",
        fields: { date: "2027-02-01", amountQepik: 199, kind: "withdrawal" },
      }),
    );
  });
  it("requests listener shutdown on revoked permission", async () => {
    mocks.plan.mockRejectedValueOnce({ code: "permission-denied" });
    const { onDenied } = mount();
    click(t["fin.addGoal"]);
    input(t["fin.title"], "Goal");
    input(t["fin.target"], "125");
    click(t["fin.save"]);
    await waitFor(() => expect(onDenied).toHaveBeenCalledOnce());
  });
});
