import { readFileSync } from "node:fs";
import { describe, it, beforeAll, beforeEach, afterAll, expect, vi } from "vitest";
import {
  assertFails as deny,
  assertSucceeds as allow,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  doc,
  collection,
  query,
  where,
  getDocs,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp as now,
  Timestamp,
  and,
  or,
} from "firebase/firestore";

const synthetic = vi.hoisted(() => ({ db: null as unknown, uid: "" }));
vi.mock("@/integrations/firebase/firebase", () => ({
  get db() {
    return synthetic.db;
  },
  auth: {
    authStateReady: async () => {},
    get currentUser() {
      return { uid: synthetic.uid };
    },
  },
  tsToIso: (v?: Timestamp) => v?.toDate().toISOString() ?? null,
  tsToIsoRequired: (v: Timestamp) => v.toDate().toISOString(),
  OperationType: {},
  handleFirestoreError: (err: unknown) => {
    throw err;
  },
}));
vi.mock("@/features/safety/api", () => ({
  notifyPlaceCheckApi: async () => {
    throw Error("Unexpected external call");
  },
}));
import { readMap, setSharing, sendLocation } from "@/features/location/location.functions";
import { authorizeLocation, readAuthorization, stampKey } from "@/features/location/consent";

const host = process.env["FIRESTORE_EMULATOR_HOST"];
describe.skipIf(!host)("Location consent", () => {
  let env: RulesTestEnvironment;
  const roles = {
    kid: "child",
    teen: "teen",
    guardian: "adult",
    adult: "adult",
    owner: "owner",
    outside: "adult",
  };
  type Actor = keyof typeof roles;
  const client = (m: Actor) => env.authenticatedContext(m, { email_verified: true }).firestore();
  const clients = {} as Record<Actor, ReturnType<typeof client>>;
  const ref = (a: Actor, path: string) => doc(clients[a], "families/f/" + path);
  const proof = (m: Actor) => ({
    guardian_id: "guardian",
    guardian_uid: "guardian",
    youth_uid: m,
    assignment_at: Timestamp.fromMillis(1000),
    verified_at: Timestamp.fromMillis(2000),
  });
  const setting = (m: Actor) => ({
    member_id: m,
    user_id: m,
    family_id: "f",
    state: "sharing",
    history_enabled: true,
    audience: "guardians",
    created_at: now(),
    updated_at: now(),
  });
  const point = (m: Actor) => ({
    member_id: m,
    user_id: m,
    family_id: "f",
    lat: 0,
    lng: 0,
    accuracy_m: 5,
    audience: "guardians",
    updated_at: now(),
  });
  const trip = (m: Actor) => ({
    id: m,
    member_id: m,
    user_id: m,
    family_id: "f",
    status: "active",
    started_at: "2026-12-13T00:00:00Z",
    start_lat: 0,
    start_lng: 0,
    distance_m: 0,
    max_speed_mps: 0,
    audience: "guardians",
    created_at: now(),
  });
  const grant = (m: Actor) =>
    setDoc(ref("guardian", "locationGrants/" + m), {
      guardian_id: "guardian",
      verified_at: proof(m).verified_at,
      granted_at: now(),
    });
  const revoke = (m: Actor) =>
    writeBatch(clients.guardian)
      .delete(ref("guardian", "locationGrants/" + m))
      .delete(ref("guardian", "memberLocations/" + m))
      .commit();
  const stamp = async (m: Actor) =>
    (await getDoc(ref(m, "locationSettings/" + m))).get("updated_at") as Timestamp;
  async function activate(m: Actor) {
    await allow(grant(m));
    const grant_at = (await getDoc(ref(m, "locationGrants/" + m))).get("granted_at") as Timestamp;
    await allow(setDoc(ref(m, "locationSettings/" + m), { ...setting(m), grant_at }));
    const sharing_at = await stamp(m);
    await allow(setDoc(ref(m, "memberLocations/" + m), { ...point(m), sharing_at }));
    return sharing_at;
  }
  beforeAll(async () => {
    if (host !== "127.0.0.1:8080") throw Error("Local emulator required");
    env = await initializeTestEnvironment({
      projectId: "demo-ailem-location",
      firestore: { host: "127.0.0.1", port: 8080, rules: readFileSync("firestore.rules", "utf8") },
    });
  }, 20000);
  afterAll(async () => env?.cleanup());
  beforeEach(async () => {
    await env.clearFirestore();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore(),
        batch = writeBatch(db);
      for (const m of Object.keys(roles) as Actor[]) {
        clients[m] = client(m);
        batch.set(doc(db, "profiles/" + m), { family_id: "f" });
        const f = m === "outside" ? "g" : "f";
        const base = { status: "active", role: roles[m], user_id: m, family_id: f };
        batch.set(doc(db, "families/" + f + "/memberByUid/" + m), { ...base, member_id: m });
        batch.set(doc(db, "families/" + f + "/members/" + m), { ...base, id: m });
      }
      for (const m of ["kid", "teen"] as const) {
        batch.set(doc(db, "families/f/guardians/guardian_" + m), {
          guardian_member_id: "guardian",
          assigned_by: "owner",
          child_member_id: m,
          created_at: proof(m).assignment_at,
        });
        batch.set(doc(db, "families/f/locationVerifications/" + m), proof(m));
      }
      await batch.commit();
    });
  });
  it("uses the app grant, map, activation, publication and revocation paths", async () => {
    function signIn(m: Actor) {
      synthetic.uid = m;
      synthetic.db = clients[m];
    }
    signIn("guardian");
    await authorizeLocation("f", await readAuthorization("f", "kid"));
    signIn("kid");
    const pair = await readAuthorization("f", "kid");
    const map = await readMap();
    expect(map.ok && map.settings.state).toBe("off");
    expect(map.ok && map.viewers).toEqual(["guardian"]);
    const activation = await setSharing({ state: "sharing", grantKey: stampKey(pair.grantedAt) });
    expect(activation.ok).toBe(true);
    const fix = { lat: 1, lng: 2, accuracy: 5 };
    expect(await sendLocation(fix)).toEqual({ ok: false });
    expect(await sendLocation({ ...fix, session: activation.session })).toEqual({ ok: true });
    signIn("owner");
    const owner = await readMap();
    expect(owner.ok && owner.members.find((m) => m.id === "kid")?.lat).toBeNull();
    signIn("guardian");
    const guardian = await readMap();
    expect(guardian.ok && guardian.members.find((m) => m.id === "kid")?.lat).toBe(1);
    await authorizeLocation("f", await readAuthorization("f", "kid"));
    signIn("kid");
    const revoked = await readMap();
    expect(revoked.ok && revoked.revoked).toBe(true);
    expect(revoked.ok && revoked.settings.state).toBe("off");
    expect((await getDoc(ref("kid", "memberLocations/kid"))).exists()).toBe(false);
  });
  it("does not accept a renewed assignment as the old proof", async () => {
    const sharing_at = await activate("teen");
    await env.withSecurityRulesDisabled(async (c) =>
      updateDoc(doc(c.firestore(), "families/f/guardians/guardian_teen"), { created_at: now() }),
    );
    await deny(getDoc(ref("guardian", "memberLocations/teen")));
    await deny(setDoc(ref("teen", "memberLocations/teen"), { ...point("teen"), sharing_at }));
    await deny(grant("teen"));
  });
  it("rejects unverified guardians and denies unauthorized history", async () => {
    const unverified = env.authenticatedContext("guardian", { email_verified: false }).firestore();
    await deny(
      setDoc(doc(unverified, "families/f/locationGrants/kid"), {
        guardian_id: "guardian",
        verified_at: proof("kid").verified_at,
        granted_at: now(),
      }),
    );
    const sharing_at = await activate("kid");
    await deny(getDoc(doc(unverified, "families/f/memberLocations/kid")));
    await deny(
      getDocs(
        query(
          collection(clients.adult, "families/f/trips"),
          where("member_id", "==", "kid"),
          where("audience", "==", "guardians"),
          where("sharing_at", "==", sharing_at),
        ),
      ),
    );
    await allow(
      writeBatch(clients.kid)
        .delete(ref("kid", "memberLocations/kid"))
        .update(ref("kid", "locationSettings/kid"), { history_enabled: false, updated_at: now() })
        .commit(),
    );
    await deny(setDoc(ref("kid", "trips/kid"), { ...trip("kid"), sharing_at: await stamp("kid") }));
  });
  it("honors adult audience changes without leaving a stale point", async () => {
    const a = "adult",
      p = ref(a, "memberLocations/adult"),
      s = ref(a, "locationSettings/adult");
    await allow(setDoc(s, { ...setting(a), audience: "family" }));
    await allow(setDoc(p, { ...point(a), audience: "family" }));
    await allow(getDoc(ref("owner", "memberLocations/adult")));
    await deny(updateDoc(s, { audience: "guardians", updated_at: now() }));
    await allow(
      writeBatch(clients.adult)
        .update(s, { audience: "guardians", updated_at: now() })
        .update(p, { audience: "guardians", updated_at: now() })
        .commit(),
    );
    await deny(getDoc(ref("owner", "memberLocations/adult")));
    await allow(
      writeBatch(clients.adult).delete(p).update(s, { state: "off", updated_at: now() }).commit(),
    );
    await deny(setDoc(p, point(a)));
  });
  for (const m of ["kid", "teen"] as const) {
    it(m + " requires proof, guardian grant and separate youth activation", async () => {
      await deny(setDoc(ref(m, "locationSettings/" + m), setting(m)));
      await deny(setDoc(ref(m, "memberLocations/" + m), point(m)));
      await deny(setDoc(ref("owner", "locationVerifications/" + m), proof(m)));
      await deny(
        setDoc(ref(m, "locationGrants/" + m), {
          guardian_id: "guardian",
          verified_at: proof(m).verified_at,
          granted_at: now(),
        }),
      );
      await allow(grant(m));
      await deny(setDoc(ref("guardian", "locationSettings/" + m), setting(m)));
      await deny(setDoc(ref(m, "memberLocations/" + m), point(m)));
      await env.withSecurityRulesDisabled(async (c) =>
        deleteDoc(doc(c.firestore(), "families/f/locationVerifications/" + m)),
      );
      await deny(grant(m));
    });
    it(m + " shares only with the verified guardian", async () => {
      const sharing_at = await activate(m);
      const path = "memberLocations/" + m;
      await allow(getDoc(ref("guardian", path)));
      for (const who of ["owner", "adult", "outside", "teen" === m ? "kid" : "teen"] as const)
        await deny(getDoc(ref(who, path)));
      await deny(getDocs(collection(clients.adult, "families/f/memberLocations")));
      await deny(setDoc(ref(m, "memberLocations/adult"), { ...point("adult"), sharing_at }));
      await deny(updateDoc(ref(m, path), { audience: "family", updated_at: now() }));
      await deny(
        updateDoc(ref(m, "locationSettings/" + m), { audience: "adults", updated_at: now() }),
      );
      for (const invalid of [
        { lat: 91 },
        { lng: -181 },
        { accuracy_m: 0 },
        { accuracy_m: 5001 },
        { updated_at: Timestamp.fromMillis(1) },
      ])
        await deny(updateDoc(ref(m, path), { updated_at: now(), ...invalid }));
      await deny(
        updateDoc(ref("owner", "locationSettings/" + m), { state: "off", updated_at: now() }),
      );
      await deny(deleteDoc(ref("owner", "locationSettings/" + m)));
    });
  }
  it("blocks legacy youth settings and stale points", async () => {
    await env.withSecurityRulesDisabled(async (c) => {
      const db = c.firestore();
      await setDoc(doc(db, "families/f/locationSettings/kid"), {
        ...setting("kid"),
        audience: "family",
      });
      await setDoc(doc(db, "families/f/memberLocations/kid"), {
        ...point("kid"),
        audience: "family",
      });
    });
    await deny(getDoc(ref("owner", "memberLocations/kid")));
    await deny(setDoc(ref("kid", "memberLocations/kid"), { ...point("kid"), audience: "family" }));
  });
  for (const state of ["paused", "off", "deleted"]) {
    it(state + " requires atomic cleanup and stops trip updates", async () => {
      const sharing_at = await activate("kid");
      const s = ref("kid", "locationSettings/kid"),
        p = ref("kid", "memberLocations/kid"),
        t = ref("kid", "trips/kid");
      await allow(setDoc(t, { ...trip("kid"), sharing_at }));
      await allow(updateDoc(t, { end_lat: 1, end_lng: 2 }));
      await allow(getDoc(ref("guardian", "trips/kid")));
      await allow(
        getDocs(
          query(
            collection(clients.guardian, "families/f/trips"),
            where("member_id", "==", "kid"),
            where("audience", "==", "guardians"),
            where("sharing_at", "==", sharing_at),
          ),
        ),
      );
      await deny(getDoc(ref("owner", "trips/kid")));
      await deny(state === "deleted" ? deleteDoc(s) : updateDoc(s, { state, updated_at: now() }));
      const batch = writeBatch(clients.kid).delete(p);
      if (state === "deleted") batch.delete(s);
      else batch.update(s, { state, updated_at: now() });
      await allow(batch.commit());
      expect((await getDoc(p)).exists()).toBe(false);
      await deny(getDoc(ref("guardian", "memberLocations/kid")));
      await deny(setDoc(p, { ...point("kid"), sharing_at }));
      await deny(updateDoc(t, { end_lat: 2 }));
      await deny(getDoc(ref("guardian", "trips/kid")));
      await allow(deleteDoc(t));
      await deny(setDoc(t, { ...trip("kid"), sharing_at }));
    });
  }
  it("revoking a grant wins against concurrent publication and regrant never resumes", async () => {
    const sharing_at = await activate("kid");
    const p = ref("kid", "memberLocations/kid");
    await allow(setDoc(ref("kid", "trips/kid"), { ...trip("kid"), sharing_at }));
    await deny(deleteDoc(ref("guardian", "locationGrants/kid")));
    const [revoked, write] = await Promise.allSettled([
      revoke("kid"),
      updateDoc(p, { lat: 1, updated_at: now() }),
    ]);
    expect(revoked.status).toBe("fulfilled");
    if (write.status === "rejected") expect(write.reason.code).toBe("permission-denied");
    expect((await getDoc(p)).exists()).toBe(false);
    await deny(getDoc(ref("guardian", "trips/kid")));
    await deny(setDoc(p, { ...point("kid"), sharing_at }));
    await allow(grant("kid"));
    await deny(setDoc(p, { ...point("kid"), sharing_at }));
    const grant_at = (await getDoc(ref("kid", "locationGrants/kid"))).get("granted_at");
    await allow(updateDoc(ref("kid", "locationSettings/kid"), { grant_at, updated_at: now() }));
    await deny(getDoc(ref("guardian", "trips/kid")));
    await deny(updateDoc(ref("kid", "trips/kid"), { end_lng: 1 }));
    await allow(setDoc(p, { ...point("kid"), sharing_at: await stamp("kid") }));
  });
  it("removing the assignment requires cleanup and invalidates consent", async () => {
    const sharing_at = await activate("kid");
    const a = ref("owner", "guardians/guardian_kid");
    await deny(deleteDoc(a));
    await allow(
      writeBatch(clients.owner).delete(a).delete(ref("owner", "memberLocations/kid")).commit(),
    );
    await deny(getDoc(ref("guardian", "locationSettings/kid")));
    await deny(setDoc(ref("kid", "memberLocations/kid"), { ...point("kid"), sharing_at }));
  });
  for (const m of ["kid", "guardian"] as const)
    it("denies stale point after removal of " + m, async () => {
      const sharing_at = await activate("kid");
      await env.withSecurityRulesDisabled(async (c) =>
        deleteDoc(doc(c.firestore(), "families/f/memberByUid/" + m)),
      );
      await deny(getDoc(ref("guardian", "memberLocations/kid")));
      await deny(setDoc(ref("kid", "memberLocations/kid"), { ...point("kid"), sharing_at }));
    });
  it("keeps adult audiences and self history", async () => {
    const a = "adult";
    await allow(setDoc(ref(a, "locationSettings/adult"), { ...setting(a), audience: "adults" }));
    await allow(setDoc(ref(a, "memberLocations/adult"), { ...point(a), audience: "adults" }));
    await allow(getDoc(ref("owner", "memberLocations/adult")));
    await deny(getDoc(ref("kid", "memberLocations/adult")));
    await allow(setDoc(ref(a, "trips/adult"), { ...trip(a), audience: "adults" }));
    await allow(
      getDocs(
        query(
          collection(clients.owner, "families/f/trips"),
          where("member_id", "==", a),
          where("audience", "==", "adults"),
        ),
      ),
    );
    await allow(
      getDocs(query(collection(clients.adult, "families/f/trips"), where("member_id", "==", a))),
    );
  });
  it("protects youth check-in coordinates and place references, preserves safe check-in", async () => {
    await activate("kid");
    const data = {
      memberId: "kid",
      placeId: null,
      lat: null,
      lng: null,
      accuracyM: null,
      note: "",
      audience: "guardians",
      createdAt: now(),
    };
    const c = ref("kid", "checkIns/c");
    await env.withSecurityRulesDisabled(async (ctx) =>
      setDoc(doc(ctx.firestore(), "families/f/savedPlaces/p"), { name: "test" }),
    );
    await deny(setDoc(c, { ...data, lat: 0, lng: 0, accuracyM: 1 }));
    await deny(setDoc(c, { ...data, placeId: "p" }));
    await allow(setDoc(c, data));
  });
  it("permits youth SOS without embedding coordinates", async () => {
    await activate("kid");
    const send = (coords: boolean) =>
      writeBatch(clients.kid)
        .set(ref("kid", "sosRateLimits/kid"), {
          memberId: "kid",
          count: 1,
          lastSosId: "s",
          windowStart: now(),
          updatedAt: now(),
        })
        .set(ref("kid", "sosEvents/s"), {
          memberId: "kid",
          senderRole: "child",
          audienceScope: "guardians",
          state: "active",
          lat: coords ? 0 : null,
          lng: coords ? 0 : null,
          accuracyM: coords ? 1 : null,
          note: "",
          recipientMemberIds: ["guardian", "owner"],
          createdAt: now(),
          resolvedAt: null,
          resolvedBy: null,
        })
        .commit();
    await deny(send(true));
    await allow(send(false));
    await allow(getDoc(ref("guardian", "sosEvents/s")));
    await allow(
      getDocs(
        query(
          collection(clients.owner, "families/f/sosEvents"),
          and(
            where("recipientMemberIds", "array-contains", "owner"),
            where("state", "==", "active"),
            or(where("audienceScope", "==", "adults"), where("lat", "==", null)),
          ),
        ),
      ),
    );
    await allow(
      getDocs(
        query(
          collection(clients.guardian, "families/f/sosEvents"),
          where("recipientMemberIds", "array-contains", "guardian"),
          where("memberId", "==", "kid"),
          where("lat", "==", null),
        ),
      ),
    );
  });
});
