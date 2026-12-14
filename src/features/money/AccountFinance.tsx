import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Temporal } from "@js-temporal/polyfill";
import { ChevronRight, Plus, ShoppingBag, Lock, Users } from "lucide-react";
import { FinanceMonth, FinanceMonthPicker } from "@/components/ailem/FinanceMonth";
import {
  FinanceSection,
  FinanceSheet,
  financeIcons,
  financeTones,
} from "@/components/ailem/FinanceUI";
import { MoneyAmount } from "@/components/ailem/MoneyAmount";
import { TransactionForm } from "@/components/ailem/TransactionForm";
import { Button, IconButton, SegmentedControl, Skeleton } from "@/components/ailem/primitives";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { useT } from "@/i18n";
import type { AccountData } from "@/features/account/functions";
import { db } from "@/integrations/firebase/firebase";
import { localizedDate } from "@/lib/calendar";
import { cn } from "@/lib/utils";
import { RecordedInsights } from "./RecordedInsights";
import { PlanSections } from "./PlanSections";
import { AdultMoneyScreen } from "./AdultMoneyScreen";
import type { FinanceScope } from "./financeModel";
import {
  canCorrect,
  commitEntry,
  listenToMonth,
  isDenied,
  type Entry,
  type FinanceAccess,
  type MonthState,
  type EntryChange,
} from "./financeTransactions";

type Props = {
  account: AccountData;
  active: boolean;
  childIds: string[];
  guardianOpen: boolean;
  setGuardianOpen: (open: boolean) => void;
};

function today(zone: string) {
  try {
    return Temporal.Now.plainDateISO(zone).toString();
  } catch {
    return Temporal.Now.plainDateISO().toString();
  }
}
function shift(key: string, months: number) {
  const m = Temporal.PlainYearMonth.from(key).add({ months });
  return m.year > 0 && m.year <= 9999 ? m.toString() : null;
}

export function AccountFinance({
  account,
  active,
  childIds,
  guardianOpen,
  setGuardianOpen,
}: Props) {
  const { t } = useT();
  const [scope, setScope] = useState<FinanceScope>(guardianOpen ? "family" : "personal");
  const [month, setMonth] = useState(() => today(account.profile.timezone).slice(0, 7));
  const [saved, setSaved] = useState(0);
  const uid = account.profile.id,
    familyId = account.family?.id,
    memberId = account.membership?.id,
    role = account.membership?.role;
  const access = useMemo<FinanceAccess | null>(
    () =>
      familyId && memberId && (role === "owner" || role === "adult")
        ? { uid, familyId, memberId, role, scope }
        : null,
    [uid, familyId, memberId, role, scope],
  );
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(0), 2600);
    return () => clearTimeout(timer);
  }, [saved]);
  useEffect(() => {
    if (guardianOpen) setScope("family");
  }, [guardianOpen]);
  if (!active || !access) return null;
  const author = (id: string) =>
    account.members.find((m) => m.id === id && m.status === "active")?.display_name ||
    t("fin.former");
  return (
    <div className="finance-screen min-h-full pb-24">
      <h1 className="mt-3 mb-4 text-[27px] font-extrabold text-ink">{t("tab.finance")}</h1>
      <SegmentedControl
        value={scope}
        onChange={(s) => {
          setSaved(0);
          setScope(s);
        }}
        options={[
          { value: "personal", label: t("fin.personal") },
          { value: "family", label: t("fin.family") },
        ]}
      />
      <ScopeHint scope={scope} />
      <p className="finance-honesty sticky top-0 z-20 -mx-5 mt-3 px-5 py-3 text-center text-[10px] leading-relaxed text-muted-foreground">
        {t("fin.honesty")}
      </p>
      <MonthLedger
        key={scope + month}
        access={access}
        month={month}
        author={author}
        today={today(account.profile.timezone)}
        onMonth={(key) => {
          setSaved(0);
          setMonth(key);
        }}
        onSaved={(key) => {
          setMonth(key);
          setSaved((n) => n + 1);
        }}
        onGuardian={scope === "family" && childIds.length ? () => setGuardianOpen(true) : null}
      />
      {guardianOpen && childIds.length > 0 && (
        <BottomSheet
          open
          initial="full"
          label={t("m5.kidsMoneyTitle")}
          onClose={() => setGuardianOpen(false)}
        >
          <Button variant="soft" className="mb-4" onClick={() => setGuardianOpen(false)}>
            {t("sheet.close")}
          </Button>
          <AdultMoneyScreen account={account} childIds={childIds} />
        </BottomSheet>
      )}
      {saved > 0 &&
        createPortal(
          <div
            role="status"
            className="finance-toast toast-in rounded-2xl bg-ink px-4 py-3 text-center text-xs font-semibold text-primary-foreground shadow-float"
          >
            {t("acct.saved")}
          </div>,
          document.body,
        )}
    </div>
  );
}

