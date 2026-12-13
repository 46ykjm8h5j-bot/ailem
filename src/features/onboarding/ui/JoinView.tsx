import { useState } from "react";
import { KeyRound, Check, Users, ArrowLeft, Loader2, Clipboard } from "lucide-react";
import { Button } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import { validCode } from "@/lib/validation";
import { cn } from "@/lib/utils";

interface JoinViewProps {
  onBack: () => void;
  onJoinSuccess: (familyName: string) => void;
  onSimulateLookup?: (code: string) => Promise<{ familyName: string } | null>;
}

export function JoinView({ onBack, onJoinSuccess, onSimulateLookup }: JoinViewProps) {
  const { t } = useT();
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"input" | "confirm" | "success">("input");
  const [familyName, setFamilyName] = useState("Bakı Ailəsi");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const cleaned = code.trim().toUpperCase();
  const isComplete = validCode(cleaned);

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) setCode(text.trim());
    } catch {
      // ignore
    }
  };

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isComplete) return;

    setLoading(true);
    setErrorMessage(null);
    try {
      if (onSimulateLookup) {
        const res = await onSimulateLookup(cleaned);
        if (res) {
          setFamilyName(res.familyName);
          setStep("confirm");
        } else {
          setErrorMessage("Dəvət kodu tapılmadı və ya artıq istifadə olunub.");
        }
      } else {
        await new Promise((r) => setTimeout(r, 700));
        setStep("confirm");
      }
    } catch {
      setErrorMessage("Xəta baş verdi. Zəhmət olmasa yenidən yoxlayın.");
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmJoin = async () => {
    setLoading(true);
    try {
      await new Promise((r) => setTimeout(r, 800));
      setStep("success");
      setTimeout(() => {
        onJoinSuccess(familyName);
      }, 1200);
    } finally {
      setLoading(false);
    }
  };

  if (step === "confirm") {
    return (
      <div className="flex min-h-full flex-1 flex-col items-center justify-between py-6 text-center">
        <div>
          <button
            type="button"
            onClick={() => setStep("input")}
            aria-label={t("ob.back")}
            className="pressable mb-6 inline-flex size-11 items-center justify-center rounded-full bg-surface text-ink shadow-soft"
          >
            <ArrowLeft className="size-5" />
          </button>
          <div className="mb-4 flex justify-center">
            <div className="flex size-20 items-center justify-center rounded-full bg-mint text-forest shadow-soft">
              <Users className="size-10" />
            </div>
          </div>
          <h1 className="text-[26px] font-extrabold tracking-tight text-ink">
            {t("ob.joinConfirm")}
          </h1>
          <p className="mt-2 text-base font-semibold text-forest">
            {familyName}
          </p>
          <p className="mt-3 text-sm text-muted-foreground">
            {t("ob.joinConfirmNote")}
          </p>
        </div>

        <div className="w-full">
          <Button
            onClick={handleConfirmJoin}
            disabled={loading}
            className="pressable min-h-14 w-full rounded-2xl bg-forest font-bold text-white shadow-soft hover:bg-forest/90 active:scale-[0.97]"
          >
            {loading ? <Loader2 className="size-5 animate-spin" /> : t("ob.join")}
          </Button>
        </div>
      </div>
    );
  }

  if (step === "success") {
    return (
      <div className="flex min-h-full flex-1 flex-col items-center justify-center py-10 text-center">
        <div className="flex size-24 items-center justify-center rounded-full bg-mint text-forest shadow-soft animate-bounce">
          <Check className="size-12" strokeWidth={3} />
        </div>
        <h1 className="mt-6 text-2xl font-extrabold text-ink">{familyName}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("acct.joined").replace("{family}", familyName)}</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleLookup} className="flex min-h-full flex-1 flex-col justify-between pb-6">
      <div>
        <div className="mb-6">
          <button
            type="button"
            onClick={onBack}
            aria-label={t("ob.back")}
            className="pressable inline-flex size-11 items-center justify-center rounded-full bg-surface text-ink shadow-soft"
          >
            <ArrowLeft className="size-5" />
          </button>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-mint text-forest shadow-soft">
            <Sticker name="heart" size={32} />
          </div>
          <div>
            <h1 className="text-[26px] font-extrabold tracking-tight text-ink">
              {t("ob.joinTitle")}
            </h1>
            <p className="text-sm text-muted-foreground">{t("ob.joinBody")}</p>
          </div>
        </div>

        <div className="mt-8 flex flex-col gap-4">
          <div>
            <label className="mb-1.5 block text-xs font-bold text-ink">{t("ob.inviteCode")}</label>
            <div className="relative flex items-center">
              <KeyRound className="absolute left-4 size-5 text-muted-foreground" />
              <input
                type="text"
                value={code}
                maxLength={36}
                placeholder={t("ob.join.codePlaceholder")}
                onChange={(e) => setCode(e.target.value)}
                className="h-16 w-full rounded-2xl bg-surface pl-12 pr-24 font-mono text-lg font-bold tracking-widest text-ink uppercase outline-none focus:ring-2 focus:ring-accent"
              />
              <button
                type="button"
                onClick={handlePaste}
                className="pressable absolute right-2 flex items-center gap-1 rounded-xl bg-surface-strong px-3 py-2 text-xs font-bold text-ink hover:bg-surface"
              >
                <Clipboard className="size-3.5" />
                {t("acct.copy")}
              </button>
            </div>
            {isComplete && (
              <p className="mt-2 text-xs font-semibold text-forest flex items-center gap-1">
                <Check className="size-3.5" /> Kod tam görünür
              </p>
            )}
            {errorMessage && (
              <p role="alert" className="mt-2 text-xs text-destructive font-medium">
                {errorMessage}
              </p>
            )}
          </div>
        </div>
      </div>

      <div className="pb-2">
        <Button
          type="submit"
          disabled={!isComplete || loading}
          className={cn(
            "pressable min-h-14 w-full rounded-2xl text-[16px] font-bold text-white shadow-soft transition-all",
            isComplete ? "bg-forest hover:bg-forest/90 active:scale-[0.97]" : "bg-muted cursor-not-allowed opacity-50",
          )}
        >
          {loading ? <Loader2 className="size-5 animate-spin" /> : t("ob.next")}
        </Button>
      </div>
    </form>
  );
}
