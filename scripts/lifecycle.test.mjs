import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { services, lifecycleRequest } from "../src/features/account/lifecycle.server.ts";
const project = "demo-ailem-lifecycle";
const ctx = services(project, "(default)");
const { db, auth } = ctx;
const idProvider = "http://127.0.0.1:9198/identitytoolkit.googleapis.com/v1/accounts:";
const store = "http://127.0.0.1:8180/v1/projects/" + project + "/databases/(default)/documents/";
const doc = (path) => db.doc(path);
async function user(uid, verified = true) {
  const password = randomUUID(),
    email = uid + "@example.test";
  await auth.createUser({ uid, email, password, emailVerified: verified });
  const result = await fetch(idProvider + "signInWithPassword?key=demo", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert.equal(result.status, 200);
  return (await result.json()).idToken;
}
async function api(token, action, receipt, extra = {}, context = ctx) {
  const request = new Request("http://127.0.0.1/api/account/lifecycle", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify({ action, receipt, ...extra }),
  });
  return lifecycleRequest(request, () => context);
}
async function seed(id, people) {
  const f = doc("families/" + id);
  const b = db.batch();
  b.set(f, { created_by: people[0][0], name: "Test family" });
  for (const [uid, role, member] of people) {
    b.set(doc("profiles/" + uid), { family_id: id, display_name: uid });
    b.set(doc("user_preferences/" + uid), { quiet_hours_start: "20:00" });
    b.set(f.collection("members").doc(member), {
      id: member,
      user_id: uid,
      status: "active",
      role,
    });
    b.set(f.collection("memberByUid").doc(uid), {
      member_id: member,
      status: "active",
      role,
      user_id: uid,
    });
  }
  await b.commit();
  return (key) => doc(f.path + "/" + key);
}
test("no token, forged token, unverified user and identity injection are rejected", async () => {
  const bad = await user("unverified", false);
  const ok = await user("real");
  for (const action of ["delete", "export"]) {
    for (const token of [null, "invalid", bad])
      assert.equal((await api(token, action, randomUUID())).status, 401);
    assert.equal((await api(ok, action, randomUUID(), { uid: "unverified" })).status, 400);
  }
  assert.equal((await api(null, "resume", randomUUID())).status, 404);
  const expired = {
    ...ctx,
    auth: {
      verifyIdToken: async () => ({ uid: "real", email_verified: true, auth_time: 10 }),
      getUser: (uid) => auth.getUser(uid),
    },
  };
  assert.equal((await api(ok, "delete", randomUUID(), {}, expired)).status, 403);
  assert.equal((await auth.getUser("real")).disabled, false);
});
test("adult export pages through 521 messages and 214 prompts without contacts, tokens or quoted replies", async () => {
  const token = await user("reader");
  const f = await seed("pages", [
    ["reader", "owner", "reader"],
    ["peer", "adult", "p"],
  ]);
  await f("threads/family").set({ type: "family" });
  await f("memberContacts/p").set({ memberId: "p", phone: "SECRET" });
  await f("memberContacts/reader").set({ memberId: "reader", phone: "mine", token: "SECRET" });
  await f("threads/family/messages/peer").set({ sender_id: "p", text: "SECRET" });
  await f("invitations/i").set({ code: "SECRET", created_by: "reader" });
  const writer = db.bulkWriter();
  for (let i = 0; i < 521; i++) {
    writer.set(f("threads/family/messages/msg" + i), {
      sender_id: "reader",
      text: "entry " + i,
      created_at: new Date(),
      reply_to: { preview: "SECRET" },
    });
    if (i < 214)
      writer.set(doc("profiles/reader/aylaMessages/m" + i), {
        role: "user",
        text: "Question " + i,
      });
  }
  await writer.close();
  const res = await api(token, "export");
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.sections.messages.length, 521);
  assert.equal(new Set(data.sections.messages.map((x) => x.text)).size, 521);
  assert.equal(data.sections.aylaPrompts.length, 214);
  assert.equal(data.sections.memberContacts[0].phone, "mine");
  assert.ok(!JSON.stringify(data).includes("SECRET"));
  assert.match(data.sections.messages[0].created_at, /Z$/);
});
test("owner cleanup preserves peer authors, strips replies, revokes guardian and keeps exact child ledger", async () => {
  const token = await user("parent");
  await user("adult");
  const f = await seed("share", [
    ["parent", "owner", "parent"],
    ["adult", "adult", "a"],
    ["kid", "child", "k"],
  ]);
  const data = {
    "threads/family": { type: "family", last_message: { sender_id: "parent", preview: "gone" } },
    "threads/family/messages/x": { sender_id: "parent", text: "gone" },
    "threads/family/messages/y": {
      sender_id: "a",
      text: "keep",
      reactions: { parent: "heart" },
      reply_to: { sender_id: "parent", preview: "gone" },
    },
    "threads/dm_a_parent": { type: "direct", member_ids: ["a", "parent"] },
    "threads/dm_a_parent/messages/z": { sender_id: "a", text: "private", thread_id: "dm_a_parent" },
    "threadPrefs/a_dm_a_parent": { member_id: "a", thread_id: "dm_a_parent", muted: true },
    "guardians/parent_k": {
      guardian_member_id: "parent",
      child_member_id: "k",
      assigned_by: "other",
    },
    "guardianByMember/parent": { member_id: "parent" },
    "locationVerifications/k": { guardian_uid: "parent" },
    "locationGrants/k": { guardian_id: "parent" },
    "memberLocations/k": { lat: 40 },
    "memberLocations/parent": { lat: 41 },
    "events/e": { created_by: "parent", title: "gone" },
    "tasks/t": {
      created_by: "adult",
      title: "keep",
      assigned_member_id: "parent",
      linked_event_id: "e",
    },
    "memberAvatars/parent": { dataUrl: "gone" },
    "alerts/a": { subjectMemberId: "parent" },
    "alerts/a/alertRecipients/a": { memberId: "a" },
    "moneyAccounts/k": { childMemberId: "k", spendMinor: 9000000000000000 },
    "moneyLedger/l": {
      accountMemberId: "k",
      createdBy: "parent",
      note: "gone",
      amountMinor: 9000000000000000,
    },
  };
  for (const [key, value] of Object.entries(data)) await f(key).set(value);
  await doc("profiles/parent/aylaMessages/one").set({ text: "gone" });
  const key = randomUUID();
  assert.equal((await api(token, "delete", key)).status, 200);
  await assert.rejects(auth.getUser("parent"), { code: "auth/user-not-found" });
  assert.equal((await auth.getUser("adult")).disabled, false);
  for (const path of [
    "profiles/parent",
    "profiles/parent/aylaMessages/one",
    "user_preferences/parent",
  ])
    assert.equal((await doc(path).get()).exists, false);
  for (const path of [
    "members/parent",
    "memberByUid/parent",
    "threads/family/messages/x",
    "threads/dm_a_parent",
    "alerts/a/alertRecipients/a",
    "guardians/parent_k",
    "guardianByMember/parent",
    "locationGrants/k",
    "memberLocations/k",
    "memberLocations/parent",
    "memberAvatars/parent",
    "events/e",
  ])
    assert.equal((await f(path).get()).exists, false, path);
  assert.equal((await f("members/a").get()).get("role"), "owner");
  assert.equal((await f("memberByUid/adult").get()).get("role"), "owner");
  assert.equal((await f("guardians/a_k").get()).exists, false);
  assert.equal((await f("tasks/t").get()).get("assigned_member_id"), null);
  assert.deepEqual((await f("threads/family/messages/y").get()).data(), {
    sender_id: "a",
    text: "keep",
    reply_to: null,
    reactions: {},
  });
  const direct = await db.collection("families/share/threads").where("type", "==", "direct").get();
  assert.equal(
    (await direct.docs[0].ref.collection("messages").doc("z").get()).get("text"),
    "private",
  );
  assert.equal((await f("threadPrefs/a_" + direct.docs[0].id).get()).get("muted"), true);
  assert.equal((await f("moneyAccounts/k").get()).get("spendMinor"), 9000000000000000);
  const ledger = await f("moneyLedger/l").get();
  assert.equal(ledger.get("amountMinor"), 9000000000000000);
  assert.equal(ledger.get("note"), "");
  assert.equal((await api(null, "resume", key)).status, 200);
  assert.notEqual((await api(token, "export")).status, 200);
});
test("no adult successor leaves a teen unpromoted, teen export and final deletion remove nested records", async () => {
  const owner = await user("onlyadult"),
    teen = await user("teen");
  const f = await seed("alone", [
    ["onlyadult", "owner", "onlyadult"],
    ["teen", "teen", "y"],
  ]);
  await f("moneyAccounts/y").set({ childMemberId: "y", saveMinor: 297 });
  await f("threads/family").set({ type: "family" });
  await f("threads/family/messages/keep").set({ sender_id: "y", text: "hello" });
  assert.equal((await api(owner, "delete", randomUUID())).status, 200);
  assert.equal((await f("members/y").get()).get("role"), "teen");
  const exported = await (await api(teen, "export")).json();
  assert.equal(exported.sections.moneyAccounts[0].saveMinor, 297);
  assert.equal((await api(teen, "delete", randomUUID())).status, 200);
  for (const path of [
    "families/alone",
    "families/alone/threads/family/messages/keep",
    "families/alone/moneyAccounts/y",
  ])
    assert.equal((await doc(path).get()).exists, false);
});
test("interrupted child deletion denies stale writes and resumes without a live login", async () => {
  const token = await user("minor");
  const f = await seed("retry", [
    ["keeper", "owner", "keeper"],
    ["minor", "child", "c"],
  ]);
  await f("memberLocations/c").set({ lat: 41 });
  const key = randomUUID();
  const interrupted = {
    ...ctx,
    auth: new Proxy(auth, {
      get(target, k) {
        if (k === "deleteUser")
          return async () => {
            throw Error("interrupted");
          };
        const v = target[k];
        return typeof v === "function" ? v.bind(target) : v;
      },
    }),
  };
  assert.equal((await api(token, "delete", key, {}, interrupted)).status, 503);
  assert.equal((await auth.getUser("minor")).disabled, true);
  assert.equal((await f("memberLocations/c").get()).exists, false);
  const url = store + "profiles/minor";
  const response = await fetch(url, {
    method: "PATCH",
    headers: { authorization: "Bearer " + token, "content-type": "application/json" },
    body: JSON.stringify({ fields: { display_name: { stringValue: "bad" } } }),
  });
  assert.equal(response.status, 403);
  assert.equal((await api(null, "resume", key)).status, 200);
  assert.equal((await api(null, "resume", key)).status, 200);
  assert.equal((await doc("profiles/keeper").get()).exists, true);
  await assert.rejects(auth.getUser("minor"), { code: "auth/user-not-found" });
});

