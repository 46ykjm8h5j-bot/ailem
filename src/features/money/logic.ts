import type {
  AllowanceFrequency,
  AllowanceRule,
  AllowanceSplit,
  MoneyAccount,
  MoneyBucket,
  MoneyLedgerEntry,
  MoneyLedgerType,
  MoneyRole,
  PurchaseRequestKind,
} from "./types";

export const MAX_MISSED_ALLOWANCE_PERIODS = 8;
export const LARGE_AMOUNT_CONFIRM_MINOR = 100_000_000; // 1,000,000.00 AZN
export const MAX_SAFE_MINOR = 9_000_000_000_000_000; // Safe integer cap well within JS & Firestore 64-bit int
export const DEFAULT_ALLOWANCE_SPLIT: AllowanceSplit = {
  spendPct: 70,
  savePct: 20,
  givePct: 10,
};

export const VALID_BUCKETS: readonly MoneyBucket[] = ["spend", "save", "give"];
export const VALID_LEDGER_TYPES: readonly MoneyLedgerType[] = [
  "allowance",
  "bonus",
  "chore_reward",
  "gift",
  "spend",
  "transfer_in",
  "transfer_out",
  "adjustment",
  "refund",
  "given",
];

export function isValidSplit(split: AllowanceSplit): boolean {
  return (
    Number.isInteger(split.spendPct) &&
    Number.isInteger(split.savePct) &&
    Number.isInteger(split.givePct) &&
    split.spendPct >= 0 &&
    split.spendPct <= 100 &&
    split.savePct >= 0 &&
    split.savePct <= 100 &&
    split.givePct >= 0 &&
    split.givePct <= 100 &&
    split.spendPct + split.savePct + split.givePct === 100
  );
}

/**
 * Exact integer split matching `calcAllowanceBucketMinor` in `firestore.rules`.
 * Any rounding remainder goes to the first non-zero bucket in priority order:
 * spend -> save -> give, guaranteeing spend + save + give === totalMinor.
 */
export function calcAllowanceSplit(
  totalMinor: number,
  split: AllowanceSplit,
): Record<MoneyBucket, number> {
  if (!Number.isSafeInteger(totalMinor) || totalMinor <= 0) {
    throw new Error("invalid_amount");
  }
  if (!isValidSplit(split)) {
    throw new Error("invalid_split");
  }
  const total = BigInt(totalMinor);
  const spendBase = (total * BigInt(split.spendPct)) / 100n;
  const saveBase = (total * BigInt(split.savePct)) / 100n;
  const giveBase = (total * BigInt(split.givePct)) / 100n;
  const rem = total - (spendBase + saveBase + giveBase);

  const spend = split.spendPct > 0 ? spendBase + rem : 0n;
  const save = split.spendPct === 0 && split.savePct > 0 ? saveBase + rem : saveBase;
  const give = split.spendPct === 0 && split.savePct === 0 ? giveBase + rem : giveBase;

  return {
    spend: Number(spend),
    save: Number(save),
    give: Number(give),
  };
}

export function allowanceEntryId(ruleId: string, period: string, bucket: MoneyBucket): string {
  return `${ruleId}_${period}_${bucket}`;
}

export function reversalEntryId(originalEntryId: string): string {
  return `rev_${originalEntryId}`;
}

export function requestLedgerIds(
  requestId: string,
  kind: PurchaseRequestKind,
): { primary: string; secondary?: string } {
  if (kind === "bucket_move") {
    return {
      primary: `req_${requestId}_out`,
      secondary: `req_${requestId}_in`,
    };
  }
  return { primary: `req_${requestId}` };
}

export function isAdultRole(role: MoneyRole): boolean {
  return role === "owner" || role === "adult";
}

export function isChildRole(role: MoneyRole): boolean {
  return role === "child" || role === "teen";
}

export function canChildMoveDirectly(fromBucket: MoneyBucket, toBucket: MoneyBucket): boolean {
  return fromBucket === "spend" && (toBucket === "save" || toBucket === "give");
}

export function totalAccountMinor(
  account: Pick<MoneyAccount, "spendMinor" | "saveMinor" | "giveMinor">,
): bigint {
  return BigInt(account.spendMinor) + BigInt(account.saveMinor) + BigInt(account.giveMinor);
}

