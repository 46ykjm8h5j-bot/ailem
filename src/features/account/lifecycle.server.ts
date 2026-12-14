import { createHash, randomUUID } from "node:crypto";
import { getApps, initializeApp, getAuth, getFirestore } from "./admin.server.ts";
import { type Auth } from "firebase-admin/auth";
import { type Firestore, type Transaction } from "firebase-admin/firestore";
import { memberships, exportAccount, rows } from "./data.server.ts";
import { eraseFinance, eraseFamily, type Commit } from "./erase.server.ts";

type Services = { auth: Auth; db: Firestore };
export function services(projectId: string, databaseId: string): Services {
  const { FIREBASE_AUTH_EMULATOR_HOST: authHost, FIRESTORE_EMULATOR_HOST: dbHost } = process.env;
  if (authHost || dbHost || projectId.startsWith("demo-")) {
    if (
      projectId !== "demo-ailem-lifecycle" ||
      authHost !== "127.0.0.1:9198" ||
      dbHost !== "127.0.0.1:8180" ||
      databaseId !== "(default)"
    )
      throw Error("Emulator mismatch");
  } else if (process.env["AILEM_LIFECYCLE_PROJECT"] !== projectId || !projectId || !databaseId) {
    throw Error("Lifecycle service disabled");
  }
  const name = "lifecycle-" + projectId;
  const app = getApps().find((a) => a.name === name) ?? initializeApp({ projectId }, name);
  return { auth: getAuth(app), db: getFirestore(app, databaseId) };
}
const digest = (code: string) => createHash("sha256").update(code).digest("hex");
const missing = (e: unknown) =>
  e instanceof Error && "code" in e && e.code === "auth/user-not-found";
const locked = () => new Error("Cleanup busy");

// Only receipt hashes are persisted server-side. A receipt cannot select a UID,
// create a job, authorize export, or fetch any personal data.
async function begin(db: Firestore, uid: string, key: string) {
  const job = db.collection("accountClosures").doc(uid);
  const receipt = db.collection("closureReceipts").doc(key);
  await db.runTransaction(async (tx) => {
    if ((await tx.get(job)).exists || (await tx.get(receipt)).exists) throw locked();
    const profile = await tx.get(db.collection("profiles").doc(uid));
    const family = profile.get("family_id");
    if (typeof family === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(family)) {
      const f = db.collection("families").doc(family);
      const member = (await tx.get(f.collection("memberByUid").doc(uid))).get("member_id");
      if (member && (await tx.get(f.collection("members").doc(member))).get("user_id") === uid) {
        tx.delete(f.collection("memberLocations").doc(member));
        tx.delete(f.collection("locationSettings").doc(member));
      }
    }
    tx.create(job, { pending: true, key });
    tx.create(receipt, { uid });
  });
}

// The rules create this job atomically with departure. Only this worker can
// clear it. Compare update times so a delayed retry cannot touch new records.
export async function finishDeparture(db: Firestore, uid: string) {
  const job = db.collection("financeDepartures").doc(uid);
  const revision = (await job.get()).updateTime;
  if (!revision) return;
  const commit: Commit = async (apply) =>
    db.runTransaction(async (tx) => {
      const current = await tx.get(job);
      if (!current.updateTime?.isEqual(revision)) throw locked();
      apply(tx);
    });
  await eraseFinance(db.collection("profiles").doc(uid), commit);
  await commit((tx) => tx.delete(job));
}

