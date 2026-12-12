import { useState } from "react";
import { Bike, Paintbrush, Plus, ShoppingBag } from "lucide-react";
import { useT } from "@/i18n";
import { financeLargeMinor, youthMoney } from "@/lib/sampleData";
import { Button } from "./primitives";
import { FinanceSample, FinanceSection, FinanceSheet, FinanceSwitch } from "./FinanceUI";
import { MoneyAmount } from "./MoneyAmount";
import { FinanceTransactions } from "./FinanceSections";
import { PurchaseRequests } from "./PurchaseRequests";
import { YouthMoneyForm, type YouthMoneyFormKind } from "./YouthMoneyForms";

export function YouthMoney({ onClose }: { onClose: () => void }) {
  const { t } = useT();
  const [large, setLarge] = useState(false);
  const [form, setForm] = useState<YouthMoneyFormKind | null>(null);
  const [toast, setToast] = useState(false);
  if (form)
    return (
      <YouthMoneyForm
        kind={form}
        initialAmount={large ? financeLargeMinor : 0}
        onClose={() => setForm(null)}
        onSave={() => {
          setForm(null);
          setToast(true);
        }}
      />
    );
  return (
    <FinanceSheet title={t("money.title")} onClose={onClose}>
      {toast && (
        <p
          role="status"
          className="sticky top-0 z-10 mb-5 rounded-2xl bg-mint p-4 text-sm text-forest"
        >
          {t("fin.toast")}
        </p>
      )}
      <div className="flex items-center justify-between gap-4 border-y border-hairline py-3">
        <span className="text-xs font-semibold">{t("fin.large")}</span>
        <FinanceSwitch checked={large} onChange={setLarge} label={t("fin.large")} />
      </div>
      <section className="py-6">
        <div className="mb-3 flex justify-between gap-3">
          <h3 className="text-sm text-muted-foreground">{t("money.balance")}</h3>
          <FinanceSample />
        </div>
        <MoneyAmount
          amount={large ? financeLargeMinor : youthMoney.balance}
          size="hero"
          marker="youth-hero"
        />
      </section>
      <FinanceSection title={t("money.allowance")}>
        <div className="grid grid-cols-2 gap-x-5 gap-y-6">
          {(["allowance", "received", "spending", "savings"] as const).map((key) => (
            <div key={key} className="min-w-0">
              <p className="mb-2 text-xs text-muted-foreground">{t(`money.${key}`)}</p>
              <MoneyAmount amount={youthMoney[key]} size="medium" />
            </div>
          ))}
        </div>
      </FinanceSection>
      <FinanceSection title={t("fin.goals")}>
        <div className="space-y-6">
          {youthMoney.goals.map((goal, index) => (
            <div key={goal.id} className="flex items-center gap-4">
              <span
                role="progressbar"
                aria-label={t(goal.titleKey)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round((goal.saved / goal.target) * 100)}
                className="relative flex size-20 shrink-0 items-center justify-center text-forest"
              >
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
                    strokeDasharray={214}
                    strokeDashoffset={214 * (1 - goal.saved / goal.target)}
                    className="finance-ring stroke-accent"
                  />
                </svg>
                {index === 0 ? <Bike className="size-6" /> : <Paintbrush className="size-6" />}
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold">{t(goal.titleKey)}</h3>
                <MoneyAmount amount={goal.saved} size="medium" className="mt-2 text-forest" />
                <span className="mt-1 block text-xs text-muted-foreground">{t("fin.target")}</span>
                <MoneyAmount amount={goal.target} />
              </div>
            </div>
          ))}
        </div>
      </FinanceSection>
      <div className="mt-6 flex flex-col gap-3">
        <Button
          icon={Plus}
          className="min-h-14"
          onClick={() => {
            setToast(false);
            setForm("spending");
          }}
        >
          {t("money.record")}
        </Button>
        <Button
          variant="soft"
          icon={ShoppingBag}
          className="min-h-14"
          onClick={() => {
            setToast(false);
            setForm("purchase");
          }}
        >
          {t("request.new")}
        </Button>
      </div>
      <FinanceTransactions
        transactions={youthMoney.transactions}
        largeAmount={large ? financeLargeMinor : null}
      />
      <PurchaseRequests />
      <p className="mt-5 text-xs text-muted-foreground">{t("home.resetNote")}</p>
    </FinanceSheet>
  );
}
