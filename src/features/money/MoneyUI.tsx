import type { ReactNode } from "react";
import {
  ArrowLeftRight,
  Ban,
  CheckCircle2,
  Clock3,
  HeartHandshake,
  Info,
  PiggyBank,
  RefreshCw,
  ShoppingBag,
  TriangleAlert,
  Wallet,
  WifiOff,
  X,
  XCircle,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { MoneyAmount } from "@/components/ailem/MoneyAmount";
import { Button, IconButton, Skeleton } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import { parseMinorInput, requiresAmountConfirmation } from "@/lib/finance";
import { cn } from "@/lib/utils";
import type {
  MoneyBucket,
  MoneyLedgerType,
  PurchaseRequestKind,
  PurchaseRequestStatus,
} from "./types";

export const BUCKET_META: Record<
  MoneyBucket,
  {
    icon: typeof Wallet;
    chipClass: string;
    cardClass: string;
    labelKey: "m5.bucket.spend" | "m5.bucket.save" | "m5.bucket.give";
  }
> = {
  spend: {
    icon: Wallet,
    chipClass: "bg-mint text-forest",
    cardClass: "bg-mint/70 text-ink",
    labelKey: "m5.bucket.spend",
  },
  save: {
    icon: PiggyBank,
    chipClass: "bg-pastel-blue text-ink",
    cardClass: "bg-pastel-blue/70 text-ink",
    labelKey: "m5.bucket.save",
  },
  give: {
    icon: HeartHandshake,
    chipClass: "bg-pastel-peach text-ink",
    cardClass: "bg-pastel-peach/70 text-ink",
    labelKey: "m5.bucket.give",
  },
};

export function BucketChip({
  bucket,
  amountMinor,
  className,
}: {
  bucket: MoneyBucket;
  amountMinor?: number | bigint;
  className?: string;
}) {
  const { t } = useT();
  const meta = BUCKET_META[bucket];
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold",
        meta.chipClass,
        className,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span>{t(meta.labelKey)}</span>
      {amountMinor !== undefined && (
        <span className="ml-0.5 font-bold">
          <MoneyAmount amount={amountMinor} size="row" />
        </span>
      )}
    </span>
  );
}

export function RequestStatusChip({ status }: { status: PurchaseRequestStatus }) {
  const { t } = useT();
  const Icon =
    status === "approved"
      ? CheckCircle2
      : status === "declined"
        ? XCircle
        : status === "cancelled"
          ? Ban
          : Clock3;
  const tone =
    status === "approved"
      ? "bg-mint text-forest"
      : status === "declined"
        ? "bg-destructive/10 text-destructive"
        : status === "cancelled"
          ? "bg-surface-strong text-muted-foreground"
          : "bg-pastel-peach text-ink";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold",
        tone,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {t(`m5.status.${status}`)}
    </span>
  );
}

export function RequestKindChip({ kind }: { kind: PurchaseRequestKind }) {
  const { t } = useT();
  const Icon =
    kind === "bucket_move" ? ArrowLeftRight : kind === "give_out" ? HeartHandshake : ShoppingBag;
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface px-2.5 py-1 text-[11px] font-semibold text-ink">
      <Icon className="size-3.5 shrink-0 text-forest" aria-hidden />
      {t(`m5.reqKind.${kind}`)}
    </span>
  );
}

export function MoneyHonestyNotice({ className }: { className?: string }) {
  const { t } = useT();
  return (
    <p
      className={cn(
        "flex items-start gap-2 rounded-2xl bg-surface px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground",
        className,
      )}
    >
      <Info className="mt-0.5 size-4 shrink-0 text-forest" aria-hidden />
      <span>{t("m5.honesty")}</span>
    </p>
  );
}

export function MoneyOfflineBanner({ online }: { online: boolean }) {
  const { t } = useT();
  if (online) return null;
  return (
    <div
      role="status"
      className="mb-4 flex items-center gap-2.5 rounded-2xl bg-pastel-peach px-4 py-3 text-xs font-semibold text-ink"
    >
      <WifiOff className="size-4 shrink-0" aria-hidden />
      <span>{t("m5.offline")}</span>
    </div>
  );
}

