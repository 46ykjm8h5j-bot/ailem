import { useEffect, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CircleUserRound,
  Gift,
  Lock,
  Sparkles,
  Users,
} from "lucide-react";
import { useT } from "@/i18n";
import { budgetStatus } from "@/lib/finance";
import { localizedDate } from "@/lib/calendar";
import {
  financeInsightKeys,
  personById,
  type FinanceBill,
  type FinanceSnapshot,
  type FinanceTransaction,
} from "@/lib/sampleData";
import { cn } from "@/lib/utils";
import { Avatar, Button } from "./primitives";
import { MoneyAmount } from "./MoneyAmount";
import {
  financeIcons,
  financeTones,
  financeBarTones,
  FinanceSection,
  FinanceStatusChip,
} from "./FinanceUI";

export function FinanceBudgets({ data }: { data: FinanceSnapshot }) {
  const { t, lang } = useT();
  return (
    <FinanceSection title={t("fin.budgets")}>
      <div className="space-y-5">
        {data.budgets.map((b) => {
          const status = budgetStatus(b.spent, b.limit);
          const Icon = b.familyBudget ? Users : financeIcons[b.category];
          const ratio = Math.min(100, Math.max(0, (b.spent / b.limit) * 100));
          return (
            <div key={b.id} className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="break-words text-sm font-semibold text-ink">
                    {t(b.familyBudget ? "fin.familyBudget" : `fin.${b.category}`)}
                  </span>
                </div>
                <FinanceStatusChip status={status} />
              </div>
              <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <MoneyAmount amount={b.spent} className="w-auto max-w-full text-ink" />
                <span className="inline-flex max-w-full items-baseline gap-1 text-[11px] text-muted-foreground">
                  {t("fin.of")}
                  <MoneyAmount amount={b.limit} className="w-auto max-w-full" />
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={t(b.familyBudget ? "fin.familyBudget" : `fin.${b.category}`)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={ratio}
                aria-valuetext={`${new Intl.NumberFormat(lang).format(Math.round((b.spent / b.limit) * 100))}%`}
                className="h-1.5 overflow-hidden rounded-full bg-surface-strong"
              >
                <div
                  className={cn(
                    "finance-progress h-full rounded-full",
                    status === "over"
                      ? "bg-destructive"
                      : status === "near"
                        ? "bg-finance-peach"
                        : "bg-accent",
                  )}
                  style={{ width: `${ratio}%` }}
                />
              </div>
            </div>
          );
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
  const { t, lang } = useT();
  return (
    <FinanceSection title={t("fin.bills")}>
      <div className="divide-y divide-hairline">
        {data.bills.map((bill) => {
          const Icon = financeIcons[bill.category];
          const defaultStatus = bill.status === "paid" ? "dueSoon" : bill.status;
          const isPaid = paid[bill.id] ?? bill.status === "paid";
          const status = isPaid ? "paid" : defaultStatus;
          return (
            <Button
              key={bill.id}
              variant="soft"
              aria-label={t(bill.titleKey)}
              onClick={() => onBill(bill)}
              className="finance-bill-row min-h-24 w-full justify-start rounded-none bg-transparent px-0 py-4 text-left shadow-none"
            >
              <span
                className={cn(
                  "inline-flex size-10 shrink-0 items-center justify-center rounded-2xl",
                  financeTones[bill.category],
                )}
              >
                <Icon className="size-[18px]" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-ink">{t(bill.titleKey)}</span>
                <span className="mt-1 block text-[10px] font-medium text-muted-foreground">
                  {localizedDate(bill.due, lang, { day: "numeric", month: "short" })} ·{" "}
                  {t(`fin.${bill.frequency}`)}
                </span>
              </span>
              <span className="flex w-[112px] shrink-0 flex-col items-end gap-2">
                <MoneyAmount amount={bill.amount} className="text-right text-ink" />
                <FinanceStatusChip status={status} />
              </span>
            </Button>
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
          const progress = Math.min(1, goal.saved / goal.target);
          const Icon = goal.shared ? Gift : CircleUserRound;
          return (
            <div key={goal.id} className="flex items-center gap-4">
              <span className="relative inline-flex size-20 shrink-0 items-center justify-center">
                <svg
                  viewBox="0 0 80 80"
                  className="absolute inset-0 size-full -rotate-90"
                  aria-hidden
                >
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    fill="none"
                    strokeWidth="6"
                    className="stroke-surface-strong"
                  />
                  <circle
                    cx="40"
                    cy="40"
                    r="34"
                    fill="none"
                    strokeWidth="6"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 34}
                    strokeDashoffset={2 * Math.PI * 34 * (1 - progress)}
                    className="finance-ring stroke-accent"
                  />
                </svg>
                <Icon className="size-6 text-forest" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="mb-1 text-[10px] text-muted-foreground">
                  {t(goal.shared ? "fin.familyGoal" : "fin.individual")}
                </p>
                <h3 className="break-words text-sm font-bold text-ink">{t(goal.titleKey)}</h3>
                <MoneyAmount amount={goal.saved} size="medium" className="mt-2 text-forest" />
                <div className="mt-1 flex flex-wrap items-baseline gap-1 text-[10px] text-muted-foreground">
                  <span>{t("fin.target")}</span>
                  <MoneyAmount amount={goal.target} className="w-auto max-w-full" />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </FinanceSection>
  );
}
export function FinanceBreakdown({
  data,
  animate,
  onAnimationEnd,
}: {
  data: FinanceSnapshot;
  animate: boolean;
  onAnimationEnd: () => void;
}) {
  const { t, lang } = useT();
  const chart = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    const element = chart.current;
    if (!animate || !element) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setStarted(true);
          observer.disconnect();
        }
      },
      { threshold: 0.15 },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [animate]);
  const max = Math.max(...data.breakdown.map((b) => b.amount), 1);
  const trendMax = Math.max(...data.trend, 1);
  const points = data.trend
    .map(
      (value, i) =>
        `${(i / Math.max(data.trend.length - 1, 1)) * 280},${52 - (value / trendMax) * 44}`,
    )
    .join(" ");
  return (
    <FinanceSection title={t("fin.breakdown")}>
      <div
        ref={chart}
        className={cn(
          "finance-chart",
          animate && (started ? "finance-chart-animate" : "finance-chart-pending"),
        )}
        onAnimationEnd={onAnimationEnd}
      >
        <div className="space-y-4">
          {data.breakdown.map((b) => (
            <div
              key={b.category}
              className="grid grid-cols-[minmax(0,1fr)_100px] items-center gap-3"
            >
              <div className="min-w-0">
                <div className="mb-2 text-xs font-medium text-ink">{t(`fin.${b.category}`)}</div>
                <div className="h-2 overflow-hidden rounded-full bg-surface">
                  <div
                    className={cn(
                      "finance-chart-bar h-full rounded-full",
                      financeBarTones[b.category],
                    )}
                    style={{ width: `${(b.amount / max) * 100}%` }}
                  />
                </div>
              </div>
              <MoneyAmount amount={b.amount} className="text-right text-ink" />
            </div>
          ))}
        </div>
        <div className="mt-6 flex items-start justify-between gap-3 border-t border-hairline pt-4">
          <div>
            <p className="text-[11px] text-muted-foreground">{t("fin.compared")}</p>
            <p className="mt-1 flex items-center gap-1 text-lg font-bold text-forest">
              {data.changePercent < 0 ? (
                <ArrowDownLeft className="size-4" aria-hidden />
              ) : (
                <ArrowUpRight className="size-4" aria-hidden />
              )}
              {new Intl.NumberFormat(lang, { signDisplay: "always" }).format(data.changePercent)}%
            </p>
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-right text-[10px] text-muted-foreground">{t("fin.trend")}</p>
            <svg
              viewBox="0 0 280 60"
              role="img"
              aria-label={t("fin.trend")}
              className="finance-trend mt-1 h-12 w-full"
            >
              <polyline points={points} />
            </svg>
          </div>
        </div>
      </div>
    </FinanceSection>
  );
}
export function FinanceInsights() {
  const { t } = useT();
  return (
    <FinanceSection title={t("fin.insights")}>
      <div className="rounded-3xl bg-mint p-4">
        <div className="mb-3 flex items-start gap-2">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-forest" aria-hidden />
          <p className="text-[10px] font-semibold leading-relaxed text-forest">
            {t("fin.insightNote")}
          </p>
        </div>
        <div className="space-y-3">
          {financeInsightKeys.map((key) => (
            <p key={key} className="text-sm leading-relaxed text-ink">
              {t(key)}
            </p>
          ))}
        </div>
      </div>
    </FinanceSection>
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