// Each commit checks the lease so a slow, superseded worker cannot replay
// writes after a family has reopened. The scheduled runner uses the same path.
export async function resume({ db, auth }: Services, uid: string) {
  const job = db.collection("accountClosures").doc(uid);
  const lease = randomUUID();
  const key = await db.runTransaction(async (tx) => {
    const data = (await tx.get(job)).data();
    if (!data?.["pending"]) return null;
    if (data["until"] > Date.now()) throw locked();
    tx.update(job, { lease, until: Date.now() + 120000 });
    return data["key"] as string;
  });
  if (!key) return;
  async function guard(tx: Transaction) {
    if ((await tx.get(job)).get("lease") !== lease) throw locked();
  }
  const commit: Commit = async (apply) =>
    db.runTransaction(async (tx) => {
      await guard(tx);
      tx.update(job, { until: Date.now() + 120000 });
      apply(tx);
    });
  try {
    try {
      await auth.updateUser(uid, { disabled: true });
      await auth.revokeRefreshTokens(uid);
    } catch (e) {
      if (!missing(e)) throw e;
    }
    for await (const { family, ids } of memberships(db, uid)) {
      const lock = db.collection("familyClosures").doc(family.id);
      await db.runTransaction(async (tx) => {
        await guard(tx);
        const old = await tx.get(lock);
        if (old.exists && old.get("uid") !== uid) throw locked();
        tx.set(lock, { uid });
      });
      await eraseFamily(db, uid, family.ref, ids, commit, async (candidate) => {
        try {
          const account = await auth.getUser(candidate);
          return account.emailVerified && !account.disabled;
        } catch (error) {
          if (missing(error)) return false;
          throw error;
        }
      });
    }
    const profile = db.collection("profiles").doc(uid);
    await eraseFinance(profile, commit);
    for await (const msg of rows(profile.collection("aylaMessages")))
      await commit((tx) => tx.delete(msg.ref));
    await commit((tx) => {
      tx.delete(db.collection("financeDepartures").doc(uid));
      tx.delete(profile);
      tx.delete(db.collection("user_preferences").doc(uid));
    });
    try {
      await auth.deleteUser(uid);
    } catch (e) {
      if (!missing(e)) throw e;
    }
    await commit((tx) => {
      tx.set(job, { pending: false });
      tx.set(db.collection("closureReceipts").doc(key), { complete: true });
    });
  } catch (e) {
    await db
      .runTransaction(async (tx) => {
        await guard(tx);
        tx.update(job, { until: 0 });
      })
      .catch(() => {});
    throw e;
  }
}

export async function lifecycleRequest(req: Request, configure: () => Services) {
  const reply = (data: unknown, status = 200) =>
    Response.json(data, {
      status,
      headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
    });
  if (req.method !== "POST" || req.headers.get("content-type") !== "application/json")
    return reply({}, 405);
  try {
    const body = await req.json();
    const { action, receipt } = body;
    if (
      !["export", "delete", "resume", "finishDeparture"].includes(action) ||
      Object.keys(body).some((k) => !["action", "receipt"].includes(k))
    )
      return reply({}, 400);
    const { db, auth } = configure();
    if (
      action !== "export" &&
      action !== "finishDeparture" &&
      (typeof receipt !== "string" || !/^[0-9a-f-]{36}$/.test(receipt))
    )
      return reply({}, 400);
    if (action === "resume") {
      const record = await db.collection("closureReceipts").doc(digest(receipt)).get();
      if (!record.exists) return reply({}, 404);
      if (!record.get("complete")) await resume({ db, auth }, record.get("uid"));
      return reply({ complete: true });
    }
    const token = req.headers.get("authorization")?.match(/^Bearer ([^ ]{1,8192})$/)?.[1];
    if (!token) return reply({}, 401);
    const claims = await auth.verifyIdToken(token, true).catch(() => null);
    if (!claims?.email_verified || !claims.uid || claims.uid.includes("/")) return reply({}, 401);
    const user = await auth.getUser(claims.uid);
    if (!user.emailVerified || user.disabled) return reply({}, 403);
    const job = db.collection("accountClosures").doc(user.uid);
    if ((await job.get()).exists) return reply({}, 403);
    if (action === "finishDeparture") {
      // No target accepted from the caller. Only existing, rule-authorized
      // departures requested by this account may be completed.
      for await (const marker of rows(
        db.collection("financeDepartures").where("requestedBy", "==", user.uid),
      ))
        await finishDeparture(db, marker.id);
      return reply({ complete: true });
    }
    if (action === "export") {
      const data = await exportAccount(db, user);
      if ((await job.get()).exists) return reply({}, 403);
      return reply(data);
    }
    const age = Date.now() / 1000 - claims.auth_time;
    if (!Number.isFinite(age) || age < -5 || age > 300) return reply({}, 403);
    await begin(db, user.uid, digest(receipt));
    await resume({ db, auth }, user.uid);
    return reply({ complete: true });
  } catch {
    return reply({}, 503);
  }
}
