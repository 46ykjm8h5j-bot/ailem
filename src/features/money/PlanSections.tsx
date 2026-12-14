import { useRef, useState } from "react";
import { Plus } from "lucide-react";
import {
  FinanceSection,
  FinanceSheet,
  FinanceSwitch,
  FinanceCategoryPicker,
  financeCategories,
} from "@/components/ailem/FinanceUI";
import { BudgetBar, BillListRow, BillSummary, GoalRing } from "@/components/ailem/FinancePlanRows";
import { MoneyAmount } from "@/components/ailem/MoneyAmount";
import { Button, IconButton, SegmentedControl } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import { db } from "@/integrations/firebase/firebase";
import { localizedDate } from "@/lib/calendar";
import { decimalSeparator, minorToInput, requiresAmountConfirmation } from "@/lib/finance";
import {
  billOccurrence,
  budgetId,
  budgetProgress,
  financeMonthKey,
  parseFinanceAmount,
} from "./financeCalculations";
import type { BillRow, BudgetRow, GoalRow, Movement, FinanceCategory } from "./financeModel";
import { editable, saveMovement, savePlan, setBillPaid } from "./financePlans";
import { isDenied, type Entry, type FinanceAccess, type MonthState } from "./financeTransactions";

type Props = {
  data: Extract<MonthState, { status: "ready" }>;
  access: FinanceAccess;
  today: string;
  author: (id: string) => string;
  onSaved: (month: string) => void;
  onDenied: () => void;
};
type Key = keyof Dict;
type BillView = {
  row: BillRow;
  payment: Entry | undefined;
  status: NonNullable<ReturnType<typeof billOccurrence>>["status"];
  due: string;
};
type Sheet = (
  | { kind: "budget"; budgets: BudgetRow[]; row?: BudgetRow }
  | { kind: "bill"; row?: BillRow }
  | { kind: "payment"; view: BillView }
  | { kind: "goal"; row?: GoalRow }
  | { kind: "progress"; row: GoalRow }
  | { kind: "movement"; goal: GoalRow; row?: Movement }
) & { id: string };
const billDisplay = ({ row, payment, due }: BillView) => ({
  category: row.category,
  frequency: row.recurrence,
  due,
  amount: payment && !payment.voided ? payment.amountQepik : row.amountQepik,
});
const goalDisplay = (goal: GoalRow) => ({
  id: goal.id,
  target: goal.targetQepik,
  saved: goal.savedQepik,
  shared: goal.scope === "family",
});

