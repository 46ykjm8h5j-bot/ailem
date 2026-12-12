import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Image, ShoppingBag } from "lucide-react";
import { useT } from "@/i18n";
import {
  minorToInput,
  parseMinorInput,
  requiresAmountConfirmation,
  type MinorAmount,
} from "@/lib/finance";
import { youthPerson } from "@/lib/sampleData";
import { Avatar, Button } from "./primitives";
import { FinanceSheet, financeIcons } from "./FinanceUI";
import { MoneyAmount } from "./MoneyAmount";

export type YouthMoneyFormKind = "spending" | "purchase" | "allowance";
export function YouthMoneyForm({
  kind,
  initialAmount = 0,
  onClose,
  onSave,
}: {
  kind: YouthMoneyFormKind;
  initialAmount?: MinorAmount;
  onClose: () => void;
  onSave: () => void;
}) {
  const { t, lang } = useT();
  const [raw, setRaw] = useState(() => minorToInput(initialAmount, lang));
  const [note, setNote] = useState("");
  const [item, setItem] = useState("");
  const [category, setCategory] = useState("shopping");
  const [invalid, setInvalid] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const amount = parseMinorInput(raw, lang);
  useEffect(() => {
    const element = field.current;
    if (element) {
      element.style.height = "auto";
      element.style.height = `${element.scrollHeight}px`;
    }
  }, [raw, confirm]);
  const save = () => {
    if (amount === null || amount <= 0n) {
      setInvalid(true);
      return;
    }
    if (requiresAmountConfirmation(amount)) setConfirm(true);
    else onSave();
  };
  const title = t(
    kind === "purchase" ? "request.new" : kind === "allowance" ? "guardian.give" : "money.record",
  );
  return (
    <FinanceSheet
      key={confirm ? "confirmation" : "form"}
      title={confirm ? t("fin.confirm") : title}
      onClose={onClose}
    >
      {kind === "allowance" && (
        <p className="mb-5 text-sm leading-relaxed text-muted-foreground">
          {t("guardian.allocation")}
        </p>
      )}
      {confirm && amount !== null ? (
        <div className="space-y-5">
          <MoneyAmount amount={amount} size="hero" marker="youth-confirm" />
          <Button icon={Check} className="min-h-14 w-full" onClick={onSave}>
            {t("fin.confirmSave")}
          </Button>
          <Button
            variant="soft"
            icon={ArrowLeft}
            className="min-h-14 w-full"
            onClick={() => setConfirm(false)}
          >
            {t("fin.change")}
          </Button>
        </div>
      ) : (
        <form
          className="space-y-5"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          {kind === "purchase" && (
            <label className="block text-sm font-semibold">
              {t("request.item")}
              <input
                required
                value={item}
                onChange={(e) => setItem(e.target.value)}
                className="finance-input mt-2"
              />
            </label>
          )}
          {kind === "allowance" && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">{t("guardian.child")}</legend>
              <Button variant="soft" aria-pressed className="min-h-14">
                <Avatar size={32} initials={youthPerson.initials} tone={youthPerson.tone} />
                {youthPerson.name}
              </Button>
            </fieldset>
          )}
          <div>
            <label htmlFor="youth-money-amount" className="block text-sm font-semibold">
              {t(kind === "purchase" ? "request.price" : "fin.amount")}
            </label>
            <textarea
              id="youth-money-amount"
              ref={field}
              value={raw}
              onChange={(e) => {
                setRaw(e.target.value);
                setInvalid(false);
              }}
              rows={1}
              inputMode="decimal"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={invalid}
              className="finance-amount-input mt-2 rounded-2xl bg-surface p-3"
            />
          </div>
          {amount !== null && (
            <MoneyAmount
              amount={amount}
              size="medium"
              marker="youth-form"
              className="text-forest"
            />
          )}
          {invalid && (
            <p role="alert" className="text-sm text-destructive">
              {t("fin.invalid")}
            </p>
          )}
          {kind === "spending" && (
            <fieldset>
              <legend className="mb-2 text-sm font-semibold">{t("fin.category")}</legend>
              <div className="flex flex-wrap gap-2">
                {(["shopping", "education", "entertainment", "other"] as const).map((value) => (
                  <Button
                    key={value}
                    variant={category === value ? "primary" : "soft"}
                    icon={financeIcons[value]}
                    aria-pressed={category === value}
                    onClick={() => setCategory(value)}
                    className="text-xs"
                  >
                    {t(`fin.${value}`)}
                  </Button>
                ))}
              </div>
            </fieldset>
          )}
          {kind === "purchase" && (
            <div className="flex min-h-28 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-border bg-surface text-muted-foreground">
              <Image className="size-7" aria-hidden />
              <span className="text-xs">{t("request.image")}</span>
            </div>
          )}
          <label className="block text-sm font-semibold">
            {t(kind === "purchase" ? "request.reason" : "fin.note")}
            <textarea
              required={kind === "purchase"}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="finance-input mt-2 min-h-24 resize-none"
            />
          </label>
          <Button
            type="submit"
            icon={kind === "purchase" ? ShoppingBag : Check}
            className="min-h-14 w-full"
          >
            {t("fin.save")}
          </Button>
          <p className="text-xs text-muted-foreground">{t("home.resetNote")}</p>
        </form>
      )}
    </FinanceSheet>
  );
}
