import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import {
  Apple,
  ArrowLeft,
  CalendarHeart,
  Camera,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  ShieldCheck,
  User,
  Users,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { LanguagePicker } from "@/components/ailem/LanguagePicker";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Orb } from "@/components/ailem/Orb";
import { Avatar, Button, Checkbox, Toggle } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import { cn } from "@/lib/utils";
import { validCode, validEmail, validPassword } from "@/lib/validation";

type Screen = "welcome" | "signin" | "reset" | "create" | "join" | "joinConfirm";
type Role = "adult" | "teen" | "child";
type Relationship = "partner" | "child" | "parent" | "other";
type Invitee = { id: number; name: string; relationship: Relationship; role: Role };

const STEPS = [
  "language",
  "name",
  "birthday",
  "family",
  "prefs",
  "invite",
  "guardians",
  "notify",
  "privacy",
  "welcome",
] as const;
type Step = (typeof STEPS)[number];
const OPTIONAL: Step[] = ["birthday", "prefs", "invite", "guardians", "notify"];

export function Onboarding({
  onClose,
  onFinish,
  className,
}: {
  onClose: () => void;
  onFinish: () => void;
  className?: string;
}) {
  const { t } = useT();
  const [screen, setScreen] = useState<Screen>("welcome");
  const [code, setCode] = useState("");
  const [stepIndex, setStepIndex] = useState(0);
  const [dir, setDir] = useState<"next" | "prev">("next");

  const go = (s: Screen) => {
    setStepIndex(0);
    setDir("next");
    setScreen(s);
  };
  const back = () => {
    if (screen === "create" && stepIndex > 0) {
      setDir("prev");
      setStepIndex((v) => v - 1);
      return;
    }
    setScreen(screen === "reset" ? "signin" : screen === "joinConfirm" ? "join" : "welcome");
  };

  return (
    <BottomSheet open onClose={onClose} presentation="fullscreen" label={t("ob.open")}>
      <div className={cn("atmosphere flex flex-col", className)} data-testid="onboarding">
        <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
            {screen === "welcome" ? (
              <div className="flex min-w-0 items-center gap-2.5 pl-1" aria-label="AILEM">
                <Emblem size={30} />
                <span className="truncate text-lg font-extrabold tracking-[-0.03em] text-ink">
                  AILEM
                </span>
              </div>
            ) : (
              <RoundBtn label={t("ob.back")} onClick={back}>
                <ArrowLeft className="size-5" strokeWidth={1.75} />
              </RoundBtn>
            )}
            <div className="flex shrink-0 items-center gap-2">
              {screen === "welcome" && <LanguagePicker />}
              <RoundBtn label={t("ob.close")} onClick={onClose}>
                <X className="size-5" strokeWidth={1.75} />
              </RoundBtn>
            </div>
          </div>
          <div className="flex justify-center pt-2">
            <span className="rounded-full bg-pastel-peach px-3 py-1 text-[11px] font-semibold text-ink">
              {t("design.preview")}
            </span>
          </div>
          <div
            key={screen}
            className="msg-in flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5"
          >
            {screen === "welcome" && <Welcome go={go} onDemo={onFinish} />}
            {screen === "signin" && <SignIn onForgot={() => setScreen("reset")} />}
            {screen === "reset" && <Reset />}
            {screen === "create" && (
              <CreateAccount
                i={stepIndex}
                dir={dir}
                setI={(n, d) => {
                  setDir(d);
                  setStepIndex(n);
                }}
                onFinish={onFinish}
              />
            )}
            {screen === "join" && (
              <Join code={code} setCode={setCode} onNext={() => setScreen("joinConfirm")} />
            )}
            {screen === "joinConfirm" && <JoinConfirm onFinish={onFinish} />}
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}

function RoundBtn({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-ink shadow-soft"
    >
      {children}
    </button>
  );
}

function Emblem({ size = 56 }: { size?: number }) {
  // Placeholder emblem, same as the header: replace when the final emblem file is supplied.
  return (
    <span
      className="shrink-0 rounded-full border-forest border-r-transparent"
      style={{ width: size, height: size, borderWidth: size * 0.16 }}
      aria-hidden
    />
  );
}

/** Bottom area that stays above the keyboard (the shell shrinks with it) and the safe area. */
function BottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-5 mt-auto bg-linear-to-t from-background via-background/95 to-transparent px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-6">
      {children}
    </div>
  );
}

