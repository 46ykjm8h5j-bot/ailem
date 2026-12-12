import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { I18nProvider, languages } from "@/i18n";
import { formatMinor, parseMinorInput, requiresAmountConfirmation } from "@/lib/finance";
import { financeLargeMinor } from "@/lib/sampleData";
import { MoneyAmount } from "@/components/ailem/MoneyAmount";
import {
  MAX_MISSED_ALLOWANCE_PERIODS,
  allowanceEntryId,
  applyLedgerDeltas,
  calcAllowanceSplit,
  canChildMoveDirectly,
  canReverseLedgerEntry,
  computeDueAllowancePeriods,
  computeNextAllowanceDate,
  isValidSplit,
  requestLedgerIds,
  reversalEntryId,
  verifyAccountMatchesLedger,
} from "@/features/money/logic";
import { handleMoneyRequest } from "@/features/money/moneyHandler.server";
import type { AllowanceRule, MoneyLedgerEntry } from "@/features/money/types";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}
if (typeof document !== "undefined" && !("fonts" in document)) {
  Object.defineProperty(document, "fonts", {
    value: { ready: Promise.resolve() },
    configurable: true,
  });
}

describe("Milestone 5: Children's My Money — Logic, Server Transactions, Rules & i18n", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  // Test 1: Adult adds money -> balance and ledger update together
  it("1. adult add_money_entry updates balance & ledger atomically and writes auditLog", async () => {
    const writesCaptured: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("accounts:lookup")) {
          return new Response(
            JSON.stringify({ users: [{ localId: "u-adult", emailVerified: true }] }),
          );
        }
        if (url.includes("memberByUid/u-adult")) {
          return new Response(
            JSON.stringify({
              name: "projects/p/databases/d/documents/families/fam1/memberByUid/u-adult",
              fields: {
                member_id: { stringValue: "m-adult" },
                role: { stringValue: "adult" },
                status: { stringValue: "active" },
              },
            }),
          );
        }
        if (url.includes(":beginTransaction")) {
          return new Response(JSON.stringify({ transaction: "tx-1" }));
        }
        if (url.includes("moneyAccounts/m-child1")) {
          return new Response(
            JSON.stringify({
              name: "projects/p/databases/d/documents/families/fam1/moneyAccounts/m-child1",
              updateTime: "2026-12-12T08:00:00Z",
              fields: {
                currency: { stringValue: "AZN" },
                spendMinor: { integerValue: "1000" },
                saveMinor: { integerValue: "500" },
                giveMinor: { integerValue: "200" },
                lastLedgerIds: { arrayValue: { values: [] } },
              },
            }),
          );
        }
        if (url.includes(":commit")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as { writes?: unknown[] };
          writesCaptured.push(...(parsed.writes ?? []));
          return new Response(JSON.stringify({ commitTime: "2026-12-12T08:01:00Z" }));
        }
        return new Response("not found", { status: 404 });
      }),
    );

    const req = new Request("http://localhost:3000/api/money/add-entry", {
      method: "POST",
      headers: {
        authorization: "Bearer valid-token",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        familyId: "fam1",
        childMemberId: "m-child1",
        type: "bonus",
        bucket: "spend",
        amountMinor: 1500,
        note: "Great week",
      }),
    });
    const res = await handleMoneyRequest(req, "/api/money/add-entry");
    const body = (await res.json()) as {
      ok: boolean;
      balances: { spendMinor: number; saveMinor: number; giveMinor: number };
    };
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.balances).toEqual({ spendMinor: 2500, saveMinor: 500, giveMinor: 200 });
    // Single commit contains: moneyLedger + moneyAccounts + auditLog
    expect(writesCaptured.length).toBe(3);
  });

  // Test 2 & 3: Child requests purchase, adult approves -> Spend drops; insufficient Spend -> fails cleanly; approving twice does not double-spend
  it("2 & 3. purchase request approve deducts Spend once, fails on insufficient Spend, and rejects double approval", async () => {
    let requestStatus = "pending";
    let spendMinor = 1200;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("accounts:lookup")) {
          return new Response(
            JSON.stringify({ users: [{ localId: "u-adult", emailVerified: true }] }),
          );
        }
        if (url.includes("memberByUid/u-adult")) {
          return new Response(
            JSON.stringify({
              name: "projects/p/databases/d/documents/families/fam1/memberByUid/u-adult",
              fields: {
                member_id: { stringValue: "m-adult" },
                role: { stringValue: "adult" },
                status: { stringValue: "active" },
              },
            }),
          );
        }
        if (url.includes(":beginTransaction")) {
          return new Response(JSON.stringify({ transaction: "tx-req" }));
        }
        if (url.includes(":rollback")) {
          return new Response("{}");
        }
        if (url.includes("purchaseRequests/req-1")) {
          return new Response(
            JSON.stringify({
              name: "projects/p/databases/d/documents/families/fam1/purchaseRequests/req-1",
              updateTime: "2026-12-12T08:00:00Z",
              fields: {
                childMemberId: { stringValue: "m-child1" },
                kind: { stringValue: "purchase" },
                title: { stringValue: "Chess book" },
                amountMinor: { integerValue: "800" },
                note: { stringValue: "" },
                fromBucket: { stringValue: "spend" },
                toBucket: { nullValue: null },
                status: { stringValue: requestStatus },
              },
            }),
          );
        }
        if (url.includes("purchaseRequests/req-too-big")) {
          return new Response(
            JSON.stringify({
              name: "projects/p/databases/d/documents/families/fam1/purchaseRequests/req-too-big",
              updateTime: "2026-12-12T08:00:00Z",
              fields: {
                childMemberId: { stringValue: "m-child1" },
                kind: { stringValue: "purchase" },
                title: { stringValue: "Bicycle" },
                amountMinor: { integerValue: "50000" },
                note: { stringValue: "" },
                fromBucket: { stringValue: "spend" },
                toBucket: { nullValue: null },
                status: { stringValue: "pending" },
              },
            }),
          );
        }
        if (url.includes("moneyAccounts/m-child1")) {
          return new Response(
            JSON.stringify({
              name: "projects/p/databases/d/documents/families/fam1/moneyAccounts/m-child1",
              updateTime: "2026-12-12T08:00:00Z",
              fields: {
                currency: { stringValue: "AZN" },
                spendMinor: { integerValue: String(spendMinor) },
                saveMinor: { integerValue: "500" },
                giveMinor: { integerValue: "200" },
                lastLedgerIds: { arrayValue: { values: [] } },
              },
            }),
          );
        }
        if (url.includes(":commit")) {
          requestStatus = "approved";
          spendMinor -= 800;
          return new Response(JSON.stringify({ commitTime: "2026-12-12T08:02:00Z" }));
        }
        return new Response("not found", { status: 404 });
      }),
    );

    // Insufficient Spend balance fails cleanly
    const tooBigRes = await handleMoneyRequest(
      new Request("http://localhost:3000/api/money/decide-request", {
        method: "POST",
        headers: { authorization: "Bearer tok", "content-type": "application/json" },
        body: JSON.stringify({
          familyId: "fam1",
          requestId: "req-too-big",
          decision: "approved",
          decisionNote: "",
        }),
      }),
      "/api/money/decide-request",
    );
    expect(tooBigRes.status).toBe(400);
    expect(await tooBigRes.json()).toEqual({ error: "insufficient_balance" });
    expect(spendMinor).toBe(1200);

    // First approval succeeds and deducts 800
    const okRes = await handleMoneyRequest(
      new Request("http://localhost:3000/api/money/decide-request", {
        method: "POST",
        headers: { authorization: "Bearer tok", "content-type": "application/json" },
        body: JSON.stringify({
          familyId: "fam1",
          requestId: "req-1",
          decision: "approved",
          decisionNote: "Enjoy reading!",
        }),
      }),
      "/api/money/decide-request",
    );
    expect(okRes.status).toBe(200);
    expect(spendMinor).toBe(400);

    // Second approval is rejected cleanly with 409 already_decided and does NOT double-spend
    const dupRes = await handleMoneyRequest(
      new Request("http://localhost:3000/api/money/decide-request", {
        method: "POST",
        headers: { authorization: "Bearer tok", "content-type": "application/json" },
        body: JSON.stringify({
          familyId: "fam1",
          requestId: "req-1",
          decision: "approved",
          decisionNote: "Duplicate",
        }),
      }),
      "/api/money/decide-request",
    );
    expect(dupRes.status).toBe(409);
    expect(await dupRes.json()).toEqual({ error: "already_decided" });
    expect(spendMinor).toBe(400);
  });

  // Test 4 & 5: Allowance settlement pays missed weeks/months up to 8, split sums exactly, concurrent opening never double-pays
  it("4 & 5. allowance split sums exactly and missed periods cap at 8 with deterministic IDs & no double-pay", () => {
    const cases: Array<[number, { spendPct: number; savePct: number; givePct: number }]> = [
      [1000, { spendPct: 70, savePct: 20, givePct: 10 }],
      [101, { spendPct: 70, savePct: 20, givePct: 10 }],
      [999, { spendPct: 33, savePct: 33, givePct: 34 }],
      [101, { spendPct: 0, savePct: 50, givePct: 50 }],
      [7, { spendPct: 0, savePct: 0, givePct: 100 }],
      [123456789, { spendPct: 67, savePct: 22, givePct: 11 }],
    ];
    for (const [total, split] of cases) {
      expect(isValidSplit(split)).toBe(true);
      const parts = calcAllowanceSplit(total, split);
      expect(parts.spend + parts.save + parts.give).toBe(total);
      expect(Number.isInteger(parts.spend)).toBe(true);
      expect(Number.isInteger(parts.save)).toBe(true);
      expect(Number.isInteger(parts.give)).toBe(true);
    }

    const weeklyRule: AllowanceRule = {
      id: "rule1",
      childMemberId: "m-child1",
      amountMinor: 1000,
      frequency: "weekly",
      dayOfWeek: 1,
      dayOfMonth: null,
      split: { spendPct: 70, savePct: 20, givePct: 10 },
      active: true,
      pausedUntil: null,
      createdBy: "m-owner",
      lastSettledPeriod: "2026-W35",
      createdAt: "2026-08-01T00:00:00Z",
      updatedAt: "2026-08-01T00:00:00Z",
    };
    const dueWeekly = computeDueAllowancePeriods(weeklyRule, new Date("2026-12-12T12:00:00Z"));
    expect(dueWeekly.length).toBe(MAX_MISSED_ALLOWANCE_PERIODS);
    expect(dueWeekly[0]).toBe("2026-W36");

    const monthlyRule: AllowanceRule = {
      ...weeklyRule,
      frequency: "monthly",
      dayOfWeek: null,
      dayOfMonth: 1,
      lastSettledPeriod: "2026-09",
    };
    const dueMonthly = computeDueAllowancePeriods(monthlyRule, new Date("2026-12-12T12:00:00Z"));
    expect(dueMonthly).toEqual(["2026-10", "2026-11", "2026-12"]);

    expect(allowanceEntryId("rule1", "2026-W50", "spend")).toBe("rule1_2026-W50_spend");
    expect(requestLedgerIds("r1", "purchase")).toEqual({ primary: "req_r1" });
    expect(requestLedgerIds("r1", "bucket_move")).toEqual({
      primary: "req_r1_out",
      secondary: "req_r1_in",
    });

    const nextDate = computeNextAllowanceDate(
      { ...weeklyRule, lastSettledPeriod: "2026-W50" },
      new Date("2026-12-12T12:00:00Z"),
    );
    expect(nextDate?.toISOString().slice(0, 10)).toBe("2026-12-14");
  });

  it("5b. concurrent settle_allowances calls skip already-paid periods cleanly on tx_conflict", async () => {
    const committedEntries = new Set<string>();
    let lastSettled: string | null = "2026-W49";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.includes("accounts:lookup")) {
          return new Response(
            JSON.stringify({ users: [{ localId: "u-child", emailVerified: true }] }),
          );
        }
        if (url.includes("memberByUid/u-child")) {
          return new Response(
            JSON.stringify({
              name: "projects/p/databases/d/documents/families/fam1/memberByUid/u-child",
              fields: {
                member_id: { stringValue: "m-child1" },
                role: { stringValue: "child" },
                status: { stringValue: "active" },
              },
            }),
          );
        }
        if (url.includes(":runQuery")) {
          return new Response(
            JSON.stringify([
              {
                document: {
                  name: "projects/p/databases/d/documents/families/fam1/allowanceRules/rule1",
                  fields: {
                    childMemberId: { stringValue: "m-child1" },
                    amountMinor: { integerValue: "1000" },
                    frequency: { stringValue: "weekly" },
                    dayOfWeek: { integerValue: "1" },
                    dayOfMonth: { nullValue: null },
                    split: {
                      mapValue: {
                        fields: {
                          spendPct: { integerValue: "70" },
                          savePct: { integerValue: "20" },
                          givePct: { integerValue: "10" },
                        },
                      },
                    },
                    active: { booleanValue: true },
                    pausedUntil: { nullValue: null },
                    createdBy: { stringValue: "m-owner" },
                    lastSettledPeriod: lastSettled
                      ? { stringValue: lastSettled }
                      : { nullValue: null },
                    createdAt: { timestampValue: "2026-11-01T00:00:00Z" },
                    updatedAt: { timestampValue: "2026-12-01T00:00:00Z" },
                  },
                },
              },
            ]),
          );
        }
        if (url.includes(":beginTransaction")) {
          return new Response(JSON.stringify({ transaction: `tx-${Math.random()}` }));
        }
        if (url.includes(":rollback")) {
          return new Response("{}");
        }
        if (url.includes("allowanceRules/rule1")) {
          return new Response(
            JSON.stringify({
              name: "projects/p/databases/d/documents/families/fam1/allowanceRules/rule1",
              updateTime: "2026-12-01T00:00:00Z",
              fields: {
                childMemberId: { stringValue: "m-child1" },
                amountMinor: { integerValue: "1000" },
                frequency: { stringValue: "weekly" },
                dayOfWeek: { integerValue: "1" },
                dayOfMonth: { nullValue: null },
                split: {
                  mapValue: {
                    fields: {
                      spendPct: { integerValue: "70" },
                      savePct: { integerValue: "20" },
                      givePct: { integerValue: "10" },
                    },
                  },
                },
                active: { booleanValue: true },
                pausedUntil: { nullValue: null },
                createdBy: { stringValue: "m-owner" },
                lastSettledPeriod: lastSettled ? { stringValue: lastSettled } : { nullValue: null },
                createdAt: { timestampValue: "2026-11-01T00:00:00Z" },
                updatedAt: { timestampValue: "2026-12-01T00:00:00Z" },
              },
            }),
          );
        }
        if (url.includes("moneyAccounts/m-child1")) {
          return new Response("not found", { status: 404 });
        }
        if (url.includes(":commit")) {
          const parsed = JSON.parse(String(init?.body ?? "{}")) as {
            writes?: Array<{ update?: { name?: string } }>;
          };
          const ledgerNames = (parsed.writes ?? [])
            .map((w) => w.update?.name ?? "")
            .filter((n) => n.includes("/moneyLedger/"));
          for (const n of ledgerNames) {
            if (committedEntries.has(n)) {
              return new Response("ALREADY_EXISTS", { status: 409 });
            }
          }
          for (const n of ledgerNames) committedEntries.add(n);
          lastSettled = "2026-W50";
          return new Response(JSON.stringify({ commitTime: "2026-12-12T08:05:00Z" }));
        }
        return new Response("not found", { status: 404 });
      }),
    );

    const makeReq = () =>
      handleMoneyRequest(
        new Request("http://localhost:3000/api/money/settle-allowances", {
          method: "POST",
          headers: { authorization: "Bearer tok", "content-type": "application/json" },
          body: JSON.stringify({ familyId: "fam1" }),
        }),
        "/api/money/settle-allowances",
      );

    const [r1, r2] = await Promise.all([makeReq(), makeReq()]);
    const b1 = (await r1.json()) as { totalPeriodsSettled: number };
    const b2 = (await r2.json()) as { totalPeriodsSettled: number };
    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(b1.totalPeriodsSettled + b2.totalPeriodsSettled).toBe(1);
    expect(committedEntries.size).toBe(3);
  });

  // Test 6: Reversing an entry restores balance; reversing a reversal fails
  it("6. reversal restores exact bucket balance and reversing a reversal is rejected", () => {
    const original: MoneyLedgerEntry = {
      id: "led1",
      accountMemberId: "m-child1",
      bucket: "spend",
      type: "bonus",
      amountMinor: 1500,
      note: "Bonus",
      createdBy: "m-adult",
      createdAt: "2026-12-12T08:00:00Z",
      relatedRequestId: null,
      reversalOf: null,
    };
    expect(canReverseLedgerEntry(original, false)).toEqual({ ok: true });
    expect(canReverseLedgerEntry(original, true)).toEqual({
      ok: false,
      reason: "already_reversed",
    });

    const revEntry: MoneyLedgerEntry = {
      ...original,
      id: reversalEntryId(original.id),
      type: "adjustment",
      amountMinor: -original.amountMinor,
      reversalOf: original.id,
    };
    expect(canReverseLedgerEntry(revEntry, false)).toEqual({
      ok: false,
      reason: "cannot_reverse_reversal",
    });

    const afterAdd = applyLedgerDeltas(
      { spendMinor: 0, saveMinor: 0, giveMinor: 0 },
      [{ bucket: "spend", amountMinor: 1500, type: "bonus" }],
      "adult",
    );
    const afterReverse = applyLedgerDeltas(
      afterAdd,
      [{ bucket: "spend", amountMinor: -1500, type: "adjustment" }],
      "adult",
    );
    expect(afterReverse.spendMinor).toBe(0);
  });

  // Test 7: Child moving from Spend to Save/Give works; moving out of Save/Give needs adult approval
  it("7. child bucket move rules enforce spend -> save/give directly and save/give -> adult approval", () => {
    expect(canChildMoveDirectly("spend", "save")).toBe(true);
    expect(canChildMoveDirectly("spend", "give")).toBe(true);
    expect(canChildMoveDirectly("save", "spend")).toBe(false);
    expect(canChildMoveDirectly("save", "give")).toBe(false);
    expect(canChildMoveDirectly("give", "spend")).toBe(false);
    expect(canChildMoveDirectly("give", "save")).toBe(false);
  });

  // Test 8: Security rules static & policy checks covering all 9 required abuse cases
  it("8. firestore.rules enforces all 9 abuse protections and atomic ledger-balance bijection", () => {
    const rules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
    expect(rules).toMatch(/match \/moneyLedger\/\{entryId\}[\s\S]*allow update, delete: if false;/);
    expect(rules).toContain("childMemberId == myMemberId(familyId)");
    expect(rules).toContain("resource.data.accountMemberId == myMemberId(familyId)");
    expect(rules).toContain("accountBalancesMatchBatchLedger(");
    expect(rules).toContain("!exists(moneyLedgerPath(familyId, entryId))");
    expect(rules).toContain(
      "entryId in getAfter(moneyAccountPath(familyId, request.resource.data.accountMemberId)).data.lastLedgerIds",
    );
    expect(rules).toContain("resource.data.status == 'pending'");
    expect(rules).toContain("resource.data.childMemberId != myMemberId(familyId)");
    expect(rules).toContain("!exists(moneyLedgerPath(familyId, 'req_' + requestId))");
    expect(rules).toContain("bucket == 'spend'");
    expect(rules).toContain("bucket in ['save', 'give']");
    expect(rules).toContain("isValidDeterministicAllowanceLedger(");
    expect(rules).toContain("calcAllowanceBucketMinor(");
    expect(rules).toContain(
      "get(moneyLedgerPath(familyId, data.reversalOf)).data.reversalOf == null",
    );
    expect(rules).toContain(
      "isFamilyOwner(familyId) && getAfter(moneyLedgerPath(familyId, ids[0])).data.type == 'adjustment'",
    );
  });

  // Test 9: Large-amount switch & >1,000,000 AZN confirmation & exact formatting without clipping/rounding
  it("9. large-amount formatting keeps every digit exact and triggers confirmation above 1,000,000 AZN", () => {
    expect(requiresAmountConfirmation(100_000_000)).toBe(false);
    expect(requiresAmountConfirmation(100_000_001)).toBe(true);
    expect(parseMinorInput("1000000.01", "en")).toBe(100_000_001n);
    expect(parseMinorInput("1000000.005", "en")).toBeNull();
    expect(formatMinor(financeLargeMinor, "en")).toBe("10,000,000,000.00 ₼");
    expect(formatMinor(99_999_999_999_999n, "en")).toBe("999,999,999,999.99 ₼");

    const { container } = render(
      <I18nProvider>
        <div style={{ width: 320 }}>
          <MoneyAmount amount={financeLargeMinor} size="hero" marker="test-large" />
        </div>
      </I18nProvider>,
    );
    const el = container.querySelector('[data-money="test-large"]');
    expect(el?.textContent).toContain("10.000.000.000,00");
    expect(el?.textContent).toContain("₼");
  });

  // Test 10: Every bucket balance equals the sum of its ledger entries
  it("10. invariant holds: every bucket balance equals sum of its ledger entries across mixed ops", () => {
    const ledger: Array<Pick<MoneyLedgerEntry, "bucket" | "amountMinor" | "type">> = [
      { bucket: "spend", amountMinor: 700, type: "allowance" },
      { bucket: "save", amountMinor: 200, type: "allowance" },
      { bucket: "give", amountMinor: 100, type: "allowance" },
      { bucket: "spend", amountMinor: -250, type: "transfer_out" },
      { bucket: "save", amountMinor: 250, type: "transfer_in" },
      { bucket: "spend", amountMinor: -300, type: "spend" },
      { bucket: "give", amountMinor: -50, type: "given" },
      { bucket: "spend", amountMinor: 300, type: "adjustment" },
    ];
    let balances = { spendMinor: 0, saveMinor: 0, giveMinor: 0 };
    for (const item of ledger) {
      balances = applyLedgerDeltas(balances, [item], "adult");
    }
    const check = verifyAccountMatchesLedger(balances, ledger);
    expect(check.ok).toBe(true);
    expect(balances).toEqual({ spendMinor: 450, saveMinor: 450, giveMinor: 50 });
  });

  // Test 11: All 4 languages have every m5.* string with no missing keys, and Ayla has NO access to money
  it("11. all 4 languages cover every m5.* key cleanly and Ayla never touches money collections", () => {
    const enKeys = Object.keys(languages.en).filter((k) => k.startsWith("m5."));
    expect(enKeys.length).toBeGreaterThan(80);
    for (const lang of ["az", "en", "ru", "tr"] as const) {
      for (const k of enKeys) {
        const val = languages[lang][k as keyof typeof languages.en];
        expect(typeof val).toBe("string");
        expect(val.trim().length).toBeGreaterThan(0);
      }
    }

    const aylaContext = readFileSync(
      resolve(process.cwd(), "src/features/ayla/context.server.ts"),
      "utf8",
    );
    const aylaChat = readFileSync(
      resolve(process.cwd(), "src/features/ayla/chatHandler.server.ts"),
      "utf8",
    );
    for (const src of [aylaContext, aylaChat]) {
      expect(src).not.toContain("moneyAccounts");
      expect(src).not.toContain("moneyLedger");
      expect(src).not.toContain("allowanceRules");
      expect(src).not.toContain("purchaseRequests");
      expect(src).not.toContain("savingsGoals");
    }
  });

  it("unauthenticated requests to /api/money/* return 401", async () => {
    const res = await handleMoneyRequest(
      new Request("http://localhost:3000/api/money/add-entry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ familyId: "fam1" }),
      }),
      "/api/money/add-entry",
    );
    expect(res.status).toBe(401);
  });

  it("renders honesty notice copy in Azerbaijani default", () => {
    render(
      <I18nProvider>
        <button type="button" onClick={() => {}}>
          {languages.az["m5.honesty"]}
        </button>
      </I18nProvider>,
    );
    const btn = screen.getByRole("button");
    fireEvent.click(btn);
    expect(btn.textContent).toContain("AILEM");
  });
});