export function bucketBalance(
  account: Pick<MoneyAccount, "spendMinor" | "saveMinor" | "giveMinor">,
  bucket: MoneyBucket,
): number {
  if (bucket === "spend") return account.spendMinor;
  if (bucket === "save") return account.saveMinor;
  return account.giveMinor;
}

export function applyLedgerDeltas(
  current: Pick<MoneyAccount, "spendMinor" | "saveMinor" | "giveMinor">,
  deltas: Array<{ bucket: MoneyBucket; amountMinor: number; type: MoneyLedgerType }>,
  actorRole: MoneyRole,
): { spendMinor: number; saveMinor: number; giveMinor: number } {
  let spend = current.spendMinor;
  let save = current.saveMinor;
  let give = current.giveMinor;

  for (const d of deltas) {
    if (!Number.isSafeInteger(d.amountMinor) || d.amountMinor === 0) {
      throw new Error("invalid_amount");
    }
    if (d.bucket === "spend") spend += d.amountMinor;
    else if (d.bucket === "save") save += d.amountMinor;
    else give += d.amountMinor;
  }

  const anyNegative = spend < 0 || save < 0 || give < 0;
  const ownerAdjustmentOnly =
    actorRole === "owner" && deltas.length === 1 && deltas[0]?.type === "adjustment";

  if (anyNegative && !ownerAdjustmentOnly) {
    throw new Error("insufficient_balance");
  }

  return { spendMinor: spend, saveMinor: save, giveMinor: give };
}

export function verifyAccountMatchesLedger(
  account: Pick<MoneyAccount, "spendMinor" | "saveMinor" | "giveMinor">,
  entries: ReadonlyArray<Pick<MoneyLedgerEntry, "bucket" | "amountMinor">>,
): { ok: boolean; expected: { spendMinor: number; saveMinor: number; giveMinor: number } } {
  const expected = { spendMinor: 0, saveMinor: 0, giveMinor: 0 };
  for (const entry of entries) {
    if (entry.bucket === "spend") expected.spendMinor += entry.amountMinor;
    else if (entry.bucket === "save") expected.saveMinor += entry.amountMinor;
    else expected.giveMinor += entry.amountMinor;
  }
  return {
    ok:
      account.spendMinor === expected.spendMinor &&
      account.saveMinor === expected.saveMinor &&
      account.giveMinor === expected.giveMinor,
    expected,
  };
}

export function canReverseLedgerEntry(
  entry: Pick<MoneyLedgerEntry, "id" | "reversalOf">,
  existingReversalExists: boolean,
): { ok: true } | { ok: false; reason: "cannot_reverse_reversal" | "already_reversed" } {
  if (entry.reversalOf !== null) {
    return { ok: false, reason: "cannot_reverse_reversal" };
  }
  if (existingReversalExists) {
    return { ok: false, reason: "already_reversed" };
  }
  return { ok: true };
}

// ============================================================================
// Deterministic Period Arithmetic (UTC calendar dates for cross-device parity)
// ============================================================================

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** ISO day of week: 1 = Monday .. 7 = Sunday (UTC) */
export function utcIsoDayOfWeek(d: Date): number {
  const dow = d.getUTCDay();
  return dow === 0 ? 7 : dow;
}

