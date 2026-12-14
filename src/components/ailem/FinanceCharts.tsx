import { useRef, useEffect, useState, type ReactNode } from "react";
import { ArrowDownLeft, ArrowUpRight, Sparkles } from "lucide-react";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import type { FinanceCategory } from "@/features/money/financeModel";
import { MoneyAmount } from "./MoneyAmount";
import { financeBarTones, FinanceSection } from "./FinanceUI";
export function FinanceBreakdown({
  preview = true,
  data,
  animate,
  onAnimationEnd,
}: {
  preview?: boolean;
  data: {
    breakdown: { category: FinanceCategory; amount: number }[];
    changePercent: number | null;
    trend: number[];
    previousCapped?: boolean;
  };
  animate: boolean;
  onAnimationEnd?: () => void;
}) {
  const { t, lang } = useT();
  const chart = useRef<HTMLDivElement>(null);
  const [started, setStarted] = useState(false);
  useEffect(() => {
    const element = chart.current;
    if (!animate || !element) return;
    if (typeof IntersectionObserver === "undefined") {
      setStarted(true);
      return;
    }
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
    <FinanceSection title={t("fin.breakdown")} preview={preview}>
      {!data.breakdown.length && (
        <p className="text-sm text-muted-foreground">{t("fin.emptySpending")}</p>
      )}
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
        {!!data.breakdown.length && (
          <div className="mt-6 flex items-start justify-between gap-3 border-t border-hairline pt-4">
            <div className={preview ? undefined : "min-w-0 max-w-[55%] break-words"}>
              <p className="text-[11px] text-muted-foreground">{t("fin.compared")}</p>
              {data.changePercent === null ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  {t(data.previousCapped ? "fin.previousCap" : "fin.noComparison")}
                </p>
              ) : (
                <p className="mt-1 flex flex-wrap items-center gap-1 text-lg font-bold text-forest">
                  {data.changePercent === 0 ? null : data.changePercent < 0 ? (
                    <ArrowDownLeft className="size-4" aria-hidden />
                  ) : (
                    <ArrowUpRight className="size-4" aria-hidden />
                  )}
                  {new Intl.NumberFormat(lang, { signDisplay: "always" }).format(
                    data.changePercent,
                  )}
                  %
                </p>
              )}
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
        )}
      </div>
    </FinanceSection>
  );
}
export function InsightPanel({
  preview = false,
  children,
}: {
  preview?: boolean;
  children: ReactNode;
}) {
  const { t } = useT();
  return (
    <FinanceSection preview={preview} title={t(preview ? "fin.insights" : "fin.calculated")}>
      <div className="rounded-3xl bg-mint p-4">
        <div className="mb-3 flex items-start gap-2">
          <Sparkles className="mt-0.5 size-4 shrink-0 text-forest" aria-hidden />
          <p className="text-[10px] font-semibold leading-relaxed text-forest">
            {t(preview ? "fin.insightNote" : "fin.insightSource")}
          </p>
        </div>
        <div className="space-y-3">{children}</div>
      </div>
    </FinanceSection>
  );
}