export function MoneySheet({
  title,
  subtitle,
  onClose,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useT();
  return (
    <BottomSheet open onClose={onClose} initial="full" label={title}>
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="break-words text-xl font-extrabold text-ink">{title}</h2>
          {subtitle && <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <IconButton icon={X} label={t("sheet.close")} onClick={onClose} className="shrink-0" />
      </div>
      {children}
    </BottomSheet>
  );
}

export function MoneySkeleton() {
  const { t } = useT();
  return (
    <div role="status" aria-label={t("home.loading")} className="space-y-4 py-4">
      <Skeleton className="h-24 w-full rounded-3xl" />
      <div className="grid grid-cols-3 gap-2">
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-20 rounded-2xl" />
        <Skeleton className="h-20 rounded-2xl" />
      </div>
      <Skeleton className="h-14 w-full rounded-2xl" />
      <Skeleton className="h-28 w-full rounded-2xl" />
    </div>
  );
}

export function PullToRefreshHeader({
  refreshing,
  onRefresh,
}: {
  refreshing: boolean;
  onRefresh: () => void;
}) {
  const { t } = useT();
  return (
    <Button
      variant="soft"
      icon={RefreshCw}
      onClick={onRefresh}
      disabled={refreshing}
      aria-label={t("m5.refresh")}
      className="min-h-11 px-3 text-xs"
    >
      {refreshing ? t("home.refreshing") : t("m5.refresh")}
    </Button>
  );
}

export function MoneyAmountField({
  label,
  value,
  onChange,
  largeConfirmed,
  onConfirmLarge,
  error,
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  largeConfirmed: boolean;
  onConfirmLarge: () => void;
  error?: string | null;
}) {
  const { t, lang } = useT();
  const parsed = parseMinorInput(value, lang);
  const needsConfirm = parsed !== null && requiresAmountConfirmation(parsed);

  return (
    <div className="space-y-2">
      <label className="block text-xs font-semibold text-muted-foreground">
        {label} ({t("fin.currency")})
      </label>
      <input
        type="text"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder="0.00"
        className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-4 text-base font-bold text-ink focus:border-forest focus:outline-none"
      />
      {parsed !== null && parsed > 0n && (
        <div className="rounded-xl bg-surface px-3 py-2">
          <MoneyAmount amount={parsed} size="medium" className="text-ink" />
        </div>
      )}
      {needsConfirm && !largeConfirmed && (
        <div className="rounded-2xl bg-pastel-peach p-3.5 text-xs text-ink">
          <p className="flex items-start gap-2 font-semibold">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{t("m5.confirmLarge")}</span>
          </p>
          <Button
            variant="soft"
            onClick={onConfirmLarge}
            className="mt-3 min-h-11 w-full bg-card text-xs font-bold text-ink"
          >
            {t("m5.confirmLargeBtn")}
          </Button>
        </div>
      )}
      {error && <p className="text-xs font-semibold text-destructive">{error}</p>}
    </div>
  );
}

export function ledgerTypeLabelKey(
  type: MoneyLedgerType,
):
  | "m5.type.allowance"
  | "m5.type.bonus"
  | "m5.type.chore_reward"
  | "m5.type.gift"
  | "m5.type.spend"
  | "m5.type.transfer_in"
  | "m5.type.transfer_out"
  | "m5.type.adjustment"
  | "m5.type.refund"
  | "m5.type.given" {
  return `m5.type.${type}`;
}

export function moneyErrorKey(
  code: string,
):
  | "m5.err.insufficient"
  | "m5.err.alreadyDecided"
  | "m5.err.cannotReverseReversal"
  | "m5.err.alreadyReversed"
  | "m5.err.forbidden"
  | "m5.err.invalid"
  | "m5.err.generic" {
  if (code === "insufficient_balance") return "m5.err.insufficient";
  if (code === "already_decided") return "m5.err.alreadyDecided";
  if (code === "cannot_reverse_reversal") return "m5.err.cannotReverseReversal";
  if (code === "already_reversed") return "m5.err.alreadyReversed";
  if (code === "forbidden" || code === "unauthorized") return "m5.err.forbidden";
  if (code === "invalid_input" || code === "invalid_amount" || code === "invalid_split") {
    return "m5.err.invalid";
  }
  return "m5.err.generic";
}
