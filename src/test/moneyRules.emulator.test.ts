import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";
import { formatIsoWeekPeriod, formatMonthPeriod } from "@/features/money/logic";

function shiftUtcMonths(base: Date, deltaMonths: number): string {
  const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + deltaMonths, 15));
  return formatMonthPeriod(d);
}

function shiftUtcWeeks(base: Date, deltaWeeks: number): string {
  const d = new Date(base.getTime() + deltaWeeks * 7 * 86_400_000);
  return formatIsoWeekPeriod(d);
}

const hasEmulator = Boolean(process.env["FIRESTORE_EMULATOR_HOST"]);

describe.skipIf(!hasEmulator)("Milestone 5 Firestore Rules (Firebase Emulator)", () => {
  let testEnv: RulesTestEnvironment;
  const familyId = "fam1";
  const ownerUid = "uid-owner";
  const adultUid = "uid-adult";
  const child1Uid = "uid-child1";
  const child2Uid = "uid-child2";
  const outsiderUid = "uid-outsider";

  const ownerMemberId = "m-owner";
  const adultMemberId = "m-adult";
  const child1MemberId = "m-child1";
  const child2MemberId = "m-child2";

  beforeAll(async () => {
    const rules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
    const [host, portStr] = (process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080").split(":");
    testEnv = await initializeTestEnvironment({
      projectId: "ailem-m5-rules-test",
      firestore: {
        rules,
        host: host || "127.0.0.1",
        port: Number(portStr || 8080),
      },
    });
  });

  afterAll(async () => {
    if (testEnv) await testEnv.cleanup();
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const now = Timestamp.fromDate(new Date("2026-12-12T10:00:00Z"));
      await setDoc(doc(db, `families/${familyId}/memberByUid/${ownerUid}`), {
        user_id: ownerUid,
        family_id: familyId,
        member_id: ownerMemberId,
        role: "owner",
        status: "active",
        updated_at: now,
      });
      await setDoc(doc(db, `families/${familyId}/memberByUid/${adultUid}`), {
        user_id: adultUid,
        family_id: familyId,
        member_id: adultMemberId,
        role: "adult",
        status: "active",
        updated_at: now,
      });
      await setDoc(doc(db, `families/${familyId}/memberByUid/${child1Uid}`), {
        user_id: child1Uid,
        family_id: familyId,
        member_id: child1MemberId,
        role: "child",
        status: "active",
        updated_at: now,
      });
      await setDoc(doc(db, `families/${familyId}/memberByUid/${child2Uid}`), {
        user_id: child2Uid,
        family_id: familyId,
        member_id: child2MemberId,
        role: "child",
        status: "active",
        updated_at: now,
      });
      await setDoc(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
        currency: "AZN",
        spendMinor: 2000,
        saveMinor: 1000,
        giveMinor: 500,
        lastLedgerIds: ["seed1"],
        createdAt: now,
        updatedAt: now,
      });
      await setDoc(doc(db, `families/${familyId}/moneyLedger/seed1`), {
        accountMemberId: child1MemberId,
        bucket: "spend",
        type: "bonus",
        amountMinor: 2000,
        note: "Initial",
        createdBy: ownerMemberId,
        createdAt: now,
        relatedRequestId: null,
        reversalOf: null,
      });
      await setDoc(doc(db, `families/${familyId}/purchaseRequests/req1`), {
        childMemberId: child1MemberId,
        kind: "purchase",
        title: "Book",
        amountMinor: 800,
        note: "",
        fromBucket: "spend",
        toBucket: null,
        status: "pending",
        decidedBy: null,
        decisionNote: null,
        decidedAt: null,
        createdAt: now,
      });
      const currentDate = new Date();
      await setDoc(doc(db, `families/${familyId}/allowanceRules/rule1`), {
        childMemberId: child1MemberId,
        amountMinor: 1000,
        frequency: "weekly",
        dayOfWeek: 1,
        dayOfMonth: null,
        split: { spendPct: 70, savePct: 20, givePct: 10 },
        active: true,
        pausedUntil: null,
        createdBy: ownerMemberId,
        startPeriod: shiftUtcWeeks(currentDate, -2),
        lastSettledPeriod: shiftUtcWeeks(currentDate, -1),
        createdAt: now,
        updatedAt: now,
      });
    });
  });

  const authed = (uid: string) =>
    testEnv.authenticatedContext(uid, { email_verified: true }).firestore();

  // ---- ABUSE CASES ----

  it("ABUSE 1: child raises own balance directly -> DENIED", async () => {
    const db = authed(child1Uid);
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
        spendMinor: 99999,
        lastLedgerIds: ["seed1"],
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("ABUSE 2: child writes a positive ledger entry (bonus or fake allowance) -> DENIED", async () => {
    const db = authed(child1Uid);
    const batch1 = writeBatch(db);
    batch1.set(doc(db, `families/${familyId}/moneyLedger/fakeBonus`), {
      accountMemberId: child1MemberId,
      bucket: "spend",
      type: "bonus",
      amountMinor: 5000,
      note: "free money",
      createdBy: child1MemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    batch1.update(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
      spendMinor: 7000,
      lastLedgerIds: ["fakeBonus"],
      updatedAt: serverTimestamp(),
    });
    await assertFails(batch1.commit());

    // Fake allowance with inflated amount
    const batch2 = writeBatch(db);
    batch2.set(doc(db, `families/${familyId}/moneyLedger/rule1_2026-W50_spend`), {
      accountMemberId: child1MemberId,
      bucket: "spend",
      type: "allowance",
      amountMinor: 9999,
      note: "inflated",
      createdBy: child1MemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    batch2.update(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
      spendMinor: 11999,
      lastLedgerIds: ["rule1_2026-W50_spend"],
      updatedAt: serverTimestamp(),
    });
    batch2.update(doc(db, `families/${familyId}/allowanceRules/rule1`), {
      lastSettledPeriod: "2026-W50",
      updatedAt: serverTimestamp(),
    });
    await assertFails(batch2.commit());
  });

  it("ABUSE 3: child edits or deletes an old ledger entry -> DENIED", async () => {
    const db = authed(child1Uid);
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/moneyLedger/seed1`), { amountMinor: 99999 }),
    );
    const ownerDb = authed(ownerUid);
    await assertFails(
      updateDoc(doc(ownerDb, `families/${familyId}/moneyLedger/seed1`), { note: "tampered" }),
    );
  });

  it("ABUSE 4: child approves own request -> DENIED", async () => {
    const db = authed(child1Uid);
    const batch = writeBatch(db);
    batch.set(doc(db, `families/${familyId}/moneyLedger/req_req1`), {
      accountMemberId: child1MemberId,
      bucket: "spend",
      type: "spend",
      amountMinor: -800,
      note: "self approve",
      createdBy: child1MemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: "req1",
      reversalOf: null,
    });
    batch.update(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
      spendMinor: 1200,
      lastLedgerIds: ["req_req1"],
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, `families/${familyId}/purchaseRequests/req1`), {
      status: "approved",
      decidedBy: child1MemberId,
      decisionNote: null,
      decidedAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });

  it("ABUSE 5: approving a request twice (child or adult) -> DENIED", async () => {
    const adultDb = authed(adultUid);
    const batch1 = writeBatch(adultDb);
    batch1.set(doc(adultDb, `families/${familyId}/moneyLedger/req_req1`), {
      accountMemberId: child1MemberId,
      bucket: "spend",
      type: "spend",
      amountMinor: -800,
      note: "Approved",
      createdBy: adultMemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: "req1",
      reversalOf: null,
    });
    batch1.update(doc(adultDb, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
      spendMinor: 1200,
      lastLedgerIds: ["req_req1"],
      updatedAt: serverTimestamp(),
    });
    batch1.update(doc(adultDb, `families/${familyId}/purchaseRequests/req1`), {
      status: "approved",
      decidedBy: adultMemberId,
      decisionNote: "Enjoy",
      decidedAt: serverTimestamp(),
    });
    await assertSucceeds(batch1.commit());

    // Second approval must fail
    const batch2 = writeBatch(adultDb);
    batch2.update(doc(adultDb, `families/${familyId}/purchaseRequests/req1`), {
      status: "approved",
      decidedBy: adultMemberId,
      decisionNote: "Again",
      decidedAt: serverTimestamp(),
    });
    await assertFails(batch2.commit());
  });

  it("ABUSE 6: child reads or writes another child's account -> DENIED", async () => {
    const db = authed(child2Uid);
    await assertFails(getDoc(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`)));
    await assertFails(getDoc(doc(db, `families/${familyId}/moneyLedger/seed1`)));
    await assertFails(
      setDoc(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
        currency: "AZN",
        spendMinor: 0,
        saveMinor: 0,
        giveMinor: 0,
        lastLedgerIds: [],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("ABUSE 7: outsider or signed-out reads or writes anything -> DENIED", async () => {
    const outDb = authed(outsiderUid);
    const anonDb = testEnv.unauthenticatedContext().firestore();
    await assertFails(getDoc(doc(outDb, `families/${familyId}/moneyAccounts/${child1MemberId}`)));
    await assertFails(getDoc(doc(outDb, `families/${familyId}/moneyLedger/seed1`)));
    await assertFails(getDoc(doc(anonDb, `families/${familyId}/moneyAccounts/${child1MemberId}`)));
    await assertFails(
      setDoc(doc(outDb, `families/${familyId}/savingsGoals/g1`), {
        childMemberId: child1MemberId,
        title: "Hack",
        targetMinor: 100,
        savedMinor: 0,
        bucket: "save",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("ABUSE 8: ledger entry without matching balance update -> DENIED", async () => {
    const ownerDb = authed(ownerUid);
    await assertFails(
      setDoc(doc(ownerDb, `families/${familyId}/moneyLedger/orphan1`), {
        accountMemberId: child1MemberId,
        bucket: "spend",
        type: "bonus",
        amountMinor: 500,
        note: "Orphan ledger",
        createdBy: ownerMemberId,
        createdAt: serverTimestamp(),
        relatedRequestId: null,
        reversalOf: null,
      }),
    );
  });

  it("ABUSE 9: balance update without matching ledger entry -> DENIED", async () => {
    const ownerDb = authed(ownerUid);
    await assertFails(
      updateDoc(doc(ownerDb, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
        spendMinor: 5000,
        lastLedgerIds: ["nonexistent"],
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("ABUSE 10: child moving OUT of save directly -> DENIED; spend -> save -> ALLOWED", async () => {
    const db = authed(child1Uid);
    const badBatch = writeBatch(db);
    badBatch.set(doc(db, `families/${familyId}/moneyLedger/mvBad_out`), {
      accountMemberId: child1MemberId,
      bucket: "save",
      type: "transfer_out",
      amountMinor: -300,
      note: "",
      createdBy: child1MemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    badBatch.set(doc(db, `families/${familyId}/moneyLedger/mvBad_in`), {
      accountMemberId: child1MemberId,
      bucket: "spend",
      type: "transfer_in",
      amountMinor: 300,
      note: "",
      createdBy: child1MemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    badBatch.update(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
      spendMinor: 2300,
      saveMinor: 700,
      lastLedgerIds: ["mvBad_out", "mvBad_in"],
      updatedAt: serverTimestamp(),
    });
    await assertFails(badBatch.commit());

    const goodBatch = writeBatch(db);
    goodBatch.set(doc(db, `families/${familyId}/moneyLedger/mvOk_out`), {
      accountMemberId: child1MemberId,
      bucket: "spend",
      type: "transfer_out",
      amountMinor: -300,
      note: "saving up",
      createdBy: child1MemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    goodBatch.set(doc(db, `families/${familyId}/moneyLedger/mvOk_in`), {
      accountMemberId: child1MemberId,
      bucket: "save",
      type: "transfer_in",
      amountMinor: 300,
      note: "saving up",
      createdBy: child1MemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    goodBatch.update(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
      spendMinor: 1700,
      saveMinor: 1300,
      lastLedgerIds: ["mvOk_out", "mvOk_in"],
      updatedAt: serverTimestamp(),
    });
    await assertSucceeds(goodBatch.commit());
  });

  // ---- ALLOWANCE SETTLEMENT SECURITY FIX CASES ----

  async function seedMonthlyRule(
    ruleId: string,
    opts: { startPeriod: string; lastSettledPeriod: string | null },
  ) {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      const now = Timestamp.fromDate(new Date());
      await setDoc(doc(adminDb, `families/${familyId}/allowanceRules/${ruleId}`), {
        childMemberId: child1MemberId,
        amountMinor: 1000,
        frequency: "monthly",
        dayOfWeek: null,
        dayOfMonth: 1,
        split: { spendPct: 70, savePct: 20, givePct: 10 },
        active: true,
        pausedUntil: null,
        createdBy: ownerMemberId,
        startPeriod: opts.startPeriod,
        lastSettledPeriod: opts.lastSettledPeriod,
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  function buildSettlementBatch(
    db: ReturnType<typeof authed>,
    ruleId: string,
    period: string,
    baseBalances = { spend: 2000, save: 1000, give: 500 },
  ) {
    const spendId = `${ruleId}_${period}_spend`;
    const saveId = `${ruleId}_${period}_save`;
    const giveId = `${ruleId}_${period}_give`;
    const batch = writeBatch(db);
    batch.set(doc(db, `families/${familyId}/moneyLedger/${spendId}`), {
      accountMemberId: child1MemberId,
      bucket: "spend",
      type: "allowance",
      amountMinor: 700,
      note: period,
      createdBy: child1MemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    batch.set(doc(db, `families/${familyId}/moneyLedger/${saveId}`), {
      accountMemberId: child1MemberId,
      bucket: "save",
      type: "allowance",
      amountMinor: 200,
      note: period,
      createdBy: child1MemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    batch.set(doc(db, `families/${familyId}/moneyLedger/${giveId}`), {
      accountMemberId: child1MemberId,
      bucket: "give",
      type: "allowance",
      amountMinor: 100,
      note: period,
      createdBy: child1MemberId,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    batch.update(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
      spendMinor: baseBalances.spend + 700,
      saveMinor: baseBalances.save + 200,
      giveMinor: baseBalances.give + 100,
      lastLedgerIds: [spendId, saveId, giveId],
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, `families/${familyId}/allowanceRules/${ruleId}`), {
      lastSettledPeriod: period,
      updatedAt: serverTimestamp(),
    });
    return batch;
  }

  it("ABUSE 11: child settles 2000-01 on new rule (lastSettledPeriod null) -> DENIED", async () => {
    const curMonth = formatMonthPeriod(new Date());
    await seedMonthlyRule("mruleNew", { startPeriod: curMonth, lastSettledPeriod: null });
    const db = authed(child1Uid);
    await assertFails(buildSettlementBatch(db, "mruleNew", "2000-01").commit());
  });

  it("ABUSE 12: child settles a period before startPeriod -> DENIED", async () => {
    const now = new Date();
    const curMonth = formatMonthPeriod(now);
    const prevMonth = shiftUtcMonths(now, -1);
    await seedMonthlyRule("mruleStart", { startPeriod: curMonth, lastSettledPeriod: null });
    const db = authed(child1Uid);
    await assertFails(buildSettlementBatch(db, "mruleStart", prevMonth).commit());
  });

  it("ABUSE 13: child settles a future period (weekly next ISO week & monthly next month) -> DENIED", async () => {
    const now = new Date();
    const nextWeek = shiftUtcWeeks(now, 1);
    const curMonth = formatMonthPeriod(now);
    const nextMonth = shiftUtcMonths(now, 1);
    await seedMonthlyRule("mruleFuture", { startPeriod: curMonth, lastSettledPeriod: null });
    const db = authed(child1Uid);
    await assertFails(buildSettlementBatch(db, "rule1", nextWeek).commit());
    await assertFails(buildSettlementBatch(db, "mruleFuture", nextMonth).commit());
  });

  it("ABUSE 14: child settles the same period twice -> DENIED", async () => {
    const now = new Date();
    const curMonth = formatMonthPeriod(now);
    await seedMonthlyRule("mruleDup", { startPeriod: curMonth, lastSettledPeriod: null });
    const db = authed(child1Uid);
    await assertSucceeds(buildSettlementBatch(db, "mruleDup", curMonth).commit());
    await assertFails(
      buildSettlementBatch(db, "mruleDup", curMonth, {
        spend: 2700,
        save: 1200,
        give: 600,
      }).commit(),
    );
  });

  it("ABUSE 15: child settles the 9th missed period in one go -> DENIED", async () => {
    const now = new Date();
    // Case A: lastSettledPeriod was 10 months ago; 9th missed period (+9 months) must fail
    const startA = shiftUtcMonths(now, -11);
    const lastA = shiftUtcMonths(now, -10);
    const ninthMissedA = shiftUtcMonths(now, -1); // distance 9 from lastA
    await seedMonthlyRule("mruleCapA", { startPeriod: startA, lastSettledPeriod: lastA });
    const db = authed(child1Uid);
    await assertFails(buildSettlementBatch(db, "mruleCapA", ninthMissedA).commit());

    // Case B: lastSettledPeriod is null, startPeriod was 9 months ago; 9th period (distance 8) must fail
    const startB = shiftUtcMonths(now, -9);
    const ninthPeriodB = shiftUtcMonths(now, -1); // distance 8 from startB (9th period including startB)
    await seedMonthlyRule("mruleCapB", { startPeriod: startB, lastSettledPeriod: null });
    await assertFails(buildSettlementBatch(db, "mruleCapB", ninthPeriodB).commit());
  });

  it("ABUSE 16: adult cannot create allowance rule with backdated startPeriod -> DENIED", async () => {
    const ownerDb = authed(ownerUid);
    await assertFails(
      setDoc(doc(ownerDb, `families/${familyId}/allowanceRules/ruleBackdated`), {
        childMemberId: child1MemberId,
        amountMinor: 1000,
        frequency: "monthly",
        dayOfWeek: null,
        dayOfMonth: 1,
        split: { spendPct: 70, savePct: 20, givePct: 10 },
        active: true,
        pausedUntil: null,
        createdBy: ownerMemberId,
        startPeriod: "2000-01",
        lastSettledPeriod: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("VALID 17: child settles valid current weekly and monthly period -> ALLOWED", async () => {
    const now = new Date();
    const curWeek = formatIsoWeekPeriod(now);
    const curMonth = formatMonthPeriod(now);
    await seedMonthlyRule("mruleOk", { startPeriod: curMonth, lastSettledPeriod: null });
    const db = authed(child1Uid);

    await assertSucceeds(buildSettlementBatch(db, "rule1", curWeek).commit());
    await assertSucceeds(
      buildSettlementBatch(db, "mruleOk", curMonth, {
        spend: 2700,
        save: 1200,
        give: 600,
      }).commit(),
    );
  });
});
