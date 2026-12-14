import { randomUUID } from "node:crypto";
import { FieldValue } from "./admin.server.ts";
import {
  type DocumentData,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from "firebase-admin/firestore";
import { rows, financeRows } from "./data.server.ts";

type Write = (tx: Transaction) => void;
export type Commit = (apply: Write) => Promise<void>;
const keyed = new Set(
  "memberAvatars memberContacts guardianByMember locationSettings locationGrants locationVerifications memberLocations pingRateLimits pingSettings moneyAccounts sosRateLimits alertPreferences emergencyInfo messageRateLimits".split(
    " ",
  ),
);
const subject = new Set(
  "trips aylaUsage pings pingCooldowns moneyLedger allowanceRules purchaseRequests savingsGoals sosEvents sosReceipts checkIns placePresence placeEvents alerts threadPrefs".split(
    " ",
  ),
);
const authored = new Set(
  "invitations events tasks groceryLists groceryItems savedPlaces".split(" "),
);

export async function eraseFinance(
  parent: DocumentReference,
  commit: Commit,
  sharedIds?: Set<string>,
) {
  const former = "former_" + randomUUID();
  let changes: Write[] = [];
  async function flush() {
    const page = changes;
    if (page.length)
      await commit((tx) => {
        for (const apply of page) apply(tx);
      });
    changes = [];
  }
  for await (const { row } of financeRows(parent)) {
    if (!sharedIds) changes.push((tx) => tx.delete(row.ref));
    else {
      // Only the authenticated closure worker can unlink the former author.
      // Do not touch amounts, versions, state, bill keys or the goal total.
      const patch: DocumentData = {};
      for (const key of ["createdBy", "voidedBy"])
        if (sharedIds.has(row.get(key))) patch[key] = former;
      if (Object.keys(patch).length) changes.push((tx) => tx.update(row.ref, patch));
    }
    if (changes.length === 200) await flush();
  }
  await flush();
}

// The family barrier blocks ordinary writes while each page is cleaned. Keep the
// membership evidence and the barrier until the final atomic ownership change.
export async function eraseFamily(
  db: Firestore,
  uid: string,
  f: DocumentReference,
  ids: Set<string>,
  commit: Commit,
  eligible: (uid: string) => Promise<boolean>,
) {
  const lock = db.collection("familyClosures").doc(f.id);
  const col = (name: string) => f.collection(name);
  const members = [];
  for await (const m of rows(col("members"))) members.push(m);
  const survivors = members.filter((m) => !ids.has(m.id) && m.get("user_id"));
  const last = survivors.length === 0;
  const family = await f.get();
  const owner =
    family.get("created_by") === uid ||
    members.some((m) => ids.has(m.id) && m.get("role") === "owner");
  const drop = async (ref: DocumentReference) => commit((tx) => tx.delete(ref));
  const change = async (ref: DocumentReference, data: DocumentData) =>
    commit((tx) => tx.update(ref, data));
  const removed = (list: string[]) => list.filter((id) => !ids.has(id));
  const strip = (map: DocumentData) =>
    Object.fromEntries(Object.entries(map).filter(([k]) => !ids.has(k)));
  await eraseFinance(f, commit, last ? undefined : ids);
  const affected = new Set<string>();
  for await (const g of rows(col("guardians"))) {
    const d = g.data();
    if (last || ids.has(d["guardian_member_id"]) || ids.has(d["child_member_id"])) {
      await drop(g.ref);
    } else {
      affected.add(d["guardian_member_id"]);
      // Keep independent, already-authorized pairs. Never replace a self-assignment
      // with a marker that would turn a denied pair into an authorized one.
      if (d["assigned_by"] === uid) await change(g.ref, { assigned_by: randomUUID() });
    }
  }
  for await (const g of rows(col("guardianByMember"))) if (!affected.has(g.id)) await drop(g.ref);
  for await (const proof of rows(col("locationVerifications"))) {
    if (proof.get("guardian_uid") === uid || ids.has(proof.get("guardian_id"))) {
      await commit((tx) => {
        for (const key of [
          "locationGrants",
          "locationSettings",
          "memberLocations",
          "locationVerifications",
        ])
          tx.delete(col(key).doc(proof.id));
      });
    }
  }
  for await (const grant of rows(col("locationGrants")))
    if (ids.has(grant.get("guardian_id"))) {
      await commit((tx) => {
        tx.delete(grant.ref);
        tx.delete(col("memberLocations").doc(grant.id));
        tx.delete(col("locationSettings").doc(grant.id));
      });
    }

  // A survivor keeps their side of a direct conversation under a new key.
  // Save the destination before moving any children so retries reuse it.
  for await (const thread of rows(col("threads"))) {
    const t = thread.data();
    const peers: string[] = t["type"] === "direct" ? removed(t["member_ids"]) : [];
    const move = t["type"] === "direct" && peers.length !== t["member_ids"].length;
    const empty = last || (move && !peers.length);
    let dest = thread.ref;
    if (move && !empty) {
      const target = t["cleanupTarget"] ?? "dm_closed_" + randomUUID();
      dest = col("threads").doc(target);
      if (!t["cleanupTarget"])
        await commit((tx) => {
          tx.update(thread.ref, { cleanupTarget: target });
          tx.create(dest, { ...t, id: target, member_ids: peers, last_message: null });
        });
    }
    const deleted = new Set<string>();
    for await (const msg of rows(thread.ref.collection("messages")))
      if (ids.has(msg.get("sender_id"))) deleted.add(msg.id);
    for (const name of ["messages", "reads"]) {
      for await (const row of rows(thread.ref.collection(name))) {
        const d = row.data();
        if (empty || (name === "messages" ? ids.has(d["sender_id"]) : ids.has(row.id))) {
          await drop(row.ref);
          continue;
        }
        const patch: DocumentData = {};
        if (d["reply_to"] && (ids.has(d["reply_to"].sender_id) || deleted.has(d["reply_to"].id)))
          patch["reply_to"] = null;
        if (d["reactions"] && Object.keys(d["reactions"]).some((k) => ids.has(k)))
          patch["reactions"] = strip(d["reactions"]);
        if (ids.has(d["deleted_by"])) patch["deleted_by"] = null;
        if (deleted.has(d["last_read_message_id"])) patch["last_read_message_id"] = null;
        if (move)
          await commit((tx) => {
            tx.set(dest.collection(name).doc(row.id), {
              ...d,
              ...patch,
              ...(name === "messages" ? { thread_id: dest.id } : {}),
            });
            tx.delete(row.ref);
          });
        else if (Object.keys(patch).length) await change(row.ref, patch);
      }
    }
    if (empty || move) {
      for await (const pref of rows(col("threadPrefs").where("thread_id", "==", thread.id))) {
        const member = pref.get("member_id");
        await commit((tx) => {
          if (!empty && peers.includes(member))
            tx.set(col("threadPrefs").doc(member + "_" + dest.id), {
              ...pref.data(),
              thread_id: dest.id,
            });
          tx.delete(pref.ref);
        });
      }
      await drop(thread.ref);
    } else if (ids.has(t["last_message"]?.sender_id) || deleted.has(t["last_message"]?.id))
      await change(thread.ref, { last_message: null });
  }

  const places = new Set<string>(),
    events = new Set<string>(),
    lists = new Set<string>();
  for (const [key, group] of [
    ["savedPlaces", places],
    ["events", events],
    ["groceryLists", lists],
  ] as const)
    for await (const row of rows(col(key).where("created_by", "==", uid))) group.add(row.id);
  // Process dependent rows before parents, including alert subcollections.
  const order = [
    "tasks",
    "groceryItems",
    "alerts",
    "auditLog",
    "emergencyContacts",
    "memberByUid",
    ...keyed,
    ...subject,
    ...authored,
  ];
  for (const key of new Set(order)) {
    for await (const row of rows(col(key))) {
      const d = row.data();
      const remove =
        last ||
        (keyed.has(key) && ids.has(row.id)) ||
        (authored.has(key) && d["created_by"] === uid) ||
        (key === "memberByUid" && row.id === uid) ||
        (key === "emergencyContacts" && ids.has(d["createdBy"])) ||
        (key === "invitations" && ids.has(d["member_id"])) ||
        (key === "auditLog" &&
          (d["actor_user_id"] === uid ||
            ids.has(d["actor_member_id"]) ||
            ids.has(d["target_id"]))) ||
        (subject.has(key) &&
          (d["user_id"] === uid ||
            [
              d["member_id"],
              d["memberId"],
              d["accountMemberId"],
              d["childMemberId"],
              d["subjectMemberId"],
              d["sosMemberId"],
              d["fromMemberId"],
              d["toMemberId"],
            ].some((v) => ids.has(v)))) ||
        (key === "placePresence" && places.has(d["placeId"]));
      if (key === "alerts") {
        for await (const rec of rows(row.ref.collection("alertRecipients")))
          if (remove || ids.has(rec.id)) await drop(rec.ref);
      }
      if (remove) {
        if (key === "invitations" && d["created_by"] === uid) {
          const slot = members.find((m) => m.id === d["member_id"] && !m.get("user_id"));
          if (slot) await drop(slot.ref);
        }
        await drop(row.ref);
        continue;
      }
      const patch: DocumentData = {};
      for (const field of [
        "assigned_member_id",
        "completed_by_member_id",
        "checked_by_member_id",
        "resolvedBy",
      ])
        if (ids.has(d[field])) patch[field] = null;
      for (const field of ["participant_member_ids", "recipientMemberIds", "mutedMemberIds"])
        if (Array.isArray(d[field]) && d[field].some((v: string) => ids.has(v)))
          patch[field] = removed(d[field]);
      if (
        d["participant_responses"] &&
        Object.keys(d["participant_responses"]).some((id) => ids.has(id))
      )
        patch["participant_responses"] = strip(d["participant_responses"]);
      if (d["completions"] && Object.values(d["completions"]).some((id) => ids.has(String(id))))
        patch["completions"] = Object.fromEntries(
          Object.entries(d["completions"]).filter(([, v]) => !ids.has(String(v))),
        );
      if (key === "moneyLedger" && ids.has(d["createdBy"]))
        Object.assign(patch, { createdBy: randomUUID(), note: "" });
      if (key === "allowanceRules" && ids.has(d["createdBy"]))
        Object.assign(patch, { createdBy: randomUUID(), active: false });
      if (key === "purchaseRequests" && ids.has(d["decidedBy"]))
        Object.assign(patch, { decidedBy: randomUUID(), decisionNote: null });
      if (key === "emergencyInfo" && ids.has(d["updatedBy"]))
        Object.assign(patch, { updatedBy: randomUUID(), notes: "" });
      if (key === "memberByUid" && owner && d["invite_code"])
        patch["invite_code"] = FieldValue.delete();
      if (events.has(d["linked_event_id"])) patch["linked_event_id"] = null;
      if (key === "groceryItems" && lists.has(d["list_id"])) {
        // Keep peer items reachable in the same list with the original author's name removed.
        await change(col("groceryLists").doc(d["list_id"]), {
          name: "—",
          created_by: randomUUID(),
        });
      }
      for (const field of ["placeId", "start_place_id", "end_place_id"])
        if (places.has(d[field])) patch[field] = null;
      if (d["perPlace"] && Object.keys(d["perPlace"]).some((id) => places.has(id)))
        patch["perPlace"] = Object.fromEntries(
          Object.entries(d["perPlace"]).filter(([id]) => !places.has(id)),
        );
      if (Object.keys(patch).length) await change(row.ref, patch);
    }
  }
  for await (const code of rows(db.collection("inviteCodes").where("family_id", "==", f.id)))
    if (
      last ||
      code.get("created_by") === uid ||
      code.get("used_by") === uid ||
      ids.has(code.get("member_id"))
    )
      await drop(code.ref);
  if (last) for (const m of members) if (!ids.has(m.id)) await drop(m.ref);
  let successor:
    | { member: { ref: DocumentReference }; index: { ref: DocumentReference }; user: string }
    | undefined;
  if (owner && !last)
    for (const member of survivors) {
      if (member.get("status") !== "active" || member.get("role") !== "adult") continue;
      const user = member.get("user_id");
      const index = await col("memberByUid").doc(user).get();
      if (
        index.get("status") === "active" &&
        index.get("role") === "adult" &&
        index.get("member_id") === member.id &&
        !(await db.collection("accountClosures").doc(user).get()).exists &&
        (await eligible(user))
      ) {
        successor = { member, index, user };
        break;
      }
    }
  // Former membership history can span many join/leave cycles.
  const mine = members.filter((m) => ids.has(m.id));
  while (mine.length > 400) {
    const chunk = mine.splice(0, 400);
    await commit((tx) => {
      for (const m of chunk) tx.delete(m.ref);
    });
  }
  await commit((tx) => {
    for (const m of mine) tx.delete(m.ref);
    if (last) tx.delete(f);
    else if (owner) {
      tx.update(f, { created_by: successor?.user ?? randomUUID(), name: "—" });
      if (successor) {
        tx.update(successor.member.ref, { role: "owner" });
        tx.update(successor.index.ref, { role: "owner" });
      }
    }
    tx.delete(lock);
  });
}