function QuietLink({
  children,
  onClick,
  type = "button",
}: {
  children: ReactNode;
  onClick?: () => void;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      onClick={onClick}
      className="pressable min-h-11 rounded-full px-3 text-[15px] font-semibold text-forest"
    >
      {children}
    </button>
  );
}

type PillFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "className"> & {
  label: string;
  icon: LucideIcon;
  error?: string | null;
  shakeKey?: number;
  trailing?: ReactNode;
  filled?: boolean;
  hint?: string;
};
function PillField({
  label,
  icon: Icon,
  error,
  shakeKey,
  trailing,
  filled,
  hint,
  ...input
}: PillFieldProps) {
  const id = useId();
  return (
    <div>
      <div
        key={error ? shakeKey : undefined}
        className={cn("float-field", error && "shake")}
        data-filled={filled}
      >
        <Icon
          className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden
        />
        <input
          id={id}
          placeholder=" "
          aria-invalid={!!error}
          aria-describedby={error ? `${id}-err` : undefined}
          {...input}
          className={cn(
            "peer h-[60px] w-full rounded-full bg-surface pb-2 pl-14 pr-5 pt-6 text-[16px] font-medium text-ink outline-hidden",
            "transition-shadow focus:ring-2 focus:ring-accent",
            error && "ring-2 ring-destructive/70",
            trailing ? "pr-14" : "",
          )}
        />
        <label
          htmlFor={id}
          className="left-14 max-w-[calc(100%-5rem)] truncate text-[15px] text-muted-foreground"
        >
          {label}
        </label>
        {trailing}
      </div>
      {error ? (
        <span id={`${id}-err`} role="alert" className="mt-2 block px-5 text-sm text-destructive">
          {error}
        </span>
      ) : hint ? (
        <span className="mt-2 block px-5 text-xs text-muted-foreground">{hint}</span>
      ) : null}
    </div>
  );
}

function PreviewNote({ children }: { children: ReactNode }) {
  return (
    <p role="status" className="msg-in mt-4 rounded-3xl bg-pastel-peach px-4 py-3 text-sm text-ink">
      {children}
    </p>
  );
}

function Title({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <div className="mb-6 mt-6">
      <h1 className="text-[30px] font-extrabold leading-[1.1] tracking-[-0.035em] text-ink [overflow-wrap:anywhere]">
        {children}
      </h1>
      {sub && <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{sub}</p>}
    </div>
  );
}

const rise = (n: number) => ({ className: "rise-in", style: { animationDelay: `${n * 70}ms` } });

function Welcome({ go, onDemo }: { go: (s: Screen) => void; onDemo: () => void }) {
  const { t } = useT();
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
        <div {...rise(0)}>
          <Orb state="idle" size={176} />
        </div>
        <h1
          {...rise(1)}
          className="rise-in mt-8 max-w-[340px] text-[32px] font-extrabold leading-[1.08] tracking-[-0.04em] text-ink [overflow-wrap:anywhere]"
        >
          {t("ob.headline")}
        </h1>
        <p
          {...rise(2)}
          className="rise-in mt-3 max-w-[300px] text-[15px] leading-relaxed text-muted-foreground"
        >
          {t("ob.subline")}
        </p>
      </div>
      <div className="flex flex-col gap-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <div {...rise(3)}>
          <Button onClick={() => go("create")} className="min-h-14 w-full text-[16px]">
            {t("ob.create")}
          </Button>
        </div>
        <div {...rise(4)}>
          <Button
            variant="soft"
            onClick={() => go("signin")}
            className="min-h-14 w-full text-[16px]"
          >
            {t("ob.signIn")}
          </Button>
        </div>
        <div
          {...rise(5)}
          className="rise-in mt-1 flex flex-wrap items-center justify-center gap-x-4"
        >
          <QuietLink onClick={() => go("join")}>{t("ob.join")}</QuietLink>
          <QuietLink onClick={onDemo}>{t("ob.demo")}</QuietLink>
        </div>
      </div>
    </div>
  );
}

