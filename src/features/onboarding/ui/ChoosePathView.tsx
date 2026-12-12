import { KeyRound, LogOut, ArrowRight } from "lucide-react";
import { Button } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";

interface ChoosePathViewProps {
  onCreateFamily: () => void;
  onJoinFamily: () => void;
  userEmail?: string;
  onSignOut?: () => void;
}

export function ChoosePathView({
  onCreateFamily,
  onJoinFamily,
  userEmail,
  onSignOut,
}: ChoosePathViewProps) {
  const { t } = useT();

  return (
    <div className="flex min-h-full flex-1 flex-col justify-between py-4">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <span className="rounded-full bg-mint px-3 py-1 text-xs font-bold text-forest">
            AILEM
          </span>
          {userEmail && (
            <div className="flex items-center gap-2 rounded-full bg-surface px-3 py-1 text-xs text-muted-foreground">
              <span className="truncate max-w-[140px]">{userEmail}</span>
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  aria-label={t("acct.signOut")}
                  className="pressable text-forest hover:underline"
                >
                  <LogOut className="size-3.5" />
                </button>
              )}
            </div>
          )}
        </div>

        <h1 className="mt-4 text-[28px] font-extrabold tracking-tight text-ink">
          {t("ob.s.family")}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("ob.s.familyHint")}
        </p>

        <div className="mt-6 flex flex-col gap-4">
          <button
            type="button"
            onClick={onCreateFamily}
            className="pressable group relative flex items-center gap-4 rounded-[28px] bg-[#eaf6ee] p-5 text-left shadow-soft transition-all hover:shadow-float active:scale-[0.98]"
          >
            <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-white shadow-soft">
              <Sticker name="house" size={40} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-ink">
                {t("ob.s.familyCreate")}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t("ob.s.familyHint")}
              </p>
            </div>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-forest text-white shadow-soft">
              <ArrowRight className="size-5" />
            </div>
          </button>

          <button
            type="button"
            onClick={onJoinFamily}
            className="pressable group relative flex items-center gap-4 rounded-[28px] bg-surface p-5 text-left shadow-soft transition-all hover:shadow-float active:scale-[0.98]"
          >
            <div className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-white shadow-soft">
              <Sticker name="heart" size={40} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-bold text-ink">
                {t("ob.s.familyJoin")}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {t("ob.joinBody")}
              </p>
            </div>
            <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-strong text-ink shadow-soft">
              <KeyRound className="size-5" />
            </div>
          </button>
        </div>
      </div>

      {userEmail && onSignOut && (
        <div className="pb-2 text-center">
          <Button variant="soft" onClick={onSignOut} className="w-full rounded-2xl min-h-12">
            <LogOut className="mr-2 size-4" />
            {t("acct.signOut")}
          </Button>
        </div>
      )}
    </div>
  );
}
