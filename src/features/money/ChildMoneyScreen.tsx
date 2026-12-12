import { useRef, useState } from "react";
import {
  ArrowLeftRight,
  CalendarClock,
  ChevronRight,
  HeartHandshake,
  Lightbulb,
  PiggyBank,
  Plus,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Target,
  Trash2,
  Wallet,
} from "lucide-react";
import { FinanceSwitch } from "@/components/ailem/FinanceUI";
import { MoneyAmount } from "@/components/ailem/MoneyAmount";
import { Button } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import { localizedDate } from "@/lib/calendar";
import { minorToInput, parseMinorInput, requiresAmountConfirmation } from "@/lib/finance";
import { financeLargeMinor } from "@/lib/sampleData";
import { cn } from "@/lib/utils";
import {
  cancelPurchaseRequestClient,
  createPurchaseRequestClient,
  deleteSavingsGoalClient,
  giveOutMoney,
  moveBetweenBuckets,
  saveSavingsGoalClient,
  useChildMoneyData,
  useOnlineStatus,
} from "./api";
import {
  MAX_SAFE_MINOR,
  canChildMoveDirectly,
  computeNextAllowanceDate,
  groupLedgerByDay,
  totalAccountMinor,
} from "./logic";
import {
  BUCKET_META,
  BucketChip,
  MoneyAmountField,
  MoneyHonestyNotice,
  MoneyOfflineBanner,
  MoneySheet,
  MoneySkeleton,
  PullToRefreshHeader,
  RequestKindChip,
  RequestStatusChip,
  ledgerTypeLabelKey,
  moneyErrorKey,
} from "./MoneyUI";
import type { MoneyBucket, SavingsGoal } from "./types";

type ChildSubSheet =
  | null
  | { kind: "buy" }
  | { kind: "move" }
  | { kind: "giveOut" }
  | { kind: "goal"; editing?: SavingsGoal };

export function ChildMoneyHomeCard({
  familyId,
  childMemberId,
  onOpen,
}: {
  familyId: string;
  childMemberId: string;
  onOpen: () => void;
}) {
  const { t } = useT();
  const data = useChildMoneyData(familyId, childMemberId, Boolean(familyId && childMemberId));
  const total = totalAccountMinor(data.account);

  return (
    <section className="mt-5 rounded-[28px] bg-card p-5 shadow-soft" data-testid="child-money-card">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex size-9 items-center justify-center rounded-2xl bg-mint text-forest">
            <Wallet className="size-4" aria-hidden />
          </span>
          <div>
            <h2 className="text-base font-extrabold text-ink">{t("money.title")}</h2>
            <p className="text-[11px] text-muted-foreground">{t("m5.manualShort")}</p>
          </div>
        </div>
        <Button
          variant="soft"
          onClick={onOpen}
          className="min-h-11 px-3.5 text-xs font-bold text-forest"
        >
          {t("m5.open")}
          <ChevronRight className="ml-1 size-4" aria-hidden />
        </Button>
      </div>

      {data.loading ? (
        <div className="mt-4 h-12 animate-pulse rounded-2xl bg-surface" />
      ) : (
        <>
          <div className="mt-4">
            <MoneyAmount
              amount={total}
              size="hero"
              marker="child-card-total"
              className="text-ink"
            />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <BucketChip bucket="spend" amountMinor={data.account.spendMinor} />
            <BucketChip bucket="save" amountMinor={data.account.saveMinor} />
            <BucketChip bucket="give" amountMinor={data.account.giveMinor} />
          </div>
        </>
      )}
    </section>
  );
}