function ScopeHint({ scope }: { scope: FinanceScope }) {
  const { t } = useT();
  const Icon = scope === "personal" ? Lock : Users;
  return (
    <p
      key={scope}
      className="scope-in mt-3 flex items-center justify-center gap-1.5 text-[10px] text-muted-foreground"
    >
      <Icon className="size-3" aria-hidden />
      {t(scope === "personal" ? "fin.privateHint" : "fin.familyHint")}
    </p>
  );
}

type Sheet =
  | { kind: "month" }
  | { kind: "add"; id: string }
  | { kind: "view" | "edit" | "confirm"; row: Entry };
function MonthLedger({
  access,
  month,
  author,
  today,
  onMonth,
  onSaved,
  onGuardian,
}: {
  access: FinanceAccess;
  month: string;
  today: string;
  author: (id: string) => string;
  onMonth: (key: string) => void;
  onSaved: (key: string) => void;
  onGuardian: (() => void) | null;
}) {
  const { t, lang } = useT();
  const [data, setData] = useState<MonthState>({ status: "loading" });
  const [attempt, retry] = useState(0);
  const [sheet, open] = useState<Sheet | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<"fin.conflict" | "fin.writeFailed" | null>(null);
  const pending = useRef(false);
  const alive = useRef(false);
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => {
    alive.current = true;
    const offline = () =>
      setData((previous) => (previous.status === "denied" ? previous : { status: "offline" }));
    const online = () => retry((n) => n + 1);
    window.addEventListener("online", online);
    window.addEventListener("offline", offline);
    stop.current = listenToMonth(db, access, month, (state) => {
      if (!alive.current) return;
      if (state.status === "denied" || state.status === "failed") open(null);
      setData(state);
    });
    return () => {
      alive.current = false;
      stop.current?.();
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
    };
  }, [access, month, attempt]);
  // A disconnected SDK may supply only a cache snapshot even if the browser
  // still reports a network connection. Never silently display it as current.
  useEffect(() => {
    if (data.status !== "loading") return;
    const timer = setTimeout(() => setData({ status: "failed" }), 15000);
    return () => clearTimeout(timer);
  }, [data.status, attempt]);
  function close() {
    if (pending.current) return;
    setError(null);
    open(null);
  }
  async function save(change: EntryChange) {
    if (pending.current || data.status !== "ready") return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try {
      await commitEntry(db, access, change);
      if (!alive.current) return;
      open(null);
      onSaved("draft" in change ? change.draft.date.slice(0, 7) : month);
    } catch (e) {
      if (!alive.current) return;
      if (isDenied(e)) {
        stop.current?.();
        open(null);
        setData({ status: "denied" });
      } else
        setError(
          e instanceof Error && e.message === "conflict" ? "fin.conflict" : "fin.writeFailed",
        );
    } finally {
      pending.current = false;
      if (alive.current) setBusy(false);
    }
  }
  const ready = data.status === "ready" ? data : null;
  const totals = ready?.totals;
  const message = error
    ? t(error)
    : data.status === "offline"
      ? t("fin.offline")
      : data.status === "failed"
        ? t("fin.readFailed")
        : null;
  const locked = error === "fin.conflict" || !ready;
  const figures =
    totals && !totals.capReached
      ? {
          balance: totals.recordedQepik,
          income: totals.incomeQepik,
          expenses: totals.expensesQepik,
        }
      : null;
  const months = Array.from({ length: 13 }, (_, i) => shift(month, i - 6)).filter(
    (x): x is string => !!x,
  );
  const current = sheet && "row" in sheet ? sheet.row : null;
  const ownName = author(current?.createdBy ?? access.memberId);
  return (
    <div className="scope-in">
      <FinanceMonth
        month={month}
        moveMonth={(by) => onMonth(shift(month, by) ?? month)}
        onPick={() => open({ kind: "month" })}
        previousDisabled={!shift(month, -1)}
        nextDisabled={!shift(month, 1)}
        figures={figures}
      />
      {data.status === "loading" && (
        <div role="status" aria-label={t("home.loading")} className="space-y-5 py-5">
          <Skeleton className="h-16" />
          <Skeleton className="h-32" />
        </div>
      )}
      {data.status !== "loading" && data.status !== "ready" && (
        <div className="space-y-4 py-5">
          <p role="alert" className="text-sm text-destructive">
            {t(
              data.status === "denied"
                ? "fin.denied"
                : data.status === "offline"
                  ? "fin.offline"
                  : "fin.readFailed",
            )}
          </p>
          <Button
            variant="soft"
            onClick={() => {
              setData({ status: "loading" });
              retry((n) => n + 1);
            }}
          >
            {t("acct.retry")}
          </Button>
        </div>
      )}
      {totals?.capReached && (
        <p role="alert" className="mt-4 text-sm text-ink">
          {t("fin.capped")}
        </p>
      )}
      {onGuardian && (
        <div className="mt-6 border-y border-hairline py-3">
          <Button
            variant="soft"
            icon={ShoppingBag}
            className="min-h-16 w-full justify-start rounded-none bg-transparent px-0 text-sm text-ink"
            onClick={onGuardian}
          >
            {t("m5.kidsMoneyTitle")}
            <ChevronRight className="ml-auto size-4" aria-hidden />
          </Button>
        </div>
      )}
      {ready && figures && (
        <PlanSections
          data={ready}
          access={access}
          today={today}
          author={author}
          onSaved={(key) => {
            if (alive.current) onSaved(key);
          }}
          onDenied={() => {
            if (alive.current) {
              stop.current?.();
              open(null);
              setData({ status: "denied" });
            }
          }}
        />
      )}
      {ready && figures && <RecordedInsights data={ready} today={today} />}
      {ready && (
        <History rows={ready.rows} author={author} onOpen={(row) => open({ kind: "view", row })} />
      )}
      {figures &&
        !sheet &&
        createPortal(
          <div className="finance-add-dock">
            <IconButton
              icon={Plus}
              label={t("fin.add")}
              className="size-14 bg-forest text-primary-foreground shadow-float"
              onClick={() => open({ kind: "add", id: crypto.randomUUID() })}
            />
          </div>,
          document.body,
        )}
      {sheet?.kind === "month" && (
        <FinanceMonthPicker months={months} month={month} onMonth={onMonth} onClose={close} />
      )}
      {(sheet?.kind === "add" || sheet?.kind === "edit") && (
        <TransactionForm
          scope={access.scope}
          date={current?.date ?? (today.startsWith(month) ? today : month + "-01")}
          onClose={close}
          author={
            <span className="rounded-full bg-mint px-3 py-2 text-xs font-semibold text-forest">
              {ownName}
            </span>
          }
          real={{
            busy,
            error: message,
            locked,
            ...(current ? { initial: { ...current, note: current.note ?? "" } } : {}),
            onSave: (draft) =>
              void save(
                sheet.kind === "add"
                  ? { kind: "create", id: sheet.id, draft }
                  : { kind: "edit", id: sheet.row.id, version: sheet.row.version, draft },
              ),
          }}
        />
      )}
      {current && sheet?.kind !== "edit" && (
        <FinanceSheet preview={false} title={current.title} onClose={close}>
          <div className="space-y-4">
            <MoneyAmount amount={current.amountQepik} size="hero" className="text-ink" />
            <p className="text-sm text-ink">
              {t(current.type === "expense" ? "fin.expense" : "fin.income")} ·{" "}
              {t(`fin.${current.category}`)} ·{" "}
              {localizedDate(current.date, lang, { dateStyle: "long" })}
            </p>
            <p className="break-words text-sm">
              {t(access.scope === "personal" ? "fin.personal" : "fin.family")} · {ownName}
            </p>
            {current.note && (
              <p className="whitespace-pre-wrap break-words text-sm">{current.note}</p>
            )}
            {current.voided && (
              <p className="text-sm font-bold text-destructive">{t("fin.voided")}</p>
            )}
            {message && (
              <p role="alert" className="text-sm text-destructive">
                {message}
              </p>
            )}
            {canCorrect(access, current) &&
              (sheet?.kind === "confirm" ? (
                <>
                  <p className="text-sm text-ink">
                    {t(current.voided ? "fin.restoreHint" : "fin.voidHint")}
                  </p>
                  <Button
                    disabled={locked || busy}
                    className="w-full"
                    onClick={() =>
                      void save({
                        kind: current.voided ? "restore" : "void",
                        id: current.id,
                        version: current.version,
                      })
                    }
                  >
                    {t(busy ? "m2.saving" : "acct.confirm")}
                  </Button>
                  <Button variant="soft" disabled={busy} onClick={close} className="w-full">
                    {t("acct.cancel")}
                  </Button>
                </>
              ) : (
                <>
                  {!current.voided && (
                    <Button
                      className="w-full"
                      disabled={locked}
                      onClick={() => open({ kind: "edit", row: current })}
                    >
                      {t("m2.edit")}
                    </Button>
                  )}
                  <Button
                    variant="soft"
                    className="w-full"
                    disabled={locked}
                    onClick={() => open({ kind: "confirm", row: current })}
                  >
                    {t(current.voided ? "fin.restore" : "fin.void")}
                  </Button>
                </>
              ))}
          </div>
        </FinanceSheet>
      )}
    </div>
  );
}

