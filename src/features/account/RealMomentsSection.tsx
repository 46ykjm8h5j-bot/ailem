import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

/**
 * Sample-free Moments section for the real authenticated app.
 * Matches the demo Moments visual card style with an honest coming-soon state.
 */
export function RealMomentsSection({ className }: { className?: string }) {
  const { t } = useT();
  return (
    <section
      aria-label={t("home.moments")}
      data-testid="real-moments-section"
      className={cn(className)}
    >
      <div className="flex items-center gap-3 rounded-[20px] bg-white p-4 shadow-soft ring-1 ring-hairline/60">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-mint/70">
          <Sticker name="hourglass" size={24} />
        </span>
        <p className="min-w-0 flex-1 truncate text-sm font-bold text-ink">
          {t("real.moments.comingSoonTitle")}
        </p>
        <span className="shrink-0 rounded-full bg-surface-strong px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
          {t("profile.tag.comingSoon")}
        </span>
      </div>
    </section>
  );
}
