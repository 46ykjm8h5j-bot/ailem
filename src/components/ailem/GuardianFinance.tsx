import { useState } from "react";
import { ChevronRight, Gift, ShoppingBag } from "lucide-react";
import { useT } from "@/i18n";
import { Button } from "./primitives";
import { FinanceSample, FinanceSheet } from "./FinanceUI";
import { PurchaseRequests } from "./PurchaseRequests";
import { YouthMoneyForm } from "./YouthMoneyForms";

/** Only mounted in the adult Family Finance preview; not an authorization mechanism. */
export function GuardianFinance() {
  const { t } = useT();
  const [sheet, setSheet] = useState<"requests" | "allowance" | null>(null);
  const [toast, setToast] = useState(false);
  return (
    <section className="mt-6 border-y border-hairline py-3">
      <div className="mb-2 flex justify-end">
        <FinanceSample />
      </div>
      <Button
        icon={ShoppingBag}
        variant="soft"
        className="min-h-16 w-full justify-start rounded-none bg-transparent px-0 text-sm text-ink"
        onClick={() => {
          setToast(false);
          setSheet("requests");
        }}
      >
        {t("guardian.requests")}
        <ChevronRight className="ml-auto size-4 shrink-0" aria-hidden />
      </Button>
      <Button
        icon={Gift}
        variant="soft"
        className="min-h-16 w-full justify-start rounded-none bg-transparent px-0 text-sm text-ink"
        onClick={() => {
          setToast(false);
          setSheet("allowance");
        }}
      >
        {t("guardian.give")}
        <ChevronRight className="ml-auto size-4 shrink-0" aria-hidden />
      </Button>
      {toast && sheet !== "requests" && (
        <p role="status" className="my-3 text-sm text-forest">
          {t("fin.toast")}
        </p>
      )}
      {sheet === "requests" && (
        <FinanceSheet title={t("guardian.requests")} onClose={() => setSheet(null)}>
          {toast && (
            <p
              role="status"
              className="sticky top-0 z-10 rounded-2xl bg-mint p-3 text-sm text-forest"
            >
              {t("fin.toast")}
            </p>
          )}
          <PurchaseRequests guardian onAction={() => setToast(true)} />
        </FinanceSheet>
      )}
      {sheet === "allowance" && (
        <YouthMoneyForm
          kind="allowance"
          onClose={() => setSheet(null)}
          onSave={() => {
            setSheet(null);
            setToast(true);
          }}
        />
      )}
    </section>
  );
}
