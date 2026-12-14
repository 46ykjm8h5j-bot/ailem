import { useState } from "react";
import { Check } from "lucide-react";
import { useT } from "@/i18n";
import { BillSummary } from "./FinancePlanRows";
import { family, type FinanceBill, type FinanceScope } from "@/lib/sampleData";
import { cn } from "@/lib/utils";
import { Avatar, Button } from "./primitives";

import { FinanceSheet, FinanceSwitch } from "./FinanceUI";
import { TransactionForm } from "./TransactionForm";
export function FinancePreviewMenu({
  large,
  onLarge,
  onClose,
}: {
  large: boolean;
  onLarge: (value: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <FinanceSheet title={t("fin.menu")} onClose={onClose}>
      <div className="flex min-h-20 items-center justify-between gap-4 border-y border-hairline py-3">
        <span className="text-sm font-bold text-ink">{t("fin.large")}</span>
        <FinanceSwitch checked={large} onChange={onLarge} label={t("fin.large")} />
      </div>
    </FinanceSheet>
  );
}
export function FinanceBillDetails({
  bill,
  paid,
  onPaid,
  onClose,
}: {
  bill: FinanceBill;
  paid: boolean;
  onPaid: (paid: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  const status = paid ? "paid" : bill.status === "paid" ? "dueSoon" : bill.status;
  return (
    <FinanceSheet title={t(bill.titleKey)} onClose={onClose}>
      <BillSummary bill={bill} status={status} />
      <div className="mt-3 flex min-h-20 items-center justify-between gap-4 border-y border-hairline">
        <span className="text-sm font-bold text-ink">{t("fin.markPaid")}</span>
        <FinanceSwitch checked={paid} onChange={onPaid} label={t("fin.markPaid")} />
      </div>
      {paid && (
        <p className="pop-in mt-4 flex items-center gap-2 text-sm font-semibold text-forest">
          <Check className="size-4" />
          {t("fin.paid")}
        </p>
      )}
      <p className="mt-6 text-xs text-muted-foreground">{t("home.resetNote")}</p>
    </FinanceSheet>
  );
}

export function FinanceAddSheet({
  scope,
  month,
  initialAmount,
  onClose,
  onSave,
}: {
  scope: FinanceScope;
  month: string;
  initialAmount: number;
  onClose: () => void;
  onSave: () => void;
}) {
  const [who, setWho] = useState("leyla");
  return (
    <TransactionForm
      scope={scope}
      date={month + "-28"}
      onClose={onClose}
      preview={{ initialAmount, onSave }}
      author={
        <>
          {family
            .filter((p) => p.id === "leyla" || (scope === "family" && p.id === "rashad"))
            .map((person) => (
              <Button
                variant="soft"
                key={person.id}
                aria-label={person.name}
                aria-pressed={who === person.id}
                onClick={() => setWho(person.id)}
                className={cn("px-3 text-xs", who !== person.id && "bg-surface text-ink")}
              >
                <Avatar initials={person.initials} tone={person.tone} size={24} />
                {person.name}
              </Button>
            ))}
        </>
      }
    />
  );
}
