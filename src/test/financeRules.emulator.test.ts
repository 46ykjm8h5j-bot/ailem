import { saveMovement, savePlan, setBillPaid } from "@/features/money/financePlans";
import type { BillRow } from "@/features/money/financeModel";
import type { Entry } from "@/features/money/financeTransactions";
import {
  commitEntry,
  listenToMonth,
  type MonthState,
  type FinanceAccess,
  type EntryDraft,
} from "@/features/money/financeTransactions";
import { readFileSync } from "node:fs";
import { vi, afterAll, beforeAll, beforeEach, describe, it, expect } from "vitest";
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  type Firestore,
  collection,
  doc,
  deleteDoc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";

const host = process.env["FIRESTORE_EMULATOR_HOST"];
const txId = "8750d00f-a667-42a8-b52e-bde64c884392";
const billId = "e809ce17-f9b3-47ea-b31e-7688b10ea004";
const goalId = "f8e16095-0691-4699-8da4-fd15237fb79f";
const personal = "profiles/alex";
const family = "families/home";
const tx = "financeTransactions/" + txId;
const goal = "financeGoals/" + goalId;
const bill = "financeBills/" + billId;
const deposit = goal + "/contributions/" + txId;
const budget = "financeBudgets/groceries_2028-02";
const payment = "financeTransactions/bill_" + billId + "_202802";
const stamp = serverTimestamp;
const audit = (scope = "family", actor = "m-alex") => ({
  scope,
  createdBy: actor,
  createdAt: stamp(),
  updatedAt: stamp(),
  version: 1,
});
const line = {
  amountQepik: 990,
  date: "2028-02-29",
  monthKey: "2028-02",
  voided: false,
  voidedBy: null,
  voidedAt: null,
};
const expense = { ...line, type: "expense", title: "Süd", category: "groceries" };
const records = [
  [tx, expense],
  [budget, { category: "groceries", monthKey: "2028-02", limitQepik: 20000 }],
  [
    bill,
    {
      name: "Internet",
      dueDate: "2028-01-31",
      amountQepik: 2600,
      category: "housing",
      recurrence: "monthly",
      archived: false,
    },
  ],
  [goal, { name: "Books", targetQepik: 90000, status: "active" }],
  [deposit, { ...line, kind: "deposit" }],
] as const;
const edit = (version = 2) => ({ version, updatedAt: stamp() });
const voidChange = (by: string, version = 2, voided = true) => ({
  ...edit(version),
  voided,
  voidedAt: stamp(),
  voidedBy: by,
});

