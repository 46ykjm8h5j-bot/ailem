import { useState } from "react";
import { Check, Globe } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { languageNames, languages, useT, type Lang } from "@/i18n";
import { cn } from "@/lib/utils";

/** The one language control used across the app: a compact pill that opens a sheet. */
export function LanguagePicker({
  className,
  onPicked,
}: {
  className?: string;
  onPicked?: () => void;
}) {
  const { lang, setLang, t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`${t("lang.change")}: ${languageNames[lang]}`}
        aria-haspopup="dialog"
        className={cn(
          "pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white py-1 pl-3 pr-1.5 text-ink shadow-soft",
          className,
        )}
      >
        <Globe className="size-[18px] text-forest" strokeWidth={1.75} aria-hidden />
        <span className="inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-mint px-2 text-xs font-bold tracking-wide text-forest">
          {lang.toUpperCase()}
        </span>
      </button>
      <BottomSheet open={open} onClose={() => setOpen(false)} label={t("design.language")}>
        <h2 className="mb-4 text-2xl font-extrabold tracking-tight text-ink">
          {t("design.language")}
        </h2>
        <div role="radiogroup" aria-label={t("design.language")} className="flex flex-col gap-2">
          {(Object.keys(languages) as Lang[]).map((l) => {
            const selected = l === lang;
            return (
              <button
                key={l}
                type="button"
                role="radio"
                aria-checked={selected}
                lang={l}
                onClick={() => {
                  setLang(l);
                  setOpen(false);
                  onPicked?.();
                }}
                className={cn(
                  "pressable flex min-h-16 w-full items-center gap-4 rounded-3xl px-3 text-left",
                  selected ? "bg-mint" : "bg-surface",
                )}
              >
                <span
                  className={cn(
                    "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-sm font-bold",
                    selected ? "bg-forest text-white" : "bg-white text-forest shadow-soft",
                  )}
                >
                  {l.toUpperCase()}
                </span>
                <span className="min-w-0 flex-1 truncate text-[17px] font-semibold text-ink">
                  {languageNames[l]}
                </span>
                <span
                  className={cn(
                    "inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-forest text-white",
                    selected ? "pop-in" : "invisible",
                  )}
                  aria-hidden
                >
                  <Check className="size-4" strokeWidth={2.75} />
                </span>
              </button>
            );
          })}
        </div>
      </BottomSheet>
    </>
  );
}
