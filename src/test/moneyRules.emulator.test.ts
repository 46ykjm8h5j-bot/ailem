import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  query,
  where,
  getDocs,
  deleteDoc,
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
      for (const [id, uid, role] of [
        [adultMemberId, adultUid, "adult"],
        [ownerMemberId, ownerUid, "owner"],
        [child1MemberId, child1Uid, "child"],
        [child2MemberId, child2Uid, "child"],
        ["other", "ordinary", "adult"],
      ]) {
        const member = {
          member_id: id,
          user_id: uid,
          role,
          status: "active",
          family_id: familyId,
          updated_at: now,
        };
        await setDoc(doc(db, "families/fam1/members/" + id), member);
        await setDoc(doc(db, "families/fam1/memberByUid/" + uid), member);
      }
      await setDoc(doc(db, "families/fam1/guardians/m-adult_m-child1"), {
        guardian_member_id: adultMemberId,
        assigned_by: ownerUid,
        child_member_id: child1MemberId,
        created_at: now,
      });
      await setDoc(doc(db, "families/fam1/savingsGoals/goal"), {
        childMemberId: child1MemberId,
        title: "Book",
        bucket: "save",
        savedMinor: 0,
        targetMinor: 100,
        createdAt: now,
        updatedAt: now,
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

  const root = "families/fam1/";
  const account = "moneyAccounts/m-child1";
  const records = [
    account,
    "moneyLedger/seed1",
    "purchaseRequests/req1",
    "allowanceRules/rule1",
    "savingsGoals/goal",
  ];
  it.each([ownerUid, "ordinary", child2Uid, outsiderUid])(
    "denies all child records and decisions to %s",
    async (uid) => {
      const db = authed(uid);
      for (const path of records) await assertFails(getDoc(doc(db, root + path)));
      await assertFails(
        updateDoc(doc(db, root + "purchaseRequests/req1"), {
          status: "declined",
          decidedBy: uid === ownerUid ? ownerMemberId : "other",
          decidedAt: serverTimestamp(),
        }),
      );
      await assertFails(deleteDoc(doc(db, root + "allowanceRules/rule1")));
    },
  );
  it("guardian queries only the assigned child and loses access when revoked", async () => {
    const db = authed(adultUid);
    for (const path of records) await assertSucceeds(getDoc(doc(db, root + path)));
    for (const name of ["purchaseRequests", "moneyLedger", "savingsGoals", "allowanceRules"]) {
      const ref = collection(db, root + name);
      await assertFails(getDocs(ref));
      const field = name === "moneyLedger" ? "accountMemberId" : "childMemberId";
      expect(
        (await assertSucceeds(getDocs(query(ref, where(field, "==", child1MemberId))))).size,
      ).toBe(1);
      await assertFails(getDocs(query(ref, where(field, "==", child2MemberId))));
    }
    await testEnv.withSecurityRulesDisabled(async (ctx) =>
      deleteDoc(doc(ctx.firestore(), root + "guardians/m-adult_m-child1")),
    );
    for (const path of records) await assertFails(getDoc(doc(db, root + path)));
    await assertFails(
      updateDoc(doc(db, root + "purchaseRequests/req1"), {
        status: "declined",
        decidedBy: adultMemberId,
        decidedAt: serverTimestamp(),
      }),
    );
  });
  it("assigned guardian can create a current rule but cannot backdate it", async () => {
    const db = authed(adultUid);
    const ref = doc(db, root + "allowanceRules/fresh");
    const data = {
      ...(await getDoc(doc(db, root + "allowanceRules/rule1"))).data(),
      createdBy: adultMemberId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastSettledPeriod: null,
    };
    await assertFails(setDoc(ref, { ...data, startPeriod: shiftUtcWeeks(new Date(), -1) }));
    await assertSucceeds(setDoc(ref, { ...data, startPeriod: formatIsoWeekPeriod(new Date()) }));
    await assertFails(
      updateDoc(ref, { startPeriod: shiftUtcWeeks(new Date(), -1), updatedAt: serverTimestamp() }),
    );
  });
  it("first weekly payment on the scheduled day works for the assigned guardian", async () => {
    const db = authed(adultUid),
      now = new Date(),
      period = formatIsoWeekPeriod(now);
    const data = (await getDoc(doc(db, root + "allowanceRules/rule1"))).data();
    await assertSucceeds(
      setDoc(doc(db, root + "allowanceRules/first"), {
        ...data,
        createdBy: adultMemberId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        dayOfWeek: now.getUTCDay() || 7,
        lastSettledPeriod: null,
        startPeriod: period,
      }),
    );
    await assertSucceeds(
      buildSettlementBatch(db, "first", period, undefined, adultMemberId).commit(),
    );
  });
  it("guardian settles the weekly payment including audit and three rounded shares", async () => {
    const db = authed(adultUid),
      period = formatIsoWeekPeriod(new Date());
    await testEnv.withSecurityRulesDisabled(async (ctx) =>
      updateDoc(doc(ctx.firestore(), root + "allowanceRules/rule1"), { amountMinor: 1003 }),
    );
    await assertSucceeds(
      buildSettlementBatch(db, "rule1", period, undefined, adultMemberId, 703).commit(),
    );
    expect((await getDoc(doc(db, root + account))).data()).toMatchObject({
      spendMinor: 2703,
      saveMinor: 1200,
      giveMinor: 600,
    });
  });
  it("a bad split or wrong balance rolls back the ledger, balance and cursor", async () => {
    const db = authed(child1Uid),
      period = formatIsoWeekPeriod(new Date());
    await assertFails(
      buildSettlementBatch(db, "rule1", period, undefined, child1MemberId, 701, 199).commit(),
    );
    await assertFails(
      buildSettlementBatch(db, "rule1", period, { spend: 2001, save: 1000, give: 500 }).commit(),
    );
    expect((await getDoc(doc(db, root + account))).data()?.["spendMinor"]).toBe(2000);
    expect(
      (await getDoc(doc(db, root + "allowanceRules/rule1"))).data()?.["lastSettledPeriod"],
    ).toBe(shiftUtcWeeks(new Date(), -1));
    expect(
      (
        await getDocs(
          query(
            collection(db, root + "moneyLedger"),
            where("accountMemberId", "==", child1MemberId),
          ),
        )
      ).size,
    ).toBe(1);
    await assertSucceeds(buildSettlementBatch(db, "rule1", period).commit());
  });
  it("two clients racing for one period produce exactly one payment", async () => {
    const period = formatIsoWeekPeriod(new Date());
    const results = await Promise.allSettled(
      [1, 2].map(() => buildSettlementBatch(authed(child1Uid), "rule1", period).commit()),
    );
    expect(results.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const db = authed(child1Uid);
    expect((await getDoc(doc(db, root + account))).data()).toMatchObject({
      spendMinor: 2700,
      saveMinor: 1200,
      giveMinor: 600,
    });
    expect(
      (
        await getDocs(
          query(
            collection(db, root + "moneyLedger"),
            where("accountMemberId", "==", child1MemberId),
          ),
        )
      ).size,
    ).toBe(4);
  });
  it("guardian approval of a bucket move requires both legs and a matching account", async () => {
    const db = authed(adultUid);
    const path = root + "purchaseRequests/req1";
    await testEnv.withSecurityRulesDisabled(async (ctx) =>
      updateDoc(doc(ctx.firestore(), path), {
        kind: "bucket_move",
        fromBucket: "save",
        toBucket: "spend",
      }),
    );
    const batch = writeBatch(db);
    const ids = ["req_req1_out", "req_req1_in"];
    for (const outgoing of [true, false])
      batch.set(doc(db, root + "moneyLedger/" + ids[outgoing ? 0 : 1]), {
        type: outgoing ? "transfer_out" : "transfer_in",
        amountMinor: outgoing ? -800 : 800,
        createdAt: serverTimestamp(),
        createdBy: adultMemberId,
        note: "",
        bucket: outgoing ? "save" : "spend",
        accountMemberId: child1MemberId,
        relatedRequestId: "req1",
        reversalOf: null,
      });
    batch.update(doc(db, path), {
      status: "approved",
      decidedBy: adultMemberId,
      decidedAt: serverTimestamp(),
    });
    batch.update(doc(db, root + account), {
      lastLedgerIds: ids,
      spendMinor: 2800,
      saveMinor: 200,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, root + "auditLog/move"), {
      id: "move",
      family_id: familyId,
      actor_user_id: adultUid,
      actor_member_id: adultMemberId,
      source: "money",
      action: "money_request_decided",
      target_type: "purchase_request",
      target_id: "req1",
      detail: "approved",
      created_at: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());
    await assertFails(getDoc(doc(authed(ownerUid), root + "auditLog/move")));
  });

  it("rejects pre-creation payment even inside the first month", async () => {
    const prev = shiftUtcMonths(new Date(), -1);
    await seedMonthlyRule("late", { startPeriod: prev, lastSettledPeriod: null });
    await testEnv.withSecurityRulesDisabled((ctx) =>
      updateDoc(doc(ctx.firestore(), root + "allowanceRules/late"), {
        createdAt: Timestamp.fromDate(new Date(prev + "-02T10:00:00Z")),
      }),
    );
    await assertFails(buildSettlementBatch(authed(child1Uid), "late", prev).commit());
  });

  it("assigned teen and guardian can read a teen account, an inactive assignment cannot", async () => {
    for (const status of ["active", "removed"]) {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        for (const path of ["members/m-child1", "memberByUid/uid-child1"])
          await updateDoc(doc(db, root + path), { role: "teen", status });
      });
      for (const uid of [adultUid, child1Uid]) {
        const read = getDoc(doc(authed(uid), root + account));
        if (status === "active") await assertSucceeds(read);
        else await assertFails(read);
      }
    }
  });
  it("guardian can pay a new account, excluding zero-value buckets", async () => {
    const period = formatIsoWeekPeriod(new Date());
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await deleteDoc(doc(db, root + account));
      await deleteDoc(doc(db, root + "moneyLedger/seed1"));
      await updateDoc(doc(db, root + "allowanceRules/rule1"), {
        split: { spendPct: 0, savePct: 80, givePct: 20 },
        amountMinor: 1,
      });
    });
    const db = authed(adultUid),
      batch = writeBatch(db),
      id = "rule1_" + period + "_save";
    batch.set(doc(db, root + account), {
      currency: "AZN",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      spendMinor: 0,
      saveMinor: 1,
      giveMinor: 0,
      lastLedgerIds: [id],
    });
    batch.set(doc(db, root + "moneyLedger/" + id), {
      type: "allowance",
      bucket: "save",
      createdBy: adultMemberId,
      accountMemberId: child1MemberId,
      amountMinor: 1,
      createdAt: serverTimestamp(),
      note: period,
      relatedRequestId: null,
      reversalOf: null,
    });
    batch.update(doc(db, root + "allowanceRules/rule1"), {
      lastSettledPeriod: period,
      updatedAt: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());
  });

  it.each(["gift", "chore_reward", "adjustment"] as const)(
    "records an assigned guardian's %s with exactly one matching balance change",
    async (type) => {
      const uid = adultUid;
      const post = (user: string, actor: string) => {
        const db = authed(user),
          batch = writeBatch(db);
        batch.set(doc(db, root + "moneyLedger/testentry"), {
          accountMemberId: child1MemberId,
          createdBy: actor,
          amountMinor: 101,
          createdAt: serverTimestamp(),
          bucket: "spend",
          note: "",
          type,
          relatedRequestId: null,
          reversalOf: null,
        });
        batch.update(doc(db, root + account), {
          spendMinor: 2101,
          lastLedgerIds: ["testentry"],
          updatedAt: serverTimestamp(),
        });
        return batch.commit();
      };
      await assertFails(post("ordinary", "other"));
      await assertFails(post(ownerUid, ownerMemberId));
      await assertSucceeds(post(uid, adultMemberId));
      await assertFails(post(uid, adultMemberId));
      expect((await getDoc(doc(authed(child1Uid), root + account))).get("spendMinor")).toBe(2101);
    },
  );
  it("limits youth goal changes to the child and assigned guardian", async () => {
    const update = (user: string, n: number) =>
      updateDoc(doc(authed(user), root + "savingsGoals/goal"), {
        savedMinor: n,
        updatedAt: serverTimestamp(),
      });
    await assertSucceeds(update(child1Uid, 23));
    await assertFails(update("ordinary", 44));
    await assertFails(update(ownerUid, 44));
    await assertFails(update(child2Uid, 44));
    await assertSucceeds(update(adultUid, 31));
    await assertFails(update(adultUid, -1));
  });
  it("denies forged or repeated ledger IDs even for the assigned guardian", async () => {
    const db = authed(adultUid);
    const entry = {
      accountMemberId: child1MemberId,
      createdBy: adultMemberId,
      amountMinor: 100,
      createdAt: serverTimestamp(),
      bucket: "spend",
      note: "",
      type: "bonus",
      relatedRequestId: null,
      reversalOf: null,
    };
    await assertFails(setDoc(doc(db, root + "moneyLedger/led1"), entry));
    await assertFails(
      updateDoc(doc(db, root + account), {
        lastLedgerIds: ["seed1"],
        spendMinor: 4000,
        updatedAt: serverTimestamp(),
      }),
    );
    const batch = writeBatch(db);
    batch.set(doc(db, root + "moneyLedger/led1"), entry);
    batch.update(doc(db, root + account), {
      spendMinor: 2200,
      lastLedgerIds: ["led1", "led1"],
      updatedAt: serverTimestamp(),
    });
    await assertFails(batch.commit());
    await assertFails(updateDoc(doc(db, root + "moneyLedger/seed1"), { amountMinor: 10 }));
    await assertFails(deleteDoc(doc(db, root + "moneyLedger/seed1")));
  });
  it("guardian can reverse exactly once and cannot reverse a reversal", async () => {
    const db = authed(adultUid);
    function reverse(original: string, amount: number) {
      const id = "rev_" + original;
      const batch = writeBatch(db);
      batch.set(doc(db, root + "moneyLedger/" + id), {
        accountMemberId: child1MemberId,
        createdBy: adultMemberId,
        amountMinor: amount,
        createdAt: serverTimestamp(),
        bucket: "spend",
        note: "",
        type: "adjustment",
        relatedRequestId: null,
        reversalOf: original,
      });
      batch.update(doc(db, root + account), {
        lastLedgerIds: [id],
        spendMinor: amount < 0 ? 0 : 2000,
        updatedAt: serverTimestamp(),
      });
      return batch.commit();
    }
    await assertSucceeds(reverse("seed1", -2000));
    await assertFails(reverse("seed1", -2000));
    await assertFails(reverse("rev_seed1", 2000));
  });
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
    batch1.set(doc(adultDb, root + "auditLog/approve"), {
      id: "approve",
      family_id: familyId,
      actor_user_id: adultUid,
      actor_member_id: adultMemberId,
      source: "money",
      action: "money_request_decided",
      target_type: "purchase_request",
      target_id: "req1",
      detail: "approved",
      created_at: serverTimestamp(),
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
      const now = Timestamp.fromDate(new Date(opts.startPeriod + "-01T00:00:00Z"));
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
    actor = child1MemberId,
    spend = 700,
    save = 200,
    give = 100,
  ) {
    const spendId = `${ruleId}_${period}_spend`;
    const saveId = `${ruleId}_${period}_save`;
    const giveId = `${ruleId}_${period}_give`;
    const batch = writeBatch(db);
    batch.set(doc(db, `families/${familyId}/moneyLedger/${spendId}`), {
      accountMemberId: child1MemberId,
      bucket: "spend",
      type: "allowance",
      amountMinor: spend,
      note: period,
      createdBy: actor,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    batch.set(doc(db, `families/${familyId}/moneyLedger/${saveId}`), {
      accountMemberId: child1MemberId,
      bucket: "save",
      type: "allowance",
      amountMinor: save,
      note: period,
      createdBy: actor,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    batch.set(doc(db, `families/${familyId}/moneyLedger/${giveId}`), {
      accountMemberId: child1MemberId,
      bucket: "give",
      type: "allowance",
      amountMinor: give,
      note: period,
      createdBy: actor,
      createdAt: serverTimestamp(),
      relatedRequestId: null,
      reversalOf: null,
    });
    batch.update(doc(db, `families/${familyId}/moneyAccounts/${child1MemberId}`), {
      spendMinor: baseBalances.spend + spend,
      saveMinor: baseBalances.save + save,
      giveMinor: baseBalances.give + give,
      lastLedgerIds: [spendId, saveId, giveId],
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, `families/${familyId}/allowanceRules/${ruleId}`), {
      lastSettledPeriod: period,
      updatedAt: serverTimestamp(),
    });
    const auditSuffix = doc(collection(db, root + "auditLog")).id;
    batch.set(doc(db, "families/fam1/auditLog/log" + ruleId + period + auditSuffix), {
      id: "log" + ruleId + period + auditSuffix,
      family_id: familyId,
      actor_user_id: actor === adultMemberId ? adultUid : child1Uid,
      actor_member_id: actor,
      source: "money",
      action: "money_allowance_settled",
      target_type: "allowance_rule",
      target_id: ruleId,
      detail: period + ":+1000",
      created_at: serverTimestamp(),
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
