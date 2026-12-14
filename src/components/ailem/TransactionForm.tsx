import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Delete, Lock, Users } from "lucide-react";
import { useT } from "@/i18n";
import {
  decimalSeparator,
  minorToInput,
  parseMinorInput,
  requiresAmountConfirmation,
} from "@/lib/finance";

import type { ReactNode } from "react";
import type { FinanceScope, FinanceCategory } from "@/features/money/financeModel";
import type { EntryDraft } from "@/features/money/financeTransactions";
import { parseFinanceAmount, financeMonthKey } from "@/features/money/financeCalculations";

import { Button, SegmentedControl } from "./primitives";
import { MoneyAmount } from "./MoneyAmount";
import { FinanceCategoryPicker, FinanceSheet } from "./FinanceUI";
import type { Lang } from "@/i18n";
function ungroupedAmount(raw: string, lang: Lang) {
  const valid = decimalSeparator(lang) === "." ? /^\d+(?:\.\d{0,2})?$/ : /^\d+(?:,\d{0,2})?$/;
  return valid.test(raw) ? parseMinorInput(raw, lang) : null;
}
const keypad = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "decimal", "0", "delete"] as const;
type Props = { scope: FinanceScope; date: string; onClose: () => void; author: ReactNode } & (
  | { preview: { initialAmount: number; onSave: () => void }; real?: never }
  | {
      preview?: never;
      real: {
        initial?: EntryDraft;
        onSave: (draft: EntryDraft) => void;
        busy: boolean;
        error: string | null;
        locked: boolean;
      };
    }
);
export function TransactionForm({
  scope,
  date: initialDate,
  onClose,
  author,
  preview,
  real,
}: Props) {
  const { t, lang } = useT();
  const initial = real?.initial;
  const [type, setType] = useState<"expense" | "income">(initial?.type ?? "expense");
  const [raw, setRaw] = useState(() =>
    preview
      ? minorToInput(preview.initialAmount, lang)
      : initial
        ? minorToInput(initial.amountQepik, lang)
        : "",
  );
  const [category, setCategory] = useState<FinanceCategory>(initial?.category ?? "groceries");
  const [date, setDate] = useState(initialDate);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [note, setNote] = useState(initial?.note ?? "");
  const [confirming, setConfirming] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [invalidText, setInvalidText] = useState(false);
  const error = real?.error && (
    <p role="alert" className="my-3 text-sm text-destructive">
      {real.error}
    </p>
  );
  const disabled = real?.busy || real?.locked;
  const field = useRef<HTMLTextAreaElement>(null);
  const previousLang = useRef<Lang>(lang);
  // The keypad accepts an ungrouped amount. Reject a foreign decimal
  // separator rather than letting a grouping separator multiply the value.
  const amount = preview ? parseMinorInput(raw, lang) : ungroupedAmount(raw, lang);
  const decimal = decimalSeparator(lang);
  useEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${element.scrollHeight}px`;
  }, [raw, confirming]);
  useEffect(() => {
    if (previousLang.current !== lang) {
      const previousAmount = (preview ? parseMinorInput : ungroupedAmount)(
        raw,
        previousLang.current,
      );
      if (previousAmount !== null) setRaw(minorToInput(previousAmount, lang));
      previousLang.current = lang;
    }
  }, [lang, raw, preview]);
  const replaceOnDigit = useRef(!!initial);
  const change = (next: string) => {
    replaceOnDigit.current = false;
    setRaw(next);
    setInvalid(false);
  };
  const pressKey = (key: (typeof keypad)[number]) => {
    if (key === "delete") return change(raw.slice(0, -1) || "0");
    if (replaceOnDigit.current) return change(key === "decimal" ? "0" + decimal : key);
    if (key === "decimal") {
      if (!raw.includes(decimal)) change((raw || "0") + decimal);
      return;
    }
    change(raw === "0" || raw === `0${decimal}00` ? key : raw + key);
  };
  const save = () => {
    if (amount === null || amount <= 0n || (real && parseFinanceAmount(raw, lang) === null)) {
      setInvalid(true);
      if (real) field.current?.focus();
      return;
    }
    if (real) {
      try {
        financeMonthKey(date);
      } catch {
        setInvalidText(true);
        return;
      }
      if (!title.trim() || title.length > 80 || note.length > 300) {
        setInvalidText(true);
        return;
      }
    }
    if (!confirming && requiresAmountConfirmation(amount)) setConfirming(true);
    else if (preview) preview.onSave();
    else if (!disabled)
      real.onSave({ type, date, title: title.trim(), note, category, amountQepik: Number(amount) });
  };
  if (confirming && amount !== null)
    return (
      <FinanceSheet
        preview={!!preview}
        key="confirmation"
        title={t("fin.confirm")}
        onClose={onClose}
      >
        <p className="mb-5 text-xs text-muted-foreground">{t("fin.amount")}</p>
        <MoneyAmount amount={amount} size="hero" marker="confirmation" className="mb-8 text-ink" />
        <p className="mb-6 text-xs text-muted-foreground">{t("fin.honesty")}</p>
        <div className="space-y-3">
          {error}
          <Button disabled={disabled} icon={Check} className="min-h-14 w-full" onClick={save}>
            {t(real?.busy ? "m2.saving" : "fin.confirmSave")}
          </Button>
          <Button
            variant="soft"
            disabled={real?.busy}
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
    <FinanceSheet
      preview={!!preview}
      key="form"
      title={t(initial ? "fin.editTransaction" : "fin.add")}
      onClose={onClose}
    >
      <form
        aria-busy={real?.busy}
        noValidate={!!real}
        onChange={() => setInvalidText(false)}
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <fieldset disabled={real?.busy} className="min-w-0 space-y-5">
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
                maxLength={real ? 16 : undefined}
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
                {t(real ? "fin.amountRange" : "fin.invalid")}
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
          <FinanceCategoryPicker category={category} setCategory={setCategory} />
          {real && (
            <label className="block text-xs font-semibold text-muted-foreground">
              {t("fin.title")}
              <input
                className="finance-input mt-2"
                required
                maxLength={80}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </label>
          )}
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
              maxLength={real ? 300 : undefined}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          <fieldset>
            <legend className="mb-2 text-xs font-semibold text-muted-foreground">
              {t("fin.who")}
            </legend>
            <div className="flex flex-wrap gap-2">{author}</div>
          </fieldset>
          <p className="flex items-start gap-2 text-[10px] leading-relaxed text-muted-foreground">
            {scope === "personal" ? (
              <Lock className="size-3.5 shrink-0" />
            ) : (
              <Users className="size-3.5 shrink-0" />
            )}
            {t(scope === "personal" ? "fin.privateHint" : "fin.familyHint")}
          </p>
          {real && (
            <p className="text-xs font-bold text-forest">
              {t(scope === "personal" ? "fin.personal" : "fin.family")}
            </p>
          )}
          {invalidText && (
            <p role="alert" className="text-sm text-destructive">
              {t("fin.invalidEntry")}
            </p>
          )}
          {error}
          <Button disabled={disabled} type="submit" icon={Check} className="min-h-14 w-full">
            {t(real?.busy ? "m2.saving" : "fin.save")}
          </Button>
          <p className="text-[10px] text-muted-foreground">{t("fin.honesty")}</p>
        </fieldset>
      </form>
    </FinanceSheet>
  );
}