function History({
  rows,
  author,
  onOpen,
}: {
  rows: Entry[];
  author: (id: string) => string;
  onOpen: (row: Entry) => void;
}) {
  const { t, lang } = useT();
  const days = new Map<string, Entry[]>();
  for (const row of rows) {
    if (!days.has(row.date)) days.set(row.date, []);
    days.get(row.date)!.push(row);
  }
  return (
    <FinanceSection preview={false} title={t("fin.transactions")}>
      {!rows.length && (
        <p role="status" className="text-sm text-muted-foreground">
          {t("fin.emptyMonth")}
        </p>
      )}
      <div className="space-y-5">
        {[...days].map(([date, items]) => (
          <div key={date}>
            <h3 className="mb-1 text-[11px] font-semibold capitalize text-muted-foreground">
              {localizedDate(date, lang, { weekday: "short", day: "numeric", month: "short" })}
            </h3>
            <div className="divide-y divide-hairline">
              {items.map((row) => {
                const Icon = financeIcons[row.category];
                return (
                  <button
                    type="button"
                    key={row.id}
                    onClick={() => onOpen(row)}
                    className="finance-transaction-row pressable grid min-h-20 w-full grid-cols-[40px_minmax(0,1fr)_112px] items-center gap-3 py-4 text-left"
                  >
                    <span
                      className={cn(
                        "inline-flex size-10 items-center justify-center rounded-2xl",
                        financeTones[row.category],
                      )}
                    >
                      <Icon className="size-[18px]" aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span
                        className={cn(
                          "block break-words text-sm font-bold text-ink",
                          row.voided && "line-through",
                        )}
                      >
                        {row.title}
                      </span>
                      <span className="mt-1 block break-words text-[10px] text-muted-foreground">
                        {row.voided && t("fin.voided") + " · "}
                        {t(`fin.${row.category}`)} · {author(row.createdBy)}
                      </span>
                    </span>
                    <span className="min-w-0">
                      <MoneyAmount
                        amount={row.type === "expense" ? -row.amountQepik : row.amountQepik}
                        className={cn(
                          "text-right",
                          row.voided
                            ? "text-muted-foreground line-through"
                            : row.type === "income"
                              ? "text-forest"
                              : "text-ink",
                        )}
                      />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </FinanceSection>
  );
}
