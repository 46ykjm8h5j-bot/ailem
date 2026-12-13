import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Button, SegmentedControl } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";

type SchoolTab = "today" | "homework" | "timetable" | "exams" | "more";

/**
 * Sample-free School tab for youth accounts in the real authenticated app.
 * Matches the demo SchoolScreen visual shell with honest coming-soon empty states.
 */
export function RealSchoolScreen({ child, onGoToAi }: { child: boolean; onGoToAi?: () => void }) {
  const { t } = useT();
  const [view, setView] = useState<SchoolTab>("today");

  return (
    <div
      data-testid="real-school-screen"
      data-child={child}
      className="youth-experience min-h-full pb-10"
    >
      <div className="mb-4 flex items-center justify-between gap-2">
        <h1 className="text-[27px] font-extrabold tracking-[-0.02em] text-ink">
          {t("tab.school")}
        </h1>
        <span className="rounded-full bg-surface-strong px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {t("profile.tag.comingSoon")}
        </span>
      </div>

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

      <div key={view} className="scope-in mt-6">
        <div className="flex flex-col items-center rounded-3xl bg-white px-6 py-10 text-center shadow-soft">
          <div className="mb-4 flex size-20 items-center justify-center rounded-full bg-mint/70">
            <Sticker name="school" size={54} />
          </div>
          <h2 className="text-lg font-extrabold text-ink">
            {t(`school.${view}`)} · {t("profile.tag.comingSoon")}
          </h2>
          <p className="mt-1.5 text-sm font-semibold text-ink">
            {t("real.school.comingSoonTitle")}
          </p>
          <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted-foreground">
            {t("real.school.comingSoonBody")}
          </p>
          {onGoToAi && (
            <Button
              variant="soft"
              icon={Sparkles}
              onClick={onGoToAi}
              className="mt-6 min-h-12 px-5"
            >
              {t("school.ask")}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
