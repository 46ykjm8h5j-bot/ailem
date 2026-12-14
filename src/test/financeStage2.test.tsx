import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import type { ReactNode } from "react";
import { I18nProvider, LANGUAGE_STORAGE_KEY, languages, type Lang } from "@/i18n";
import type { AccountData } from "@/features/account/functions";
import { monthSummary } from "@/features/money/financeCalculations";
import { AccountFinance } from "@/features/money/AccountFinance";
import type { MonthState, Entry, FinanceAccess } from "@/features/money/financeTransactions";

const mocks = vi.hoisted(() => ({ save: vi.fn(), listen: vi.fn(), stop: vi.fn() }));
vi.mock("@/integrations/firebase/firebase", () => ({ db: {} }));
vi.mock("@/features/money/AdultMoneyScreen", () => ({ AdultMoneyScreen: () => null }));
vi.mock("@/features/money/financeTransactions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/money/financeTransactions")>()),
  commitEntry: mocks.save,
  listenToMonth: mocks.listen,
}));
vi.mock("@/components/ailem/BottomSheet", () => ({
  BottomSheet: ({ children }: { children: ReactNode }) => <div role="dialog">{children}</div>,
}));
vi.mock("@/components/ailem/MoneyAmount", () => ({
  MoneyAmount: ({ amount }: { amount: number }) => <span>{String(amount)}</span>,
}));
const account = {
  profile: { id: "u", timezone: "Asia/Baku" },
  membership: { id: "m", role: "adult" },
  family: { id: "f" },
  members: [{ id: "m", display_name: "Test Alex", status: "active" }],
} as AccountData;
let notify: (s: MonthState) => void;
let view: Extract<MonthState, { status: "ready" }>;
const en = languages.en;
function mount(lang: Lang = "en") {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  return render(
    <I18nProvider>
      <AccountFinance
        account={account}
        active
        childIds={[]}
        guardianOpen={false}
        setGuardianOpen={() => {}}
      />
    </I18nProvider>,
  );
}
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const input = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
function fill() {
  click(en["fin.add"]);
  input(en["fin.amount"], "1.50");
  input(en["fin.title"], "Bus");
  input(en["fin.note"], "Morning");
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.save.mockReset().mockResolvedValue(undefined);
  mocks.listen.mockImplementation(
    (_store: unknown, a: FinanceAccess, monthKey: string, emit: typeof notify) => {
      notify = emit;
      view = {
        status: "ready",
        plans: { budgets: [], bills: [], goals: [], contributions: [] },
        rows: [],
        totals: monthSummary({ monthKey, scope: a.scope }, []),
      };
      emit(view);
      return mocks.stop;
    },
  );
});
afterEach(() => {
  cleanup();
  localStorage.clear();
});
describe("signed-in finance interactions", () => {
  it.each(["az", "en", "ru", "tr"] as const)(
    "accepts localized amounts with fixed attribution in %s",
    async (lang) => {
      mount(lang);
      const t = languages[lang];
      click(t["fin.add"]);
      expect(screen.getByLabelText(t["fin.amount"])).toHaveValue("");
      expect(screen.getByText("Test Alex")).toBeInTheDocument();
      expect(screen.queryByText(t["design.preview"])).toBeNull();
      input(t["fin.amount"], lang === "en" ? "1.02" : "1,02");
      input(t["fin.title"], "Çörək");
      input(t["fin.date"], "2028-02-29");
      click(t["fin.save"]);
      await waitFor(() =>
        expect(mocks.save).toHaveBeenCalledWith(
          {},
          expect.objectContaining({ memberId: "m", scope: "personal" }),
          expect.objectContaining({
            kind: "create",
            draft: expect.objectContaining({
              title: "Çörək",
              date: "2028-02-29",
              amountQepik: 102,
            }),
          }),
        ),
      );
      await screen.findByText(t["acct.saved"]);
    },
  );
  it("keeps one ID on failure, blocks double submit and requires review on conflict", async () => {
    mount();
    fill();
    let reject!: (e: Error) => void;
    mocks.save
      .mockImplementationOnce(
        () =>
          new Promise((_done, fail) => {
            reject = fail;
          }),
      )
      .mockRejectedValueOnce(Error("conflict"));
    click(en["fin.save"]);
    expect(screen.getByRole("button", { name: en["m2.saving"] })).toBeDisabled();
    fireEvent.submit(document.querySelector("form")!);
    expect(mocks.save).toHaveBeenCalledTimes(1);
    await act(async () => reject(Error("offline")));
    expect(screen.getByText(en["fin.writeFailed"])).toBeInTheDocument();
    click(en["fin.save"]);
    await screen.findByText(en["fin.conflict"]);
    expect(mocks.save.mock.calls[1]?.[2].id).toBe(mocks.save.mock.calls[0]?.[2].id);
    expect(screen.getByRole("button", { name: en["fin.save"] })).toBeDisabled();
  });
  it("rejects invalid amounts and requires confirmation before saving a large entry", async () => {
    mount();
    fill();
    for (const amount of ["0", "-2", "1,25", "1.002", "100000000.01"]) {
      input(en["fin.amount"], amount);
      click(en["fin.save"]);
      expect(screen.getByText(en["fin.amountRange"])).toBeInTheDocument();
    }
    input(en["fin.amount"], "100000000.00");
    click(en["fin.save"]);
    expect(mocks.save).not.toHaveBeenCalled();
    click(en["fin.confirmSave"]);
    await screen.findByText(en["acct.saved"]);
    expect(mocks.save.mock.calls[0]?.[2].draft.amountQepik).toBe(10000000000);
  });
  it("unsubscribes on scope, month and unmount and removes all financial data on denial", () => {
    const page = mount();
    fireEvent.click(screen.getByRole("tab", { name: en["fin.family"] }));
    expect(mocks.stop).toHaveBeenCalledTimes(1);
    click(en["fin.next"]);
    expect(mocks.stop).toHaveBeenCalledTimes(2);
    act(() =>
      notify({
        ...view,
        rows: [
          {
            title: "Rent",
            createdBy: "peer",
            id: "id",
            scope: "family",
            type: "expense",
            date: view.totals.monthKey + "-01",
            note: "Private test",
            category: "housing",
            amountQepik: 20,
          } as Entry,
        ],
      }),
    );
    expect(screen.getByText(new RegExp(en["fin.former"]))).toBeInTheDocument();
    fireEvent.click(screen.getByText("Rent"));
    expect(screen.getByText("Private test")).toBeInTheDocument();
    expect(screen.queryByText(en["m2.edit"])).toBeNull();
    expect(screen.queryByText(en["fin.void"])).toBeNull();
    act(() => notify({ status: "denied" }));
    expect(screen.getByRole("alert")).toHaveTextContent(en["fin.denied"]);
    expect(screen.queryByText("Rent")).toBeNull();
    expect(screen.queryByText("Private test")).toBeNull();
    expect(screen.queryByText(en["fin.result"])).toBeNull();
    page.unmount();
    expect(mocks.stop).toHaveBeenCalledTimes(3);
  });
  it("shows a capped page without claiming complete totals or offering another write", () => {
    mount();
    act(() => notify({ ...view, totals: { ...view.totals, capReached: true } }));
    expect(screen.getByRole("alert")).toHaveTextContent(en["fin.capped"]);
    expect(screen.queryByText(en["fin.result"])).toBeNull();
    expect(screen.queryByRole("button", { name: en["fin.add"] })).toBeNull();
  });
});