export function PlanSections(props: Props) {
  const {
    data: { totals, plans, rows },
    today,
  } = props;
  const { t } = useT();
  const [sheet, open] = useState<Sheet | null>(null);
  const budgets = plans.budgets.map((row) => ({
    ...row,
    spent: budgetProgress(totals, row).spentQepik,
    limit: row.limitQepik,
  }));
  const bills: BillView[] = [];
  for (const row of plans.bills) {
    const occurrence = billOccurrence(totals, row, today, rows);
    if (occurrence)
      bills.push({
        row,
        status: occurrence.status,
        due: occurrence.dueDate,
        payment: rows.find((item) => item.id === occurrence.paymentId),
      });
  }
  bills.sort((a, b) => a.due.localeCompare(b.due));
  const familyLimit = budgets.reduce((n, b) => n + b.limit, 0);
  const familySpent = budgets.reduce((n, b) => n + b.spent, 0);
  const add = (label: Key, onClick: () => void) => (
    <IconButton icon={Plus} label={t(label)} onClick={onClick} />
  );
  const empty = (key: Key) => <p className="text-sm text-muted-foreground">{t(key)}</p>;
  return (
    <>
      <FinanceSection
        title={t("fin.budgets")}
        preview={false}
        action={add("fin.addBudget", () =>
          open({ kind: "budget", id: crypto.randomUUID(), budgets: plans.budgets }),
        )}
      >
        <div className="space-y-5">
          {!budgets.length && empty("fin.noBudgets")}
          {totals.scope === "family" &&
            familyLimit > 0 &&
            Number.isSafeInteger(familyLimit) &&
            Number.isSafeInteger(familySpent) && (
              <BudgetBar
                b={{
                  id: "family",
                  familyBudget: true,
                  category: "other",
                  limit: familyLimit,
                  spent: familySpent,
                }}
              />
            )}
          {budgets.map((b) => (
            <button
              key={b.id}
              type="button"
              className="pressable block w-full text-left"
              onClick={() => open({ kind: "budget", id: b.id, row: b, budgets: plans.budgets })}
            >
              <BudgetBar b={b} />
            </button>
          ))}
        </div>
      </FinanceSection>
      <FinanceSection
        title={t("fin.bills")}
        preview={false}
        action={add("fin.addBill", () => open({ kind: "bill", id: crypto.randomUUID() }))}
      >
        <div className="divide-y divide-hairline">
          {!bills.length && empty("fin.noBills")}
          {bills.map((view) => (
            <BillListRow
              key={view.row.id}
              bill={billDisplay(view)}
              title={view.row.name}
              status={view.status}
              onOpen={() => open({ kind: "payment", id: view.row.id, view })}
            />
          ))}
        </div>
      </FinanceSection>
      <FinanceSection
        title={t("fin.goals")}
        preview={false}
        action={add("fin.addGoal", () => open({ kind: "goal", id: crypto.randomUUID() }))}
      >
        <div className="space-y-5">
          {!plans.goals.length && empty("fin.noGoals")}
          {plans.contributions.some((c) => !c.voided) && (
            <dl className="space-y-2 text-xs text-muted-foreground">
              {(["setAside", "available"] as const).map((k) => (
                <div key={k} className="flex items-center justify-between gap-3">
                  <dt>{t(k === "setAside" ? "fin.setAside" : "fin.available")}</dt>
                  <dd className="min-w-0">
                    <MoneyAmount
                      amount={k === "setAside" ? totals.setAsideQepik : totals.availableQepik}
                      className="text-right text-ink"
                    />
                  </dd>
                </div>
              ))}
            </dl>
          )}
          {plans.goals.map((row) => (
            <button
              key={row.id}
              type="button"
              className="pressable block w-full text-left"
              onClick={() => open({ kind: "progress", id: row.id, row })}
            >
              <GoalRing goal={goalDisplay(row)} title={row.name} />
              {row.status === "closed" && empty("fin.closed")}
            </button>
          ))}
        </div>
      </FinanceSection>
      {sheet && <PlanSheet key={sheet.kind + sheet.id} {...props} sheet={sheet} open={open} />}
    </>
  );
}

