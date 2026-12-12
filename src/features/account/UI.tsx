import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";
import { Loader2, ArrowLeft } from "lucide-react";
import { useT } from "@/i18n";
import { Button, IconButton } from "@/components/ailem/primitives";
import type { AccountError } from "./rules";
import type { Dict } from "@/i18n/en";

export function AccountFrame({
  children,
  title,
  onBack,
  headerAction,
}: {
  children: ReactNode;
  title?: string;
  onBack?: () => void;
  headerAction?: ReactNode;
}) {
  const { t } = useT();
  return (
    <div className="app-shell atmosphere">
      <div className="mx-auto flex h-full w-full max-w-lg flex-col">
        <header className="flex shrink-0 items-center justify-between px-5 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
          {onBack ? (
            <IconButton icon={ArrowLeft} label={t("ob.back")} onClick={onBack} />
          ) : (
            <div className="flex items-center gap-2.5">
              <span
                className="size-8 rounded-full border-[5px] border-forest border-r-transparent"
                aria-hidden
              />
              <span className="text-lg font-extrabold text-ink">{t("acct.brand")}</span>
            </div>
          )}
          {title && <span className="text-sm font-semibold text-forest">{title}</span>}
          {headerAction}
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          {children}
        </main>
      </div>
    </div>
  );
}
export function AccountField({
  label,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = useId();
  return (
    <div className="float-field" data-filled={!!props.value}>
      <input
        {...props}
        id={id}
        placeholder=" "
        className="peer h-[60px] w-full rounded-full bg-surface px-5 pb-2 pt-6 text-base font-medium text-ink outline-hidden focus:ring-2 focus:ring-accent"
      />
      <label
        htmlFor={id}
        className="left-5 max-w-[calc(100%-2.5rem)] truncate text-[15px] text-muted-foreground"
      >
        {label}
      </label>
    </div>
  );
}
export function AccountTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="mb-6 mt-6">
      <h1 className="text-[30px] font-extrabold leading-tight text-ink [overflow-wrap:anywhere]">
        {children}
      </h1>
      {sub && <p className="mt-3 text-[15px] leading-relaxed text-muted-foreground">{sub}</p>}
    </div>
  );
}
export function Feedback({
  error,
  message,
}: {
  error?: AccountError | null;
  message?: keyof Dict | null;
}) {
  const { t } = useT();
  if (!error && !message) return null;
  return (
    <p
      role={error ? "alert" : "status"}
      className="mt-4 rounded-3xl bg-pastel-peach px-4 py-3 text-sm leading-relaxed text-ink"
    >
      {error ? t(`acct.error.${error}`) : message ? t(message) : null}
    </p>
  );
}
export function PendingButton({
  pending,
  children,
  ...props
}: ComponentProps<typeof Button> & { pending: boolean }) {
  const { t } = useT();
  return (
    <Button
      {...props}
      disabled={pending || props.disabled}
      className={`min-h-14 w-full ${props.className ?? ""}`}
    >
      {pending ? (
        <>
          <Loader2 className="size-5 refresh-spin" aria-hidden />
          {t("acct.working")}
        </>
      ) : (
        children
      )}
    </Button>
  );
}
export function useAccountOperation() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<AccountError | null>(null);
  const [message, setMessage] = useState<keyof Dict | null>(null);
  const lock = useRef(false);
  async function run(
    work: () => Promise<{ ok: boolean; error?: AccountError } | void>,
    success?: () => void | Promise<void>,
  ) {
    if (lock.current) return false;
    if (!navigator.onLine) {
      setError("offline");
      return false;
    }
    lock.current = true;
    setPending(true);
    setError(null);
    setMessage(null);
    try {
      const result = await work();
      if (result && !result.ok) {
        setError(result.error ?? "generic");
        return false;
      }
      await success?.();
      return true;
    } catch {
      setError(navigator.onLine ? "generic" : "offline");
      return false;
    } finally {
      lock.current = false;
      setPending(false);
    }
  }
  return { pending, error, message, setError, setMessage, run };
}
export function useSavedLanguage(saved: string | undefined) {
  const { lang, setLang } = useT();
  useEffect(() => {
    if ((saved === "az" || saved === "en" || saved === "ru" || saved === "tr") && saved !== lang)
      setLang(saved);
  }, [saved, lang, setLang]);
}
