import { ArrowDownLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight } from "lucide-react";
import { useT } from "@/i18n";
import { localizedDate } from "@/lib/calendar";
import { cn } from "@/lib/utils";
import { Button, IconButton } from "./primitives";
import { MoneyAmount } from "./MoneyAmount";
import { FinanceSheet, FinanceSample } from "./FinanceUI";

export function FinanceMonth({
  month,
  moveMonth,
  onPick,
  previousDisabled,
  nextDisabled,
  preview = false,
  figures,
}: {
  month: string;
  moveMonth: (direction: number) => void;
  onPick: () => void;
  previousDisabled: boolean;
  nextDisabled: boolean;
  preview?: boolean;
  figures: { balance: number; income: number; expenses: number } | null;
}) {
  const { t, lang } = useT();
  return (
    <section className="pt-2">
      <div className="flex items-center justify-between gap-2">
        <IconButton
          icon={ChevronLeft}
          label={t("fin.prev")}
          onClick={() => moveMonth(-1)}
          disabled={previousDisabled}
          className="bg-transparent shadow-none"
        />
        <Button
          variant="soft"
          aria-label={t("fin.month")}
          onClick={onPick}
          className="min-w-0 bg-transparent px-2 text-xs capitalize text-ink"
        >
          {localizedDate(`${month}-01`, lang, { month: "long", year: "numeric" })}
        </Button>
        <IconButton
          icon={ChevronRight}
          label={t("fin.next")}
          onClick={() => moveMonth(1)}
          disabled={nextDisabled}
          className="bg-transparent shadow-none"
        />
      </div>
      {figures && (
        <>
          <div className="mt-4 flex items-center justify-between">
            <p className="text-xs font-semibold text-muted-foreground">
              {t(preview ? "fin.balance" : "fin.result")}
            </p>
            {preview && <FinanceSample />}
          </div>
          <MoneyAmount
            amount={figures.balance}
            size="hero"
            marker="hero"
            className="mt-3 text-ink"
          />
          <div className="mt-6 grid grid-cols-2 divide-x divide-hairline">
            <div className="min-w-0 pr-4">
              <p className="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
                <ArrowDownLeft className="size-4 text-forest" aria-hidden />
                {t("fin.income")}
              </p>
              <MoneyAmount amount={figures.income} size="medium" className="text-forest" />
            </div>
            <div className="min-w-0 pl-4">
              <p className="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
                <ArrowUpRight className="size-4" aria-hidden />
                {t("fin.expenses")}
              </p>
              <MoneyAmount amount={figures.expenses} size="medium" className="text-ink" />
            </div>
          </div>
        </>
      )}
    </section>
  );
}
export function FinanceMonthPicker({
  month,
  months,
  preview = false,
  onMonth,
  onClose,
}: {
  month: string;
  months: readonly string[];
  preview?: boolean;
  onMonth: (month: string) => void;
  onClose: () => void;
}) {
  const { t, lang } = useT();
  return (
    <FinanceSheet preview={preview} title={t("fin.month")} onClose={onClose}>
      <div className="space-y-2">
        {months.map((value) => (
          <Button
            key={value}
            variant="soft"
            aria-pressed={month === value}
            onClick={() => {
              onMonth(value);
              onClose();
            }}
            className={cn(
              "min-h-16 w-full justify-between px-4",
              month !== value && "bg-surface text-ink",
            )}
          >
            {localizedDate(`${value}-01`, lang, { month: "long", year: "numeric" })}
            {month === value && <Check className="size-4" aria-hidden />}
          </Button>
        ))}
      </div>
    </FinanceSheet>
  );
}
