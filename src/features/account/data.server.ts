import { FieldPath, Timestamp } from "./admin.server.ts";
import {
  type DocumentData,
  type Firestore,
  type Query,
  type DocumentReference,
} from "firebase-admin/firestore";
import type { UserRecord } from "firebase-admin/auth";

// A cursor is the actual document snapshot. Deleting it between pages is safe.
export async function* rows(query: Query) {
  const ordered = query.orderBy(FieldPath.documentId()).limit(100);
  let page = await ordered.get();
  while (page.size) {
    yield* page.docs;
    if (page.size < 100) break;
    page = await ordered.startAfter(page.docs[page.size - 1]!).get();
  }
}

// Members survive both leave and removal. Never trust a writable profile pointer.
export async function* memberships(db: Firestore, uid: string) {
  for await (const family of rows(db.collection("families"))) {
    const ids = new Set<string>();
    for await (const member of rows(family.ref.collection("members").where("user_id", "==", uid)))
      ids.add(member.id);
    if (
      ids.size ||
      family.get("created_by") === uid ||
      (await family.ref.collection("memberByUid").doc(uid).get()).exists
    )
      yield { family, ids };
  }
}

// One inventory for export, membership departure and account closure.
// Goals are never removed before their nested movement pages.
const financeFields = {
  financeTransactions:
    "type amountQepik category title note date monthKey billId goalId voided voidedAt",
  financeBudgets: "category monthKey limitQepik",
  financeBills: "name amountQepik dueDate category recurrence archived",
  financeGoalBalances: "savedQepik contributionId",
  financeGoals: "name targetQepik status",
  contributions: "kind amountQepik date monthKey voided voidedAt",
};
export async function* financeRows(parent: DocumentReference) {
  for (const key of Object.keys(financeFields) as (keyof typeof financeFields)[]) {
    if (key === "contributions") continue;
    for await (const row of rows(parent.collection(key))) {
      if (key === "financeGoals") {
        for await (const movement of rows(row.ref.collection("contributions")))
          yield { key: "contributions", row: movement, goalId: row.id } as const;
      }
      yield { key, row, goalId: null } as const;
    }
  }
}