export function ChildMoneyScreen({
  familyId,
  childMemberId,
  onClose,
}: {
  familyId: string;
  childMemberId: string;
  onClose: () => void;
}) {
  const { t, lang } = useT();
  const online = useOnlineStatus();
  const data = useChildMoneyData(familyId, childMemberId, Boolean(familyId && childMemberId));
  const [large, setLarge] = useState(false);
  const [subSheet, setSubSheet] = useState<ChildSubSheet>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [pull, setPull] = useState(0);
  const touchStart = useRef<number | null>(null);

  const total = totalAccountMinor(data.account);
  const activeRule = data.rules.find((r) => r.active) ?? null;
  const nextAllowance = activeRule ? computeNextAllowanceDate(activeRule, new Date()) : null;
  const dayGroups = groupLedgerByDay(data.ledger);

  const showToast = (msg: string) => {
    setStatusMsg(msg);
  };

  const handleCancelRequest = async (requestId: string) => {
    setBusyId(requestId);
    const res = await cancelPurchaseRequestClient({ familyId, requestId });
    setBusyId(null);
    if (res.ok) {
      showToast(t("m5.requestCancelled"));
      await data.refresh();
    } else {
      showToast(t("m5.err.generic"));
    }
  };

  const educationCards = [
    {
      id: "wait",
      icon: CalendarClock,
      titleKey: "m5.edu.wait.title",
      bodyKey: "m5.edu.wait.body",
      tone: "bg-mint/70",
    },
    {
      id: "save",
      icon: PiggyBank,
      titleKey: "m5.edu.save.title",
      bodyKey: "m5.edu.save.body",
      tone: "bg-pastel-blue/70",
    },
    {
      id: "give",
      icon: HeartHandshake,
      titleKey: "m5.edu.give.title",
      bodyKey: "m5.edu.give.body",
      tone: "bg-pastel-peach/70",
    },
  ] as const;

  return (
    <MoneySheet title={t("money.title")} onClose={onClose}>
      <div
        onTouchStart={(e) => {
          touchStart.current = !data.refreshing ? (e.touches[0]?.clientY ?? null) : null;
        }}
        onTouchMove={(e) => {
          if (touchStart.current !== null) {
            const delta =
              ((e.touches[0]?.clientY ?? touchStart.current) - touchStart.current) * 0.5;
            setPull(Math.max(0, Math.min(90, delta)));
          }
        }}
        onTouchEnd={() => {
          if (pull >= 56) void data.refresh();
          touchStart.current = null;
          setPull(0);
        }}
      >
        {pull > 0 && (
          <div className="flex justify-center py-2">
            <RefreshCw className="size-5 text-forest" aria-label={t("home.refreshing")} />
          </div>
        )}

        <MoneyOfflineBanner online={online} />
        <MoneyHonestyNotice className="mb-4" />

        {statusMsg && (
          <p
            role="status"
            className="mb-4 rounded-2xl bg-mint px-4 py-3 text-xs font-semibold text-forest"
          >
            {statusMsg}
          </p>
        )}

        <div className="mb-4 flex items-center justify-between gap-3 border-y border-hairline py-2.5">
          <span className="text-xs font-semibold text-ink">{t("fin.large")}</span>
          <div className="flex items-center gap-2">
            <PullToRefreshHeader
              refreshing={data.refreshing}
              onRefresh={() => void data.refresh()}
            />
            <FinanceSwitch checked={large} onChange={setLarge} label={t("fin.large")} />
          </div>
        </div>

        {data.loading ? (
          <MoneySkeleton />
        ) : (
          <div className="space-y-7 pb-6">
            {/* Total + 3 Buckets */}
            <section>
              <p className="text-xs font-semibold text-muted-foreground">{t("money.balance")}</p>
              <MoneyAmount
                amount={large ? financeLargeMinor : total}
                size="hero"
                marker="child-hero"
                className="mt-2 text-ink"
              />
              <div className="mt-4 grid grid-cols-3 gap-2.5">
                {(["spend", "save", "give"] as const).map((bucket) => {
                  const meta = BUCKET_META[bucket];
                  const Icon = meta.icon;
                  const val =
                    bucket === "spend"
                      ? data.account.spendMinor
                      : bucket === "save"
                        ? data.account.saveMinor
                        : data.account.giveMinor;
                  return (
                    <div key={bucket} className={cn("min-w-0 rounded-2xl p-3", meta.cardClass)}>
                      <p className="flex items-center gap-1 text-[11px] font-bold">
                        <Icon className="size-3.5 shrink-0 text-forest" aria-hidden />
                        <span className="truncate">{t(meta.labelKey)}</span>
                      </p>
                      <div className="mt-2 min-w-0">
                        <MoneyAmount
                          amount={large ? financeLargeMinor : val}
                          size="row"
                          className="font-extrabold text-ink"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {nextAllowance && (
                <div className="mt-3 flex items-center gap-2 rounded-2xl bg-surface px-3.5 py-2.5 text-xs text-ink">
                  <CalendarClock className="size-4 shrink-0 text-forest" aria-hidden />
                  <span>
                    {t("m5.nextAllowance").replace(
                      "{date}",
                      localizedDate(nextAllowance.toISOString().slice(0, 10), lang, {
                        day: "numeric",
                        month: "long",
                      }),
                    )}
                  </span>
                </div>
              )}
            </section>

            {/* Primary Actions */}
            <section className="grid grid-cols-1 gap-2.5">
              <Button
                icon={ShoppingBag}
                className="min-h-12 w-full"
                disabled={!online}
                onClick={() => {
                  setStatusMsg(null);
                  setSubSheet({ kind: "buy" });
                }}
              >
                {t("m5.requestBuy")}
              </Button>
              <div className="grid grid-cols-2 gap-2.5">
                <Button
                  variant="soft"
                  icon={ArrowLeftRight}
                  className="min-h-12 w-full"
                  disabled={!online}
                  onClick={() => {
                    setStatusMsg(null);
                    setSubSheet({ kind: "move" });
                  }}
                >
                  {t("m5.moveMoney")}
                </Button>
                <Button
                  variant="soft"
                  icon={HeartHandshake}
                  className="min-h-12 w-full"
                  disabled={!online}
                  onClick={() => {
                    setStatusMsg(null);
                    setSubSheet({ kind: "giveOut" });
                  }}
                >
                  {t("m5.giveOut")}
                </Button>
              </div>
            </section>

            {/* My Requests */}
            <section>
              <h3 className="mb-3 text-base font-extrabold text-ink">{t("m5.myRequests")}</h3>
              {data.requests.length === 0 ? (
                <p className="rounded-2xl bg-surface p-4 text-xs text-muted-foreground">
                  {t("m5.noRequests")}
                </p>
              ) : (
                <div className="space-y-3">
                  {data.requests.map((req) => (
                    <div key={req.id} className="rounded-2xl border border-hairline bg-card p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <RequestKindChip kind={req.kind} />
                        <RequestStatusChip status={req.status} />
                      </div>
                      <p className="mt-2 break-words text-sm font-bold text-ink">{req.title}</p>
                      <div className="mt-1">
                        <MoneyAmount amount={req.amountMinor} size="medium" className="text-ink" />
                      </div>
                      {req.note && (
                        <p className="mt-1.5 break-words text-xs text-muted-foreground">
                          {req.note}
                        </p>
                      )}
                      {req.decisionNote && (
                        <p className="mt-2 rounded-xl bg-surface px-3 py-2 text-xs text-ink">
                          <span className="font-semibold">{t("m5.parentNote")}: </span>
                          {req.decisionNote}
                        </p>
                      )}
                      {req.status === "pending" && (
                        <Button
                          variant="soft"
                          disabled={busyId === req.id || !online}
                          onClick={() => void handleCancelRequest(req.id)}
                          className="mt-3 min-h-11 w-full text-xs text-destructive"
                        >
                          {t("m5.cancelRequest")}
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Savings Goals */}
            <section>
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <h3 className="text-base font-extrabold text-ink">{t("fin.goals")}</h3>
                <Button
                  variant="soft"
                  icon={Plus}
                  disabled={!online}
                  onClick={() => setSubSheet({ kind: "goal" })}
                  className="min-h-11 px-3 text-xs"
                >
                  {t("m5.addGoal")}
                </Button>
              </div>
              <p className="mb-3 text-xs text-muted-foreground">{t("m5.goalTrackingNote")}</p>
              {data.goals.length === 0 ? (
                <p className="rounded-2xl bg-surface p-4 text-xs text-muted-foreground">
                  {t("m5.noGoals")}
                </p>
              ) : (
                <div className="space-y-4">
                  {data.goals.map((goal) => {
                    const pct = Math.min(
                      100,
                      Math.round((goal.savedMinor / Math.max(goal.targetMinor, 1)) * 100),
                    );
                    return (
                      <div
                        key={goal.id}
                        className="flex items-center gap-4 rounded-2xl border border-hairline bg-card p-4"
                      >
                        <span
                          role="progressbar"
                          aria-label={goal.title}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-valuenow={pct}
                          className="relative flex size-16 shrink-0 items-center justify-center text-forest"
                        >
                          <svg
                            viewBox="0 0 80 80"
                            className="absolute inset-0 size-full -rotate-90"
                            aria-hidden
                          >
                            <circle
                              cx="40"
                              cy="40"
                              r="34"
                              fill="none"
                              strokeWidth="6"
                              className="stroke-surface-strong"
                            />
                            <circle
                              cx="40"
                              cy="40"
                              r="34"
                              fill="none"
                              strokeWidth="6"
                              strokeLinecap="round"
                              strokeDasharray={214}
                              strokeDashoffset={214 * (1 - pct / 100)}
                              className="finance-ring stroke-forest"
                            />
                          </svg>
                          <Target className="size-5" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <p className="truncate text-sm font-bold text-ink">{goal.title}</p>
                            <BucketChip bucket={goal.bucket} className="px-2 py-0.5 text-[10px]" />
                          </div>
                          <div className="mt-1">
                            <MoneyAmount
                              amount={goal.savedMinor}
                              size="row"
                              className="font-bold text-forest"
                            />
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {t("fin.target")}: <MoneyAmount amount={goal.targetMinor} size="row" />
                          </p>
                        </div>
                        <Button
                          variant="soft"
                          onClick={() => setSubSheet({ kind: "goal", editing: goal })}
                          className="min-h-11 shrink-0 px-3 text-xs"
                        >
                          {t("m5.edit")}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Recent Entries Grouped by Day */}
            <section>
              <h3 className="mb-3 text-base font-extrabold text-ink">{t("m5.recentEntries")}</h3>
              {dayGroups.length === 0 ? (
                <p className="rounded-2xl bg-surface p-4 text-xs text-muted-foreground">
                  {t("m5.noEntries")}
                </p>
              ) : (
                <div className="space-y-5">
                  {dayGroups.map((group) => (
                    <div key={group.dayKey}>
                      <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
                        {group.dayKey !== "unknown"
                          ? localizedDate(group.dayKey, lang, {
                              day: "numeric",
                              month: "long",
                              year: "numeric",
                            })
                          : group.dayKey}
                      </p>
                      <div className="divide-y divide-hairline rounded-2xl border border-hairline bg-card px-4">
                        {group.entries.map((entry) => (
                          <div
                            key={entry.id}
                            className="flex items-start justify-between gap-3 py-3.5"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-sm font-bold text-ink">
                                  {t(ledgerTypeLabelKey(entry.type))}
                                </span>
                                <BucketChip
                                  bucket={entry.bucket}
                                  className="px-2 py-0.5 text-[10px]"
                                />
                                {entry.reversalOf && (
                                  <span className="rounded-full bg-surface-strong px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                                    {t("m5.reversedBadge")}
                                  </span>
                                )}
                              </div>
                              {entry.note && (
                                <p className="mt-1 break-words text-xs text-muted-foreground">
                                  {entry.note}
                                </p>
                              )}
                            </div>
                            <div className="shrink-0 text-right">
                              <MoneyAmount
                                amount={large ? financeLargeMinor : entry.amountMinor}
                                size="row"
                                className={cn(
                                  "font-bold",
                                  entry.amountMinor > 0 ? "text-forest" : "text-ink",
                                )}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Financial Education v1 (static, localized, no AI) */}
            <section>
              <h3 className="mb-3 flex items-center gap-2 text-base font-extrabold text-ink">
                <Lightbulb className="size-4 text-forest" aria-hidden />
                {t("m5.edu.heading")}
              </h3>
              <div className="space-y-3">
                {educationCards.map((card) => {
                  const Icon = card.icon;
                  return (
                    <article key={card.id} className={cn("rounded-2xl p-4", card.tone)}>
                      <h4 className="flex items-center gap-2 text-sm font-extrabold text-ink">
                        <Icon className="size-4 shrink-0 text-forest" aria-hidden />
                        {t(card.titleKey)}
                      </h4>
                      <p className="mt-1.5 text-xs leading-relaxed text-ink/85">
                        {t(card.bodyKey)}
                      </p>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Sub-sheets */}
      {subSheet?.kind === "buy" && (
        <RequestToBuySheet
          familyId={familyId}
          childMemberId={childMemberId}
          spendMinor={data.account.spendMinor}
          initialAmount={large ? financeLargeMinor : null}
          onClose={() => setSubSheet(null)}
          onDone={async () => {
            setSubSheet(null);
            showToast(t("m5.requestSent"));
            await data.refresh();
          }}
        />
      )}

      {subSheet?.kind === "move" && (
        <MoveMoneySheet
          familyId={familyId}
          childMemberId={childMemberId}
          balances={data.account}
          onClose={() => setSubSheet(null)}
          onDone={async (mode) => {
            setSubSheet(null);
            showToast(mode === "moved" ? t("m5.movedOk") : t("m5.moveRequestSent"));
            await data.refresh();
          }}
        />
      )}

      {subSheet?.kind === "giveOut" && (
        <GiveOutSheet
          familyId={familyId}
          childMemberId={childMemberId}
          giveMinor={data.account.giveMinor}
          onClose={() => setSubSheet(null)}
          onDone={async () => {
            setSubSheet(null);
            showToast(t("m5.giveOutRequestSent"));
            await data.refresh();
          }}
        />
      )}

      {subSheet?.kind === "goal" && (
        <GoalEditorSheet
          familyId={familyId}
          childMemberId={childMemberId}
          editing={subSheet.editing}
          onClose={() => setSubSheet(null)}
          onDone={async () => {
            setSubSheet(null);
            showToast(t("m5.goalSaved"));
            await data.refresh();
          }}
        />
      )}
    </MoneySheet>
  );
}

function RequestToBuySheet({
  familyId,
  childMemberId,
  spendMinor,
  initialAmount,
  onClose,
  onDone,
}: {
  familyId: string;
  childMemberId: string;
  spendMinor: number;
  initialAmount: bigint | null;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t, lang } = useT();
  const [title, setTitle] = useState("");
  const [amountInput, setAmountInput] = useState(() =>
    initialAmount ? minorToInput(initialAmount, lang) : "",
  );
  const [note, setNote] = useState("");
  const [largeConfirmed, setLargeConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const parsed = parseMinorInput(amountInput, lang);
    if (!title.trim()) {
      setError(t("m5.err.titleRequired"));
      return;
    }
    if (parsed === null || parsed <= 0n || parsed > BigInt(MAX_SAFE_MINOR)) {
      setError(t("m5.err.invalid"));
      return;
    }
    if (requiresAmountConfirmation(parsed) && !largeConfirmed) {
      setError(t("m5.confirmLarge"));
      return;
    }
    setSaving(true);
    setError(null);
    const res = await createPurchaseRequestClient({
      familyId,
      childMemberId,
      title: title.trim(),
      amountMinor: Number(parsed),
      note: note.trim(),
    });
    setSaving(false);
    if (!res.ok) {
      setError(t(moneyErrorKey(res.error)));
      return;
    }
    await onDone();
  };

  return (
    <MoneySheet title={t("m5.requestBuy")} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-2xl bg-mint/60 px-4 py-3 text-xs">
          <span className="font-semibold text-forest">{t("m5.availableSpend")}</span>
          <MoneyAmount amount={spendMinor} size="row" className="font-bold text-ink" />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.itemName")}
          </label>
          <input
            type="text"
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={t("m5.itemPlaceholder")}
            className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-4 text-sm text-ink focus:border-forest focus:outline-none"
          />
        </div>
        <MoneyAmountField
          label={t("m5.amount")}
          value={amountInput}
          onChange={(v) => {
            setAmountInput(v);
            setLargeConfirmed(false);
          }}
          largeConfirmed={largeConfirmed}
          onConfirmLarge={() => setLargeConfirmed(true)}
          error={error}
        />
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.noteOptional")}
          </label>
          <textarea
            rows={2}
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-2xl border border-hairline bg-card p-3.5 text-sm text-ink focus:border-forest focus:outline-none"
          />
        </div>
        <Button onClick={() => void submit()} disabled={saving} className="min-h-12 w-full">
          {saving ? t("m5.saving") : t("m5.sendRequest")}
        </Button>
      </div>
    </MoneySheet>
  );
}

function MoveMoneySheet({
  familyId,
  childMemberId,
  balances,
  onClose,
  onDone,
}: {
  familyId: string;
  childMemberId: string;
  balances: { spendMinor: number; saveMinor: number; giveMinor: number };
  onClose: () => void;
  onDone: (mode: "moved" | "pending_request") => Promise<void>;
}) {
  const { t, lang } = useT();
  const [fromBucket, setFromBucket] = useState<MoneyBucket>("spend");
  const [toBucket, setToBucket] = useState<MoneyBucket>("save");
  const [amountInput, setAmountInput] = useState("");
  const [note, setNote] = useState("");
  const [largeConfirmed, setLargeConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const direct = canChildMoveDirectly(fromBucket, toBucket);

  const submit = async () => {
    const parsed = parseMinorInput(amountInput, lang);
    if (
      fromBucket === toBucket ||
      parsed === null ||
      parsed <= 0n ||
      parsed > BigInt(MAX_SAFE_MINOR)
    ) {
      setError(t("m5.err.invalid"));
      return;
    }
    if (requiresAmountConfirmation(parsed) && !largeConfirmed) {
      setError(t("m5.confirmLarge"));
      return;
    }
    setSaving(true);
    setError(null);
    const label = `${t(`m5.bucket.${fromBucket}`)} -> ${t(`m5.bucket.${toBucket}`)}`;
    const res = await moveBetweenBuckets({
      familyId,
      childMemberId,
      fromBucket,
      toBucket,
      amountMinor: Number(parsed),
      note: note.trim(),
      title: label,
    });
    setSaving(false);
    if (!res.ok) {
      setError(t(moneyErrorKey(res.error)));
      return;
    }
    await onDone(res.data.mode);
  };

  return (
    <MoneySheet title={t("m5.moveMoney")} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <BucketChip bucket="spend" amountMinor={balances.spendMinor} />
          <BucketChip bucket="save" amountMinor={balances.saveMinor} />
          <BucketChip bucket="give" amountMinor={balances.giveMinor} />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
              {t("m5.fromBucket")}
            </label>
            <select
              value={fromBucket}
              onChange={(e) => {
                const next = e.target.value as MoneyBucket;
                setFromBucket(next);
                if (next === toBucket) {
                  setToBucket(next === "spend" ? "save" : "spend");
                }
              }}
              className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-3 text-sm font-semibold text-ink"
            >
              {(["spend", "save", "give"] as const).map((b) => (
                <option key={b} value={b}>
                  {t(`m5.bucket.${b}`)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
              {t("m5.toBucket")}
            </label>
            <select
              value={toBucket}
              onChange={(e) => setToBucket(e.target.value as MoneyBucket)}
              className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-3 text-sm font-semibold text-ink"
            >
              {(["spend", "save", "give"] as const)
                .filter((b) => b !== fromBucket)
                .map((b) => (
                  <option key={b} value={b}>
                    {t(`m5.bucket.${b}`)}
                  </option>
                ))}
            </select>
          </div>
        </div>

        <p className="rounded-2xl bg-surface px-3.5 py-2.5 text-xs text-muted-foreground">
          {direct ? t("m5.moveDirectHint") : t("m5.moveApprovalHint")}
        </p>

        <MoneyAmountField
          label={t("m5.amount")}
          value={amountInput}
          onChange={(v) => {
            setAmountInput(v);
            setLargeConfirmed(false);
          }}
          largeConfirmed={largeConfirmed}
          onConfirmLarge={() => setLargeConfirmed(true)}
          error={error}
        />

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.noteOptional")}
          </label>
          <input
            type="text"
            maxLength={100}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-4 text-sm text-ink focus:border-forest focus:outline-none"
          />
        </div>

        <Button onClick={() => void submit()} disabled={saving} className="min-h-12 w-full">
          {saving ? t("m5.saving") : direct ? t("m5.moveNow") : t("m5.requestMove")}
        </Button>
      </div>
    </MoneySheet>
  );
}

function GiveOutSheet({
  familyId,
  childMemberId,
  giveMinor,
  onClose,
  onDone,
}: {
  familyId: string;
  childMemberId: string;
  giveMinor: number;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t, lang } = useT();
  const [recipient, setRecipient] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [note, setNote] = useState("");
  const [largeConfirmed, setLargeConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const parsed = parseMinorInput(amountInput, lang);
    if (!recipient.trim()) {
      setError(t("m5.err.recipientRequired"));
      return;
    }
    if (parsed === null || parsed <= 0n || parsed > BigInt(MAX_SAFE_MINOR)) {
      setError(t("m5.err.invalid"));
      return;
    }
    if (requiresAmountConfirmation(parsed) && !largeConfirmed) {
      setError(t("m5.confirmLarge"));
      return;
    }
    setSaving(true);
    setError(null);
    const res = await giveOutMoney({
      familyId,
      childMemberId,
      recipient: recipient.trim(),
      amountMinor: Number(parsed),
      note: note.trim(),
      mode: "request",
    });
    setSaving(false);
    if (!res.ok) {
      setError(t(moneyErrorKey(res.error)));
      return;
    }
    await onDone();
  };

  return (
    <MoneySheet title={t("m5.giveOut")} subtitle={t("m5.giveOutHint")} onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-center justify-between rounded-2xl bg-pastel-peach/70 px-4 py-3 text-xs">
          <span className="font-semibold text-ink">{t("m5.availableGive")}</span>
          <MoneyAmount amount={giveMinor} size="row" className="font-bold text-ink" />
        </div>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.giveRecipient")}
          </label>
          <input
            type="text"
            maxLength={80}
            value={recipient}
            onChange={(e) => setRecipient(e.target.value)}
            placeholder={t("m5.giveRecipientPlaceholder")}
            className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-4 text-sm text-ink focus:border-forest focus:outline-none"
          />
        </div>
        <MoneyAmountField
          label={t("m5.amount")}
          value={amountInput}
          onChange={(v) => {
            setAmountInput(v);
            setLargeConfirmed(false);
          }}
          largeConfirmed={largeConfirmed}
          onConfirmLarge={() => setLargeConfirmed(true)}
          error={error}
        />
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.noteOptional")}
          </label>
          <textarea
            rows={2}
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-2xl border border-hairline bg-card p-3.5 text-sm text-ink focus:border-forest focus:outline-none"
          />
        </div>
        <Button onClick={() => void submit()} disabled={saving} className="min-h-12 w-full">
          {saving ? t("m5.saving") : t("m5.sendGiveRequest")}
        </Button>
      </div>
    </MoneySheet>
  );
}

function GoalEditorSheet({
  familyId,
  childMemberId,
  editing,
  onClose,
  onDone,
}: {
  familyId: string;
  childMemberId: string;
  editing?: SavingsGoal;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t, lang } = useT();
  const [title, setTitle] = useState(editing?.title ?? "");
  const [bucket, setBucket] = useState<"save" | "give">(editing?.bucket ?? "save");
  const [targetInput, setTargetInput] = useState(() =>
    editing ? minorToInput(editing.targetMinor, lang) : "",
  );
  const [savedInput, setSavedInput] = useState(() =>
    editing ? minorToInput(editing.savedMinor, lang) : "0",
  );
  const [largeConfirmed, setLargeConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const target = parseMinorInput(targetInput, lang);
    const saved = savedInput.trim() === "" ? 0n : parseMinorInput(savedInput, lang);
    if (!title.trim()) {
      setError(t("m5.err.titleRequired"));
      return;
    }
    if (
      target === null ||
      target <= 0n ||
      target > BigInt(MAX_SAFE_MINOR) ||
      saved === null ||
      saved < 0n ||
      saved > BigInt(MAX_SAFE_MINOR)
    ) {
      setError(t("m5.err.invalid"));
      return;
    }
    if (
      (requiresAmountConfirmation(target) || requiresAmountConfirmation(saved)) &&
      !largeConfirmed
    ) {
      setError(t("m5.confirmLarge"));
      return;
    }
    setSaving(true);
    setError(null);
    const res = await saveSavingsGoalClient({
      familyId,
      goalId: editing?.id,
      childMemberId,
      title: title.trim(),
      targetMinor: Number(target),
      savedMinor: Number(saved),
      bucket,
    });
    setSaving(false);
    if (!res.ok) {
      setError(t(moneyErrorKey(res.error)));
      return;
    }
    await onDone();
  };

  const remove = async () => {
    if (!editing) return;
    setSaving(true);
    const res = await deleteSavingsGoalClient({ familyId, goalId: editing.id });
    setSaving(false);
    if (res.ok) await onDone();
  };

  return (
    <MoneySheet title={editing ? t("m5.editGoal") : t("m5.addGoal")} onClose={onClose}>
      <div className="space-y-4">
        <p className="rounded-2xl bg-surface px-3.5 py-2.5 text-xs text-muted-foreground">
          {t("m5.goalTrackingNote")}
        </p>
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.goalTitle")}
          </label>
          <input
            type="text"
            maxLength={80}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-4 text-sm text-ink focus:border-forest focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {(["save", "give"] as const).map((b) => (
            <Button
              key={b}
              variant={bucket === b ? "primary" : "soft"}
              icon={b === "save" ? PiggyBank : HeartHandshake}
              onClick={() => setBucket(b)}
              className="min-h-11"
            >
              {t(`m5.bucket.${b}`)}
            </Button>
          ))}
        </div>
        <MoneyAmountField
          label={t("fin.target")}
          value={targetInput}
          onChange={(v) => {
            setTargetInput(v);
            setLargeConfirmed(false);
          }}
          largeConfirmed={largeConfirmed}
          onConfirmLarge={() => setLargeConfirmed(true)}
          error={error}
        />
        <MoneyAmountField
          label={t("m5.goalSavedAmount")}
          value={savedInput}
          onChange={(v) => {
            setSavedInput(v);
            setLargeConfirmed(false);
          }}
          largeConfirmed={largeConfirmed}
          onConfirmLarge={() => setLargeConfirmed(true)}
        />
        <Button
          icon={Sparkles}
          onClick={() => void submit()}
          disabled={saving}
          className="min-h-12 w-full"
        >
          {saving ? t("m5.saving") : t("m5.save")}
        </Button>
        {editing && (
          <Button
            variant="soft"
            icon={Trash2}
            onClick={() => void remove()}
            disabled={saving}
            className="min-h-11 w-full text-destructive"
          >
            {t("m5.delete")}
          </Button>
        )}
      </div>
    </MoneySheet>
  );
}