function GoogleOutline() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M20 12.2h-8M19.6 9.5A8 8 0 1 0 20 12.2" />
    </svg>
  );
}

function SignIn({ onForgot }: { onForgot: () => void }) {
  const { t } = useT();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const tried = attempt > 0;
  const emailErr = tried && !validEmail(email) ? t("ob.err.email") : null;
  const pwErr = tried && !validPassword(password) ? t("ob.err.password") : null;
  return (
    <form
      noValidate
      className="flex min-h-full flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        setAttempt((n) => n + 1);
        if (!validEmail(email) || !validPassword(password)) return;
        setState("loading");
        window.setTimeout(() => setState("done"), 900);
      }}
    >
      <Title sub={t("ob.signInSub")}>{t("ob.signInTitle")}</Title>
      <div className="flex flex-col gap-4">
        <PillField
          label={t("ob.email")}
          icon={Mail}
          type="email"
          inputMode="email"
          autoComplete="email"
          value={email}
          error={emailErr}
          shakeKey={attempt}
          onChange={(e) => {
            setEmail(e.target.value);
            setState("idle");
          }}
        />
        <PillField
          label={t("ob.password")}
          icon={Lock}
          type={show ? "text" : "password"}
          autoComplete="current-password"
          value={password}
          error={pwErr}
          shakeKey={attempt}
          onChange={(e) => {
            setPassword(e.target.value);
            setState("idle");
          }}
          trailing={
            <button
              type="button"
              aria-label={show ? t("ob.hide") : t("ob.show")}
              onClick={() => setShow(!show)}
              className="pressable absolute right-2 top-1/2 inline-flex size-11 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground"
            >
              <span className="relative size-5">
                <Eye
                  className="icon-swap absolute inset-0 size-5"
                  strokeWidth={1.75}
                  style={{
                    opacity: show ? 0 : 1,
                    transform: show ? "scale(.6) rotate(-20deg)" : "none",
                  }}
                />
                <EyeOff
                  className="icon-swap absolute inset-0 size-5"
                  strokeWidth={1.75}
                  style={{
                    opacity: show ? 1 : 0,
                    transform: show ? "none" : "scale(.6) rotate(20deg)",
                  }}
                />
              </span>
            </button>
          }
        />
        <div className="-mt-1 flex justify-end">
          <QuietLink onClick={onForgot}>{t("ob.forgot")}</QuietLink>
        </div>
        <Button
          type="submit"
          disabled={state === "loading"}
          className="min-h-14 w-full text-[16px] disabled:opacity-100"
          aria-live="polite"
        >
          {state === "loading" ? (
            <>
              <Loader2 className="refresh-spin size-5" aria-hidden />
              {t("ob.signingIn")}
            </>
          ) : state === "done" ? (
            <>
              <Check className="pop-in size-5" aria-hidden />
              {t("ob.previewOnly")}
            </>
          ) : (
            t("ob.signIn")
          )}
        </Button>
        {state === "done" && <PreviewNote>{t("ob.signInNote")}</PreviewNote>}
      </div>
    </form>
  );
}

