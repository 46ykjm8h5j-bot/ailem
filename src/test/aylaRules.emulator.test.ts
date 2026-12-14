import { readFileSync } from "node:fs";
import { createMockUserToken } from "@firebase/util";
import {
  initializeTestEnvironment,
  type RulesTestEnvironment,
  assertFails,
} from "@firebase/rules-unit-testing";
import {
  WriteBatch,
  doc,
  setDoc,
  writeBatch,
  Timestamp,
  serverTimestamp,
  getDoc,
  type Firestore,
} from "firebase/firestore";
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import { verifyAndConsumeAylaRateLimit } from "@/features/ayla/context.server";
import { fetchAylaMessages, clearAylaHistory } from "@/features/ayla/confirmAction";

const local = vi.hoisted(() => ({ db: null as unknown as Firestore }));
vi.mock("@/integrations/firebase/firebase", () => ({
  get db() {
    return local.db;
  },
  tsToIsoRequired: (v: Timestamp) => v.toDate().toISOString(),
}));
vi.mock("@/features/organizer/functions", () => ({
  organizerAction: vi.fn(),
  readOrganizer: vi.fn(),
}));
vi.mock("../../firebase-applet-config.json", () => ({
  default: { projectId: "demo-ailem-baseline", firestoreDatabaseId: "(default)" },
}));

const projectId = "demo-ailem-baseline";
const host = process.env["FIRESTORE_EMULATOR_HOST"];
const realFetch = globalThis.fetch;
const date = "2026-12-14";
function reserve(uid: string, day = date) {
  return verifyAndConsumeAylaRateLimit({
    familyId: "f",
    uid,
    date: day,
    idToken: createMockUserToken({ sub: uid, email_verified: true }, projectId),
  });
}
describe.skipIf(!host)("Ayla Firestore isolation and concurrency", () => {
  let env: RulesTestEnvironment;
  beforeAll(async () => {
    if (host !== "127.0.0.1:8080") throw Error("Local emulator only");
    env = await initializeTestEnvironment({
      projectId,
      firestore: { host: "127.0.0.1", port: 8080, rules: readFileSync("firestore.rules", "utf8") },
    });
  });
  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      for (const id of ["one", "two", "three", "four"])
        await setDoc(doc(db, "families/f/memberByUid/" + id), {
          status: "active",
          role: "adult",
          member_id: id,
        });
    });
    local.db = env
      .authenticatedContext("one", { email_verified: true })
      .firestore() as unknown as Firestore;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      const prefix = "https://firestore.googleapis.com/v1/projects/" + projectId + "/";
      if (!String(url).startsWith(prefix)) throw Error("Blocked non-emulator URL");
      return realFetch(
        String(url).replace("https://firestore.googleapis.com", "http://" + host),
        init,
      );
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  afterAll(async () => {
    await env?.cleanup();
  });
  it("allows only two of four concurrent family reservations and no detached counter writes", async () => {
    vi.stubEnv("AYLA_FAMILY_DAILY_LIMIT", "2");
    const result = await Promise.allSettled(
      ["one", "two", "three", "four"].map((uid) => reserve(uid)),
    );
    expect(result.filter((x) => x.status === "rejected").map((x) => x.reason.message)).toEqual([
      "rate_limit",
      "rate_limit",
    ]);
    expect((await getDoc(doc(local.db, "families/f/aylaUsage/" + date))).data()?.["count"]).toBe(2);
    await assertFails(
      setDoc(doc(local.db, "families/f/aylaUsage/" + date), {
        count: 3,
        day: date,
        updated_at: serverTimestamp(),
      }),
    );
    await expect(reserve("outside")).rejects.toThrow("forbidden");
  }, 20000);
  it("enforces the user daily limit independently", async () => {
    vi.stubEnv("AYLA_USER_DAILY_LIMIT", "1");
    await reserve("one");
    await expect(reserve("one")).rejects.toThrow("rate_limit");
    await reserve("two");
  });
  it("shares the month cap across dates and serializes concurrent same-user requests", async () => {
    vi.stubEnv("AYLA_USER_MONTHLY_LIMIT", "2");
    vi.stubEnv("AYLA_FAMILY_MONTHLY_LIMIT", "3");
    const first = await Promise.allSettled([reserve("one"), reserve("one"), reserve("one")]);
    expect(first.filter((x) => x.status === "fulfilled")).toHaveLength(2);
    await expect(reserve("one", "2026-12-15")).rejects.toThrow("rate_limit");
    await reserve("two", "2026-12-15");
    await expect(reserve("three", "2026-12-16")).rejects.toThrow("rate_limit");
    expect((await reserve("one", "2027-01-01")).familyCount).toBe(1);
  }, 20000);
  it("retrieves recent and older turns, drains over 400, retries and leaves the peer untouched", async () => {
    const base = "profiles/one/aylaMessages/";
    const peer = "profiles/two/aylaMessages/only";
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore(),
        batch = writeBatch(db);
      for (let i = 0; i < 431; i++)
        batch.set(doc(db, base + "msg" + i), {
          user_id: "one",
          role: "user",
          text: "Salam привет hi merhaba " + i,
          created_at: Timestamp.fromMillis(10000 + Math.floor(i / 2)),
        });
      batch.set(doc(db, peer), { text: "peer" });
      await batch.commit();
    });
    const history = await fetchAylaMessages("one");
    expect(new Set(history.map((m) => m.id)).size).toBe(431);
    expect(history[0]?.id).toBe("msg0");
    expect(history.at(-1)?.text).toBe("Salam привет hi merhaba 430");
    await expect(clearAylaHistory("two")).rejects.toThrow();
    const commit = WriteBatch.prototype.commit;
    const interruption = vi
      .spyOn(WriteBatch.prototype, "commit")
      .mockImplementationOnce(commit)
      .mockRejectedValueOnce(Error("interrupted"));
    try {
      await expect(clearAylaHistory("one")).rejects.toThrow("interrupted");
    } finally {
      interruption.mockRestore();
    }
    expect(await fetchAylaMessages("one")).toHaveLength(231);
    await clearAylaHistory("one");
    await clearAylaHistory("one");
    expect(await fetchAylaMessages("one")).toHaveLength(0);
    const other = env.authenticatedContext("two", { email_verified: true }).firestore();
    expect((await getDoc(doc(other, peer))).exists()).toBe(true);
  }, 30000);
  it("includes legacy totals beyond 200 rows", async () => {
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore(),
        batch = writeBatch(db);
      for (let i = 0; i < 204; i++)
        batch.set(doc(db, "families/f/aylaUsage/user" + i + "_" + date), {
          user_id: "user" + i,
          date,
          count: 1,
        });
      await batch.commit();
    });
    vi.stubEnv("AYLA_FAMILY_MONTHLY_LIMIT", "204");
    await expect(reserve("two", "2026-12-15")).rejects.toThrow("rate_limit");
  });
});
