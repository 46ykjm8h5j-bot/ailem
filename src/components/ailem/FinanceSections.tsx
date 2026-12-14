import { Check, Lock } from "lucide-react";
import { InsightPanel } from "./FinanceCharts";
export { FinanceBreakdown } from "./FinanceCharts";
import { useT } from "@/i18n";
import { BudgetBar, BillListRow, GoalRing } from "./FinancePlanRows";
import { localizedDate } from "@/lib/calendar";
import {
  financeInsightKeys,
  personById,
  type FinanceBill,
  type FinanceSnapshot,
  type FinanceTransaction,
} from "@/lib/sampleData";
import { cn } from "@/lib/utils";
import { Avatar } from "./primitives";
import { MoneyAmount } from "./MoneyAmount";
import { financeIcons, financeTones, FinanceSection } from "./FinanceUI";

export function FinanceBudgets({ data }: { data: FinanceSnapshot }) {
  const { t } = useT();
  return (
    <FinanceSection title={t("fin.budgets")}>
      <div className="space-y-5">
        {data.budgets.map((b) => {
          return <BudgetBar key={b.id} b={b} />;
        })}
      </div>
    </FinanceSection>
  );
}
export function FinanceBills({
  data,
  paid,
  onBill,
}: {
  data: FinanceSnapshot;
  paid: Record<string, boolean>;
  onBill: (bill: FinanceBill) => void;
}) {
  const { t } = useT();
  return (
    <FinanceSection title={t("fin.bills")}>
      <div className="divide-y divide-hairline">
        {data.bills.map((bill) => {
          const defaultStatus = bill.status === "paid" ? "dueSoon" : bill.status;
          const isPaid = paid[bill.id] ?? bill.status === "paid";
          const status = isPaid ? "paid" : defaultStatus;
          return (
            <BillListRow
              key={bill.id}
              bill={bill}
              title={t(bill.titleKey)}
              status={status}
              onOpen={() => onBill(bill)}
            />
          );
        })}
      </div>
    </FinanceSection>
  );
}
export function FinanceGoals({ data }: { data: FinanceSnapshot }) {
  const { t } = useT();
  return (
    <FinanceSection title={t("fin.goals")}>
      <div className="space-y-5">
        {data.goals.map((goal) => {
          return <GoalRing key={goal.id} goal={goal} title={t(goal.titleKey)} />;
        })}
      </div>
    </FinanceSection>
  );
}
export function FinanceInsights() {
  const { t } = useT();
  return (
    <InsightPanel preview>
      {financeInsightKeys.map((key) => (
        <p key={key} className="text-sm leading-relaxed text-ink">
          {t(key)}
        </p>
      ))}
    </InsightPanel>
  );
}
export function FinanceTransactions({
  transactions,
  largeAmount,
}: {
  transactions: FinanceTransaction[];
  largeAmount: number | null;
}) {
  const { t, lang } = useT();
  const dates = Array.from(new Set(transactions.map((transaction) => transaction.date))).sort(
    (a, b) => b.localeCompare(a),
  );
  return (
    <FinanceSection title={t("fin.transactions")}>
      <div className="space-y-5">
        {dates.map((date) => (
          <div key={date}>
            <h3 className="mb-1 text-[11px] font-semibold capitalize text-muted-foreground">
              {localizedDate(date, lang, { weekday: "short", day: "numeric", month: "short" })}
            </h3>
            <div className="divide-y divide-hairline">
              {transactions
                .filter((tr) => tr.date === date)
                .map((transaction) => {
                  const Icon = financeIcons[transaction.category];
                  const who = personById(transaction.who);
                  const amount =
                    transaction === transactions[0] && largeAmount !== null
                      ? largeAmount
                      : transaction.amount;
                  return (
                    <div
                      key={transaction.id}
                      className={cn(
                        "finance-transaction-row grid min-h-20 grid-cols-[40px_minmax(0,1fr)_112px] items-center gap-3 py-4",
                        largeAmount !== null &&
                          transaction === transactions[0] &&
                          "finance-transaction-large",
                      )}
                    >
                      <span
                        className={cn(
                          "inline-flex size-10 items-center justify-center rounded-2xl",
                          financeTones[transaction.category],
                        )}
                      >
                        <Icon className="size-[18px]" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="break-words text-sm font-bold text-ink">
                          {t(transaction.titleKey)}
                        </p>
                        <p className="mt-1 flex items-center gap-1 text-[10px] text-muted-foreground">
                          {t(`fin.${transaction.category}`)}
                          {who && (
                            <>
                              <span>·</span>
                              <span>{who.name}</span>
                            </>
                          )}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <MoneyAmount
                          amount={transaction.type === "expense" ? -amount : amount}
                          {...(transaction === transactions[0] ? { marker: "transaction" } : {})}
                          className={cn(
                            "text-right",
                            transaction.type === "income" ? "text-forest" : "text-ink",
                          )}
                        />
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        ))}
      </div>
    </FinanceSection>
  );
}