function SocialButton({ label, icon }: { label: string; icon: ReactNode }) {
  return (
    <button
      type="button"
      aria-disabled
      className="inline-flex min-h-14 w-full cursor-not-allowed items-center justify-center gap-3 rounded-full bg-white px-5 text-[15px] font-semibold text-ink/70 shadow-soft"
    >
      <span className="text-muted-foreground">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}

function Reset() {
  const { t } = useT();
  const [email, setEmail] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [edited, setEdited] = useState(false);
  const ok = validEmail(email);
  const tried = attempt > 0 && !edited;
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setEdited(false);
        setAttempt((n) => n + 1);
      }}
    >
      <Title sub={t("ob.resetBody")}>{t("ob.reset")}</Title>
      <PillField
        label={t("ob.email")}
        icon={Mail}
        type="email"
        inputMode="email"
        value={email}
        error={tried && !ok ? t("ob.err.email") : null}
        shakeKey={attempt}
        onChange={(e) => {
          setEmail(e.target.value);
          setEdited(true);
        }}
      />
      <Button type="submit" className="mt-5 min-h-14 w-full text-[16px]">
        {t("ob.resetCta")}
      </Button>
      {tried && ok && <PreviewNote>{t("ob.resetNote")}</PreviewNote>}
    </form>
  );
}

function Join({
  code,
  setCode,
  onNext,
}: {
  code: string;
  setCode: (v: string) => void;
  onNext: () => void;
}) {
  const { t } = useT();
  const [attempt, setAttempt] = useState(0);
  const bad = attempt > 0 && !validCode(code);
  return (
    <form
      noValidate
      className="flex min-h-full flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        setAttempt((n) => n + 1);
        if (validCode(code)) onNext();
      }}
    >
      <Title sub={t("ob.joinBody")}>{t("ob.joinTitle")}</Title>
      <PillField
        label={t("ob.inviteCode")}
        icon={KeyRound}
        value={code}
        maxLength={6}
        autoCapitalize="characters"
        error={bad ? t("ob.err.code") : null}
        shakeKey={attempt}
        onChange={(e) => setCode(e.target.value)}
        style={{ textTransform: "uppercase", letterSpacing: "0.3em" }}
      />
      <BottomBar>
        <Button type="submit" className="min-h-14 w-full text-[16px]">
          {t("ob.next")}
        </Button>
      </BottomBar>
    </form>
  );
}

function JoinConfirm({ onFinish }: { onFinish: () => void }) {
  const { t } = useT();
  return (
    <div className="flex min-h-full flex-1 flex-col items-center pt-10 text-center">
      <span className="pop-in inline-flex size-20 items-center justify-center rounded-full bg-mint text-forest">
        <Users className="size-9" strokeWidth={1.6} />
      </span>
      <Title>{t("ob.joinConfirm")}</Title>
      <span className="rounded-full bg-pastel-peach px-2 py-0.5 text-[11px] font-semibold text-ink">
        {t("sample.label")}
      </span>
      <PreviewNote>{t("ob.joinConfirmNote")}</PreviewNote>
      <BottomBar>
        <Button onClick={onFinish} className="min-h-14 w-full text-[16px]">
          {t("ob.s.openHome")}
        </Button>
      </BottomBar>
    </div>
  );
}

/** Selectable rounded chips with a check (used for role and relationship). */
function ChoiceChips<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div>
      <span className="mb-2 block px-1 text-sm font-semibold text-ink">{label}</span>
      <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
        {options.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(o.value)}
              className={cn(
                "pressable inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold",
                on ? "bg-forest text-white shadow-soft" : "bg-surface text-ink",
              )}
            >
              {on && <Check className="pop-in size-4" strokeWidth={2.75} aria-hidden />}
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Large row with a check, for single or multiple choices. */
function CheckRow({
  checked,
  onClick,
  label,
  role = "checkbox",
}: {
  checked: boolean;
  onClick: () => void;
  label: string;
  role?: "checkbox" | "radio";
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={checked}
      onClick={onClick}
      className={cn(
        "pressable flex min-h-16 w-full items-center gap-4 rounded-3xl px-5 text-left",
        checked ? "bg-mint" : "bg-surface",
      )}
    >
      <span className="min-w-0 flex-1 text-[16px] font-semibold text-ink">{label}</span>
      <span
        className={cn(
          "inline-flex size-7 shrink-0 items-center justify-center rounded-full",
          checked ? "bg-forest text-white" : "bg-white shadow-soft",
        )}
        aria-hidden
      >
        {checked && <Check className="pop-in size-4" strokeWidth={2.75} />}
      </span>
    </button>
  );
}

