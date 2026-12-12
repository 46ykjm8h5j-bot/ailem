import { useState } from "react";
import { ChevronRight, Mail, Sparkles, Wallet } from "lucide-react";
import { useT } from "@/i18n";
import { family, schoolHomework, youthMoney, youthPerson, youthTasks } from "@/lib/sampleData";
import { Avatar, Button, Checkbox, Chip, IconButton } from "./primitives";
import { MoneyAmount } from "./MoneyAmount";
import { YouthSchedule, homeworkStatus, type HomeworkProgress } from "./SchoolScreen";
import { HomeworkChip, YouthSection, YouthSheet } from "./YouthUI";
import { YouthMoney } from "./YouthMoney";

export function YouthHome({
  child,
  done,
  onDone,
  onAi,
}: {
  child: boolean;
  done: HomeworkProgress;
  onDone: (id: string, value: boolean) => void;
  onAi: () => void;
}) {
  const { t } = useT();
  const [sheet, setSheet] = useState<"money" | "inbox" | "moments" | null>(null);
  const [tasks, setTasks] = useState<Record<string, boolean>>({});
  const tone = child ? "child" : "teen";
  const goal = youthMoney.goals[0];
  return (
    <div className="youth-experience min-h-full px-5 pb-8 pt-2" data-child={child}>
      <span className="rounded-full bg-pastel-peach px-3 py-1 text-[10px] font-semibold">
        {t("design.preview")}
      </span>
      <div className="mt-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[27px] font-extrabold leading-tight">
            {t(`youth.${tone}.greeting`).replace("{name}", youthPerson.name)}
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">{t(`youth.${tone}.subtitle`)}</p>
        </div>
        <IconButton
          icon={Mail}
          label={t("home.inbox")}
          onClick={() => setSheet("inbox")}
          className="shrink-0"
        />
      </div>
      <YouthSection title={t("home.moments")}>
        <div className="flex gap-5">
          {family.map((person) => (
            <Button
              key={person.id}
              variant="soft"
              aria-label={`${t("home.moments")}: ${person.name}`}
              className="flex-col gap-2 bg-transparent px-0 text-xs text-ink"
              onClick={() => setSheet("moments")}
            >
              <Avatar size={52} initials={person.initials} tone={person.tone} />
              {person.name}
            </Button>
          ))}
        </div>
      </YouthSection>
      <div className="mt-6 flex flex-wrap gap-2">
        <Chip icon={Sparkles} onClick={onAi}>
          {t(`youth.${tone}.explain`)}
        </Chip>
        <Chip icon={Sparkles} onClick={onAi}>
          {t(`youth.${tone}.plan`)}
        </Chip>
      </div>
      <YouthSchedule />
      <YouthSection title={t("school.due")}>
        <div className="divide-y divide-hairline">
          {schoolHomework.slice(0, 2).map((item) => (
            <div key={item.id} className="py-3">
              <Checkbox
                drawStrike
                checked={homeworkStatus(item, done) === "done"}
                onChange={(value) => onDone(item.id, value)}
                label={t(item.titleKey)}
              />
              <div className="ml-9 mt-1">
                <HomeworkChip status={homeworkStatus(item, done)} />
              </div>
            </div>
          ))}
        </div>
      </YouthSection>
      <YouthSection title={t("home.tasks")}>
        <div className="flex flex-col gap-3">
          {youthTasks.map((item) => (
            <Checkbox
              key={item.id}
              drawStrike
              checked={tasks[item.id] ?? item.done}
              onChange={(value) => setTasks((previous) => ({ ...previous, [item.id]: value }))}
              label={t(item.labelKey)}
            />
          ))}
        </div>
      </YouthSection>
      <YouthSection title={t("money.title")}>
        <Button
          variant="soft"
          onClick={() => setSheet("money")}
          className="min-h-32 w-full flex-col items-stretch gap-3 rounded-3xl bg-surface p-4 text-left text-ink shadow-soft"
        >
          <span className="flex items-center justify-between">
            <Wallet className="size-5 text-forest" aria-hidden />
            <ChevronRight className="size-4" aria-hidden />
          </span>
          <MoneyAmount amount={youthMoney.balance} size="medium" />
          {goal && (
            <>
              <span className="text-xs font-medium text-muted-foreground">{t(goal.titleKey)}</span>
              <span
                role="progressbar"
                aria-label={t(goal.titleKey)}
                aria-valuenow={40}
                aria-valuemin={0}
                aria-valuemax={100}
                className="h-1.5 overflow-hidden rounded-full bg-surface-strong"
              >
                <span className="finance-progress block h-full w-2/5 rounded-full bg-accent" />
              </span>
            </>
          )}
        </Button>
      </YouthSection>
      <YouthSection title={t("youth.update")}>
        <p className="text-sm leading-relaxed text-muted-foreground">{t("youth.sample.update")}</p>
      </YouthSection>
      <Button
        variant="soft"
        icon={Mail}
        className="mt-5 min-h-14 w-full"
        onClick={() => setSheet("inbox")}
      >
        {t("home.inbox")}
      </Button>
      <p className="mt-6 text-xs text-muted-foreground">{t("home.resetNote")}</p>
      {sheet === "money" && <YouthMoney onClose={() => setSheet(null)} />}
      {sheet === "inbox" && (
        <YouthSheet title={t("home.inbox")} onClose={() => setSheet(null)}>
          <p className="text-sm leading-relaxed">{t("youth.sample.inbox")}</p>
        </YouthSheet>
      )}
      {sheet === "moments" && (
        <YouthSheet title={t("home.moments")} onClose={() => setSheet(null)}>
          <div className="mb-5 flex gap-4">
            {family.map((person) => (
              <Avatar key={person.id} initials={person.initials} tone={person.tone} />
            ))}
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t("home.moments.sheetBody")}
          </p>
        </YouthSheet>
      )}
    </div>
  );
}
