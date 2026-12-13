import { useState } from "react";
import { Check, Sun, Moon, Laptop } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

export interface AppearanceSheetProps {
  open: boolean;
  onClose: () => void;
  appearance: "system" | "light" | "dark";
  onSelect: (appearance: "system" | "light" | "dark") => void;
}

export function AppearanceSheet({
  open,
  onClose,
  appearance: initialAppearance,
  onSelect,
}: AppearanceSheetProps) {
  const { t } = useT();
  const [selected, setSelected] = useState<"system" | "light" | "dark">(initialAppearance);

  const applyTheme = (mode: "system" | "light" | "dark") => {
    setSelected(mode);
    onSelect(mode);

    if (typeof document !== "undefined") {
      const isDark =
        mode === "dark" ||
        (mode === "system" &&
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-color-scheme: dark)").matches);

      if (isDark) {
        document.documentElement.classList.add("dark");
      } else {
        document.documentElement.classList.remove("dark");
      }
    }
  };

  const options = [
    {
      id: "system" as const,
      label: t("profile.appearance.system"),
      icon: Laptop,
      desc: t("real.profile.appearance.systemDesc"),
    },
    {
      id: "light" as const,
      label: t("profile.appearance.light"),
      icon: Sun,
      desc: t("real.profile.appearance.lightDesc"),
    },
    {
      id: "dark" as const,
      label: t("profile.appearance.dark"),
      icon: Moon,
      desc: t("real.profile.appearance.darkDesc"),
    },
  ];

  return (
    <BottomSheet open={open} onClose={onClose} label={t("profile.appearance.title")} initial="half">
      <div className="flex flex-col gap-4 pb-2">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-ink">
            {t("profile.appearance.title")}
          </h2>
        </div>

        <div className="grid grid-cols-1 gap-2.5">
          {options.map(({ id, label, icon: Icon, desc }) => {
            const isChosen = selected === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => applyTheme(id)}
                className={cn(
                  "pressable flex min-h-[64px] w-full items-center justify-between rounded-2xl px-4 text-left transition-all active:scale-[0.97]",
                  isChosen
                    ? "bg-forest/10 ring-1 ring-forest/30 font-bold"
                    : "bg-surface hover:bg-surface-strong font-medium",
                )}
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-xl",
                      isChosen ? "bg-forest text-white" : "bg-card text-muted-foreground",
                    )}
                  >
                    <Icon className="size-5" />
                  </div>
                  <div>
                    <span className="text-[15px] text-ink">{label}</span>
                    <p className="text-xs text-muted-foreground font-normal">{desc}</p>
                  </div>
                </div>

                {isChosen && (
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