function CreateAccount({
  i,
  dir,
  setI,
  onFinish,
}: {
  i: number;
  dir: "next" | "prev";
  setI: (n: number, d: "next" | "prev") => void;
  onFinish: () => void;
}) {
  const { t } = useT();
  const [attempt, setAttempt] = useState(0);
  const [photoNote, setPhotoNote] = useState(false);
  const [name, setName] = useState("");
  const [birthday, setBirthday] = useState("");
  const [familyMode, setFamilyMode] = useState<"create" | "join">("create");
  const [familyName, setFamilyName] = useState("");
  const [familyCode, setFamilyCode] = useState("");
  const [prefs, setPrefs] = useState({ calendar: true, groceries: true, ai: true });
  const [invitees, setInvitees] = useState<Invitee[]>([]);
  const [draft, setDraft] = useState<Omit<Invitee, "id">>({
    name: "",
    relationship: "partner",
    role: "adult",
  });
  const [draftAttempt, setDraftAttempt] = useState(0);
  const [guardians, setGuardians] = useState<Record<string, boolean>>({});
  const [notify, setNotify] = useState({ events: true, tasks: true, messages: true, quiet: true });
  const [quiet, setQuiet] = useState({ from: "22:00", to: "07:00" });

  const step = STEPS[i]!;
  const total = STEPS.length;
  const segments = total - 1;
  const children = invitees.filter((p) => p.role === "child");
  const adults = [
    { key: "me", label: name || t("ai.you") },
    ...invitees
      .filter((p) => p.role === "adult")
      .map((p) => ({ key: String(p.id), label: p.name })),
  ];

  const stepError = (): string | null => {
    if (step === "name" && !name.trim()) return t("ob.err.name");
    if (step === "family" && familyMode === "create" && !familyName.trim())
      return t("ob.err.family");
    if (step === "family" && familyMode === "join" && !validCode(familyCode))
      return t("ob.err.code");
    return null;
  };
  const err = attempt > 0 ? stepError() : null;
  const next = () => {
    if (stepError()) {
      setAttempt((n) => n + 1);
      return;
    }
    setAttempt(0);
    setI(Math.min(total - 1, i + 1), "next");
  };
  const skip = () => {
    setAttempt(0);
    setI(i + 1, "next");
  };

  const relLabel: Record<Relationship, keyof Dict> = {
    partner: "ob.rel.partner",
    child: "ob.rel.child",
    parent: "ob.rel.parent",
    other: "ob.rel.other",
  };
  const roleLabel: Record<Role, keyof Dict> = {
    adult: "ob.role.adult",
    teen: "ob.role.teen",
    child: "ob.role.child",
  };

  if (step === "welcome") {
    return (
      <div
        className="slide-next flex min-h-full flex-1 flex-col items-center pt-10 text-center"
        data-step="welcome"
      >
        <Orb state="idle" size={140} />
        <Title sub={t("ob.s.welcomeBody")}>
          {t("ob.s.welcome").replace("{name}", name.trim())}
        </Title>
        <BottomBar>
          <Button onClick={onFinish} className="min-h-14 w-full text-[16px]">
            {t("ob.s.openHome")}
          </Button>
        </BottomBar>
      </div>
    );
  }

  return (
    <form
      noValidate
      className="flex min-h-full flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        next();
      }}
      data-step={step}
    >
      <div className="mt-3">
        <div
          className="flex gap-1.5"
          role="progressbar"
          aria-label={t("ob.progress")
            .replace("{n}", String(i + 1))
            .replace("{total}", String(total))}
          aria-valuemin={1}
          aria-valuemax={total}
          aria-valuenow={i + 1}
        >
          {Array.from({ length: segments }, (_, n) => (
            <span key={n} className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-strong">
              <span
                className="block h-full rounded-full bg-accent"
                style={{
                  transform: `scaleX(${n <= i ? 1 : 0})`,
                  transformOrigin: "left",
                  transition: "transform var(--dur-large) var(--ease-out)",
                }}
              />
            </span>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between text-xs font-semibold text-muted-foreground">
          <span>
            {t("ob.progress")
              .replace("{n}", String(i + 1))
              .replace("{total}", String(total))}
          </span>
          {OPTIONAL.includes(step) && <span>{t("ob.optional")}</span>}
        </div>
      </div>

      <div key={step} className={dir === "next" ? "slide-next" : "slide-prev"}>
        {step === "language" && (
          <>
            <Title sub={t("ob.s.languageHint")}>{t("ob.s.language")}</Title>
            <LanguagePicker className="h-14 pl-4 pr-2" />
          </>
        )}

        {step === "name" && (
          <>
            <Title sub={t("ob.s.nameHint")}>{t("ob.s.name")}</Title>
            <div className="mb-5 flex items-center gap-4">
              <Avatar initials={(name.trim()[0] ?? "?").toUpperCase()} size={64} />
              <button
                type="button"
                onClick={() => setPhotoNote(true)}
                className="pressable inline-flex min-h-11 min-w-0 items-center gap-2 rounded-full bg-surface px-4 text-sm font-semibold text-forest"
              >
                <Camera className="size-4 shrink-0" strokeWidth={1.75} />{" "}
                <span className="truncate">{t("ob.s.photo")}</span>{" "}
                <span className="shrink-0 text-xs font-normal text-muted-foreground">
                  · {t("ob.optional")}
                </span>
              </button>
            </div>
            {photoNote && (
              <p className="mb-4 text-sm text-muted-foreground" role="status">
                {t("ob.s.photoNote")}
              </p>
            )}
            <PillField
              label={t("ob.s.nameLabel")}
              icon={User}
              value={name}
              autoComplete="given-name"
              error={err}
              shakeKey={attempt}
              onChange={(e) => setName(e.target.value)}
            />
          </>
        )}

        {step === "birthday" && (
          <>
            <Title sub={t("ob.s.birthdayHint")}>{t("ob.s.birthday")}</Title>
            <PillField
              label={t("ob.s.birthday")}
              icon={CalendarHeart}
              type="date"
              filled
              value={birthday}
              onChange={(e) => setBirthday(e.target.value)}
            />
          </>
        )}

        {step === "family" && (
          <>
            <Title sub={t("ob.s.familyHint")}>{t("ob.s.family")}</Title>
            <div role="radiogroup" aria-label={t("ob.s.family")} className="flex flex-col gap-2">
              <CheckRow
                role="radio"
                checked={familyMode === "create"}
                onClick={() => {
                  setFamilyMode("create");
                  setAttempt(0);
                }}
                label={t("ob.s.familyCreate")}
              />
              <CheckRow
                role="radio"
                checked={familyMode === "join"}
                onClick={() => {
                  setFamilyMode("join");
                  setAttempt(0);
                }}
                label={t("ob.s.familyJoin")}
              />
            </div>
            <div className="mt-5">
              {familyMode === "create" ? (
                <PillField
                  label={t("ob.s.familyName")}
                  icon={Users}
                  value={familyName}
                  error={err}
                  shakeKey={attempt}
                  onChange={(e) => setFamilyName(e.target.value)}
                />
              ) : (
                <PillField
                  label={t("ob.inviteCode")}
                  icon={KeyRound}
                  value={familyCode}
                  maxLength={6}
                  error={err}
                  shakeKey={attempt}
                  onChange={(e) => setFamilyCode(e.target.value)}
                  style={{ textTransform: "uppercase", letterSpacing: "0.3em" }}
                />
              )}
            </div>
          </>
        )}

        {step === "prefs" && (
          <>
            <Title sub={t("ob.s.prefsHint")}>{t("ob.s.prefs")}</Title>
            <div className="flex flex-col gap-2">
              {(
                [
                  ["calendar", "ob.s.pref.calendar"],
                  ["groceries", "ob.s.pref.groceries"],
                  ["ai", "ob.s.pref.ai"],
                ] as const
              ).map(([k, label]) => (
                <CheckRow
                  key={k}
                  checked={prefs[k]}
                  onClick={() => setPrefs((p) => ({ ...p, [k]: !p[k] }))}
                  label={t(label)}
                />
              ))}
            </div>
          </>
        )}

        {step === "invite" && (
          <>
            <Title sub={t("ob.s.inviteHint")}>{t("ob.s.invite")}</Title>
            <div className="flex flex-col gap-5">
              <PillField
                label={t("ob.s.nameLabel")}
                icon={User}
                value={draft.name}
                error={draftAttempt > 0 && !draft.name.trim() ? t("ob.err.name") : null}
                shakeKey={draftAttempt}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
              <ChoiceChips
                label={t("ob.s.relationship")}
                value={draft.relationship}
                onChange={(relationship) => setDraft({ ...draft, relationship })}
                options={(Object.keys(relLabel) as Relationship[]).map((r) => ({
                  value: r,
                  label: t(relLabel[r]),
                }))}
              />
              <ChoiceChips
                label={t("ob.s.role")}
                value={draft.role}
                onChange={(role) => setDraft({ ...draft, role })}
                options={(Object.keys(roleLabel) as Role[]).map((r) => ({
                  value: r,
                  label: t(roleLabel[r]),
                }))}
              />
              <Button
                type="button"
                variant="soft"
                className="min-h-12"
                onClick={() => {
                  if (!draft.name.trim()) {
                    setDraftAttempt((n) => n + 1);
                    return;
                  }
                  setInvitees((l) => [...l, { ...draft, id: Date.now() }]);
                  setDraft({ name: "", relationship: "partner", role: "adult" });
                  setDraftAttempt(0);
                }}
              >
                {t("ob.s.add")}
              </Button>
            </div>
            <ul className="mt-3">
              {invitees.map((p) => (
                <li
                  key={p.id}
                  className="msg-in grid min-h-14 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-hairline last:border-0"
                >
                  <Avatar initials={(p.name[0] ?? "?").toUpperCase()} size={36} tone="blue" />
                  <span className="truncate font-semibold text-ink">{p.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {t(relLabel[p.relationship])} · {t(roleLabel[p.role])}
                  </span>
                </li>
              ))}
            </ul>
            {invitees.length > 0 && <PreviewNote>{t("ob.s.inviteNote")}</PreviewNote>}
          </>
        )}

        {step === "guardians" && (
          <>
            <Title sub={t("ob.s.guardiansBody")}>{t("ob.s.guardians")}</Title>
            {children.length === 0 && (
              <p className="rounded-3xl bg-surface px-5 py-4 text-sm text-muted-foreground">
                {t("ob.s.noChildren")}
              </p>
            )}
            {children.map((c) => (
              <div key={c.id} className="mb-3 rounded-3xl bg-surface p-4">
                <div className="mb-2 flex items-center gap-2 font-bold text-ink">
                  <ShieldCheck className="size-4 shrink-0 text-forest" />
                  {t("ob.s.guardianFor").replace("{child}", c.name)}
                </div>
                {adults.map((a) => {
                  const k = `${c.id}:${a.key}`;
                  return (
                    <div key={k} className="py-1">
                      <Checkbox
                        checked={!!guardians[k]}
                        onChange={(v) => setGuardians((g) => ({ ...g, [k]: v }))}
                        label={a.label}
                      />
                    </div>
                  );
                })}
              </div>
            ))}
          </>
        )}

        {step === "notify" && (
          <>
            <Title sub={t("ob.s.notifyHint")}>{t("ob.s.notify")}</Title>
            <div className="flex flex-col gap-2">
              {(
                [
                  ["events", "ob.s.n.events"],
                  ["tasks", "ob.s.n.tasks"],
                  ["messages", "ob.s.n.messages"],
                ] as const
              ).map(([k, label]) => (
                <CheckRow
                  key={k}
                  checked={notify[k]}
                  onClick={() => setNotify((p) => ({ ...p, [k]: !p[k] }))}
                  label={t(label)}
                />
              ))}
              <div className="flex min-h-16 items-center justify-between gap-4 rounded-3xl bg-surface px-5">
                <span className="min-w-0 text-[16px] font-semibold text-ink">
                  {t("ob.s.quiet")}
                </span>
                <Toggle
                  checked={notify.quiet}
                  onChange={(v) => setNotify((p) => ({ ...p, quiet: v }))}
                  label={t("ob.s.quiet")}
                />
              </div>
            </div>
            {notify.quiet && (
              <div className="msg-in mt-3 grid grid-cols-2 gap-3">
                <TimePill
                  label={t("ob.s.from")}
                  value={quiet.from}
                  onChange={(v) => setQuiet({ ...quiet, from: v })}
                />
                <TimePill
                  label={t("ob.s.to")}
                  value={quiet.to}
                  onChange={(v) => setQuiet({ ...quiet, to: v })}
                />
              </div>
            )}
          </>
        )}

        {step === "privacy" && (
          <>
            <Title sub={t("ob.s.privacyHint")}>{t("ob.s.privacy")}</Title>
            <div className="flex flex-col gap-6">
              <PrivacyGroup
                icon={<Users className="size-5" strokeWidth={1.75} />}
                title={t("ob.s.shared")}
                items={t("ob.s.sharedList")}
              />
              <PrivacyGroup
                icon={<Lock className="size-5" strokeWidth={1.75} />}
                title={t("ob.s.private")}
                items={t("ob.s.privateList")}
              />
              <PrivacyGroup
                icon={<ShieldCheck className="size-5" strokeWidth={1.75} />}
                title={t("ob.s.childSafety")}
                items={t("ob.s.childSafetyList")}
              />
            </div>
          </>
        )}

        {i > 0 && <p className="mt-6 text-xs text-muted-foreground">{t("ob.stepDone")}</p>}
      </div>

      <BottomBar>
        <Button type="submit" className="min-h-14 w-full text-[16px]">
          {t("ob.next")}
        </Button>
        {OPTIONAL.includes(step) && (
          <div className="mt-1 flex justify-center">
            <QuietLink onClick={skip}>{t("ob.skip")}</QuietLink>
          </div>
        )}
      </BottomBar>
    </form>
  );
}

function TimePill({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex h-[60px] flex-col justify-center rounded-full bg-surface px-5 focus-within:ring-2 focus-within:ring-accent">
      <span className="text-xs text-muted-foreground">{label}</span>
      <input
        type="time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full bg-transparent text-[16px] font-semibold text-ink outline-hidden"
      />
    </label>
  );
}

function PrivacyGroup({ icon, title, items }: { icon: ReactNode; title: string; items: string }) {
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2.5 text-[17px] font-bold text-ink">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-mint text-forest">
          {icon}
        </span>
        {title}
      </h2>
      <ul className="flex flex-col gap-2 pl-[46px]">
        {items.split(" · ").map((s) => (
          <li key={s} className="flex gap-2 text-[15px] leading-snug text-ink">
            <Check className="mt-0.5 size-4 shrink-0 text-accent" strokeWidth={2.5} />
            {s}
          </li>
        ))}
      </ul>
    </section>
  );
}
