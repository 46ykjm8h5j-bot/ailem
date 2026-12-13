import { Check } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { languageNames, useT, type Lang } from "@/i18n";
import { cn } from "@/lib/utils";

export interface LanguageSheetProps {
  open: boolean;
  onClose: () => void;
  onSelectLang?: (code: Lang) => void;
}

const SUPPORTED_LANGS: Lang[] = ["az", "en", "ru", "tr"];

export function LanguageSheet({ open, onClose, onSelectLang }: LanguageSheetProps) {
  const { t, lang, setLang } = useT();

  const handleSelect = (code: Lang) => {
    setLang(code);
    onSelectLang?.(code);
  };

  return (
    <BottomSheet open={open} onClose={onClose} label={t("profile.row.language")} initial="half">
      <div className="flex flex-col gap-4 pb-2">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-ink">
            {t("profile.row.language")}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">{t("ob.s.languageHint")}</p>
        </div>

        <div className="flex flex-col gap-2">
          {SUPPORTED_LANGS.map((code) => {
            const isSelected = lang === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => handleSelect(code)}
                className={cn(
                  "pressable flex min-h-[56px] w-full items-center justify-between rounded-2xl px-4 transition-all active:scale-[0.97]",
                  isSelected
                    ? "bg-forest/10 text-forest font-bold ring-1 ring-forest/30"
                    : "bg-surface text-ink hover:bg-surface-strong font-medium",
                )}
              >
                <span className="text-[15px]">{languageNames[code]}</span>
                {isSelected && (
                  <span className="flex size-6 items-center justify-center rounded-full bg-forest text-white">
                    <Check className="size-3.5" strokeWidth={3} />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onClose}
          className="pressable mt-2 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-surface-strong text-sm font-semibold text-ink"
        >
          {t("m2.back")}
        </button>
      </div>
    </BottomSheet>
  );
}
