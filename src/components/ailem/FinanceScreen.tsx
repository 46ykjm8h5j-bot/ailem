import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Lock,
  Plus,
  RefreshCw,
  Users,
} from "lucide-react";
import { useT } from "@/i18n";
import { localizedDate } from "@/lib/calendar";
import {
  financeInitialMonth,
  financeLargeMinor,
  financeMonths,
  financeSnapshots,
  type FinanceBill,
  type FinanceScope,
} from "@/lib/sampleData";
import { cn } from "@/lib/utils";
import { showGuardianPreview, type PreviewRole } from "@/lib/previewRoles";
import { GuardianFinance } from "./GuardianFinance";
import { Button, IconButton, SegmentedControl, Skeleton } from "./primitives";
import { MoneyAmount } from "./MoneyAmount";
import { FinanceSample } from "./FinanceUI";
import {
  FinanceAddSheet,
  FinanceBillDetails,
  FinanceMonthPicker,
  FinancePreviewMenu,
} from "./FinanceSheets";
import {
  FinanceBills,
  FinanceBreakdown,
  FinanceBudgets,
  FinanceGoals,
  FinanceInsights,
  FinanceTransactions,
} from "./FinanceSections";

type FinanceSheetKind = "preview" | "month" | "add" | null;
export function FinanceScreen({ active, role = "adult" }: { active: boolean; role?: PreviewRole }) {
  const { t, lang } = useT();
  const [scope, setScope] = useState<FinanceScope>("personal");
  const [month, setMonth] = useState(financeInitialMonth);
  const [sheet, setSheet] = useState<FinanceSheetKind>(null);
  const [bill, setBill] = useState<FinanceBill | null>(null);
  const [large, setLarge] = useState(false);
  const [paid, setPaid] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(true);
  const [mounted, setMounted] = useState(false);
  const [toast, setToast] = useState(false);
  const [pull, setPull] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const touchStart = useRef<number | null>(null);
  const chartSeen = useRef(new Set<FinanceScope>());
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    setMounted(true);
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    };
  }, []);
  useEffect(() => {
    if (!active || !busy) return;
    const id = setTimeout(() => setBusy(false), 800);
    return () => clearTimeout(id);
  }, [active, busy]);
  const data = financeSnapshots[scope][month];
  if (!data) return null;
  const billKey = (selectedBill: FinanceBill) => `${scope}:${month}:${selectedBill.id}`;
  const markSaved = () => {
    setSheet(null);
    setToast(true);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(false), 3000);
  };
  const moveMonth = (direction: number) => {
    const next = financeMonths[financeMonths.indexOf(month) + direction];
    if (next) setMonth(next);
  };
  const refresh = () => {
    setBusy(true);
    if (refreshTimer.current) clearTimeout(refreshTimer.current);
    refreshTimer.current = setTimeout(() => setBusy(false), 800);
  };
  const selectedPaid = bill ? (paid[billKey(bill)] ?? bill.status === "paid") : false;
  return (
    <div
      ref={root}
      className="finance-screen min-h-full px-5 pb-24 pt-2"
      onTouchStart={(event) => {
        touchStart.current =
          (root.current?.closest(".tab-panel")?.scrollTop ?? 0) <= 0 && !busy
            ? (event.touches[0]?.clientY ?? null)
            : null;
      }}
      onTouchMove={(event) => {
        if (touchStart.current !== null)
          setPull(
            Math.max(
              0,
              Math.min(
                100,
                ((event.touches[0]?.clientY ?? touchStart.current) - touchStart.current) * 0.5,
              ),
            ),
          );
      }}
      onTouchEnd={() => {
        if (pull >= 64) refresh();
        touchStart.current = null;
        setPull(0);
      }}
      onTouchCancel={() => {
        touchStart.current = null;
        setPull(0);
      }}
    >
      {pull > 0 && (
        <div className="flex justify-center py-2">
          <RefreshCw className="size-5 text-forest" aria-label={t("home.refreshing")} />
        </div>
      )}
      <div className="mb-4 flex items-center justify-between gap-2">
        <div>
          <span className="rounded-full bg-pastel-peach px-3 py-1 text-[10px] font-semibold text-ink">
            {t("design.preview")}
          </span>
          <h1 className="mt-3 text-[27px] font-extrabold text-ink">{t("tab.finance")}</h1>
        </div>
        <IconButton icon={Ellipsis} label={t("fin.menu")} onClick={() => setSheet("preview")} />
      </div>
      <SegmentedControl
        value={scope}
        onChange={setScope}
        options={[
          { value: "personal", label: t("fin.personal") },
          { value: "family", label: t("fin.family") },
        ]}
      />
      <p
        key={`finance-privacy-${scope}`}
        className="scope-in mt-3 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground"
      >
        {scope === "personal" ? (
          <Lock className="size-3" aria-hidden />
        ) : (
          <Users className="size-3" aria-hidden />
        )}
        {t(scope === "personal" ? "fin.privateHint" : "fin.familyHint")}
      </p>
      <p className="finance-honesty sticky top-0 z-20 -mx-5 mt-3 px-5 py-3 text-center text-[10px] leading-relaxed text-muted-foreground">
        {t("fin.honesty")}
      </p>
      {busy ? (
        <div role="status" aria-label={t("home.loading")} className="space-y-5 py-5">
          <Skeleton className="h-8 w-1/2" />
          <Skeleton className="h-16 w-full" />
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-16" />
            <Skeleton className="h-16" />
          </div>
          <Skeleton className="h-32 w-full" />
        </div>
      ) : (
        <div key={`finance-content-${scope}`} className="scope-in">
          <section className="pt-2">
            <div className="flex items-center justify-between gap-2">
              <IconButton
                icon={ChevronLeft}
                label={t("fin.prev")}
                onClick={() => moveMonth(-1)}
                disabled={month === financeMonths[0]}
                className="bg-transparent shadow-none"
              />
              <Button
                variant="soft"
                aria-label={t("fin.month")}
                onClick={() => setSheet("month")}
                className="min-w-0 bg-transparent px-2 text-xs capitalize text-ink"
              >
                {localizedDate(`${month}-01`, lang, { month: "long", year: "numeric" })}
              </Button>
              <IconButton
                icon={ChevronRight}
                label={t("fin.next")}
                onClick={() => moveMonth(1)}
                disabled={month === financeMonths.at(-1)}
                className="bg-transparent shadow-none"
              />
            </div>
            <div className="mt-4 flex items-center justify-between">
              <p className="text-xs font-semibold text-muted-foreground">{t("fin.balance")}</p>
              <FinanceSample />
            </div>
            <MoneyAmount
              amount={large ? financeLargeMinor : data.balance}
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
                <MoneyAmount amount={data.income} size="medium" className="text-forest" />
              </div>
              <div className="min-w-0 pl-4">
                <p className="mb-2 flex items-center gap-1 text-xs text-muted-foreground">
                  <ArrowUpRight className="size-4" aria-hidden />
                  {t("fin.expenses")}
                </p>
                <MoneyAmount amount={data.expenses} size="medium" className="text-ink" />
              </div>
            </div>
          </section>
          <FinanceBudgets data={data} />
          {showGuardianPreview(role, scope) && active && <GuardianFinance />}
          <FinanceBills
            data={data}
            paid={Object.fromEntries(
              data.bills.map((b) => [b.id, paid[billKey(b)] ?? b.status === "paid"]),
            )}
            onBill={setBill}
          />
          <FinanceGoals data={data} />
          <FinanceBreakdown
            data={data}
            animate={!chartSeen.current.has(scope)}
            onAnimationEnd={() => chartSeen.current.add(scope)}
          />
          <FinanceInsights />
          <FinanceTransactions
            transactions={data.transactions}
            largeAmount={large ? financeLargeMinor : null}
          />
          <p className="mt-6 text-[10px] leading-relaxed text-muted-foreground">
            {t("home.resetNote")}
          </p>
        </div>
      )}
      {mounted &&
        active &&
        createPortal(
          <div className="finance-add-dock">
            <IconButton
              icon={Plus}
              label={t("fin.add")}
              className="size-14 bg-forest text-primary-foreground shadow-float"
              onClick={() => setSheet("add")}
            />
          </div>,
          document.body,
        )}
      {mounted &&
        toast &&
        createPortal(
          <div
            role="status"
            className="finance-toast toast-in rounded-2xl bg-ink px-4 py-3 text-center text-xs font-semibold text-primary-foreground shadow-float"
          >
            {t("fin.toast")}
          </div>,
          document.body,
        )}
      {sheet === "preview" && (
        <FinancePreviewMenu large={large} onLarge={setLarge} onClose={() => setSheet(null)} />
      )}
      {sheet === "month" && (
        <FinanceMonthPicker month={month} onMonth={setMonth} onClose={() => setSheet(null)} />
      )}
      {sheet === "add" && (
        <FinanceAddSheet
          scope={scope}
          month={month}
          initialAmount={large ? financeLargeMinor : 0}
          onClose={() => setSheet(null)}
          onSave={markSaved}
        />
      )}
      {bill && (
        <FinanceBillDetails
          bill={bill}
          paid={selectedPaid}
          onPaid={(value) => setPaid((previous) => ({ ...previous, [billKey(bill)]: value }))}
          onClose={() => setBill(null)}
        />
      )}
    </div>
  );
}
