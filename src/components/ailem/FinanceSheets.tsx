import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Delete, Lock, Users } from "lucide-react";
import { useT } from "@/i18n";
import {
  decimalSeparator,
  minorToInput,
  parseMinorInput,
  requiresAmountConfirmation,
} from "@/lib/finance";
import { localizedDate } from "@/lib/calendar";
import { family, financeMonths, type FinanceBill, type FinanceScope } from "@/lib/sampleData";
import { cn } from "@/lib/utils";
import { Avatar, Button, SegmentedControl } from "./primitives";
import { MoneyAmount } from "./MoneyAmount";
import {
  financeCategories,
  financeIcons,
  financeTones,
  FinanceSheet,
  FinanceStatusChip,
  FinanceSwitch,
} from "./FinanceUI";
import type { FinanceCategory } from "@/lib/sampleData";
import type { Lang } from "@/i18n";

export function FinancePreviewMenu({
  large,
  onLarge,
  onClose,
}: {
  large: boolean;
  onLarge: (value: boolean) => void;
  onClose: () => void;
}) {
  const { t } = useT();
  return (
    <FinanceSheet title={t("fin.menu")} onClose={onClose}>
      <div className="flex min-h-20 items-center justify-between gap-4 border-y border-hairline py-3">
        <span className="text-sm font-bold text-ink">{t("fin.large")}</span>
        <FinanceSwitch checked={large} onChange={onLarge} label={t("fin.large")} />
      </div>
    </FinanceSheet>
  );
}
export function FinanceMonthPicker({
  month,
  onMonth,
  onClose,
}: {
  month: string;
  onMonth: (month: string) => void;
  onClose: () => void;
}) {
  const { t, lang } = useT();
  return (
    <FinanceSheet title={t("fin.month")} onClose={onClose}>
      <div className="space-y-2">
        {financeMonths.map((value) => (
          <Button
            key={value}
            variant="soft"
            aria-pressed={month === value}
            onClick={() => {
              onMonth(value);
              onClose();
            }}
            className={cn(
              "min-h-16 w-full justify-between px-4",
              month !== value && "bg-surface text-ink",
            )}
          >
            {localizedDate(`${value}-01`, lang, { month: "long", year: "numeric" })}
            {month === value && <Check className="size-4" aria-hidden />}
          </Button>
        ))}
      </div>
    </FinanceSheet>
  );
}
export function FinanceBillDetails({
  bill,
  paid,
  onPaid,
  onClose,
}: {
  bill: FinanceBill;
  paid: boolean;
  onPaid: (paid: boolean) => void;
  onClose: () => void;
}) {
  const { t, lang } = useT();
  const status = paid ? "paid" : bill.status === "paid" ? "dueSoon" : bill.status;
  return (
    <FinanceSheet title={t(bill.titleKey)} onClose={onClose}>
      <div className="mb-6">
        <MoneyAmount amount={bill.amount} size="hero" className="text-ink" />
        <div className="mt-3">
          <FinanceStatusChip status={status} />
        </div>
      </div>
      <dl className="divide-y divide-hairline">
        <div className="py-4">
          <dt className="text-xs text-muted-foreground">{t("fin.due")}</dt>
          <dd className="mt-1 text-sm font-semibold text-ink">
            {localizedDate(bill.due, lang, {
              weekday: "long",
              day: "numeric",
              month: "long",
              year: "numeric",
            })}
          </dd>
        </div>
        <div className="py-4">
          <dt className="text-xs text-muted-foreground">{t("fin.frequency")}</dt>
          <dd className="mt-1 text-sm font-semibold text-ink">{t(`fin.${bill.frequency}`)}</dd>
        </div>
        <div className="py-4">
          <dt className="text-xs text-muted-foreground">{t("fin.category")}</dt>
          <dd className="mt-1 text-sm font-semibold text-ink">{t(`fin.${bill.category}`)}</dd>
        </div>
      </dl>
      <div className="mt-3 flex min-h-20 items-center justify-between gap-4 border-y border-hairline">
        <span className="text-sm font-bold text-ink">{t("fin.markPaid")}</span>
        <FinanceSwitch checked={paid} onChange={onPaid} label={t("fin.markPaid")} />
      </div>
      {paid && (
        <p className="pop-in mt-4 flex items-center gap-2 text-sm font-semibold text-forest">
          <Check className="size-4" />
          {t("fin.paid")}
        </p>
      )}
      <p className="mt-6 text-xs text-muted-foreground">{t("home.resetNote")}</p>
    </FinanceSheet>
  );
}
const keypad = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "decimal", "0", "delete"] as const;
export function FinanceAddSheet({
  scope,
  month,
  initialAmount,
  onClose,
  onSave,
}: {
  scope: FinanceScope;
  month: string;
  initialAmount: number;
  onClose: () => void;
  onSave: () => void;
}) {
  const { t, lang } = useT();
  const [type, setType] = useState<"expense" | "income">("expense");
  const [raw, setRaw] = useState(() => minorToInput(initialAmount, lang));
  const [category, setCategory] = useState<FinanceCategory>("groceries");
  const [date, setDate] = useState(`${month}-28`);
  const [note, setNote] = useState("");
  const [who, setWho] = useState("leyla");
  const [confirming, setConfirming] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const previousLang = useRef<Lang>(lang);
  const amount = parseMinorInput(raw, lang);
  const decimal = decimalSeparator(lang);
  useEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [raw, confirming]);
  useEffect(() => {
    if (previousLang.current !== lang) {
      const previousAmount = parseMinorInput(raw, previousLang.current);
      if (previousAmount !== null) setRaw(minorToInput(previousAmount, lang));
      previousLang.current = lang;
    }
  }, [lang, raw]);
  const change = (next: string) => {
    setRaw(next);
    setInvalid(false);
  };
  const pressKey = (key: (typeof keypad)[number]) => {
    if (key === "delete") return change(raw.slice(0, -1) || "0");
    if (key === "decimal") {
      if (!raw.includes(decimal)) change((raw || "0") + decimal);
      return;
    }
    change(raw === "0" || raw === `0${decimal}00` ? key : raw + key);
  };
  const save = () => {
    if (amount === null || amount <= 0n) {
      setInvalid(true);
      return;
    }
    if (requiresAmountConfirmation(amount)) setConfirming(true);
    else onSave();
  };
  if (confirming && amount !== null)
    return (
      <FinanceSheet key="confirmation" title={t("fin.confirm")} onClose={onClose}>
        <p className="mb-5 text-xs text-muted-foreground">{t("fin.amount")}</p>
        <MoneyAmount amount={amount} size="hero" marker="confirmation" className="mb-8 text-ink" />
        <p className="mb-6 text-xs text-muted-foreground">{t("fin.honesty")}</p>
        <div className="space-y-3">
          <Button icon={Check} className="min-h-14 w-full" onClick={onSave}>
            {t("fin.confirmSave")}
          </Button>
          <Button
            variant="soft"
            icon={ArrowLeft}
            className="min-h-14 w-full"
            onClick={() => setConfirming(false)}
          >
            {t("fin.change")}
          </Button>
        </div>
      </FinanceSheet>
    );
  return (
    <FinanceSheet key="form" title={t("fin.add")} onClose={onClose}>
      <form
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <SegmentedControl
          value={type}
          onChange={setType}
          options={[
            { value: "expense", label: t("fin.expense") },
            { value: "income", label: t("fin.income") },
          ]}
        />
        <div>
          <label htmlFor="finance-amount" className="text-xs font-semibold text-muted-foreground">
            {t("fin.amount")}
          </label>
          <div className="mt-2 rounded-2xl bg-surface px-4 py-3">
            <textarea
              ref={field}
              id="finance-amount"
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              rows={1}
              wrap="soft"
              aria-invalid={invalid}
              aria-describedby={invalid ? "finance-amount-error" : undefined}
              value={raw}
              onChange={(e) => change(e.target.value)}
              className="finance-amount-input"
            />
            {amount !== null && (
              <MoneyAmount
                amount={amount}
                size="medium"
                marker="add"
                className="mt-2 text-forest"
              />
            )}
          </div>
          {invalid && (
            <p id="finance-amount-error" role="alert" className="mt-2 text-xs text-destructive">
              {t("fin.invalid")}
            </p>
          )}
        </div>
        <div role="group" aria-label={t("fin.keypad")} className="grid grid-cols-3 gap-2">
          {keypad.map((key) => (
            <Button
              variant="soft"
              key={key}
              {...(key === "delete" ? { icon: Delete, "aria-label": t("fin.backspace") } : {})}
              onClick={() => pressKey(key)}
              className="min-h-12 rounded-2xl bg-surface text-xl text-ink"
            >
              {key === "decimal" ? decimal : key === "delete" ? null : t(`fin.key.${key}`)}
            </Button>
          ))}
        </div>
        <fieldset>
          <legend className="mb-2 text-xs font-semibold text-muted-foreground">
            {t("fin.category")}
          </legend>
          <div className="flex flex-wrap gap-2">
            {financeCategories.map((value) => (
              <Button
                key={value}
                variant="soft"
                icon={financeIcons[value]}
                aria-pressed={category === value}
                onClick={() => setCategory(value)}
                className={cn(
                  "px-3 text-xs",
                  financeTones[value],
                  category === value && "ring-2 ring-forest",
                )}
              >
                {t(`fin.${value}`)}
              </Button>
            ))}
          </div>
        </fieldset>
        <label className="block text-xs font-semibold text-muted-foreground">
          {t("fin.date")}
          <input
            className="finance-input mt-2"
            type="date"
            lang={lang}
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        <label className="block text-xs font-semibold text-muted-foreground">
          {t("fin.note")}
          <textarea
            className="finance-input mt-2 min-h-20 resize-none"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </label>
        <fieldset>
          <legend className="mb-2 text-xs font-semibold text-muted-foreground">
            {t("fin.who")}
          </legend>
          <div className="flex flex-wrap gap-2">
            {family
              .filter((p) => p.id === "leyla" || (scope === "family" && p.id === "rashad"))
              .map((person) => (
                <Button
                  variant="soft"
                  key={person.id}
                  aria-label={person.name}
                  aria-pressed={who === person.id}
                  onClick={() => setWho(person.id)}
                  className={cn("px-3 text-xs", who !== person.id && "bg-surface text-ink")}
                >
                  <Avatar initials={person.initials} tone={person.tone} size={24} />
                  {person.name}
                </Button>
              ))}
          </div>
        </fieldset>
        <p className="flex items-start gap-2 text-[10px] leading-relaxed text-muted-foreground">
          {scope === "personal" ? (
            <Lock className="size-3.5 shrink-0" />
          ) : (
            <Users className="size-3.5 shrink-0" />
          )}
          {t(scope === "personal" ? "fin.privateHint" : "fin.familyHint")}
        </p>
        <Button type="submit" icon={Check} className="min-h-14 w-full">
          {t("fin.save")}
        </Button>
        <p className="text-[10px] text-muted-foreground">{t("fin.honesty")}</p>
      </form>
    </FinanceSheet>
  );
}