describe.skipIf(!host)("Manual finance rules on synthetic accounts", () => {
  let env: RulesTestEnvironment;
  const db = (uid: string) => env.authenticatedContext(uid, { email_verified: true }).firestore();
  const ref = (uid: string, key = tx, base = family) => doc(db(uid), base + "/" + key);
  const read = (uid: string, key = tx, base = family) => getDocFromServer(ref(uid, key, base));
  // A valid movement must now be submitted with its exact progress delta.
  const balance = "financeGoalBalances/" + goalId;
  function pair(
    uid: string,
    base: string,
    fields: Record<string, unknown>,
    savedQepik: number,
    version = 1,
    id = txId,
  ) {
    const s = db(uid),
      batch = writeBatch(s);
    const row = doc(s, base + "/" + goal + "/contributions/" + id);
    if (version === 1 || id !== txId)
      batch.set(row, { ...audit(base === family ? "family" : "personal", "m-" + uid), ...fields });
    else batch.update(row, fields);
    batch.set(doc(s, base + "/" + balance), {
      savedQepik,
      version,
      updatedAt: stamp(),
      contributionId: id,
    });
    return batch.commit();
  }
  const create = (key = tx, fields: Record<string, unknown> = expense, base = family) =>
    setDoc(ref("alex", key, base), {
      ...audit(base === family ? "family" : "personal"),
      ...fields,
    });
  beforeAll(async () => {
    if (host !== "127.0.0.1:8080")
      throw Error("Use bun run test:security with the local demo emulator");
    env = await initializeTestEnvironment({
      projectId: "demo-ailem-finance",
      firestore: { host: "127.0.0.1", port: 8080, rules: readFileSync("firestore.rules", "utf8") },
    });
  }, 30000);
  afterAll(async () => {
    await env?.cleanup();
  });
  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const store = ctx.firestore(),
        batch = writeBatch(store);
      for (const [uid, role] of Object.entries({
        alex: "adult",
        peer: "adult",
        owner: "owner",
        kid: "child",
        teen: "teen",
        outsider: "owner",
      })) {
        const f = uid === "outsider" ? "other" : "home",
          member = "m-" + uid;
        const data = { family_id: f, user_id: uid, status: "active", role };
        batch.set(doc(store, "profiles/" + uid), { id: uid, family_id: f });
        batch.set(doc(store, "families/" + f), { id: f });
        batch.set(doc(store, "families/" + f + "/memberByUid/" + uid), {
          ...data,
          member_id: member,
        });
        batch.set(doc(store, "families/" + f + "/members/" + member), { ...data, id: member });
      }
      await batch.commit();
    });
  });
  it.each(["alex", "owner"])(
    "requires an atomic private cleanup barrier on departure by %s",
    async (actor) => {
      const s = db(actor),
        marker = doc(s, "financeDepartures/alex"),
        member = doc(s, family + "/members/m-alex"),
        index = doc(s, family + "/memberByUid/alex");
      await env.withSecurityRulesDisabled(async (c) => {
        const admin = c.firestore();
        await updateDoc(doc(admin, member.path), {
          created_at: stamp(),
          updated_at: stamp(),
          display_name: "Test",
        });
        await updateDoc(doc(admin, personal), {
          created_at: stamp(),
          updated_at: stamp(),
          display_name: "Test",
          language: "az",
          timezone: "Asia/Baku",
          timezone_initialized: true,
        });
      });
      await assertSucceeds(create(tx, expense, personal));
      await assertSucceeds(create(tx, expense));
      const data = {
        familyId: "home",
        memberId: "m-alex",
        requestedAt: stamp(),
        requestedBy: actor,
      };
      await assertFails(setDoc(marker, data));
      await assertFails(deleteDoc(index));
      await assertFails(updateDoc(member, { status: "removed", updated_at: stamp() }));
      function depart(requestedBy: string) {
        const batch = writeBatch(s);
        batch.update(member, { status: "removed", updated_at: stamp() });
        batch.delete(index);
        for (const name of ["locationSettings", "memberLocations", "guardianByMember"])
          batch.delete(doc(s, family + "/" + name + "/m-alex"));
        batch.set(doc(s, family + "/auditLog/test"), {
          id: "test",
          family_id: "home",
          actor_user_id: actor,
          actor_member_id: "m-" + actor,
          action: "member_removed",
          source: "account",
          target_type: "member",
          target_id: "m-alex",
          detail: actor === "alex" ? "left" : "removed",
          created_at: stamp(),
        });
        batch.set(marker, { ...data, requestedBy });
        if (actor === "alex")
          batch.update(doc(s, personal), { family_id: null, updated_at: stamp() });
        return batch.commit();
      }
      await assertFails(depart("peer"));
      await assertSucceeds(depart(actor));
      await assertFails(getDocFromServer(marker));
      await assertFails(deleteDoc(marker));
      await assertFails(read("alex", tx, personal));
      await assertSucceeds(read("peer", tx));
      // A rejoin before server recovery cannot reveal or recreate private records.
      await env.withSecurityRulesDisabled(async (c) => {
        const admin = c.firestore();
        await updateDoc(doc(admin, personal), { family_id: "home" });
        await setDoc(doc(admin, index.path), {
          status: "active",
          member_id: "m-alex",
          role: "adult",
        });
        await updateDoc(doc(admin, member.path), { status: "active" });
      });
      await assertFails(read("alex", tx, personal));
      await assertFails(create(budget, records[1][1], personal));
    },
  );
  it("keeps every private collection owner-only, including nested contributions", async () => {
    for (const [key, fields] of records) {
      await assertSucceeds(
        key === deposit
          ? pair("alex", personal, fields, line.amountQepik)
          : create(key, fields, personal),
      );
      await assertSucceeds(read("alex", key, personal));
      await assertFails(read("owner", key, personal));
      await assertFails(updateDoc(ref("owner", key, personal), edit()));
    }
    await assertFails(
      setDoc(ref("owner", bill, personal), { ...audit("personal", "m-owner"), ...records[2][1] }),
    );
    await assertFails(
      getDocsFromServer(
        query(collection(db("peer"), personal + "/financeTransactions"), limit(10)),
      ),
    );
    await assertSucceeds(updateDoc(ref("alex", tx, personal), { ...edit(), note: "ok" }));
    await assertFails(deleteDoc(ref("alex", tx, personal)));
    await assertFails(deleteDoc(ref("owner", budget, personal)));
    await assertSucceeds(deleteDoc(ref("alex", budget, personal)));
  }, 20000);
  it("supports verified adults and owners, with bounded month queries", async () => {
    await assertSucceeds(create());
    await assertSucceeds(read("peer"));
    await assertSucceeds(
      setDoc(ref("owner", "financeTransactions/" + goalId), {
        ...audit("family", "m-owner"),
        ...expense,
        type: "income",
      }),
    );
    const rows = collection(db("peer"), family + "/financeTransactions");
    const result = await assertSucceeds(
      getDocsFromServer(
        query(rows, where("monthKey", "==", "2028-02"), orderBy("date", "desc"), limit(1000)),
      ),
    );
    expect(result.size).toBe(2);
    await assertFails(getDocsFromServer(query(rows, limit(1001))));
    await assertFails(getDocsFromServer(rows));
  });
  it.each(["kid", "teen", "outsider"])("denies %s household get, list and create", async (uid) => {
    for (const [key, fields] of records) {
      await assertFails(read(uid, key));
      await assertFails(setDoc(ref(uid, key), { ...audit("family", "m-" + uid), ...fields }));
    }
    await assertFails(
      getDocsFromServer(query(collection(db(uid), family + "/financeTransactions"), limit(10))),
    );
  });
  it("denies anonymous, unverified, arbitrary roots and cross-family access", async () => {
    await assertFails(
      getDocFromServer(doc(env.unauthenticatedContext().firestore(), family + "/" + tx)),
    );
    await assertFails(
      getDocFromServer(
        doc(
          env.authenticatedContext("alex", { email_verified: false }).firestore(),
          personal + "/" + tx,
        ),
      ),
    );
    await assertFails(create(tx, expense, "arbitrary/alex"));
    await assertFails(read("alex", tx, "families/other"));
    await assertFails(setDoc(ref("alex", tx, "families/other"), { ...audit(), ...expense }));
  });
  it("denies forged actors, scope, metadata, missing fields and out-of-schema writes", async () => {
    for (const patch of [
      { createdBy: "alex" },
      { createdBy: "m-owner" },
      { createdAt: Timestamp.fromMillis(1) },
      { updatedAt: Timestamp.fromMillis(1) },
      { scope: "personal" },
      { version: 2 },
      { voided: true },
      { voidedBy: "m-alex" },
      { id: txId },
      { title: "" },
      { title: "a".repeat(81) },
      { note: "n".repeat(301) },
      { category: "invalid" },
      { type: "transfer" },
    ]) {
      await assertFails(create(tx, { ...expense, ...patch }));
    }
    const { voidedAt, ...incomplete } = expense;
    await assertFails(create(tx, incomplete));
    await assertFails(create(tx, { ...expense, createdBy: "alex" }, personal));
    await assertFails(create("financeTransactions/not-a-uuid"));
  });
  it("rejects invalid dates, mismatched month keys, non-integer and oversized amounts", async () => {
    for (const amountQepik of [0, -1, 0.5, 10000000001, "500"]) {
      await assertFails(create(tx, { ...expense, amountQepik }));
    }
    for (const date of [
      "2027-02-29",
      "1900-02-29",
      "2028-04-31",
      "2028-00-04",
      "2028-13-20",
      "2028-05-00",
      "2028-01-32",
      "2028-2-1",
    ]) {
      await assertFails(create(tx, { ...expense, date, monthKey: date.slice(0, 7) }));
    }
    await assertFails(create(tx, { ...expense, monthKey: "2027-02" }));
    await assertSucceeds(create(tx, { ...expense, amountQepik: 10000000000 }));
    await assertSucceeds(
      updateDoc(ref("alex"), {
        ...edit(),
        date: "2000-02-29",
        monthKey: "2000-02",
        amountQepik: 1,
      }),
    );
  });
  it("rejects replay and stale, skipped or forged updates", async () => {
    await assertSucceeds(create());
    await assertFails(create());
    for (const patch of [
      { version: 1 },
      { version: 3 },
      { version: 2.1 },
      { createdBy: "m-peer" },
      { createdAt: stamp() },
      { updatedAt: Timestamp.fromMillis(1) },
      { scope: "personal" },
      { voided: true },
      { voidedAt: stamp() },
      { voidedBy: "m-owner" },
      { voided: true, voidedBy: "m-peer", voidedAt: stamp() },
    ]) {
      await assertFails(updateDoc(ref("alex"), { ...edit(), ...patch }));
    }
    const race = await Promise.allSettled(
      ["alex", "owner"].map((user) => updateDoc(ref(user), { ...edit(), title: user })),
    );
    expect(race.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await read("peer")).get("version")).toBe(2);
    await assertFails(updateDoc(ref("owner"), edit()));
  });
  it("permits creator and owner edits, voids and restores with attribution only", async () => {
    await create();
    await assertFails(updateDoc(ref("peer"), { ...edit(), amountQepik: 1 }));
    await assertFails(updateDoc(ref("peer"), voidChange("m-peer")));
    await assertSucceeds(updateDoc(ref("alex"), { ...edit(), amountQepik: 1 }));
    await assertSucceeds(updateDoc(ref("owner"), voidChange("m-owner", 3)));
    await assertFails(updateDoc(ref("alex"), { ...edit(4), voided: false }));
    await assertSucceeds(updateDoc(ref("alex"), voidChange("m-alex", 4, false)));
    expect((await read("alex")).get("voidedBy")).toBe("m-alex");
    for (const user of ["alex", "owner"]) await assertFails(deleteDoc(ref(user)));
  });
  it("allows one deterministic budget per category/month and limits deletion", async () => {
    const fields = records[1][1];
    await assertFails(create(budget, { ...fields, limitQepik: 0 }));
    await assertFails(create(budget, { ...fields, category: "housing" }));
    await assertSucceeds(create(budget, fields));
    await assertFails(create(budget, fields));
    await assertFails(deleteDoc(ref("peer", budget)));
    await assertFails(updateDoc(ref("peer", budget), { ...edit(), limitQepik: 2 }));
    await assertSucceeds(updateDoc(ref("owner", budget), { ...edit(), limitQepik: 2 }));
    await assertSucceeds(deleteDoc(ref("owner", budget)));
  });
  it("binds the payment to one existing bill in the same scope and month", async () => {
    const linked = { ...expense, billId };
    await assertFails(create(payment, linked));
    await assertSucceeds(create(bill, records[2][1], personal));
    await assertFails(create(payment, linked));
    await assertSucceeds(create(payment, linked, personal));
    await assertSucceeds(create(bill, records[2][1]));
    await assertFails(create(tx, linked));
    await assertFails(create(payment, expense));
    await assertFails(create(payment, { ...linked, type: "income" }));
    await assertFails(create(payment.replace("202802", "202803"), linked));
    await assertFails(
      create(payment.replace("202802", "202712"), {
        ...linked,
        date: "2027-12-31",
        monthKey: "2027-12",
      }),
    );
    await assertSucceeds(create(payment, linked));
    await assertFails(create(payment, linked));
    await assertFails(
      updateDoc(ref("alex", payment), { ...edit(), monthKey: "2028-03", date: "2028-03-01" }),
    );
    await assertSucceeds(updateDoc(ref("alex", payment), voidChange("m-alex")));
    await assertSucceeds(
      updateDoc(ref("owner", payment), { ...voidChange("m-owner", 3, false), amountQepik: 5050 }),
    );
    await assertFails(deleteDoc(ref("owner", bill)));
  });
  it("rejects invalid occurrences, archived bills and hard deletes", async () => {
    await assertSucceeds(create(bill, { ...records[2][1], recurrence: "none" }));
    await assertFails(create(payment, { ...expense, billId }));
    await assertSucceeds(updateDoc(ref("owner", bill), { ...edit(), recurrence: "yearly" }));
    await assertFails(create(payment, { ...expense, billId }));
    await assertSucceeds(
      updateDoc(ref("alex", bill), { ...edit(3), recurrence: "monthly", archived: true }),
    );
    await assertFails(create(payment, { ...expense, billId }));
    await assertFails(deleteDoc(ref("alex", bill)));
  });
  it("checks goal references and protects contribution amounts, ownership and lifecycle", async () => {
    const fields = records[4][1];
    await assertFails(create(deposit, fields));
    await assertFails(create(tx, { ...expense, goalId }));
    await assertFails(create(goal, { ...records[3][1], targetQepik: 0 }));
    await assertSucceeds(create(goal, records[3][1]));
    await assertFails(create(deposit, { ...fields, amountQepik: 0 }));
    await assertFails(create(deposit, { ...fields, monthKey: "2027-07" }));
    await assertFails(create(deposit, fields));
    await assertFails(pair("alex", family, { ...fields, monthKey: "2027-07" }, line.amountQepik));
    await assertFails(pair("alex", family, { ...fields, amountQepik: 0 }, 0));
    await assertSucceeds(pair("alex", family, fields, line.amountQepik));
    await assertFails(create(deposit, fields));
    await assertFails(updateDoc(ref("peer", deposit), voidChange("m-peer")));
    await assertFails(pair("peer", family, voidChange("m-peer"), 0, 2));
    await assertSucceeds(pair("owner", family, voidChange("m-owner"), 0, 2));
    await assertSucceeds(pair("alex", family, voidChange("m-alex", 3, false), line.amountQepik, 3));
    await assertFails(deleteDoc(ref("owner", deposit)));
    await assertFails(deleteDoc(ref("owner", goal)));
    await assertSucceeds(updateDoc(ref("alex", goal), { ...edit(), status: "closed" }));
    await assertFails(create(goal + "/contributions/" + billId, fields));
    await assertFails(pair("alex", family, fields, 2 * line.amountQepik, 4, billId));
  });
  it.each(["index", "member", "role", "closing", "familyClosing"])(
    "checks live access on every read and write after %s changes",
    async (change) => {
      const target = ref("alex");
      await create();
      await assertSucceeds(getDocFromServer(target));
      await env.withSecurityRulesDisabled(async (ctx) => {
        const s = ctx.firestore();
        if (change === "index") await deleteDoc(doc(s, family + "/memberByUid/alex"));
        if (change === "member")
          await updateDoc(doc(s, family + "/members/m-alex"), { status: "removed" });
        if (change === "role")
          await updateDoc(doc(s, family + "/memberByUid/alex"), { role: "teen" });
        if (change === "closing")
          await setDoc(doc(s, "accountClosures/alex"), { status: "closing" });
        if (change === "familyClosing")
          await setDoc(doc(s, "familyClosures/home"), { status: "closing" });
      });
      await assertFails(getDocFromServer(target));
      await assertFails(updateDoc(target, { ...edit(), amountQepik: 55 }));
      await assertFails(create(budget, records[1][1]));
      await assertFails(read("alex", tx, personal));
    },
  );
  it("isolates equal document IDs across scopes and preserves the other scope on void", async () => {
    await assertSucceeds(create(tx, expense, personal));
    await assertSucceeds(create(tx, { ...expense, amountQepik: 1200 }));
    await assertSucceeds(updateDoc(ref("alex", tx, personal), voidChange("m-alex")));
    expect((await read("alex", tx, personal)).get("voided")).toBe(true);
    const shared = await read("owner");
    expect(shared.get("voided")).toBe(false);
    expect(shared.get("amountQepik")).toBe(1200);
  });
  it("accepts only one simultaneous create with a shared UUID or payment key", async () => {
    await create(bill, records[2][1]);
    for (const [path, payload] of [
      [tx, expense],
      [payment, { ...expense, billId }],
    ] as const) {
      const writes = await Promise.allSettled([create(path, payload), create(path, payload)]);
      expect(writes.filter((w) => w.status === "fulfilled")).toHaveLength(1);
      expect((await read("peer", path)).get("version")).toBe(1);
    }
  });
  it("validates single-digit days and rejects a non-owner changing another adult's goal or bill", async () => {
    await assertSucceeds(create(tx, { ...expense, date: "2028-02-08" }));
    await assertSucceeds(create(goal, records[3][1]));
    await assertSucceeds(create(bill, records[2][1]));
    await assertFails(updateDoc(ref("peer", bill), { ...edit(), archived: true }));
    await assertFails(updateDoc(ref("peer", goal), { ...edit(), status: "closed" }));
    await assertSucceeds(updateDoc(ref("owner", bill), { ...edit(), name: "Wi-Fi" }));
    await assertSucceeds(updateDoc(ref("owner", goal), { ...edit(), status: "closed" }));
  });
  it("allows adult contributions to a shared goal without granting edit rights over others' contributions", async () => {
    await create(goal, records[3][1]);
    await assertSucceeds(pair("peer", family, records[4][1], line.amountQepik));
    await assertFails(updateDoc(ref("alex", deposit), voidChange("m-alex")));
    await assertFails(pair("alex", family, voidChange("m-alex"), 0, 2));
    await assertSucceeds(pair("peer", family, voidChange("m-peer"), 0, 2));
    await assertFails(
      setDoc(ref("peer", goal + "/contributions/" + billId), { ...audit(), ...records[4][1] }),
    );
  });
  it("rejects forged progress, detached updates, wrong signs, replay, overdrafts and deletion", async () => {
    await create(goal, records[3][1]);
    await assertFails(pair("alex", family, records[4][1], 5000));
    await assertFails(pair("alex", family, { ...records[4][1], kind: "withdrawal" }, -990));
    await assertSucceeds(pair("alex", family, records[4][1], 990));
    await assertFails(updateDoc(ref("alex", balance), { savedQepik: 1980, ...edit() }));
    await assertFails(pair("alex", family, voidChange("m-alex"), 990, 2));
    await assertFails(
      pair(
        "alex",
        family,
        { ...records[4][1], kind: "withdrawal", amountQepik: 1000 },
        -10,
        2,
        billId,
      ),
    );
    await assertFails(deleteDoc(ref("owner", balance)));
    await assertFails(read("kid", balance));
    await assertFails(read("outsider", balance));
    expect((await read("alex", balance)).get("savedQepik")).toBe(990);
  });
  describe("signed-in transaction repository", () => {
    const store = (uid = "alex") => db(uid) as unknown as Firestore;
    const alex: FinanceAccess = {
      scope: "family",
      uid: "alex",
      memberId: "m-alex",
      role: "adult",
      familyId: "home",
    };
    const mine: FinanceAccess = { ...alex, scope: "personal" };
    const peer: FinanceAccess = { ...alex, uid: "peer", memberId: "m-peer" };
    const owner: FinanceAccess = { ...alex, uid: "owner", memberId: "m-owner", role: "owner" };
    const draft: EntryDraft = {
      type: "expense",
      date: "2028-02-29",
      title: "  Market  ",
      category: "groceries",
      note: "Çörək • хлеб",
      amountQepik: 901,
    };
    const add = { kind: "create", id: txId, draft } as const;
    function watch(a: FinanceAccess, month = "2028-02") {
      let state: MonthState = { status: "loading" };
      const stop = listenToMonth(store(a.uid), a, month, (value) => {
        state = value;
      });
      return {
        stop,
        latest: () => state,
        expectMonth: (total: number, count: number) =>
          vi.waitFor(
            () =>
              expect(state).toMatchObject({
                status: "ready",
                totals: { recordedQepik: total, documents: count },
              }),
            { timeout: 5000 },
          ),
      };
    }
    const newGoal = {
      collection: "financeGoals",
      id: goalId,
      fields: records[3][1],
      version: 0,
    } as const;
    const newBill = {
      collection: "financeBills",
      id: billId,
      fields: records[2][1],
      version: 0,
    } as const;
    const movement = {
      action: "save",
      goalId,
      id: txId,
      version: 0,
      fields: { date: "2028-02-06", kind: "deposit", amountQepik: 1000 },
    } as const;
    it("shares the monthly cap across plans, balances, movements and transactions, skipping expired one-offs", async () => {
      const s = store();
      await savePlan(s, alex, newGoal);
      await saveMovement(s, alex, movement);
      await savePlan(s, alex, newBill);
      await savePlan(s, alex, {
        ...newBill,
        id: goalId,
        fields: { ...newBill.fields, recurrence: "none" },
      });
      await savePlan(s, alex, {
        ...newBill,
        id: txId,
        fields: { ...newBill.fields, dueDate: "2028-02-01", recurrence: "none" },
      });
      await savePlan(s, alex, {
        collection: "financeBudgets",
        id: "groceries_2028-02",
        version: 0,
        fields: records[1][1],
      });
      await env.withSecurityRulesDisabled(async (ctx) => {
        const seed = ctx.firestore();
        for (let page = 0; page < 2; page++) {
          const batch = writeBatch(seed);
          for (let n = 0; n < 500; n++)
            batch.set(doc(seed, family + "/financeTransactions/" + crypto.randomUUID()), {
              ...audit(),
              ...expense,
            });
          await batch.commit();
        }
      });
      const live = watch(peer);
      try {
        await vi.waitFor(
          () =>
            expect(live.latest()).toMatchObject({
              status: "ready",
              totals: { capReached: true, documents: 995 },
            }),
          { timeout: 8000 },
        );
        const state = live.latest();
        if (state.status !== "ready") throw Error("expected live view");
        expect(state.rows).toHaveLength(994);
        expect(state.plans.bills.map((b) => b.id).sort()).toEqual([txId, billId].sort());
        expect(state.plans.contributions).toHaveLength(1);
        expect(state.plans.goals[0]?.savedQepik).toBe(1000);
      } finally {
        live.stop();
      }
    }, 25000);
    it("upserts a category budget with version checks and creator-only removal or owner override", async () => {
      const s = store(),
        initial = {
          collection: "financeBudgets",
          id: "groceries_2028-02",
          version: 0,
          fields: records[1][1],
        } as const;
      await savePlan(s, alex, initial);
      await savePlan(s, alex, initial);
      const edit = { ...initial, version: 1, fields: { ...initial.fields, limitQepik: 3456 } };
      await expect(savePlan(store("peer"), peer, edit)).rejects.toThrow("denied");
      await savePlan(store("owner"), owner, edit);
      await expect(savePlan(s, alex, edit)).rejects.toThrow("conflict");
      expect((await read("alex", budget)).get("limitQepik")).toBe(3456);
      await savePlan(s, alex, { ...initial, fields: null, version: 2 });
      expect((await read("owner", budget)).exists()).toBe(false);
    });
    it("records one clamped expense on concurrent pay, voids it, restores with correction, and archives", async () => {
      const s = store(),
        live = watch(mine);
      try {
        await savePlan(s, mine, newBill);
        const billRow = { ...(await read("alex", bill, personal)).data(), id: billId } as BillRow;
        const pay = () => setBillPaid(s, mine, billRow, "2028-02", undefined, true, 2600);
        await Promise.all([pay(), pay()]);
        await live.expectMonth(-2600, 1);
        const entry = async () =>
          ({
            ...(await read("alex", payment, personal)).data(),
            id: payment.split("/")[1],
          }) as Entry;
        expect((await entry()).date).toBe("2028-02-29");
        await setBillPaid(s, mine, billRow, "2028-02", await entry(), false, 2600);
        await live.expectMonth(0, 1);
        await expect(pay()).rejects.toThrow("conflict");
        await setBillPaid(s, mine, billRow, "2028-02", await entry(), true, 2450);
        await live.expectMonth(-2450, 1);
        await savePlan(s, mine, {
          ...newBill,
          version: 1,
          fields: { ...newBill.fields, archived: true },
        });
        await expect(
          setBillPaid(s, mine, billRow, "2028-03", undefined, true, 2600),
        ).rejects.toThrow("conflict");
      } finally {
        live.stop();
      }
    }, 20000);
    it("isolates lifetime goal progress from monthly net and preserves spending through corrections", async () => {
      const s = store();
      await savePlan(s, alex, newGoal);
      await commitEntry(s, alex, add);
      const live = watch(peer),
        march = watch(peer, "2028-03");
      const check = async (net: number, saved: number) =>
        vi.waitFor(
          () => {
            expect(live.latest()).toMatchObject({
              status: "ready",
              totals: {
                recordedQepik: -901,
                expensesQepik: 901,
                incomeQepik: 0,
                setAsideQepik: net,
              },
              plans: { goals: [{ savedQepik: saved }] },
            });
          },
          { timeout: 5000 },
        );
      try {
        await saveMovement(s, alex, movement);
        await saveMovement(s, alex, movement);
        await check(1000, 1000);
        const withdraw = {
          ...movement,
          id: billId,
          fields: { date: "2028-03-01", amountQepik: 700, kind: "withdrawal" },
        } as const;
        await saveMovement(store("peer"), peer, withdraw);
        await check(1000, 300);
        await vi.waitFor(
          () =>
            expect(march.latest()).toMatchObject({
              status: "ready",
              totals: { setAsideQepik: -700, recordedQepik: 0, availableQepik: 700 },
            }),
          { timeout: 5000 },
        );
        await expect(
          saveMovement(s, alex, { ...movement, action: "void", version: 1 }),
        ).rejects.toThrow("insufficient");
        await saveMovement(s, alex, {
          ...movement,
          version: 1,
          fields: { ...movement.fields, amountQepik: 800 },
        });
        await check(800, 100);
        await saveMovement(store("owner"), owner, { ...withdraw, version: 1, action: "void" });
        await check(800, 800);
        await saveMovement(store("peer"), peer, { ...withdraw, version: 2, action: "restore" });
        await check(800, 100);
        await savePlan(s, alex, {
          ...newGoal,
          version: 1,
          fields: { ...newGoal.fields, status: "closed" },
        });
        await expect(saveMovement(s, alex, { ...movement, id: goalId })).rejects.toThrow(
          "conflict",
        );
        await check(800, 100);
      } finally {
        live.stop();
        march.stop();
      }
    }, 25000);
    it("serializes competing withdrawals and rejects the unaffordable second one", async () => {
      const s = store();
      await savePlan(s, mine, newGoal);
      await saveMovement(s, mine, movement);
      const result = await Promise.allSettled(
        [goalId, billId].map((id) =>
          saveMovement(s, mine, {
            ...movement,
            id,
            fields: { ...movement.fields, kind: "withdrawal", amountQepik: 700 },
          }),
        ),
      );
      expect(result.filter((x) => x.status === "fulfilled")).toHaveLength(1);
      expect(result.find((x) => x.status === "rejected")?.reason.message).toBe("insufficient");
      expect((await read("alex", balance, personal)).get("savedQepik")).toBe(300);
      await assertFails(read("owner", balance, personal));
    }, 20000);
    it("reuses a UUID across an ambiguous retry and never overwrites a changed entry", async () => {
      const s = store();
      await commitEntry(s, mine, add);
      await commitEntry(s, mine, add);
      const row = await read("alex", tx, personal);
      expect(row.data()).toMatchObject({
        title: "Market",
        scope: "personal",
        note: draft.note,
        createdBy: "m-alex",
        version: 1,
        monthKey: "2028-02",
        amountQepik: 901,
      });
      await expect(
        commitEntry(s, mine, { ...add, draft: { ...draft, amountQepik: 902 } }),
      ).rejects.toThrow("conflict");
      expect((await read("alex")).exists()).toBe(false);
    });
    it("streams authorised household totals through void and restore without mixing personal entries", async () => {
      const live = watch(peer),
        privateView = watch(mine);
      try {
        await commitEntry(store(), alex, add);
        await commitEntry(store(), mine, {
          ...add,
          draft: { ...draft, type: "income", amountQepik: 3500 },
        });
        await live.expectMonth(-901, 1);
        await privateView.expectMonth(3500, 1);
        await expect(
          commitEntry(store("peer"), peer, { kind: "void", id: txId, version: 1 }),
        ).rejects.toThrow("denied");
        await commitEntry(store("owner"), owner, { kind: "void", id: txId, version: 1 });
        await live.expectMonth(0, 1);
        expect((await read("alex")).get("voidedBy")).toBe("m-owner");
        await commitEntry(store(), alex, { kind: "restore", id: txId, version: 2 });
        await live.expectMonth(-901, 1);
        await privateView.expectMonth(3500, 1);
      } finally {
        live.stop();
        privateView.stop();
      }
    }, 20000);
    it("compares only the prior month in the selected scope and tracks voids and restores", async () => {
      await commitEntry(store(), alex, add);
      await commitEntry(store(), mine, add);
      const live = watch(peer, "2028-03");
      const previous = async (n: number) =>
        vi.waitFor(
          () =>
            expect(live.latest()).toMatchObject({
              status: "ready",
              previous: { expensesQepik: n, capReached: false },
              totals: { expensesQepik: 0 },
            }),
          { timeout: 6000 },
        );
      try {
        await previous(901);
        await commitEntry(store(), alex, { kind: "void", id: txId, version: 1 });
        await previous(0);
        await commitEntry(store(), alex, { kind: "restore", id: txId, version: 2 });
        await previous(901);
      } finally {
        live.stop();
      }
    }, 20000);
    it("moves a corrected entry between months and rejects the stale editor", async () => {
      const feb = watch(alex),
        mar = watch(peer, "2028-03");
      try {
        await commitEntry(store(), alex, add);
        await feb.expectMonth(-901, 1);
        await mar.expectMonth(0, 0);
        const update = {
          kind: "edit",
          version: 1,
          id: txId,
          draft: { ...draft, type: "income", date: "2028-03-01", amountQepik: 2500 },
        } as const;
        await commitEntry(store("owner"), owner, update);
        await feb.expectMonth(0, 0);
        await mar.expectMonth(2500, 1);
        await expect(commitEntry(store(), alex, { ...update, draft })).rejects.toThrow("conflict");
        expect((await read("peer")).data()).toMatchObject({
          createdBy: "m-alex",
          version: 2,
          date: "2028-03-01",
          monthKey: "2028-03",
        });
      } finally {
        feb.stop();
        mar.stop();
      }
    }, 20000);
    it("clears the live query on revocation and rejects the stale writer", async () => {
      const live = watch(alex);
      try {
        await commitEntry(store(), alex, add);
        await live.expectMonth(-901, 1);
        await env.withSecurityRulesDisabled(async (ctx) =>
          deleteDoc(doc(ctx.firestore(), family + "/memberByUid/alex")),
        );
        await commitEntry(store("owner"), owner, { kind: "void", version: 1, id: txId });
        await vi.waitFor(() => expect(live.latest()).toEqual({ status: "denied" }), {
          timeout: 5000,
        });
        await assertFails(commitEntry(store(), alex, { kind: "restore", version: 2, id: txId }));
      } finally {
        live.stop();
      }
    }, 15000);
    it("rejects invalid drafts before writing", async () => {
      const s = store();
      for (const invalid of [
        { title: "   " },
        { title: "t".repeat(81) },
        { note: "n".repeat(301) },
        { date: "2028-02-30" },
        { amountQepik: 0 },
        { amountQepik: 2.25 },
        { amountQepik: 10000000001 },
      ]) {
        await expect(
          commitEntry(s, mine, { ...add, draft: { ...draft, ...invalid } }),
        ).rejects.toThrow();
      }
      expect((await read("alex", tx, personal)).exists()).toBe(false);
    });
  });
});
