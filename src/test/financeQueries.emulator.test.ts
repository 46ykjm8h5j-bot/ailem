import { beforeAll, afterAll, describe, it, expect, vi } from "vitest";
import { initializeApp, deleteApp, type App } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import type { DecodedIdToken } from "firebase-admin/auth";
import {
  spendingByCategory,
  budgetRemaining,
  nextBillsDue,
  savingsProgress,
} from "@/features/money/financeQueries.server";
const host = process.env["FIRESTORE_EMULATOR_HOST"];
const month = "2027-02";
const scope = { scope: "family", familyId: "s" } as const;
const personal = { scope: "personal" } as const;
const child = { scope: "child", familyId: "s", childMemberId: "m-kid" } as const;
describe.skipIf(!host)("Read-only manual finance queries", () => {
  let db: Firestore, app: App;
  const verifyIdToken = vi.fn(async (token: string, revoked?: boolean) => {
    if (token === "invalid" || !revoked) throw Error("denied");
    return { uid: token, email_verified: token !== "unverified" } as DecodedIdToken;
  });
  const services = {
    get db() {
      return db;
    },
    auth: { verifyIdToken },
  };
  const actions = (uid: string, target: typeof scope | typeof personal = scope) => [
    () => spendingByCategory(services, uid, target, month),
    () => budgetRemaining(services, uid, target, month, "housing"),
    () => nextBillsDue(services, uid, target, month),
    () => savingsProgress(services, uid, target),
  ];
  beforeAll(async () => {
    if (host !== "127.0.0.1:8080") throw Error("Use isolated security runner");
    app = initializeApp({ projectId: "demo-ailem-queries" }, "finance-read");
    db = getFirestore(app);
    const b = db.batch();
    for (const [user, role] of Object.entries({
      owner: "owner",
      adult: "adult",
      guardian: "adult",
      teen: "teen",
      kid: "child",
      other: "owner",
      removed: "adult",
      unverified: "owner",
    })) {
      const family_id = user === "other" ? "z" : "s";
      const data = {
        user_id: user,
        member_id: "m-" + user,
        status: user === "removed" ? "removed" : "active",
        role,
        family_id,
      };
      b.set(db.doc("profiles/" + user), { family_id });
      b.set(db.doc("families/" + family_id + "/members/m-" + user), data);
      b.set(db.doc("families/" + family_id + "/memberByUid/" + user), data);
    }
    const set = (path: string, d: Record<string, unknown>) =>
      b.set(db.doc("families/s/" + path), d);
    b.set(db.doc("families/s"), { name: "Test" });
    const expense = {
      amountQepik: 699,
      category: "housing",
      type: "expense",
      monthKey: month,
      title: "DO_NOT_RETURN",
      note: "PRIVATE",
      createdBy: "m-adult",
      voided: false,
    };
    set("financeTransactions/r", expense);
    set("financeTransactions/bill_b_202702", { ...expense, billId: "b", amountQepik: 1 });
    set("financeTransactions/other", { ...expense, monthKey: "2027-01" });
    set("financeTransactions/void", { ...expense, voided: true });
    set("financeTransactions/income", { ...expense, type: "income", amountQepik: 987654 });
    set("financeBudgets/housing_" + month, {
      category: "housing",
      limitQepik: 999,
      monthKey: month,
    });
    const bill = {
      name: "Water",
      dueDate: "2027-01-31",
      recurrence: "monthly",
      archived: false,
      amountQepik: 2999,
    };
    set("financeBills/a", bill);
    set("financeBills/b", { ...bill, name: "Paid" });
    set("financeBills/c", { ...bill, archived: true });
    set("financeGoals/g", { name: "Trip", targetQepik: 555, status: "active" });
    set("financeGoalBalances/g", { savedQepik: 100, contributionId: "DO_NOT_RETURN" });
    set("guardians/m-guardian_m-kid", {
      guardian_member_id: "m-guardian",
      child_member_id: "m-kid",
      assigned_by: "owner",
    });
    set("guardians/m-owner_m-kid", {
      guardian_member_id: "m-owner",
      child_member_id: "m-kid",
      assigned_by: "owner",
    });
    set("savingsGoals/k", {
      title: "Books",
      targetMinor: 800,
      savedMinor: 111,
      childMemberId: "m-kid",
    });
    set("savingsGoals/t", {
      title: "PRIVATE",
      targetMinor: 800,
      savedMinor: 100,
      childMemberId: "m-teen",
    });
    b.set(db.doc("profiles/adult/financeTransactions/mine"), { ...expense, amountQepik: 333 });
    await b.commit();
  }, 15000);
  afterAll(async () => {
    if (app) await deleteApp(app);
  });
  it.each(["other", "kid", "teen", "invalid", "removed", "unverified"])(
    "denies %s across all four queries",
    async (uid) => {
      for (const call of actions(uid)) await expect(call()).rejects.toThrow("forbidden");
    },
  );
  it("projects only expense aggregates and selected unpaid bills and goals", async () => {
    const result = await Promise.all(actions("adult").map((f) => f()));
    expect(result).toEqual([
      { monthKey: month, categories: [{ category: "housing", totalQepik: 700, count: 2 }] },
      { monthKey: month, category: "housing", remainingQepik: 299 },
      [{ name: "Water", dueDate: "2027-02-28", amountQepik: 2999 }],
      [{ name: "Trip", targetQepik: 555, savedQepik: 100 }],
    ]);
    expect(JSON.stringify(result)).not.toMatch(
      /DO_NOT_RETURN|PRIVATE|987654|income|createdBy|billId|title|note/,
    );
  });
  it("binds private data to verified identity and rejects injected selectors, even for owners", async () => {
    expect((await spendingByCategory(services, "owner", personal, month)).categories).toEqual([]);
    expect(
      (await spendingByCategory(services, "adult", personal, month)).categories[0]?.totalQepik,
    ).toBe(333);
    const injection = { ...personal, uid: "adult" };
    for (const call of actions("owner", injection))
      await expect(call()).rejects.toThrow("forbidden");
    for (const uid of ["kid", "teen"])
      for (const call of actions(uid, personal)) await expect(call()).rejects.toThrow("forbidden");
  });
  it("requires independent guardian assignment for a child's own goals and checks revocation", async () => {
    for (const uid of ["owner", "adult", "kid", "teen", "other"])
      await expect(savingsProgress(services, uid, child)).rejects.toThrow("forbidden");
    expect(await savingsProgress(services, "guardian", child)).toEqual([
      { name: "Books", savedQepik: 111, targetQepik: 800 },
    ]);
    const link = db.doc("families/s/guardians/m-guardian_m-kid");
    const old = await link.get();
    await link.delete();
    try {
      await expect(savingsProgress(services, "guardian", child)).rejects.toThrow("forbidden");
    } finally {
      await link.set(old.data()!);
    }
  });
  it("rejects inconsistent membership and pending account, family or personal cleanup", async () => {
    const index = db.doc("families/s/memberByUid/adult");
    await index.update({ role: "owner" });
    try {
      await expect(spendingByCategory(services, "adult", scope, month)).rejects.toThrow(
        "forbidden",
      );
    } finally {
      await index.update({ role: "adult" });
    }
    for (const path of ["accountClosures/adult", "familyClosures/s", "financeDepartures/adult"]) {
      const lock = db.doc(path);
      await lock.set({ pending: true });
      try {
        await expect(spendingByCategory(services, "adult", personal, month)).rejects.toThrow(
          "forbidden",
        );
      } finally {
        await lock.delete();
      }
    }
  });
});
