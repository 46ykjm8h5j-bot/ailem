import { Users, Gift, CircleUserRound } from "lucide-react";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { localizedDate } from "@/lib/calendar";
import { budgetStatus } from "@/lib/finance";
import type { FinanceCategory } from "@/features/money/financeModel";
import { financeIcons, financeTones, FinanceStatusChip, type FinanceStatus } from "./FinanceUI";
import { MoneyAmount } from "./MoneyAmount";
import { Button } from "./primitives";

export function BudgetBar({
  b,
}: {
  b: {
    id: string;
    familyBudget?: boolean;
    category: FinanceCategory;
    limit: number;
    spent: number;
  };
}) {
  const { t, lang } = useT();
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
}
type BillDisplay = {
  category: FinanceCategory;
  due: string;
  frequency: "none" | "monthly" | "yearly";
  amount: number;
};
export function BillListRow({
  bill,
  title,
  status,
  onOpen,
}: {
  bill: BillDisplay;
  title: string;
  status: FinanceStatus;
  onOpen: () => void;
}) {
  const { t, lang } = useT();
  const Icon = financeIcons[bill.category];
  return (
    <Button
      variant="soft"
      aria-label={title}
      onClick={onOpen}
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
        <span className="block break-words text-sm font-bold text-ink">{title}</span>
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
}
export function BillSummary({ bill, status }: { bill: BillDisplay; status: FinanceStatus }) {
  const { t, lang } = useT();
  return (
    <>
      {" "}
      <div className="mb-6">
        <MoneyAmount amount={bill.amount} size="hero" className="text-ink" />
        <div className="mt-3">
          <FinanceStatusChip status={status} />
        </div>
      </div>
      <dl className="divide-y divide-hairline">
        <div className="py-4">
          <dt className="text-xs text-muted-foreground">{t("fin.due")}</dt>
          <dd className="mt-1 text-sm font-semibold text-ink">
            {localizedDate(bill.due, lang, {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </dd>
        </div>
        <div className="py-4">
          <dt className="text-xs text-muted-foreground">{t("fin.frequency")}</dt>
          <dd className="mt-1 text-sm font-semibold text-ink">{t(`fin.${bill.frequency}`)}</dd>
        </div>
        <div className="py-4">
          <dt className="text-xs text-muted-foreground">{t("fin.category")}</dt>
          <dd className="mt-1 text-sm font-semibold text-ink">{t(`fin.${bill.category}`)}</dd>
        </div>
      </dl>
    </>
  );
}
export function GoalRing({
  goal,
  title,
}: {
  goal: { id: string; saved: number; target: number; shared: boolean };
  title: string;
}) {
  const { t } = useT();
  const progress = Math.min(1, goal.saved / goal.target);
  const Icon = goal.shared ? Gift : CircleUserRound;
  return (
    <div key={goal.id} className="flex items-center gap-4">
      <span className="relative inline-flex size-20 shrink-0 items-center justify-center">
        <svg viewBox="0 0 80 80" className="absolute inset-0 size-full -rotate-90" aria-hidden>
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
        <h3 className="break-words text-sm font-bold text-ink">{title}</h3>
        <MoneyAmount amount={goal.saved} size="medium" className="mt-2 text-forest" />
        <div className="mt-1 flex flex-wrap items-baseline gap-1 text-[10px] text-muted-foreground">
          <span>{t("fin.target")}</span>
          <MoneyAmount amount={goal.target} className="w-auto max-w-full" />
        </div>
      </div>
    </div>
  );
}