test("previous memberships and a concurrent valid stale bootstrap are covered by the closure barrier", async () => {
  const token = await user("leaver");
  const old = await seed("past", [
    ["oldowner", "owner", "oldowner"],
    ["leaver", "adult", "pastmember"],
  ]);
  await old("memberByUid/leaver").delete();
  await old("members/pastmember").update({ status: "removed" });
  await old("threads/family").set({ type: "family" });
  await old("threads/family/messages/old").set({ sender_id: "pastmember", text: "old text" });
  const f = await seed("current", [
    ["newowner", "owner", "newowner"],
    ["leaver", "adult", "currentmember"],
  ]);
  await f("memberLocations/currentmember").set({ lat: 40 });
  const receipt = randomUUID();
  const bootstrap = async (uid) => {
    const transform = ["created_at", "updated_at"].map((fieldPath) => ({
      fieldPath,
      setToServerValue: "REQUEST_TIME",
    }));
    const fields = {
      id: { stringValue: uid },
      display_name: { stringValue: "New" },
      language: { stringValue: "az" },
      timezone: { stringValue: "Asia/Baku" },
      timezone_initialized: { booleanValue: false },
    };
    return fetch(store.slice(0, -1) + ":commit", {
      method: "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: JSON.stringify({
        writes: [
          {
            update: {
              name: "projects/" + project + "/databases/(default)/documents/profiles/" + uid,
              fields,
            },
            updateTransforms: transform,
          },
        ],
      }),
    });
  };
  await doc("profiles/leaver").delete();
  assert.equal((await bootstrap("leaver")).status, 200);
  await doc("profiles/leaver").update({ family_id: "current" });
  let entered, release;
  const started = new Promise((r) => {
      entered = r;
    }),
    pause = new Promise((r) => {
      release = r;
    });
  const interrupted = {
    ...ctx,
    auth: new Proxy(auth, {
      get(target, k) {
        if (k === "updateUser")
          return async () => {
            entered();
            await pause;
            throw Error("stop before disable");
          };
        const v = target[k];
        return typeof v === "function" ? v.bind(target) : v;
      },
    }),
  };
  const pending = api(token, "delete", receipt, {}, interrupted);
  await started;
  try {
    assert.equal((await f("memberLocations/currentmember").get()).exists, false);
    await doc("profiles/leaver").delete();
    assert.equal((await bootstrap("leaver")).status, 403);
    assert.equal((await api(token, "export")).status, 403);
    assert.equal((await api(null, "resume", receipt)).status, 503);
  } finally {
    release();
  }
  assert.equal((await pending).status, 503);
  assert.equal((await api(null, "resume", receipt)).status, 200);
  assert.equal((await old("threads/family/messages/old").get()).exists, false);
  assert.equal((await old("members/pastmember").get()).exists, false);
  assert.equal((await f("members/currentmember").get()).exists, false);
  assert.equal((await bootstrap("leaver")).status, 403);
});
