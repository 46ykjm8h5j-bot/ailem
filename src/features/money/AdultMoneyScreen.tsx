import { useEffect, useMemo, useRef, useState } from "react";
import {
  CalendarClock,
  Check,
  ChevronRight,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  ShoppingBag,
  Trash2,
  X,
} from "lucide-react";
import { FinanceSwitch } from "@/components/ailem/FinanceUI";
import { MoneyAmount } from "@/components/ailem/MoneyAmount";
import { Avatar, Button } from "@/components/ailem/primitives";
import type { AccountData } from "@/features/account/functions";
import { initials } from "@/features/account/rules";
import { useT } from "@/i18n";
import { localizedDate } from "@/lib/calendar";
import { minorToInput, parseMinorInput, requiresAmountConfirmation } from "@/lib/finance";
import { financeLargeMinor } from "@/lib/sampleData";
import { cn } from "@/lib/utils";
import {
  addMoneyEntry,
  decidePurchaseRequest,
  deleteAllowanceRuleClient,
  reverseMoneyEntry,
  saveAllowanceRuleClient,
  useAdultFamilyMoneyData,
  useOnlineStatus,
} from "./api";
import {
  DEFAULT_ALLOWANCE_SPLIT,
  MAX_SAFE_MINOR,
  computeNextAllowanceDate,
  groupLedgerByDay,
  isValidSplit,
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
import type {
  AllowanceFrequency,
  AllowanceRule,
  MoneyBucket,
  MoneyLedgerEntry,
  MoneyLedgerType,
  PurchaseRequest,
} from "./types";

type AdultSubSheet =
  | null
  | { kind: "add"; childId: string }
  | { kind: "takeBack"; childId: string }
  | { kind: "rule"; childId: string; rule?: AllowanceRule }
  | { kind: "decide"; request: PurchaseRequest }
  | { kind: "reverse"; entry: MoneyLedgerEntry };

export function AdultPendingRequestsBanner({
  count,
  onOpenFinance,
}: {
  count: number;
  onOpenFinance: () => void;
}) {
  const { t } = useT();
  if (count <= 0) return null;
  return (
    <button
      type="button"
      onClick={onOpenFinance}
      data-testid="home-pending-money-badge"
      className="mt-4 flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl bg-pastel-peach px-4 py-3 text-left text-ink shadow-soft transition-opacity active:opacity-80"
    >
      <span className="flex items-center gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-card text-forest">
          <ShoppingBag className="size-4" aria-hidden />
        </span>
        <span className="text-sm font-bold">
          {t("m5.pendingHomeBanner").replace("{n}", String(count))}
        </span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-ink/70" aria-hidden />
    </button>
  );
}

export function AdultMoneyScreen({ account }: { account: AccountData }) {
  const { t, lang } = useT();
  const online = useOnlineStatus();
  const familyId = account.family?.id ?? "";
  const actorMemberId = account.membership?.id ?? "";
  const isOwner = account.membership?.role === "owner";

  const kids = useMemo(
    () =>
      account.members.filter(
        (m) => m.status === "active" && (m.role === "child" || m.role === "teen"),
      ),
    [account.members],
  );

  const memberNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const m of account.members) map[m.id] = m.display_name;
    return map;
  }, [account.members]);

  const data = useAdultFamilyMoneyData(familyId, Boolean(familyId));
  const [selectedChildId, setSelectedChildId] = useState<string>(() => kids[0]?.id ?? "");
  const [large, setLarge] = useState(false);
  const [subSheet, setSubSheet] = useState<AdultSubSheet>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [pull, setPull] = useState(0);
  const touchStart = useRef<number | null>(null);

  useEffect(() => {
    if (!selectedChildId && kids[0]) {
      setSelectedChildId(kids[0].id);
    } else if (selectedChildId && kids.length > 0 && !kids.some((k) => k.id === selectedChildId)) {
      setSelectedChildId(kids[0]!.id);
    }
  }, [kids, selectedChildId]);

  const pendingRequests = data.allRequests.filter((r) => r.status === "pending");
  const activeChildId = selectedChildId || kids[0]?.id || "";
  const childAccount = data.accounts[activeChildId] ?? {
    childMemberId: activeChildId,
    currency: "AZN" as const,
    spendMinor: 0,
    saveMinor: 0,
    giveMinor: 0,
    lastLedgerIds: [],
    createdAt: null,
    updatedAt: null,
  };
  const childLedger = useMemo(
    () => data.ledgerByChild[activeChildId] ?? [],
    [data.ledgerByChild, activeChildId],
  );
  const childRules = data.rulesByChild[activeChildId] ?? [];
  const childGoals = data.goalsByChild[activeChildId] ?? [];
  const reversedIds = useMemo(() => {
    const set = new Set<string>();
    for (const entry of childLedger) {
      if (entry.reversalOf) set.add(entry.reversalOf);
    }
    return set;
  }, [childLedger]);

  const dayGroups = groupLedgerByDay(childLedger);

  return (
    <div
      className="pb-10"
      onTouchStart={(e) => {
        touchStart.current = !data.refreshing ? (e.touches[0]?.clientY ?? null) : null;
      }}
      onTouchMove={(e) => {
        if (touchStart.current !== null) {
          const delta = ((e.touches[0]?.clientY ?? touchStart.current) - touchStart.current) * 0.5;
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

      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-[24px] font-extrabold text-ink">{t("m5.kidsMoneyTitle")}</h1>
        <PullToRefreshHeader refreshing={data.refreshing} onRefresh={() => void data.refresh()} />
      </div>

      <MoneyOfflineBanner online={online} />
      <MoneyHonestyNotice className="mb-4" />

      {toast && (
        <p
          role="status"
          className="mb-4 rounded-2xl bg-mint px-4 py-3 text-xs font-semibold text-forest"
        >
          {toast}
        </p>
      )}

      <div className="mb-5 flex items-center justify-between gap-3 border-y border-hairline py-2.5">
        <span className="text-xs font-semibold text-ink">{t("fin.large")}</span>
        <FinanceSwitch checked={large} onChange={setLarge} label={t("fin.large")} />
      </div>

      {data.loading ? (
        <MoneySkeleton />
      ) : (
        <div className="space-y-7">
          {/* 1. Pending Requests First */}
          <section>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-ink">{t("m5.pendingRequests")}</h2>
              {pendingRequests.length > 0 && (
                <span className="rounded-full bg-pastel-peach px-2.5 py-0.5 text-xs font-bold text-ink">
                  {pendingRequests.length}
                </span>
              )}
            </div>
            {pendingRequests.length === 0 ? (
              <p className="rounded-2xl bg-surface p-4 text-xs text-muted-foreground">
                {t("m5.noPendingRequests")}
              </p>
            ) : (
              <div className="space-y-3">
                {pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-2xl border border-hairline bg-card p-4 shadow-soft"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-bold text-forest">
                        {memberNames[req.childMemberId] ?? t("loc.role.child")}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <RequestKindChip kind={req.kind} />
                        <RequestStatusChip status={req.status} />
                      </div>
                    </div>
                    <p className="mt-2 break-words text-sm font-bold text-ink">{req.title}</p>
                    <div className="mt-1">
                      <MoneyAmount amount={req.amountMinor} size="medium" className="text-ink" />
                    </div>
                    {req.note && (
                      <p className="mt-1 break-words text-xs text-muted-foreground">{req.note}</p>
                    )}
                    <Button
                      className="mt-3 min-h-11 w-full text-xs"
                      disabled={!online}
                      onClick={() => {
                        setToast(null);
                        setSubSheet({ kind: "decide", request: req });
                      }}
                    >
                      {t("m5.reviewRequest")}
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 2. Child Picker */}
          {kids.length === 0 ? (
            <section className="rounded-3xl bg-surface p-5 text-sm text-muted-foreground">
              {t("m5.noKidsYet")}
            </section>
          ) : (
            <>
              <section>
                <p className="mb-2.5 text-xs font-semibold text-muted-foreground">
                  {t("m5.pickChild")}
                </p>
                <div className="no-scrollbar -mx-5 flex gap-2.5 overflow-x-auto px-5 pb-1">
                  {kids.map((kid) => {
                    const active = kid.id === activeChildId;
                    return (
                      <button
                        key={kid.id}
                        type="button"
                        onClick={() => setSelectedChildId(kid.id)}
                        className={cn(
                          "flex min-h-12 shrink-0 items-center gap-2.5 rounded-full px-3.5 py-2 text-xs font-bold transition-colors",
                          active
                            ? "bg-forest text-primary-foreground shadow-soft"
                            : "bg-card text-ink border border-hairline",
                        )}
                      >
                        <Avatar initials={initials(kid.display_name)} size={28} />
                        <span>{kid.display_name}</span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* 3. Selected Child Balances & Actions */}
              <section className="rounded-[28px] bg-card p-5 shadow-soft">
                <p className="text-xs font-semibold text-muted-foreground">{t("money.balance")}</p>
                <MoneyAmount
                  amount={large ? financeLargeMinor : totalAccountMinor(childAccount)}
                  size="hero"
                  marker="adult-child-hero"
                  className="mt-2 text-ink"
                />
                <div className="mt-4 grid grid-cols-3 gap-2.5">
                  {(["spend", "save", "give"] as const).map((bucket) => {
                    const meta = BUCKET_META[bucket];
                    const Icon = meta.icon;
                    const val =
                      bucket === "spend"
                        ? childAccount.spendMinor
                        : bucket === "save"
                          ? childAccount.saveMinor
                          : childAccount.giveMinor;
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

                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  <Button
                    icon={Plus}
                    disabled={!online}
                    className="min-h-12"
                    onClick={() => {
                      setToast(null);
                      setSubSheet({ kind: "add", childId: activeChildId });
                    }}
                  >
                    {t("m5.addMoney")}
                  </Button>
                  <Button
                    variant="soft"
                    icon={Minus}
                    disabled={!online}
                    className="min-h-12"
                    onClick={() => {
                      setToast(null);
                      setSubSheet({ kind: "takeBack", childId: activeChildId });
                    }}
                  >
                    {t("m5.takeBack")}
                  </Button>
                </div>
              </section>

              {/* 4. Allowance Rules */}
              <section>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="text-base font-extrabold text-ink">{t("m5.allowanceRules")}</h2>
                  <Button
                    variant="soft"
                    icon={Plus}
                    disabled={!online}
                    onClick={() => setSubSheet({ kind: "rule", childId: activeChildId })}
                    className="min-h-11 px-3 text-xs"
                  >
                    {t("m5.newRule")}
                  </Button>
                </div>
                {childRules.length === 0 ? (
                  <p className="rounded-2xl bg-surface p-4 text-xs text-muted-foreground">
                    {t("m5.noRules")}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {childRules.map((rule) => {
                      const nextDate = computeNextAllowanceDate(rule, new Date());
                      return (
                        <div
                          key={rule.id}
                          className="rounded-2xl border border-hairline bg-card p-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <MoneyAmount
                                amount={rule.amountMinor}
                                size="medium"
                                className="text-ink"
                              />
                              <p className="mt-1 text-xs text-muted-foreground">
                                {t(`m5.freq.${rule.frequency}`)} · {rule.split.spendPct}% /{" "}
                                {rule.split.savePct}% / {rule.split.givePct}%
                              </p>
                              {nextDate && rule.active && (
                                <p className="mt-1 flex items-center gap-1 text-xs text-forest">
                                  <CalendarClock className="size-3.5" aria-hidden />
                                  {t("m5.nextAllowance").replace(
                                    "{date}",
                                    localizedDate(nextDate.toISOString().slice(0, 10), lang, {
                                      day: "numeric",
                                      month: "short",
                                    }),
                                  )}
                                </p>
                              )}
                              {!rule.active && (
                                <p className="mt-1 text-xs font-semibold text-muted-foreground">
                                  {t("m5.rulePaused")}
                                </p>
                              )}
                            </div>
                            <Button
                              variant="soft"
                              onClick={() =>
                                setSubSheet({ kind: "rule", childId: activeChildId, rule })
                              }
                              className="min-h-11 px-3 text-xs"
                            >
                              {t("m5.edit")}
                            </Button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* 5. Child Savings Goals */}
              {childGoals.length > 0 && (
                <section>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <h2 className="text-base font-extrabold text-ink">{t("fin.goals")}</h2>
                    <span className="rounded-full bg-surface px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      {t("m5.goalTrackingBadge")}
                    </span>
                  </div>
                  <p className="mb-3 text-xs text-muted-foreground">{t("m5.goalTrackingNote")}</p>
                  <div className="space-y-2.5">
                    {childGoals.map((goal) => (
                      <div
                        key={goal.id}
                        className="flex items-center justify-between gap-3 rounded-2xl border border-hairline bg-card px-4 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-bold text-ink">{goal.title}</p>
                          <BucketChip
                            bucket={goal.bucket}
                            className="mt-1 px-2 py-0.5 text-[10px]"
                          />
                        </div>
                        <div className="shrink-0 text-right">
                          <MoneyAmount
                            amount={goal.savedMinor}
                            size="row"
                            className="font-bold text-forest"
                          />
                          <p className="text-[11px] text-muted-foreground">
                            / <MoneyAmount amount={goal.targetMinor} size="row" />
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* 6. Ledger with Reverse Confirmation */}
              <section>
                <h2 className="mb-3 text-base font-extrabold text-ink">{t("m5.ledger")}</h2>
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
                          {group.entries.map((entry) => {
                            const canReverse =
                              entry.reversalOf === null && !reversedIds.has(entry.id);
                            return (
                              <div key={entry.id} className="py-3.5">
                                <div className="flex items-start justify-between gap-3">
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
                                      {reversedIds.has(entry.id) && (
                                        <span className="rounded-full bg-pastel-peach px-2 py-0.5 text-[10px] font-semibold text-ink">
                                          {t("m5.wasReversed")}
                                        </span>
                                      )}
                                    </div>
                                    {entry.note && (
                                      <p className="mt-1 break-words text-xs text-muted-foreground">
                                        {entry.note}
                                      </p>
                                    )}
                                  </div>
                                  <MoneyAmount
                                    amount={large ? financeLargeMinor : entry.amountMinor}
                                    size="row"
                                    className={cn(
                                      "shrink-0 font-bold",
                                      entry.amountMinor > 0 ? "text-forest" : "text-ink",
                                    )}
                                  />
                                </div>
                                {canReverse && (
                                  <div className="mt-2.5 flex justify-end">
                                    <Button
                                      variant="soft"
                                      icon={RotateCcw}
                                      disabled={!online}
                                      onClick={() => setSubSheet({ kind: "reverse", entry })}
                                      className="min-h-11 px-3 text-xs"
                                    >
                                      {t("m5.reverseEntry")}
                                    </Button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      )}

      {/* Sub-sheets */}
      {subSheet?.kind === "add" && (
        <AddOrTakeBackSheet
          mode="add"
          familyId={familyId}
          childMemberId={subSheet.childId}
          isOwner={isOwner}
          onClose={() => setSubSheet(null)}
          onDone={async () => {
            setSubSheet(null);
            setToast(t("m5.entrySaved"));
            await data.refresh();
          }}
        />
      )}

      {subSheet?.kind === "takeBack" && (
        <AddOrTakeBackSheet
          mode="takeBack"
          familyId={familyId}
          childMemberId={subSheet.childId}
          isOwner={isOwner}
          onClose={() => setSubSheet(null)}
          onDone={async () => {
            setSubSheet(null);
            setToast(t("m5.entrySaved"));
            await data.refresh();
          }}
        />
      )}

      {subSheet?.kind === "decide" && (
        <DecideRequestSheet
          familyId={familyId}
          request={subSheet.request}
          childName={memberNames[subSheet.request.childMemberId] ?? t("loc.role.child")}
          onClose={() => setSubSheet(null)}
          onDone={async (decision) => {
            setSubSheet(null);
            setToast(decision === "approved" ? t("m5.requestApproved") : t("m5.requestDeclined"));
            await data.refresh();
          }}
        />
      )}

      {subSheet?.kind === "rule" && (
        <AllowanceRuleSheet
          familyId={familyId}
          childMemberId={subSheet.childId}
          actorMemberId={actorMemberId}
          editing={subSheet.rule}
          onClose={() => setSubSheet(null)}
          onDone={async () => {
            setSubSheet(null);
            setToast(t("m5.ruleSaved"));
            await data.refresh();
          }}
        />
      )}

      {subSheet?.kind === "reverse" && (
        <ReverseEntrySheet
          familyId={familyId}
          entry={subSheet.entry}
          onClose={() => setSubSheet(null)}
          onDone={async () => {
            setSubSheet(null);
            setToast(t("m5.entryReversed"));
            await data.refresh();
          }}
        />
      )}
    </div>
  );
}

function AddOrTakeBackSheet({
  mode,
  familyId,
  childMemberId,
  isOwner,
  onClose,
  onDone,
}: {
  mode: "add" | "takeBack";
  familyId: string;
  childMemberId: string;
  isOwner: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t, lang } = useT();
  const addTypes: MoneyLedgerType[] = [
    "bonus",
    "chore_reward",
    "gift",
    "allowance",
    "refund",
    "adjustment",
  ];
  const takeTypes: MoneyLedgerType[] = ["spend", "adjustment", "given"];
  const [type, setType] = useState<MoneyLedgerType>(mode === "add" ? "bonus" : "spend");
  const [bucket, setBucket] = useState<MoneyBucket>("spend");
  const [amountInput, setAmountInput] = useState("");
  const [note, setNote] = useState("");
  const [largeConfirmed, setLargeConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const parsed = parseMinorInput(amountInput, lang);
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
    const signed = mode === "add" ? Number(parsed) : -Number(parsed);
    const res = await addMoneyEntry({
      familyId,
      childMemberId,
      type,
      bucket,
      amountMinor: signed,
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
    <MoneySheet title={mode === "add" ? t("m5.addMoney") : t("m5.takeBack")} onClose={onClose}>
      <div className="space-y-4">
        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.entryType")}
          </label>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as MoneyLedgerType)}
            className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-3 text-sm font-semibold text-ink"
          >
            {(mode === "add" ? addTypes : takeTypes).map((opt) => (
              <option key={opt} value={opt}>
                {t(ledgerTypeLabelKey(opt))}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.bucketLabel")}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {(["spend", "save", "give"] as const).map((b) => {
              const Icon = BUCKET_META[b].icon;
              return (
                <Button
                  key={b}
                  variant={bucket === b ? "primary" : "soft"}
                  icon={Icon}
                  onClick={() => setBucket(b)}
                  className="min-h-11 px-2 text-xs"
                >
                  {t(`m5.bucket.${b}`)}
                </Button>
              );
            })}
          </div>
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

        {mode === "takeBack" && !isOwner && (
          <p className="text-xs text-muted-foreground">{t("m5.ownerOnlyNegativeHint")}</p>
        )}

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
          {saving ? t("m5.saving") : t("m5.save")}
        </Button>
      </div>
    </MoneySheet>
  );
}

function DecideRequestSheet({
  familyId,
  request,
  childName,
  onClose,
  onDone,
}: {
  familyId: string;
  request: PurchaseRequest;
  childName: string;
  onClose: () => void;
  onDone: (decision: "approved" | "declined") => Promise<void>;
}) {
  const { t } = useT();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const act = async (decision: "approved" | "declined") => {
    setSaving(true);
    setError(null);
    const res = await decidePurchaseRequest({
      familyId,
      requestId: request.id,
      decision,
      decisionNote: note.trim(),
    });
    setSaving(false);
    if (!res.ok) {
      setError(t(moneyErrorKey(res.error)));
      return;
    }
    await onDone(decision);
  };

  return (
    <MoneySheet title={t("m5.reviewRequest")} subtitle={childName} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-2xl bg-surface p-4">
          <RequestKindChip kind={request.kind} />
          <p className="mt-2 break-words text-base font-extrabold text-ink">{request.title}</p>
          <div className="mt-1">
            <MoneyAmount amount={request.amountMinor} size="hero" className="text-ink" />
          </div>
          {request.note && (
            <p className="mt-2 break-words text-xs text-muted-foreground">{request.note}</p>
          )}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.decisionNote")}
          </label>
          <textarea
            rows={2}
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full rounded-2xl border border-hairline bg-card p-3.5 text-sm text-ink focus:border-forest focus:outline-none"
          />
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-2xl bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
          >
            {error}
          </p>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="soft"
            icon={X}
            disabled={saving}
            onClick={() => void act("declined")}
            className="min-h-12 text-destructive"
          >
            {t("m5.decline")}
          </Button>
          <Button
            icon={Check}
            disabled={saving}
            onClick={() => void act("approved")}
            className="min-h-12"
          >
            {t("m5.approve")}
          </Button>
        </div>
      </div>
    </MoneySheet>
  );
}

function AllowanceRuleSheet({
  familyId,
  childMemberId,
  actorMemberId,
  editing,
  onClose,
  onDone,
}: {
  familyId: string;
  childMemberId: string;
  actorMemberId: string;
  editing?: AllowanceRule;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t, lang } = useT();
  const [amountInput, setAmountInput] = useState(() =>
    editing ? minorToInput(editing.amountMinor, lang) : "",
  );
  const [frequency, setFrequency] = useState<AllowanceFrequency>(editing?.frequency ?? "weekly");
  const [dayOfWeek, setDayOfWeek] = useState<number>(editing?.dayOfWeek ?? 1);
  const [dayOfMonth, setDayOfMonth] = useState<number>(editing?.dayOfMonth ?? 1);
  const [spendPct, setSpendPct] = useState<number>(
    editing?.split.spendPct ?? DEFAULT_ALLOWANCE_SPLIT.spendPct,
  );
  const [savePct, setSavePct] = useState<number>(
    editing?.split.savePct ?? DEFAULT_ALLOWANCE_SPLIT.savePct,
  );
  const [givePct, setGivePct] = useState<number>(
    editing?.split.givePct ?? DEFAULT_ALLOWANCE_SPLIT.givePct,
  );
  const [active, setActive] = useState<boolean>(editing?.active ?? true);
  const [pausedUntil, setPausedUntil] = useState<string>(
    editing?.pausedUntil ? editing.pausedUntil.slice(0, 10) : "",
  );
  const [largeConfirmed, setLargeConfirmed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const splitSum = spendPct + savePct + givePct;
  const splitValid = isValidSplit({ spendPct, savePct, givePct });

  const submit = async () => {
    const parsed = parseMinorInput(amountInput, lang);
    if (parsed === null || parsed <= 0n || parsed > BigInt(MAX_SAFE_MINOR)) {
      setError(t("m5.err.invalid"));
      return;
    }
    if (!splitValid) {
      setError(t("m5.splitMustBe100"));
      return;
    }
    if (requiresAmountConfirmation(parsed) && !largeConfirmed) {
      setError(t("m5.confirmLarge"));
      return;
    }
    setSaving(true);
    setError(null);
    const res = await saveAllowanceRuleClient({
      familyId,
      ruleId: editing?.id,
      existingRule: editing,
      childMemberId,
      createdBy: actorMemberId,
      amountMinor: Number(parsed),
      frequency,
      dayOfWeek: frequency === "weekly" ? dayOfWeek : null,
      dayOfMonth: frequency === "monthly" ? dayOfMonth : null,
      split: { spendPct, savePct, givePct },
      active,
      pausedUntilIso: pausedUntil.trim() ? pausedUntil.trim() : null,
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
    const res = await deleteAllowanceRuleClient({ familyId, ruleId: editing.id });
    setSaving(false);
    if (res.ok) await onDone();
  };

  return (
    <MoneySheet title={editing ? t("m5.editRule") : t("m5.newRule")} onClose={onClose}>
      <div className="space-y-4">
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

        <div className="grid grid-cols-2 gap-2">
          {(["weekly", "monthly"] as const).map((f) => (
            <Button
              key={f}
              variant={frequency === f ? "primary" : "soft"}
              onClick={() => setFrequency(f)}
              className="min-h-11 text-xs"
            >
              {t(`m5.freq.${f}`)}
            </Button>
          ))}
        </div>

        {frequency === "weekly" ? (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
              {t("m5.dayOfWeek")}
            </label>
            <select
              value={dayOfWeek}
              onChange={(e) => setDayOfWeek(Number(e.target.value))}
              className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-3 text-sm font-semibold text-ink"
            >
              {[1, 2, 3, 4, 5, 6, 7].map((d) => (
                <option key={d} value={d}>
                  {t(`m5.weekday.${d as 1 | 2 | 3 | 4 | 5 | 6 | 7}`)}
                </option>
              ))}
            </select>
          </div>
        ) : (
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
              {t("m5.dayOfMonth")}
            </label>
            <input
              type="number"
              min={1}
              max={31}
              value={dayOfMonth}
              onChange={(e) =>
                setDayOfMonth(Math.min(31, Math.max(1, Number(e.target.value) || 1)))
              }
              className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-4 text-sm font-bold text-ink"
            />
          </div>
        )}

        {/* Bucket split with live "adds up to 100%" indicator */}
        <div className="rounded-2xl bg-surface p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-ink">{t("m5.splitHeading")}</span>
            <span
              data-testid="split-sum-badge"
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[11px] font-bold",
                splitValid ? "bg-mint text-forest" : "bg-destructive/10 text-destructive",
              )}
            >
              {splitValid ? t("m5.splitOk") : t("m5.splitTotal").replace("{n}", String(splitSum))}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {[
              { key: "spend" as const, val: spendPct, set: setSpendPct },
              { key: "save" as const, val: savePct, set: setSavePct },
              { key: "give" as const, val: givePct, set: setGivePct },
            ].map((item) => (
              <div key={item.key}>
                <label className="mb-1 block text-[11px] font-semibold text-muted-foreground">
                  {t(`m5.bucket.${item.key}`)} %
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={item.val}
                  onChange={(e) =>
                    item.set(Math.max(0, Math.min(100, Math.trunc(Number(e.target.value) || 0))))
                  }
                  className="min-h-11 w-full rounded-xl border border-hairline bg-card px-3 text-sm font-bold text-ink"
                />
              </div>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between rounded-2xl border border-hairline px-4 py-2.5">
          <span className="text-xs font-semibold text-ink">{t("m5.ruleActive")}</span>
          <FinanceSwitch checked={active} onChange={setActive} label={t("m5.ruleActive")} />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.pauseUntil")}
          </label>
          <input
            type="date"
            value={pausedUntil}
            onChange={(e) => setPausedUntil(e.target.value)}
            className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-4 text-sm text-ink"
          />
        </div>

        <Button
          onClick={() => void submit()}
          disabled={saving || !splitValid}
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

function ReverseEntrySheet({
  familyId,
  entry,
  onClose,
  onDone,
}: {
  familyId: string;
  entry: MoneyLedgerEntry;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { t } = useT();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const confirm = async () => {
    setSaving(true);
    setError(null);
    const res = await reverseMoneyEntry({
      familyId,
      entryId: entry.id,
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
    <MoneySheet
      title={t("m5.reverseConfirmTitle")}
      subtitle={t("m5.reverseConfirmBody")}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="rounded-2xl bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-ink">{t(ledgerTypeLabelKey(entry.type))}</span>
            <BucketChip bucket={entry.bucket} />
          </div>
          <div className="mt-2">
            <MoneyAmount amount={entry.amountMinor} size="medium" className="text-ink" />
          </div>
          {entry.note && <p className="mt-1 text-xs text-muted-foreground">{entry.note}</p>}
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-muted-foreground">
            {t("m5.noteOptional")}
          </label>
          <input
            type="text"
            maxLength={100}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="min-h-12 w-full rounded-2xl border border-hairline bg-card px-4 text-sm text-ink"
          />
        </div>

        {error && (
          <p
            role="alert"
            className="rounded-2xl bg-destructive/10 px-4 py-3 text-xs font-semibold text-destructive"
          >
            {error}
          </p>
        )}

        <Button
          icon={RotateCcw}
          onClick={() => void confirm()}
          disabled={saving}
          className="min-h-12 w-full"
        >
          {saving ? t("m5.saving") : t("m5.reverseConfirmBtn")}
        </Button>
      </div>
    </MoneySheet>
  );
}
