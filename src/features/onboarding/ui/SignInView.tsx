import { useState } from "react";
import { Mail, Lock, Eye, EyeOff, Loader2, Check, ArrowLeft } from "lucide-react";
import { Button } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import { validEmail, validPassword } from "@/lib/validation";

interface SignInViewProps {
  onForgot: () => void;
  onBack: () => void;
  onSubmitSignIn?: (email: string, pw: string) => Promise<void> | void;
  isDemo?: boolean;
}

export function SignInView({ onForgot, onBack, onSubmitSignIn, isDemo = true }: SignInViewProps) {
  const { t } = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const tried = attempt > 0;
  const emailErr = tried && !validEmail(email) ? t("ob.err.email") : null;
  const pwErr = tried && !validPassword(password) ? t("ob.err.password") : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAttempt((n) => n + 1);
    setErrorMessage(null);
    if (!validEmail(email) || !validPassword(password)) return;

    setState("loading");
    try {
      if (onSubmitSignIn) {
        await onSubmitSignIn(email, password);
      } else {
        await new Promise((r) => setTimeout(r, 900));
      }
      setState("done");
    } catch (err: unknown) {
      setState("idle");
      setErrorMessage(err instanceof Error ? err.message : "Sign in failed");
    }
  };

  return (
    <form noValidate className="flex min-h-full flex-1 flex-col pb-6" onSubmit={handleSubmit}>
      <div className="mb-4">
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
          <Sticker name="house" size={32} />
        </div>
        <div>
          <h1 className="text-[28px] font-extrabold tracking-tight text-ink">
            {t("ob.signInTitle")}
          </h1>
          <p className="text-sm text-muted-foreground">{t("ob.signInSub")}</p>
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-4">
        <div>
          <label className="mb-1.5 block text-xs font-bold text-ink">{t("ob.email")}</label>
          <div className="relative flex items-center">
            <Mail className="absolute left-4 size-5 text-muted-foreground" />
            <input
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              placeholder={t("ob.signin.emailPlaceholder")}
              onChange={(e) => {
                setEmail(e.target.value);
                setState("idle");
              }}
              className="h-14 w-full rounded-2xl bg-surface pl-12 pr-4 text-[16px] font-medium text-ink outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
          {emailErr && <p className="mt-1 text-xs text-destructive">{emailErr}</p>}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-bold text-ink">{t("ob.password")}</label>
          <div className="relative flex items-center">
            <Lock className="absolute left-4 size-5 text-muted-foreground" />
            <input
              type={show ? "text" : "password"}
              autoComplete="current-password"
              value={password}
              placeholder="••••••••"
              onChange={(e) => {
                setPassword(e.target.value);
                setState("idle");
              }}
              className="h-14 w-full rounded-2xl bg-surface pl-12 pr-12 text-[16px] font-medium text-ink outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              type="button"
              aria-label={show ? t("ob.hide") : t("ob.show")}
              onClick={() => setShow(!show)}
              className="absolute right-3 flex size-10 items-center justify-center rounded-full text-muted-foreground hover:text-ink"
            >
              {show ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
            </button>
          </div>
          {pwErr && <p className="mt-1 text-xs text-destructive">{pwErr}</p>}
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={onForgot}
            className="pressable text-sm font-semibold text-forest hover:underline"
          >
            {t("ob.forgot")}
          </button>
        </div>

        {errorMessage && (
          <div role="alert" className="rounded-2xl bg-destructive/10 p-3 text-sm text-destructive">
            {errorMessage}
          </div>
        )}

        <Button
          type="submit"
          disabled={state === "loading"}
          className="pressable mt-2 min-h-14 w-full rounded-2xl bg-forest text-[16px] font-bold text-white shadow-soft hover:bg-forest/90 active:scale-[0.97]"
        >
          {state === "loading" ? (
            <>
              <Loader2 className="mr-2 size-5 animate-spin" />
              {t("ob.signingIn")}
            </>
          ) : state === "done" && isDemo ? (
            <>
              <Check className="mr-2 size-5" />
              {t("ob.previewOnly")}
            </>
          ) : (
            t("ob.signIn")
          )}
        </Button>

        {state === "done" && isDemo && (
          <div role="status" className="rounded-2xl bg-mint p-4 text-sm text-forest font-medium">
            {t("ob.signInNote")}
          </div>
        )}

        <div className="mt-2 flex flex-col gap-2">
          <button
            type="button"
            disabled
            className="pressable flex min-h-14 w-full cursor-not-allowed items-center justify-center gap-3 rounded-2xl bg-surface px-4 text-sm font-semibold text-muted-foreground opacity-75"
          >
            <span>Continue with Apple</span>
            <span className="rounded-full bg-surface-strong px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
              {t("profile.disabledHelp")}
            </span>
          </button>
        </div>
      </div>
    </form>
  );
}
