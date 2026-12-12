import {
  BookOpen,
  Calculator,
  CheckCircle2,
  Clock3,
  FlaskConical,
  Palette,
  Timer,
  Trophy,
} from "lucide-react";
import { useT } from "@/i18n";
import type { HomeworkStatus, SchoolSubject } from "@/lib/sampleData";
import { cn } from "@/lib/utils";
import { FinanceSection, FinanceSheet } from "./FinanceUI";
export { FinanceSection as YouthSection, FinanceSheet as YouthSheet };

export const subjectIcons = {
  math: Calculator,
  language: BookOpen,
  science: FlaskConical,
  art: Palette,
  sport: Trophy,
};
export function SubjectChip({ subject }: { subject: SchoolSubject }) {
  const { t } = useT();
  const Icon = subjectIcons[subject];
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-strong px-2.5 py-1 text-xs font-semibold text-forest">
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {t(`school.${subject}`)}
    </span>
  );
}
export function HomeworkChip({ status }: { status: HomeworkStatus }) {
  const { t } = useT();
  const Icon = status === "done" ? CheckCircle2 : status === "overdue" ? Timer : Clock3;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold",
        status === "done"
          ? "bg-mint text-forest"
          : status === "overdue"
            ? "bg-pastel-peach text-ink"
            : "bg-pastel-blue text-ink",
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {t(`school.${status}`)}
    </span>
  );
}
