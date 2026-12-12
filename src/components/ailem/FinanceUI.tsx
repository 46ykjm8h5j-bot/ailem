import type { ReactNode } from "react";
import {
  Building2,
  ShoppingBasket,
  Bus,
  Utensils,
  GraduationCap,
  PawPrint,
  Ticket,
  ShoppingBag,
  CircleEllipsis,
  CheckCircle2,
  Clock3,
  TriangleAlert,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import type { FinanceCategory } from "@/lib/sampleData";
import { BottomSheet } from "./BottomSheet";
import { Button, IconButton } from "./primitives";

export const financeCategories: FinanceCategory[] = [
  "housing",
  "groceries",
  "transport",
  "restaurants",
  "education",
  "pets",
  "entertainment",
  "shopping",
  "other",
];
export const financeIcons: Record<FinanceCategory, LucideIcon> = {
  housing: Building2,
  groceries: ShoppingBasket,
  transport: Bus,
  restaurants: Utensils,
  education: GraduationCap,
  pets: PawPrint,
  entertainment: Ticket,
  shopping: ShoppingBag,
  other: CircleEllipsis,
};
export const financeTones: Record<FinanceCategory, string> = {
  housing: "bg-pastel-blue text-ink",
  groceries: "bg-mint text-forest",
  transport: "bg-surface-strong text-forest",
  restaurants: "bg-pastel-peach text-ink",
  education: "bg-pastel-blue text-ink",
  pets: "bg-mint text-forest",
  entertainment: "bg-pastel-peach text-ink",
  shopping: "bg-surface-strong text-forest",
  other: "bg-surface text-ink",
};
export const financeBarTones: Record<FinanceCategory, string> = {
  housing: "bg-finance-blue",
  groceries: "bg-accent",
  transport: "bg-forest",
  restaurants: "bg-finance-peach",
  education: "bg-finance-blue",
  pets: "bg-accent",
  entertainment: "bg-finance-peach",
  shopping: "bg-forest",
  other: "bg-finance-neutral",
};
export function FinanceSample() {
  const { t } = useT();
  return (
    <span className="text-[10px] font-semibold text-muted-foreground">{t("sample.label")}</span>
  );
}
export function FinanceSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-8">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-[18px] font-extrabold text-ink">{title}</h2>
        <FinanceSample />
      </div>
      {children}
    </section>
  );
}
export function FinanceSheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useT();
  return (
    <BottomSheet open onClose={onClose} initial="full" label={title}>
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <FinanceSample />
          <h2 className="mt-1 break-words text-xl font-extrabold text-ink">{title}</h2>
          <p className="mt-2 text-xs text-muted-foreground">{t("design.preview")}</p>
        </div>
        <IconButton icon={X} label={t("sheet.close")} onClick={onClose} className="shrink-0" />
      </div>
      {children}
    </BottomSheet>
  );
}
export type FinanceStatus = "onTrack" | "near" | "over" | "paid" | "dueSoon" | "overdue";
export function FinanceStatusChip({ status }: { status: FinanceStatus }) {
  const { t } = useT();
  const Icon =
    status === "onTrack" || status === "paid"
      ? CheckCircle2
      : status === "near" || status === "dueSoon"
        ? Clock3
        : TriangleAlert;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[10px] font-semibold",
        status === "over" || status === "overdue"
          ? "bg-destructive/10 text-destructive"
          : status === "near" || status === "dueSoon"
            ? "bg-pastel-peach text-ink"
            : "bg-mint text-forest",
      )}
    >
      <Icon className="size-3" aria-hidden />
      {t(`fin.${status}`)}
    </span>
  );
}
export function FinanceSwitch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <Button
      variant="soft"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="h-11 w-[60px] shrink-0 bg-transparent px-1 shadow-none"
    >
      <span
        className={cn(
          "finance-switch-track relative flex h-8 w-[52px] items-center rounded-full p-1",
          checked ? "bg-forest" : "bg-surface-strong",
        )}
        data-checked={checked}
      >
        <span className="finance-switch-knob size-6 rounded-full bg-card shadow-soft" />
      </span>
    </Button>
  );
}
