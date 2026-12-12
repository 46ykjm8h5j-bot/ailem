export type MoneyBucket = "spend" | "save" | "give";

export type MoneyLedgerType =
  | "allowance"
  | "bonus"
  | "chore_reward"
  | "gift"
  | "spend"
  | "transfer_in"
  | "transfer_out"
  | "adjustment"
  | "refund"
  | "given";

export type AllowanceFrequency = "weekly" | "monthly";

export type PurchaseRequestKind = "purchase" | "bucket_move" | "give_out";

export type PurchaseRequestStatus = "pending" | "approved" | "declined" | "cancelled";

export type MoneyRole = "owner" | "adult" | "teen" | "child";

export interface AllowanceSplit {
  spendPct: number;
  savePct: number;
  givePct: number;
}

export interface MoneyAccount {
  childMemberId: string;
  currency: "AZN";
  spendMinor: number;
  saveMinor: number;
  giveMinor: number;
  lastLedgerIds: string[];
  createdAt: string | null;
  updatedAt: string | null;
}

export interface MoneyLedgerEntry {
  id: string;
  accountMemberId: string;
  bucket: MoneyBucket;
  type: MoneyLedgerType;
  amountMinor: number;
  note: string;
  createdBy: string;
  createdAt: string;
  relatedRequestId: string | null;
  reversalOf: string | null;
}

export interface AllowanceRule {
  id: string;
  childMemberId: string;
  amountMinor: number;
  frequency: AllowanceFrequency;
  dayOfWeek: number | null;
  dayOfMonth: number | null;
  split: AllowanceSplit;
  active: boolean;
  pausedUntil: string | null;
  createdBy: string;
  startPeriod: string;
  lastSettledPeriod: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseRequest {
  id: string;
  childMemberId: string;
  kind: PurchaseRequestKind;
  title: string;
  amountMinor: number;
  note: string;
  fromBucket: MoneyBucket | null;
  toBucket: MoneyBucket | null;
  status: PurchaseRequestStatus;
  decidedBy: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface SavingsGoal {
  id: string;
  childMemberId: string;
  title: string;
  targetMinor: number;
  savedMinor: number;
  bucket: "save" | "give";
  createdAt: string;
  updatedAt: string;
}

export interface SettleSummaryItem {
  ruleId: string;
  childMemberId: string;
  periodsSettled: string[];
  totalAddedMinor: number;
  skippedAlreadyPaid: string[];
}

export interface SettleAllowancesResult {
  settled: SettleSummaryItem[];
  totalPeriodsSettled: number;
}