const times = " created_at updated_at createdAt updatedAt";
function pick(data: DocumentData, fields: string) {
  const out: Record<string, unknown> = {};
  for (const key of (fields + times).split(" ")) {
    const value = data[key];
    if (value instanceof Timestamp) out[key] = value.toDate().toISOString();
    else if (value === null || ["number", "string", "boolean"].includes(typeof value))
      out[key] = value;
  }
  return out;
}
const ownFields: Record<string, string> = {
  members: "display_name role status relationship joined_at nickname about map_color",
  memberAvatars: "dataUrl width version",
  memberContacts: "phone",
  locationSettings: "state audience paused_until history_enabled",
  memberLocations: "lat lng accuracy_m speed_mps audience",
  trips:
    "status started_at ended_at start_lat start_lng end_lat end_lng distance_m duration_s avg_speed_mps max_speed_mps ended_reason audience",
  pingSettings: "muteAll",
  checkIns: "lat lng accuracyM note audience",
  placePresence: "status lastTransitionAt",
  placeEvents: "kind audience occurredAt",
  sosEvents: "senderRole audienceScope state lat lng accuracyM note resolvedAt",
  sosReceipts: "seenAt",
  alertPreferences: "sosEnabled checkInsEnabled placeAlertsEnabled",
  emergencyInfo: "bloodType allergies medications",
  threadPrefs: "pinned muted",
  reads: "last_read_at",
  moneyAccounts: "currency spendMinor saveMinor giveMinor",
  moneyLedger: "bucket type amountMinor",
  allowanceRules:
    "amountMinor frequency dayOfWeek dayOfMonth active pausedUntil startPeriod lastSettledPeriod",
  purchaseRequests: "kind title amountMinor note fromBucket toBucket status decidedAt",
  savingsGoals: "title targetMinor savedMinor bucket",
};
const authored: Record<string, string> = {
  events:
    "title description location_text category starts_at ends_at all_day timezone visibility followup_enabled",
  tasks: "title notes due_at visibility status completed_at",
  groceryLists: "name kind archived_at",
  groceryItems: "name quantity note category is_checked checked_at sort_order",
  savedPlaces: "name kind lat lng radius_m address_text",
  aylaUsage: "date count",
  auditLog: "action source target_type",
};
export async function exportAccount(db: Firestore, user: UserRecord) {
  const uid = user.uid;
  const profile = db.collection("profiles").doc(uid);
  const p = (await profile.get()).data() ?? {};
  const pref = (await db.collection("user_preferences").doc(uid).get()).data() ?? {};
  const sections: Record<string, Record<string, unknown>[]> = {};
  function add(name: string, d: DocumentData, fields: string) {
    (sections[name] ??= []).push(pick(d, fields));
  }
  async function includeFinance(parent: DocumentReference, memberId?: string) {
    for await (const { key, row, goalId } of financeRows(parent)) {
      // A household balance combines other people's movements. Only the
      // personal owner receives that derived record in a private export.
      if (memberId && (key === "financeGoalBalances" || row.get("createdBy") !== memberId))
        continue;
      const section = key === "contributions" ? "financeContributions" : key;
      add(
        section,
        {
          ...row.data(),
          recordId: row.id,
          ...(goalId ? { goalId } : {}),
          scope: memberId ? "family" : "personal",
        },
        financeFields[key] + " recordId goalId scope version",
      );
    }
  }
  const departure = db.collection("financeDepartures").doc(uid);
  if (!(await departure.get()).exists) await includeFinance(profile);
  for await (const msg of rows(profile.collection("aylaMessages"))) {
    if (msg.get("role") === "user") add("aylaPrompts", msg.data(), "text");
  }
  for await (const { family, ids } of memberships(db, uid)) {
    if (family.id === p["family_id"]) {
      const index = await family.ref.collection("memberByUid").doc(uid).get();
      const id = index.get("member_id");
      if (
        ids.has(id) &&
        index.get("status") === "active" &&
        ["owner", "adult"].includes(index.get("role"))
      ) {
        const active = await family.ref.collection("members").doc(id).get();
        if (
          active.get("status") === "active" &&
          active.get("role") === index.get("role") &&
          active.get("user_id") === uid
        )
          await includeFinance(family.ref, id);
      }
    }
    const scan = (key: string, parent: DocumentReference = family.ref) =>
      rows(parent.collection(key));
    for (const [key, fields] of Object.entries(authored)) {
      for await (const row of scan(key)) {
        const d = row.data();
        if (
          d[
            key === "auditLog" ? "actor_user_id" : key === "aylaUsage" ? "user_id" : "created_by"
          ] === uid
        )
          add(key, d, fields);
      }
    }
    for (const [key, fields] of Object.entries(ownFields)) {
      if (key === "reads") continue;
      for await (const row of scan(key)) {
        const d = row.data();
        const subject =
          key === "members"
            ? row.id
            : (d["member_id"] ?? d["memberId"] ?? d["childMemberId"] ?? d["accountMemberId"]);
        if (!ids.has(subject)) continue;
        let columns = fields;
        if (key === "moneyLedger" && ids.has(d["createdBy"])) columns += " note";
        if (key === "emergencyInfo" && ids.has(d["updatedBy"])) columns += " notes";
        add(key, d, columns);
      }
    }
    for await (const thread of scan("threads")) {
      for await (const row of scan("messages", thread.ref)) {
        const d = row.data();
        if (ids.has(d["sender_id"])) add("messages", d, "kind text sticker deleted deleted_at");
      }
      for await (const row of scan("reads", thread.ref))
        if (ids.has(row.id)) add("reads", row.data(), ownFields["reads"]!);
    }
    for await (const row of scan("pings"))
      if (ids.has(row.get("fromMemberId"))) add("sentPings", row.data(), "type");
  }
  return {
    format: "AILEM 1",
    generatedAt: new Date().toISOString(),
    guide:
      "Personal records grouped by type. Timestamps are UTC ISO 8601. Money is in integer minor units. Finance amounts are in AZN qəpik. Scope distinguishes personal records from your own entries in your current household. Goal movements are separate from expenses. Voided rows are excluded from totals. Includes your own messages and prompts, not replies from others, AI-generated family summaries, shared contact lists, invitation codes, credentials or other members’ accounts. Empty groups may be absent.",
    account: {
      email: user.email,
      displayName: user.displayName,
      createdAt: new Date(user.metadata.creationTime).toISOString(),
    },
    profile: pick(p, "display_name language birthday timezone timezone_initialized"),
    preferences: {
      ...pick(pref, "quiet_hours_start quiet_hours_end"),
      notifications: pick(pref["notification_settings"] ?? {}, "family reminders"),
    },
    sections,
  };
}
