import {
  Check,
  CheckCircle2,
  Clock3,
  HelpCircle,
  MessageCircle,
  ShoppingBag,
  Shuffle,
  XCircle,
} from "lucide-react";
import { useT } from "@/i18n";
import { purchaseRequests, type PurchaseStatus } from "@/lib/sampleData";
import { cn } from "@/lib/utils";
import { Button } from "./primitives";
import { FinanceSection } from "./FinanceUI";
import { MoneyAmount } from "./MoneyAmount";

const statusIcons = {
  waiting: Clock3,
  question: HelpCircle,
  alternative: Shuffle,
  approved: CheckCircle2,
  declined: XCircle,
  bought: ShoppingBag,
};
const statusTones = {
  waiting: "bg-surface-strong text-ink",
  question: "bg-pastel-peach text-ink",
  alternative: "bg-pastel-blue text-ink",
  approved: "bg-mint text-forest",
  declined: "bg-surface text-muted-foreground",
  bought: "bg-forest text-primary-foreground",
};
export function PurchaseStatusChip({ status }: { status: PurchaseStatus }) {
  const { t } = useT();
  const Icon = statusIcons[status];
  return (
    <span
      data-request-status={status}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold",
        statusTones[status],
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {t(`request.${status}`)}
    </span>
  );
}
export function PurchaseRequests({
  guardian = false,
  onAction,
}: {
  guardian?: boolean;
  onAction?: () => void;
}) {
  const { t } = useT();
  return (
    <FinanceSection title={t("request.title")}>
      <p className="mb-3 text-xs leading-relaxed text-muted-foreground">
        {t("request.explanation")}
      </p>
      <div className="divide-y divide-hairline">
        {purchaseRequests.map((request) => (
          <article key={request.id} className="py-5">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-strong text-forest">
                <ShoppingBag className="size-5" aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="text-sm font-bold">{t(request.titleKey)}</h3>
                <MoneyAmount amount={request.amount} className="mt-1" />
                <div className="mt-3">
                  <PurchaseStatusChip status={request.status} />
                </div>
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
              {t("youth.sample.reason")}
            </p>
            {request.responseKey && (
              <p className="mt-2 text-sm leading-relaxed">{t(request.responseKey)}</p>
            )}
            {guardian && (
              <div className="mt-4 flex flex-wrap gap-2">
                {(
                  [
                    { key: "approve", icon: Check },
                    { key: "decline", icon: XCircle },
                    { key: "question", icon: MessageCircle },
                    { key: "alternative", icon: Shuffle },
                    { key: "later", icon: Clock3 },
                  ] as const
                ).map((action) => (
                  <Button
                    key={action.key}
                    variant="soft"
                    icon={action.icon}
                    onClick={onAction}
                    className="min-h-11 px-3 text-xs"
                  >
                    {t(`guardian.${action.key}`)}
                  </Button>
                ))}
              </div>
            )}
          </article>
        ))}
      </div>
    </FinanceSection>
  );
}
