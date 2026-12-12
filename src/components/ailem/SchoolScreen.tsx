import { useState } from "react";
import { differenceInCalendarDays, parseISO } from "date-fns";
import {
  ChevronRight,
  ClipboardList,
  GraduationCap,
  Paperclip,
  Sparkles,
  Trophy,
} from "lucide-react";
import { useT } from "@/i18n";
import { localizedDate } from "@/lib/calendar";
import {
  calendarInitialDate,
  schoolExams,
  schoolHomework,
  schoolMore,
  schoolWeek,
  studySteps,
  youthSchedule,
  type Homework,
  type HomeworkStatus,
} from "@/lib/sampleData";
import { Button, SegmentedControl } from "./primitives";
import { FinanceSwitch } from "./FinanceUI";
import { HomeworkChip, SubjectChip, YouthSection, YouthSheet } from "./YouthUI";

export type HomeworkProgress = Record<string, boolean>;
export const homeworkStatus = (item: Homework, done: HomeworkProgress): HomeworkStatus =>
  (done[item.id] ?? item.status === "done")
    ? "done"
    : item.status === "overdue"
      ? "overdue"
      : "todo";
export function YouthSchedule() {
  const { t } = useT();
  return (
    <YouthSection title={t("school.schedule")}>
      <div className="divide-y divide-hairline">
        {youthSchedule.map((event) => (
          <div key={event.id} className="flex min-h-16 items-center gap-4 py-3">
            <span className="w-14 shrink-0 text-sm font-bold text-forest">{event.time}</span>
            <span className="size-1.5 shrink-0 rounded-full bg-accent" aria-hidden />
            <span className="text-sm font-semibold">{t(event.titleKey)}</span>
          </div>
        ))}
      </div>
    </YouthSection>
  );
}
export function SchoolScreen({
  done,
  onDone,
  onAi,
  child,
}: {
  done: HomeworkProgress;
  onDone: (id: string, value: boolean) => void;
  onAi: () => void;
  child: boolean;
}) {
  const { t, lang } = useT();
  const [view, setView] = useState<"today" | "homework" | "timetable" | "exams" | "more">("today");
  const [homework, setHomework] = useState<Homework | null>(null);
  const [exam, setExam] = useState<(typeof schoolExams)[number] | null>(null);
  const [more, setMore] = useState<(typeof schoolMore)[number] | null>(null);
  const date = (value: string) => localizedDate(value, lang, { day: "numeric", month: "short" });
  const rows = (items: Homework[]) => (
    <div className="divide-y divide-hairline">
      {items.map((item) => (
        <Button
          key={item.id}
          variant="soft"
          onClick={() => setHomework(item)}
          className="min-h-28 w-full justify-between gap-3 rounded-none bg-transparent px-0 py-4 text-left text-ink"
        >
          <span className="min-w-0 flex-1">
            <SubjectChip subject={item.subject} />
            <span className="mt-3 block text-sm font-bold">{t(item.titleKey)}</span>
            <span className="mt-2 block text-xs font-medium text-muted-foreground">
              {date(item.due)}
            </span>
            <span className="mt-2 block">
              <HomeworkChip status={homeworkStatus(item, done)} />
            </span>
          </span>
          <ChevronRight className="size-4 shrink-0" aria-hidden />
        </Button>
      ))}
    </div>
  );
  const exams = (items: typeof schoolExams) => (
    <div className="divide-y divide-hairline">
      {items.map((item) => (
        <div key={item.id} className="py-5">
          <SubjectChip subject={item.subject} />
          <h3 className="mt-3 text-base font-bold">{t(item.titleKey)}</h3>
          <p className="mt-2 text-xs text-muted-foreground">
            {date(item.date)} ·{" "}
            {t("school.countdown").replace(
              "{n}",
              String(differenceInCalendarDays(parseISO(item.date), parseISO(calendarInitialDate))),
            )}
          </p>
          <Button
            variant="soft"
            icon={ClipboardList}
            onClick={() => setExam(item)}
            className="mt-4 text-sm"
          >
            {t("school.study")}
          </Button>
        </div>
      ))}
    </div>
  );
  return (
    <div className="youth-experience min-h-full px-5 pb-8 pt-2" data-child={child}>
      <span className="rounded-full bg-pastel-peach px-3 py-1 text-[10px] font-semibold">
        {t("design.preview")}
      </span>
      <h1 className="mb-5 mt-3 text-[27px] font-extrabold">{t("tab.school")}</h1>
      <div className="school-segments">
        <SegmentedControl
          value={view}
          onChange={setView}
          options={(["today", "homework", "timetable", "exams", "more"] as const).map((value) => ({
            value,
            label: t(`school.${value}`),
          }))}
        />
      </div>
      <div className="scope-in" key={view}>
        {view === "today" && (
          <>
            <YouthSchedule />
            <YouthSection title={t("school.due")}>{rows(schoolHomework.slice(0, 2))}</YouthSection>
            <YouthSection title={t("school.nextExam")}>
              {exams(schoolExams.slice(0, 1))}
            </YouthSection>
          </>
        )}
        {view === "homework" && (
          <YouthSection title={t("school.homework")}>{rows(schoolHomework)}</YouthSection>
        )}
        {view === "timetable" && (
          <YouthSection title={t("school.timetable")}>
            <div className="school-grid" role="table" aria-label={t("school.timetable")}>
              {schoolWeek.map((day) => (
                <div
                  key={day.day}
                  role="row"
                  className="grid grid-cols-[52px_minmax(0,1fr)] gap-2 border-b border-hairline py-4 last:border-0"
                >
                  <span role="rowheader" className="pt-2 text-xs font-bold text-forest">
                    {t(`cal.weekdayShort.${day.day}`)}
                  </span>
                  <div role="cell" className="grid grid-cols-3 gap-2">
                    {day.subjects.map((subject, index) => (
                      <span
                        key={`${subject}-${index}`}
                        className="flex min-h-16 min-w-0 items-center justify-center rounded-lg bg-surface px-1 text-center text-[11px] font-semibold"
                      >
                        {t(`school.${subject}`)}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </YouthSection>
        )}
        {view === "exams" && (
          <YouthSection title={t("school.exams")}>{exams(schoolExams)}</YouthSection>
        )}
        {view === "more" && (
          <YouthSection title={t("school.more")}>
            <div className="divide-y divide-hairline">
              {schoolMore.map((entry) => (
                <Button
                  key={entry.id}
                  variant="soft"
                  icon={entry.id === "achievements" ? Trophy : GraduationCap}
                  className="min-h-20 w-full justify-start rounded-none bg-transparent px-0 text-left text-sm text-ink"
                  onClick={() => setMore(entry)}
                >
                  {t(`school.${entry.id}`)}
                  <ChevronRight className="ml-auto size-4 shrink-0" />
                </Button>
              ))}
            </div>
          </YouthSection>
        )}
      </div>
      <p className="mt-6 text-xs text-muted-foreground">{t("home.resetNote")}</p>
      {homework && (
        <YouthSheet title={t(homework.titleKey)} onClose={() => setHomework(null)}>
          <div className="youth-experience space-y-6" data-child={child}>
            <div className="flex flex-wrap gap-2">
              <SubjectChip subject={homework.subject} />
              <HomeworkChip status={homeworkStatus(homework, done)} />
            </div>
            <p className="text-sm text-muted-foreground">
              {t("school.dueDate")} · {date(homework.due)}
            </p>
            <section>
              <h3 className="mb-2 text-sm font-bold">{t("school.description")}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t(homework.descriptionKey)}
              </p>
            </section>
            <section>
              <h3 className="mb-2 text-sm font-bold">{t("school.notes")}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {t("youth.sample.notes")}
              </p>
            </section>
            <div className="flex min-h-20 items-center gap-3 rounded-lg border border-dashed border-border bg-surface p-4 text-xs text-muted-foreground">
              <Paperclip className="size-5 shrink-0" aria-hidden />
              {t("school.attachments")}
            </div>
            <div className="flex items-center justify-between gap-4 text-sm font-semibold">
              <span>{t("school.complete")}</span>
              <FinanceSwitch
                checked={homeworkStatus(homework, done) === "done"}
                onChange={(value) => onDone(homework.id, value)}
                label={t("school.complete")}
              />
            </div>
            <Button
              icon={Sparkles}
              className="min-h-14 w-full"
              onClick={() => {
                setHomework(null);
                onAi();
              }}
            >
              {t("school.ask")}
            </Button>
          </div>
        </YouthSheet>
      )}
      {exam && (
        <YouthSheet title={t("school.study")} onClose={() => setExam(null)}>
          <SubjectChip subject={exam.subject} />
          <h3 className="mt-4 font-bold">{t(exam.titleKey)}</h3>
          <p className="mt-2 text-xs text-muted-foreground">{date(exam.date)}</p>
          <ol className="mt-5 list-decimal space-y-5 pl-5 text-sm leading-relaxed">
            {studySteps.map((key) => (
              <li key={key}>{t(key)}</li>
            ))}
          </ol>
        </YouthSheet>
      )}
      {more && (
        <YouthSheet title={t(`school.${more.id}`)} onClose={() => setMore(null)}>
          <p className="text-sm leading-relaxed">{t(more.contentKey)}</p>
          <p className="mt-4 text-xs text-muted-foreground">{date(more.date)}</p>
        </YouthSheet>
      )}
    </div>
  );
}