/** Returns ISO week period string `YYYY-Www` for a UTC Date. */
export function formatIsoWeekPeriod(d: Date): string {
  const temp = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = temp.getUTCDay() || 7;
  temp.setUTCDate(temp.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(temp.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((temp.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${temp.getUTCFullYear()}-W${pad2(weekNo)}`;
}

/** Returns UTC Date (00:00Z) for Monday of ISO week `YYYY-Www`. */
export function startOfIsoWeekPeriod(period: string): Date | null {
  const m = /^(\d{4})-W(\d{2})$/.exec(period);
  if (!m) return null;
  const year = Number(m[1]);
  const week = Number(m[2]);
  if (week < 1 || week > 53) return null;
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const jan4Dow = utcIsoDayOfWeek(jan4);
  const week1Monday = new Date(Date.UTC(year, 0, 4 - (jan4Dow - 1)));
  const target = new Date(week1Monday.getTime() + (week - 1) * 7 * 86_400_000);
  if (formatIsoWeekPeriod(target) !== period) return null;
  return target;
}

/** Returns monthly period string `YYYY-MM` for a UTC Date. */
export function formatMonthPeriod(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
}

export function daysInUtcMonth(year: number, month1Based: number): number {
  return new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
}

export function parseMonthPeriod(period: string): { year: number; month: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(period);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

/**
 * Computes all due, unsettled period keys for an allowance rule up to `now`,
 * capped at `maxPeriods` (default 8).
 */
export function computeDueAllowancePeriods(
  rule: Pick<
    AllowanceRule,
    | "frequency"
    | "dayOfWeek"
    | "dayOfMonth"
    | "active"
    | "pausedUntil"
    | "lastSettledPeriod"
    | "createdAt"
  >,
  now: Date,
  maxPeriods = MAX_MISSED_ALLOWANCE_PERIODS,
): string[] {
  if (!rule.active) return [];
  if (rule.pausedUntil) {
    const pausedMs = Date.parse(rule.pausedUntil);
    if (!Number.isNaN(pausedMs) && pausedMs > now.getTime()) return [];
  }

  const nowDayMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const due: string[] = [];

  if (rule.frequency === "weekly") {
    const targetDow = rule.dayOfWeek ?? 1;
    let cursorMonday: Date;

    if (rule.lastSettledPeriod) {
      const prevMon = startOfIsoWeekPeriod(rule.lastSettledPeriod);
      if (!prevMon) return [];
      cursorMonday = new Date(prevMon.getTime() + 7 * 86_400_000);
    } else {
      const created = rule.createdAt ? new Date(rule.createdAt) : now;
      const validCreated = Number.isNaN(created.getTime()) ? now : created;
      const createdDow = utcIsoDayOfWeek(validCreated);
      const createdMon = new Date(
        Date.UTC(
          validCreated.getUTCFullYear(),
          validCreated.getUTCMonth(),
          validCreated.getUTCDate() - (createdDow - 1),
        ),
      );
      const createdDueDay = new Date(createdMon.getTime() + (targetDow - 1) * 86_400_000);
      const createdDayMs = Date.UTC(
        validCreated.getUTCFullYear(),
        validCreated.getUTCMonth(),
        validCreated.getUTCDate(),
      );
      cursorMonday =
        createdDueDay.getTime() >= createdDayMs
          ? createdMon
          : new Date(createdMon.getTime() + 7 * 86_400_000);
    }

    // Walk forward through all due weeks; keep the most recent up to maxPeriods if more than cap
    const allDue: string[] = [];
    for (let guard = 0; guard < 260; guard += 1) {
      const dueDateMs = cursorMonday.getTime() + (targetDow - 1) * 86_400_000;
      if (dueDateMs > nowDayMs) break;
      const period = formatIsoWeekPeriod(cursorMonday);
      if (!rule.lastSettledPeriod || period > rule.lastSettledPeriod) {
        allDue.push(period);
      }
      cursorMonday = new Date(cursorMonday.getTime() + 7 * 86_400_000);
    }
    return allDue.slice(0, maxPeriods);
  }

  // Monthly frequency
  const targetDay = Math.min(31, Math.max(1, rule.dayOfMonth ?? 1));
  let year: number;
  let month: number; // 1..12

  if (rule.lastSettledPeriod) {
    const parsed = parseMonthPeriod(rule.lastSettledPeriod);
    if (!parsed) return [];
    month = parsed.month + 1;
    year = parsed.year;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  } else {
    const created = rule.createdAt ? new Date(rule.createdAt) : now;
    const validCreated = Number.isNaN(created.getTime()) ? now : created;
    year = validCreated.getUTCFullYear();
    month = validCreated.getUTCMonth() + 1;
    const clampedDay = Math.min(targetDay, daysInUtcMonth(year, month));
    const createdDayMs = Date.UTC(
      validCreated.getUTCFullYear(),
      validCreated.getUTCMonth(),
      validCreated.getUTCDate(),
    );
    const firstDueMs = Date.UTC(year, month - 1, clampedDay);
    if (firstDueMs < createdDayMs) {
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
  }

  for (let guard = 0; guard < 60 && due.length < maxPeriods; guard += 1) {
    const clampedDay = Math.min(targetDay, daysInUtcMonth(year, month));
    const dueMs = Date.UTC(year, month - 1, clampedDay);
    if (dueMs > nowDayMs) break;
    const period = `${year}-${pad2(month)}`;
    if (!rule.lastSettledPeriod || period > rule.lastSettledPeriod) {
      due.push(period);
    }
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  return due;
}

/** Computes the next upcoming allowance payout date for UI display. */
export function computeNextAllowanceDate(
  rule: Pick<
    AllowanceRule,
    "frequency" | "dayOfWeek" | "dayOfMonth" | "active" | "pausedUntil" | "lastSettledPeriod"
  >,
  now: Date,
): Date | null {
  if (!rule.active) return null;

  const baseDate =
    rule.pausedUntil && Date.parse(rule.pausedUntil) > now.getTime()
      ? new Date(rule.pausedUntil)
      : now;

  if (rule.frequency === "weekly") {
    const targetDow = rule.dayOfWeek ?? 1;
    const curDow = utcIsoDayOfWeek(baseDate);
    let deltaDays = targetDow - curDow;
    if (deltaDays < 0) deltaDays += 7;
    let candidate = new Date(
      Date.UTC(
        baseDate.getUTCFullYear(),
        baseDate.getUTCMonth(),
        baseDate.getUTCDate() + deltaDays,
      ),
    );
    if (rule.lastSettledPeriod && formatIsoWeekPeriod(candidate) <= rule.lastSettledPeriod) {
      candidate = new Date(candidate.getTime() + 7 * 86_400_000);
    }
    return candidate;
  }

  const targetDay = Math.min(31, Math.max(1, rule.dayOfMonth ?? 1));
  let year = baseDate.getUTCFullYear();
  let month = baseDate.getUTCMonth() + 1;
  let clamped = Math.min(targetDay, daysInUtcMonth(year, month));
  let candidate = new Date(Date.UTC(year, month - 1, clamped));
  const baseDayMs = Date.UTC(
    baseDate.getUTCFullYear(),
    baseDate.getUTCMonth(),
    baseDate.getUTCDate(),
  );

  if (
    candidate.getTime() < baseDayMs ||
    (rule.lastSettledPeriod && formatMonthPeriod(candidate) <= rule.lastSettledPeriod)
  ) {
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
    clamped = Math.min(targetDay, daysInUtcMonth(year, month));
    candidate = new Date(Date.UTC(year, month - 1, clamped));
  }
  return candidate;
}

export function validateAllowanceRuleInput(input: {
  amountMinor: number;
  frequency: AllowanceFrequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  split: AllowanceSplit;
}): string | null {
  if (
    !Number.isSafeInteger(input.amountMinor) ||
    input.amountMinor <= 0 ||
    input.amountMinor > MAX_SAFE_MINOR
  ) {
    return "invalid_amount";
  }
  if (input.frequency !== "weekly" && input.frequency !== "monthly") {
    return "invalid_frequency";
  }
  if (input.frequency === "weekly") {
    if (
      input.dayOfWeek === null ||
      !Number.isInteger(input.dayOfWeek) ||
      input.dayOfWeek < 1 ||
      input.dayOfWeek > 7
    ) {
      return "invalid_day";
    }
  } else {
    if (
      input.dayOfMonth === null ||
      !Number.isInteger(input.dayOfMonth) ||
      input.dayOfMonth < 1 ||
      input.dayOfMonth > 31
    ) {
      return "invalid_day";
    }
  }
  if (!isValidSplit(input.split)) {
    return "invalid_split";
  }
  return null;
}

export interface LedgerDayGroup {
  dayKey: string;
  entries: MoneyLedgerEntry[];
}

export function groupLedgerByDay(entries: readonly MoneyLedgerEntry[]): LedgerDayGroup[] {
  const sorted = [...entries].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  const groups: LedgerDayGroup[] = [];
  const map = new Map<string, MoneyLedgerEntry[]>();
  for (const entry of sorted) {
    const dayKey = entry.createdAt.slice(0, 10) || "unknown";
    let list = map.get(dayKey);
    if (!list) {
      list = [];
      map.set(dayKey, list);
      groups.push({ dayKey, entries: list });
    }
    list.push(entry);
  }
  return groups;
}
