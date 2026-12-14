import { FinanceBreakdown, InsightPanel } from "@/components/ailem/FinanceCharts";
import { useT } from "@/i18n";
import { formatMinor } from "@/lib/finance";
import { localizedDate } from "@/lib/calendar";
import { calculateInsights, type RecordedMonth } from "./financeInsights";

export function RecordedInsights({ data, today }: { data: RecordedMonth; today: string }) {
  const { t, lang } = useT();
  const stats = calculateInsights(data, today);
  if (!stats) return null;
  const money = (amount: number) => formatMinor(amount, lang);
  const highest = stats.breakdown[0];
  const lines: string[] = [];
  if (highest)
    lines.push([t("fin.highest"), t(`fin.${highest.category}`), money(highest.amount)].join(" · "));
  if (stats.difference !== null)
    lines.push(
      [t("fin.compared"), (stats.difference > 0 ? "+" : "") + money(stats.difference)].join(" · "),
    );
  for (const b of stats.limits)
    lines.push([t(`fin.${b.category}`), t(`fin.${b.status}`), money(b.spentQepik)].join(" · "));
  for (const goal of stats.goals)
    lines.push(
      [
        goal.name,
        t("fin.saved"),
        money(goal.savedQepik),
        t("fin.of"),
        money(goal.targetQepik),
      ].join(" · "),
    );
  for (const bill of stats.bills)
    lines.push(
      [
        bill.name,
        t(`fin.${bill.status}`),
        localizedDate(bill.dueDate, lang, { month: "short", day: "numeric" }),
      ].join(" · "),
    );
  return (
    <>
      <FinanceBreakdown preview={false} data={stats} animate />
      <InsightPanel>
        {(lines.length ? lines : [t("fin.noInsights")]).map((line, i) => (
          <p key={i} className="break-words text-sm leading-relaxed text-ink">
            {line}
          </p>
        ))}
      </InsightPanel>
    </>
  );
}
