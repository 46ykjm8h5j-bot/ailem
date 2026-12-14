import type { Timestamp } from "firebase/firestore";

// Manual records are independent of the youth money ledger. A document's ID
// and a contribution's parent goal are path metadata, never client fields.
export const FINANCE_CATEGORIES = [
  "housing",
  "groceries",
  "transport",
  "restaurants",
  "education",
  "pets",
  "entertainment",
  "shopping",
  "other",
] as const;
export type FinanceCategory = (typeof FINANCE_CATEGORIES)[number];
export type FinanceScope = "personal" | "family";
export const MAX_FINANCE_QEPIK = 10_000_000_000;
export const FINANCE_MONTH_CAP = 1000;

export interface FinanceAudit {
  readonly scope: FinanceScope;
  readonly createdBy: string;
  readonly createdAt: Timestamp;
  updatedAt: Timestamp;
  version: number;
}

interface FinanceLine extends FinanceAudit {
  amountQepik: number;
  date: string;
  monthKey: string;
  voided: boolean;
  voidedBy: string | null;
  voidedAt: Timestamp | null;
}

export type FinanceTransaction = FinanceLine & {
  category: FinanceCategory;
  title: string;
  note?: string;
} & (
    | { type: "income" | "expense"; billId?: never; goalId?: string }
    | { type: "expense"; billId: string; goalId?: never }
  );

export interface FinanceBudget extends FinanceAudit {
  category: FinanceCategory;
  monthKey: string;
  limitQepik: number;
}

export interface FinanceBill extends FinanceAudit {
  name: string;
  amountQepik: number;
  dueDate: string;
  category: FinanceCategory;
  recurrence: "none" | "monthly" | "yearly";
  archived: boolean;
}

export interface FinanceGoal extends FinanceAudit {
  name: string;
  targetQepik: number;
  status: "active" | "closed";
}

export interface FinanceContribution extends FinanceLine {
  kind: "deposit" | "withdrawal";
}

// Created in the same write as the membership exit. Only the server may clear it.
export interface FinanceDeparture {
  familyId: string;
  memberId: string;
  requestedBy: string;
  requestedAt: Timestamp;
}
// Derived progress, keyed by the goal UUID. Rules enforce its paired write.
export interface FinanceGoalBalance {
  savedQepik: number;
  contributionId: string;
  version: number;
  updatedAt: Timestamp;
}
export type BudgetRow = FinanceBudget & { id: string };
export type BillRow = FinanceBill & { id: string };
export type GoalRow = FinanceGoal & { id: string; savedQepik: number };
export type Movement = FinanceContribution & { id: string; goalId: string };
export interface FinancePlans {
  budgets: BudgetRow[];
  bills: BillRow[];
  goals: GoalRow[];
  contributions: Movement[];
}