function PlanSheet({
  sheet,
  open,
  data,
  access,
  today,
  author,
  onSaved,
  onDenied,
}: Props & { sheet: Sheet; open: (next: Sheet | null) => void }) {
  const { t, lang } = useT();
  const month = data.totals.monthKey;
  const row = sheet.kind === "payment" ? sheet.view.row : sheet.row;
  const initial =
    sheet.kind === "payment"
      ? (sheet.view.payment?.amountQepik ?? sheet.view.row.amountQepik)
      : row &&
        ("limitQepik" in row
          ? row.limitQepik
          : "targetQepik" in row
            ? row.targetQepik
            : row.amountQepik);
  const [raw, setRaw] = useState(initial ? minorToInput(initial, lang) : "");
  const [title, setTitle] = useState(row && "name" in row ? row.name : "");
  const [category, setCategory] = useState<FinanceCategory>(
    row && "category" in row
      ? row.category
      : (financeCategories.find((k) => !data.plans.budgets.some((b) => b.category === k)) ??
          "housing"),
  );
  const [date, setDate] = useState(
    row && "dueDate" in row
      ? row.dueDate
      : row && "date" in row
        ? row.date
        : today.startsWith(month)
          ? today
          : month + "-01",
  );
  const [frequency, setFrequency] = useState<BillRow["recurrence"]>(
    sheet.kind === "bill" && sheet.row ? sheet.row.recurrence : "none",
  );
  const [kind, setKind] = useState<Movement["kind"]>(
    sheet.kind === "movement" && sheet.row ? sheet.row.kind : "deposit",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Key | null>(null);
  const [confirm, setConfirm] = useState<Key | null>(null);
  const pending = useRef(false);
  const close = () => {
    if (!pending.current) open(null);
  };
  const reset = () => {
    setConfirm(null);
    if (error !== "fin.conflict") setError(null);
  };
  const locked = busy || error === "fin.conflict";
  const budget =
    sheet.kind === "budget" ? sheet.budgets.find((b) => b.category === category) : undefined;
  const source = budget ?? row;
  const allowed = !source || editable(access, source);
  const strict = decimalSeparator(lang) === "." ? /^\d+(?:\.\d{0,2})?$/ : /^\d+(?:,\d{0,2})?$/;
  const amount = strict.test(raw) ? parseFinanceAmount(raw, lang) : null;
  const label = "block text-xs font-semibold text-muted-foreground";
  const amountField = (
    <label className={label}>
      {t(
        sheet.kind === "budget" ? "fin.limit" : sheet.kind === "goal" ? "fin.target" : "fin.amount",
      )}
      <input
        className="finance-input mt-2"
        readOnly={sheet.kind === "budget" && !allowed}
        inputMode="decimal"
        autoComplete="off"
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
      />
    </label>
  );
  const inputDate = (
    <label className={label}>
      {t(sheet.kind === "bill" ? "fin.due" : "fin.date")}
      <input
        type="date"
        lang={lang}
        className="finance-input mt-2"
        value={date}
        onChange={(e) => setDate(e.target.value)}
      />
    </label>
  );
  const nameField = (
    <label className={label}>
      {t("fin.title")}
      <input
        maxLength={80}
        className="finance-input mt-2"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
    </label>
  );
  const categoryField = (
    <FinanceCategoryPicker
      category={category}
      setCategory={(c) => {
        reset();
        setCategory(c);
        if (sheet.kind === "budget") {
          const existing = sheet.budgets.find((b) => b.category === c);
          setRaw(existing ? minorToInput(existing.limitQepik, lang) : "");
        }
      }}
    />
  );
  async function commit(write: () => Promise<void>, nextMonth = month) {
    if (pending.current || locked) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await write();
      open(null);
      onSaved(nextMonth);
    } catch (e) {
      if (isDenied(e)) onDenied();
      else
        setError(
          e instanceof Error && e.message === "conflict"
            ? "fin.conflict"
            : e instanceof Error && e.message === "insufficient"
              ? "fin.insufficient"
              : "fin.writeFailed",
        );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function save() {
    if (locked) return;
    if (!amount) return setError("fin.amountRange");
    let nextMonth = month;
    if (sheet.kind === "bill" || sheet.kind === "movement") {
      try {
        nextMonth = financeMonthKey(date);
      } catch {
        return setError("fin.invalidEntry");
      }
    }
    if ((sheet.kind === "goal" || sheet.kind === "bill") && !title.trim())
      return setError("fin.invalidEntry");
    if (!confirm && requiresAmountConfirmation(amount)) return setConfirm("fin.confirm");
    const id = sheet.id,
      version = row?.version ?? 0;
    switch (sheet.kind) {
      case "budget":
        return commit(() =>
          savePlan(db, access, {
            collection: "financeBudgets",
            id: budgetId(category, month),
            version: budget?.version ?? 0,
            fields: { limitQepik: amount, monthKey: month, category },
          }),
        );
      case "bill":
        return commit(
          () =>
            savePlan(db, access, {
              collection: "financeBills",
              id,
              version,
              fields: {
                name: title,
                amountQepik: amount,
                category,
                recurrence: frequency,
                dueDate: date,
                archived: false,
              },
            }),
          sheet.row?.dueDate === date ? month : nextMonth,
        );
      case "goal":
        return commit(() =>
          savePlan(db, access, {
            collection: "financeGoals",
            id,
            version,
            fields: { name: title, targetQepik: amount, status: "active" },
          }),
        );
      case "movement":
        return commit(
          () =>
            saveMovement(db, access, {
              action: "save",
              id,
              goalId: sheet.goal.id,
              version,
              fields: { kind, amountQepik: amount, date },
            }),
          nextMonth,
        );
    }
  }
  function toggle() {
    if (sheet.kind === "budget" && budget)
      return commit(() =>
        savePlan(db, access, {
          collection: "financeBudgets",
          id: budget.id,
          version: budget.version,
          fields: null,
        }),
      );
    if (sheet.kind === "bill" && sheet.row) {
      const bill = sheet.row;
      return commit(() =>
        savePlan(db, access, {
          collection: "financeBills",
          id: bill.id,
          version: bill.version,
          fields: { ...bill, archived: true },
        }),
      );
    }
    if (sheet.kind === "progress") {
      const goal = sheet.row;
      return commit(() =>
        savePlan(db, access, {
          collection: "financeGoals",
          id: goal.id,
          version: goal.version,
          fields: { ...goal, status: goal.status === "active" ? "closed" : "active" },
        }),
      );
    }
    if (sheet.kind === "movement" && sheet.row) {
      const { id, version, goalId, voided } = sheet.row;
      return commit(() =>
        saveMovement(db, access, { id, version, goalId, action: voided ? "restore" : "void" }),
      );
    }
    if (sheet.kind === "payment") {
      const { payment, row, status } = sheet.view;
      if (!amount) return setError("fin.amountRange");
      return commit(() => setBillPaid(db, access, row, month, payment, status !== "paid", amount));
    }
  }
  const action = (text: Key, handler: () => void, soft = true) => (
    <Button className="w-full" variant={soft ? "soft" : "primary"} onClick={handler}>
      {t(text)}
    </Button>
  );
  const ask = (key: Key) =>
    action(key, () => {
      setError(null);
      setConfirm(key);
    });
  const heading =
    sheet.kind === "progress"
      ? sheet.row.name
      : sheet.kind === "payment"
        ? sheet.view.row.name
        : sheet.kind === "movement"
          ? sheet.goal.name
          : sheet.kind === "budget"
            ? t(budget ? "fin.budgets" : "fin.addBudget")
            : sheet.kind === "bill"
              ? t(row ? "fin.bills" : "fin.addBill")
              : t(row ? "fin.goals" : "fin.addGoal");
  function content() {
    if (sheet.kind === "progress") {
      const goal = sheet.row,
        closed = goal.status === "closed";
      const movements = data.plans.contributions.filter((c) => c.goalId === goal.id);
      return (
        <>
          <GoalRing goal={goalDisplay(goal)} title={goal.name} />
          {!closed &&
            action(
              "fin.recordMovement",
              () => open({ kind: "movement", id: crypto.randomUUID(), goal }),
              false,
            )}
          {allowed && (
            <>
              {!closed && action("m2.edit", () => open({ kind: "goal", id: goal.id, row: goal }))}
              {ask(closed ? "fin.reopenGoal" : "fin.closeGoal")}
            </>
          )}
          {movements.map((c) => (
            <button
              className="pressable flex min-h-16 w-full items-center justify-between gap-3 border-t border-hairline text-left text-sm"
              key={c.id}
              type="button"
              disabled={closed || !editable(access, c)}
              onClick={() => open({ kind: "movement", id: c.id, goal, row: c })}
            >
              <span>
                {t(c.kind === "deposit" ? "fin.deposit" : "fin.withdrawal")}
                {c.voided && " · " + t("fin.voided")}
                <span className="block text-xs text-muted-foreground">
                  {localizedDate(c.date, lang, { dateStyle: "medium" })} · {author(c.createdBy)}
                </span>
              </span>
              <span className="min-w-0">
                <MoneyAmount
                  amount={c.kind === "deposit" ? c.amountQepik : -c.amountQepik}
                  className={c.voided ? "line-through" : ""}
                />
              </span>
            </button>
          ))}
        </>
      );
    }
    if (sheet.kind === "payment") {
      const view = sheet.view,
        paid = view.status === "paid",
        bill = view.row;
      const key = paid ? "fin.undoPaid" : "fin.markPaid";
      const canPay = !view.payment || editable(access, view.payment);
      const similar =
        !paid &&
        data.rows.some(
          (e) =>
            !e.voided &&
            !e.billId &&
            e.type === "expense" &&
            (e.amountQepik === amount ||
              e.title.trim().toLowerCase() === bill.name.trim().toLowerCase()),
        );
      return (
        <>
          <BillSummary bill={billDisplay(view)} status={view.status} />
          <p className="text-xs text-muted-foreground">{t("fin.manualBill")}</p>
          {canPay && (
            <>
              {!paid && amountField}
              <div className="flex min-h-20 items-center justify-between gap-4 border-y border-hairline">
                <span className="text-sm font-bold text-ink">{t(key)}</span>
                <FinanceSwitch
                  label={t(key)}
                  checked={paid}
                  onChange={() => {
                    if (!amount) return setError("fin.amountRange");
                    setError(null);
                    setConfirm(similar ? "fin.duplicateBill" : key);
                  }}
                />
              </div>
              {similar && (
                <p role="alert" className="text-sm text-destructive">
                  {t("fin.duplicateBill")}
                </p>
              )}
            </>
          )}
          {allowed && action("m2.edit", () => open({ kind: "bill", id: bill.id, row: bill }))}
        </>
      );
    }
    if (sheet.kind === "movement" && sheet.row?.voided)
      return (
        <>
          <p>
            {t(sheet.row.kind === "deposit" ? "fin.deposit" : "fin.withdrawal")} ·{" "}
            {localizedDate(sheet.row.date, lang, { dateStyle: "medium" })} · {t("fin.voided")}
          </p>
          <MoneyAmount amount={sheet.row.amountQepik} size="medium" />
          {allowed && ask("fin.restore")}
        </>
      );
    return (
      <>
        {(sheet.kind === "bill" || sheet.kind === "goal") && nameField}
        {sheet.kind === "budget" && !sheet.row && categoryField}
        {sheet.kind === "budget" && budget && (
          <p className="text-sm font-bold">{t(`fin.${category}`)}</p>
        )}
        {sheet.kind === "movement" && (
          <SegmentedControl
            value={kind}
            onChange={(value) => {
              reset();
              setKind(value);
            }}
            options={[
              { value: "deposit", label: t("fin.deposit") },
              { value: "withdrawal", label: t("fin.withdrawal") },
            ]}
          />
        )}
        {amountField}
        {sheet.kind === "bill" && categoryField}
        {(sheet.kind === "bill" || sheet.kind === "movement") && inputDate}
        {sheet.kind === "bill" && (
          <SegmentedControl
            value={frequency}
            onChange={(value) => {
              reset();
              setFrequency(value);
            }}
            options={(["none", "monthly", "yearly"] as const).map((value) => ({
              value,
              label: t(`fin.${value}`),
            }))}
          />
        )}
        {allowed && (
          <>
            {action("fin.save", save, false)}
            {sheet.kind === "budget" && budget && ask("m2.delete")}
            {sheet.kind === "bill" && row && ask("fin.archiveBill")}
            {sheet.kind === "movement" && sheet.row && ask("fin.void")}
          </>
        )}
      </>
    );
  }
  return (
    <FinanceSheet preview={false} onClose={close} title={heading}>
      <fieldset aria-busy={busy} disabled={locked} className="min-w-0 space-y-5" onChange={reset}>
        <p className="text-xs text-muted-foreground">
          {t(access.scope === "personal" ? "fin.personal" : "fin.family")} ·{" "}
          {author(source?.createdBy ?? access.memberId)}
        </p>
        {!confirm && content()}
        {confirm && (
          <>
            <p className="text-sm font-semibold">{t(confirm)}</p>
            {sheet.kind === "budget" && <p>{t(`fin.${category}`)}</p>}
            {sheet.kind === "bill" && sheet.row && <p className="break-words">{sheet.row.name}</p>}
            {sheet.kind === "movement" && sheet.row && confirm !== "fin.confirm" && (
              <MoneyAmount amount={sheet.row.amountQepik} size="medium" />
            )}
            {amount && (confirm === "fin.confirm" || sheet.kind === "payment") && (
              <MoneyAmount amount={amount} size="medium" />
            )}
            {action(
              confirm === "fin.confirm"
                ? "fin.confirmSave"
                : confirm === "fin.duplicateBill"
                  ? "fin.separateExpense"
                  : "acct.confirm",
              confirm === "fin.confirm" ? save : toggle,
              false,
            )}
            {action("acct.cancel", reset)}
          </>
        )}
      </fieldset>
      {busy && <p role="status">{t("m2.saving")}</p>}
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {t(error)}
        </p>
      )}
    </FinanceSheet>
  );
}
