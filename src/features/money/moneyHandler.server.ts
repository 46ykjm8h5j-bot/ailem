import { randomUUID } from "node:crypto";
import {
  firestoreGetDoc,
  firestoreRunQuery,
  verifyFirebaseBearerToken,
  type FirestoreValue,
} from "../ayla/firestoreRest.server";
import {
  beginFirestoreTransaction,
  buildCreateWrite,
  buildUpdateWrite,
  commitFirestoreTransaction,
  getDocInTransaction,
  intVal,
  nullableStrVal,
  rollbackFirestoreTransaction,
  strListVal,
  strVal,
  type FirestoreRestWrite,
} from "./firestoreTx.server";
import {
  MAX_MISSED_ALLOWANCE_PERIODS,
  MAX_SAFE_MINOR,
  VALID_BUCKETS,
  allowanceEntryId,
  applyLedgerDeltas,
  bucketBalance,
  calcAllowanceSplit,
  canChildMoveDirectly,
  canReverseLedgerEntry,
  computeDueAllowancePeriods,
  effectiveRuleStartPeriod,
  isAdultRole,
  isAllowedAllowanceSettlementPeriod,
  isValidPeriodForFrequency,
  requestLedgerIds,
  reversalEntryId,
} from "./logic";
import type {
  AllowanceFrequency,
  AllowanceRule,
  AllowanceSplit,
  MoneyBucket,
  MoneyLedgerEntry,
  MoneyLedgerType,
  MoneyRole,
  PurchaseRequestKind,
  SettleAllowancesResult,
  SettleSummaryItem,
} from "./types";

const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const COMPOSITE_ID_RE = /^[a-zA-Z0-9_-]{3,260}$/;
const ADULT_ENTRY_TYPES: readonly MoneyLedgerType[] = [
  "allowance",
  "bonus",
  "chore_reward",
  "gift",
  "spend",
  "adjustment",
  "refund",
  "given",
];

interface VerifiedActor {
  uid: string;
  idToken: string;
  familyId: string;
  memberId: string;
  role: MoneyRole;
}

function jsonResponse(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function isValidId(value: unknown): value is string {
  return typeof value === "string" && ID_RE.test(value);
}

function isValidCompositeId(value: unknown): value is string {
  return typeof value === "string" && COMPOSITE_ID_RE.test(value);
}

function isBucket(value: unknown): value is MoneyBucket {
  return typeof value === "string" && (VALID_BUCKETS as readonly string[]).includes(value);
}

function cleanNote(value: unknown, maxLen: number): string {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function makeShortId(prefix: string): string {
  return `${prefix}${randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

async function verifyFamilyActor(request: Request, familyId: unknown): Promise<VerifiedActor> {
  const { uid, idToken } = await verifyFirebaseBearerToken(request.headers.get("authorization"));
  if (!isValidId(familyId)) {
    throw new Error("invalid_input");
  }
  const indexDoc = await firestoreGetDoc(`families/${familyId}/memberByUid/${uid}`, idToken);
  if (!indexDoc || indexDoc.data["status"] !== "active") {
    throw new Error("forbidden");
  }
  const memberId = indexDoc.data["member_id"];
  const role = indexDoc.data["role"];
  if (
    !isValidId(memberId) ||
    (role !== "owner" && role !== "adult" && role !== "teen" && role !== "child")
  ) {
    throw new Error("forbidden");
  }
  return { uid, idToken, familyId, memberId, role };
}

function parseAccountDoc(doc: { data: Record<string, unknown>; updateTime?: string } | null): {
  exists: boolean;
  spendMinor: number;
  saveMinor: number;
  giveMinor: number;
  updateTime?: string;
} {
  if (!doc) {
    return { exists: false, spendMinor: 0, saveMinor: 0, giveMinor: 0 };
  }
  return {
    exists: true,
    spendMinor: Number(doc.data["spendMinor"] ?? 0),
    saveMinor: Number(doc.data["saveMinor"] ?? 0),
    giveMinor: Number(doc.data["giveMinor"] ?? 0),
    ...(doc.updateTime ? { updateTime: doc.updateTime } : {}),
  };
}

function buildAccountWrite(
  familyId: string,
  childMemberId: string,
  existing: { exists: boolean; updateTime?: string },
  next: { spendMinor: number; saveMinor: number; giveMinor: number },
  lastLedgerIds: string[],
): FirestoreRestWrite {
  const path = `families/${familyId}/moneyAccounts/${childMemberId}`;
  if (!existing.exists || !existing.updateTime) {
    return buildCreateWrite(
      path,
      {
        currency: strVal("AZN"),
        spendMinor: intVal(next.spendMinor),
        saveMinor: intVal(next.saveMinor),
        giveMinor: intVal(next.giveMinor),
        lastLedgerIds: strListVal(lastLedgerIds),
      },
      ["createdAt", "updatedAt"],
    );
  }
  return buildUpdateWrite(
    path,
    {
      spendMinor: intVal(next.spendMinor),
      saveMinor: intVal(next.saveMinor),
      giveMinor: intVal(next.giveMinor),
      lastLedgerIds: strListVal(lastLedgerIds),
    },
    existing.updateTime,
    ["updatedAt"],
    ["spendMinor", "saveMinor", "giveMinor", "lastLedgerIds"],
  );
}

function buildLedgerWrite(
  familyId: string,
  entryId: string,
  entry: {
    accountMemberId: string;
    bucket: MoneyBucket;
    type: MoneyLedgerType;
    amountMinor: number;
    note: string;
    createdBy: string;
    relatedRequestId: string | null;
    reversalOf: string | null;
  },
): FirestoreRestWrite {
  return buildCreateWrite(
    `families/${familyId}/moneyLedger/${entryId}`,
    {
      accountMemberId: strVal(entry.accountMemberId),
      bucket: strVal(entry.bucket),
      type: strVal(entry.type),
      amountMinor: intVal(entry.amountMinor),
      note: strVal(entry.note.slice(0, 100)),
      createdBy: strVal(entry.createdBy),
      relatedRequestId: nullableStrVal(entry.relatedRequestId),
      reversalOf: nullableStrVal(entry.reversalOf),
    },
    ["createdAt"],
  );
}

function buildAuditWrite(
  actor: VerifiedActor,
  params: {
    action:
      | "money_entry_added"
      | "money_bucket_moved"
      | "money_request_decided"
      | "money_allowance_settled"
      | "money_entry_reversed"
      | "money_given_out";
    targetType: "money_account" | "money_ledger" | "allowance_rule" | "purchase_request";
    targetId: string;
    detail: string;
  },
): FirestoreRestWrite {
  const logId = makeShortId("mlog");
  return buildCreateWrite(
    `families/${actor.familyId}/auditLog/${logId}`,
    {
      id: strVal(logId),
      family_id: strVal(actor.familyId),
      actor_user_id: strVal(actor.uid),
      actor_member_id: strVal(actor.memberId),
      action: strVal(params.action),
      source: strVal("money"),
      target_type: strVal(params.targetType),
      target_id: strVal(params.targetId),
      detail: strVal(params.detail.slice(0, 120)),
    },
    ["created_at"],
  );
}

// Early rejection only. The caller's token and the account rule enforce the
// current assignment again at commit, including revocation mid-transaction.
async function requireMoneyAccess(actor: VerifiedActor, child: string) {
  if (!isValidId(child)) throw new Error("invalid_input");
  if (!isAdultRole(actor.role)) {
    if (child !== actor.memberId) throw new Error("forbidden");
    return;
  }
  const pair = await firestoreGetDoc(
    `families/${actor.familyId}/guardians/${actor.memberId}_${child}`,
    actor.idToken,
  );
  if (
    child === actor.memberId ||
    pair?.data["child_member_id"] !== child ||
    pair.data["guardian_member_id"] !== actor.memberId
  )
    throw new Error("forbidden");
}

async function handleAddMoneyEntry(actor: VerifiedActor, body: Record<string, unknown>) {
  if (!isAdultRole(actor.role)) {
    return jsonResponse({ error: "forbidden" }, 403);
  }
  const childMemberId = body["childMemberId"];
  const type = body["type"];
  const bucket = body["bucket"];
  const amountMinor = body["amountMinor"];
  const note = cleanNote(body["note"], 100);

  if (
    !isValidId(childMemberId) ||
    !isBucket(bucket) ||
    typeof type !== "string" ||
    !(ADULT_ENTRY_TYPES as readonly string[]).includes(type) ||
    typeof amountMinor !== "number" ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor === 0 ||
    Math.abs(amountMinor) > MAX_SAFE_MINOR
  ) {
    return jsonResponse({ error: "invalid_input" }, 400);
  }

  await requireMoneyAccess(actor, childMemberId);
  const tx = await beginFirestoreTransaction(actor.idToken);
  try {
    const accDoc = await getDocInTransaction(
      `families/${actor.familyId}/moneyAccounts/${childMemberId}`,
      tx,
      actor.idToken,
    );
    const current = parseAccountDoc(accDoc);
    const next = applyLedgerDeltas(
      current,
      [{ bucket, amountMinor, type: type as MoneyLedgerType }],
      actor.role,
    );

    const entryId = makeShortId("led");
    const writes: FirestoreRestWrite[] = [
      buildLedgerWrite(actor.familyId, entryId, {
        accountMemberId: childMemberId,
        bucket,
        type: type as MoneyLedgerType,
        amountMinor,
        note,
        createdBy: actor.memberId,
        relatedRequestId: null,
        reversalOf: null,
      }),
      buildAccountWrite(actor.familyId, childMemberId, current, next, [entryId]),
      buildAuditWrite(actor, {
        action: "money_entry_added",
        targetType: "money_ledger",
        targetId: entryId,
        detail: `${childMemberId}:${type}:${bucket}:${amountMinor}`,
      }),
    ];

    const { commitTime } = await commitFirestoreTransaction(tx, writes, actor.idToken);
    return jsonResponse({ ok: true, entryId, balances: next, commitTime });
  } catch (err) {
    await rollbackFirestoreTransaction(tx, actor.idToken);
    throw err;
  }
}

async function handleMoveBetweenBuckets(actor: VerifiedActor, body: Record<string, unknown>) {
  const childMemberId = body["childMemberId"];
  const fromBucket = body["fromBucket"];
  const toBucket = body["toBucket"];
  const amountMinor = body["amountMinor"];
  const note = cleanNote(body["note"], 100);
  const title = cleanNote(body["title"], 80) || `${fromBucket} -> ${toBucket}`;

  if (
    !isValidId(childMemberId) ||
    !isBucket(fromBucket) ||
    !isBucket(toBucket) ||
    fromBucket === toBucket ||
    typeof amountMinor !== "number" ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    amountMinor > MAX_SAFE_MINOR
  ) {
    return jsonResponse({ error: "invalid_input" }, 400);
  }

  await requireMoneyAccess(actor, childMemberId);
  const adult = isAdultRole(actor.role);
  if (!adult && childMemberId !== actor.memberId) {
    return jsonResponse({ error: "forbidden" }, 403);
  }

  // Child moving OUT of save/give creates a pending bucket_move request for adult approval
  if (!adult && !canChildMoveDirectly(fromBucket, toBucket)) {
    const accDoc = await firestoreGetDoc(
      `families/${actor.familyId}/moneyAccounts/${childMemberId}`,
      actor.idToken,
    );
    const current = parseAccountDoc(accDoc);
    if (bucketBalance(current, fromBucket) < amountMinor) {
      return jsonResponse({ error: "insufficient_balance" }, 400);
    }

    const requestId = makeShortId("req");
    const tx = await beginFirestoreTransaction(actor.idToken);
    try {
      const writes: FirestoreRestWrite[] = [
        buildCreateWrite(
          `families/${actor.familyId}/purchaseRequests/${requestId}`,
          {
            childMemberId: strVal(childMemberId),
            kind: strVal("bucket_move"),
            title: strVal(title),
            amountMinor: intVal(amountMinor),
            note: strVal(cleanNote(body["note"], 200)),
            fromBucket: strVal(fromBucket),
            toBucket: strVal(toBucket),
            status: strVal("pending"),
            decidedBy: { nullValue: null },
            decisionNote: { nullValue: null },
            decidedAt: { nullValue: null },
          },
          ["createdAt"],
        ),
      ];
      await commitFirestoreTransaction(tx, writes, actor.idToken);
      return jsonResponse({ ok: true, mode: "pending_request", requestId });
    } catch (err) {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      throw err;
    }
  }

  // Immediate move (child spend -> save/give, or adult any pair)
  const tx = await beginFirestoreTransaction(actor.idToken);
  try {
    const accDoc = await getDocInTransaction(
      `families/${actor.familyId}/moneyAccounts/${childMemberId}`,
      tx,
      actor.idToken,
    );
    const current = parseAccountDoc(accDoc);
    if (bucketBalance(current, fromBucket) < amountMinor) {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      return jsonResponse({ error: "insufficient_balance" }, 400);
    }

    const next = applyLedgerDeltas(
      current,
      [
        { bucket: fromBucket, amountMinor: -amountMinor, type: "transfer_out" },
        { bucket: toBucket, amountMinor, type: "transfer_in" },
      ],
      actor.role,
    );

    const token = makeShortId("mv");
    const outId = `${token}_out`;
    const inId = `${token}_in`;

    const writes: FirestoreRestWrite[] = [
      buildLedgerWrite(actor.familyId, outId, {
        accountMemberId: childMemberId,
        bucket: fromBucket,
        type: "transfer_out",
        amountMinor: -amountMinor,
        note,
        createdBy: actor.memberId,
        relatedRequestId: null,
        reversalOf: null,
      }),
      buildLedgerWrite(actor.familyId, inId, {
        accountMemberId: childMemberId,
        bucket: toBucket,
        type: "transfer_in",
        amountMinor,
        note,
        createdBy: actor.memberId,
        relatedRequestId: null,
        reversalOf: null,
      }),
      buildAccountWrite(actor.familyId, childMemberId, current, next, [outId, inId]),
      buildAuditWrite(actor, {
        action: "money_bucket_moved",
        targetType: "money_account",
        targetId: childMemberId,
        detail: `${fromBucket}->${toBucket}:${amountMinor}`,
      }),
    ];

    const { commitTime } = await commitFirestoreTransaction(tx, writes, actor.idToken);
    return jsonResponse({
      ok: true,
      mode: "moved",
      entryIds: [outId, inId],
      balances: next,
      commitTime,
    });
  } catch (err) {
    await rollbackFirestoreTransaction(tx, actor.idToken);
    throw err;
  }
}

async function handleDecidePurchaseRequest(actor: VerifiedActor, body: Record<string, unknown>) {
  if (!isAdultRole(actor.role)) {
    return jsonResponse({ error: "forbidden" }, 403);
  }
  const requestId = body["requestId"];
  const decision = body["decision"];
  const decisionNote = cleanNote(body["decisionNote"], 200);

  if (!isValidId(requestId) || (decision !== "approved" && decision !== "declined")) {
    return jsonResponse({ error: "invalid_input" }, 400);
  }

  const tx = await beginFirestoreTransaction(actor.idToken);
  try {
    const reqPath = `families/${actor.familyId}/purchaseRequests/${requestId}`;
    const reqDoc = await getDocInTransaction(reqPath, tx, actor.idToken);
    if (!reqDoc || !reqDoc.updateTime) {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      return jsonResponse({ error: "not_found" }, 404);
    }

    const reqData = reqDoc.data;
    const childMemberId = String(reqData["childMemberId"] ?? "");
    await requireMoneyAccess(actor, childMemberId);
    const status = String(reqData["status"] ?? "");
    const kind = String(reqData["kind"] ?? "purchase") as PurchaseRequestKind;
    const amountMinor = Number(reqData["amountMinor"] ?? 0);
    const title = String(reqData["title"] ?? "");
    const fromBucket = (reqData["fromBucket"] as MoneyBucket | null) ?? null;
    const toBucket = (reqData["toBucket"] as MoneyBucket | null) ?? null;

    if (childMemberId === actor.memberId) {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      return jsonResponse({ error: "forbidden" }, 403);
    }
    if (status !== "pending") {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      return jsonResponse({ error: "already_decided" }, 409);
    }

    const reqUpdate = buildUpdateWrite(
      reqPath,
      {
        status: strVal(decision),
        decidedBy: strVal(actor.memberId),
        decisionNote: decisionNote ? strVal(decisionNote) : { nullValue: null },
      },
      reqDoc.updateTime,
      ["decidedAt"],
      ["status", "decidedBy", "decisionNote"],
    );

    if (decision === "declined") {
      const writes: FirestoreRestWrite[] = [
        reqUpdate,
        buildAuditWrite(actor, {
          action: "money_request_decided",
          targetType: "purchase_request",
          targetId: requestId,
          detail: `declined:${kind}:${amountMinor}`,
        }),
      ];
      const { commitTime } = await commitFirestoreTransaction(tx, writes, actor.idToken);
      return jsonResponse({ ok: true, status: "declined", commitTime });
    }

    // Approved: verify balance and write matching ledger entries in the same transaction
    const accDoc = await getDocInTransaction(
      `families/${actor.familyId}/moneyAccounts/${childMemberId}`,
      tx,
      actor.idToken,
    );
    const current = parseAccountDoc(accDoc);
    const ids = requestLedgerIds(requestId, kind);
    const ledgerNote = (decisionNote || title).slice(0, 100);
    const writes: FirestoreRestWrite[] = [];
    let nextBalances: { spendMinor: number; saveMinor: number; giveMinor: number };

    if (kind === "purchase") {
      if (current.spendMinor < amountMinor) {
        await rollbackFirestoreTransaction(tx, actor.idToken);
        return jsonResponse({ error: "insufficient_balance" }, 400);
      }
      nextBalances = applyLedgerDeltas(
        current,
        [{ bucket: "spend", amountMinor: -amountMinor, type: "spend" }],
        actor.role,
      );
      writes.push(
        buildLedgerWrite(actor.familyId, ids.primary, {
          accountMemberId: childMemberId,
          bucket: "spend",
          type: "spend",
          amountMinor: -amountMinor,
          note: ledgerNote,
          createdBy: actor.memberId,
          relatedRequestId: requestId,
          reversalOf: null,
        }),
        buildAccountWrite(actor.familyId, childMemberId, current, nextBalances, [ids.primary]),
        reqUpdate,
        buildAuditWrite(actor, {
          action: "money_request_decided",
          targetType: "purchase_request",
          targetId: requestId,
          detail: `approved:purchase:${amountMinor}`,
        }),
      );
    } else if (kind === "give_out") {
      if (current.giveMinor < amountMinor) {
        await rollbackFirestoreTransaction(tx, actor.idToken);
        return jsonResponse({ error: "insufficient_balance" }, 400);
      }
      nextBalances = applyLedgerDeltas(
        current,
        [{ bucket: "give", amountMinor: -amountMinor, type: "given" }],
        actor.role,
      );
      writes.push(
        buildLedgerWrite(actor.familyId, ids.primary, {
          accountMemberId: childMemberId,
          bucket: "give",
          type: "given",
          amountMinor: -amountMinor,
          note: ledgerNote,
          createdBy: actor.memberId,
          relatedRequestId: requestId,
          reversalOf: null,
        }),
        buildAccountWrite(actor.familyId, childMemberId, current, nextBalances, [ids.primary]),
        reqUpdate,
        buildAuditWrite(actor, {
          action: "money_given_out",
          targetType: "purchase_request",
          targetId: requestId,
          detail: `approved:give_out:${amountMinor}`,
        }),
      );
    } else {
      // bucket_move
      if (!fromBucket || !toBucket || !ids.secondary) {
        await rollbackFirestoreTransaction(tx, actor.idToken);
        return jsonResponse({ error: "invalid_input" }, 400);
      }
      if (bucketBalance(current, fromBucket) < amountMinor) {
        await rollbackFirestoreTransaction(tx, actor.idToken);
        return jsonResponse({ error: "insufficient_balance" }, 400);
      }
      nextBalances = applyLedgerDeltas(
        current,
        [
          { bucket: fromBucket, amountMinor: -amountMinor, type: "transfer_out" },
          { bucket: toBucket, amountMinor, type: "transfer_in" },
        ],
        actor.role,
      );
      writes.push(
        buildLedgerWrite(actor.familyId, ids.primary, {
          accountMemberId: childMemberId,
          bucket: fromBucket,
          type: "transfer_out",
          amountMinor: -amountMinor,
          note: ledgerNote,
          createdBy: actor.memberId,
          relatedRequestId: requestId,
          reversalOf: null,
        }),
        buildLedgerWrite(actor.familyId, ids.secondary, {
          accountMemberId: childMemberId,
          bucket: toBucket,
          type: "transfer_in",
          amountMinor,
          note: ledgerNote,
          createdBy: actor.memberId,
          relatedRequestId: requestId,
          reversalOf: null,
        }),
        buildAccountWrite(actor.familyId, childMemberId, current, nextBalances, [
          ids.primary,
          ids.secondary,
        ]),
        reqUpdate,
        buildAuditWrite(actor, {
          action: "money_bucket_moved",
          targetType: "purchase_request",
          targetId: requestId,
          detail: `approved:${fromBucket}->${toBucket}:${amountMinor}`,
        }),
      );
    }

    const { commitTime } = await commitFirestoreTransaction(tx, writes, actor.idToken);
    return jsonResponse({ ok: true, status: "approved", balances: nextBalances, commitTime });
  } catch (err) {
    await rollbackFirestoreTransaction(tx, actor.idToken);
    throw err;
  }
}

function parseAllowanceRuleDoc(
  id: string,
  data: Record<string, unknown>,
  now: Date = new Date(),
): { rule: AllowanceRule; needsStartPeriodMigration: boolean } | null {
  const childMemberId = data["childMemberId"];
  const amountMinor = Number(data["amountMinor"] ?? 0);
  const frequency = data["frequency"];
  const splitRaw = data["split"] as Record<string, unknown> | undefined;
  if (
    !isValidId(childMemberId) ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    (frequency !== "weekly" && frequency !== "monthly") ||
    !splitRaw
  ) {
    return null;
  }
  const split: AllowanceSplit = {
    spendPct: Number(splitRaw["spendPct"] ?? 0),
    savePct: Number(splitRaw["savePct"] ?? 0),
    givePct: Number(splitRaw["givePct"] ?? 0),
  };
  const freq = frequency as AllowanceFrequency;
  const lastSettledPeriod =
    typeof data["lastSettledPeriod"] === "string" ? data["lastSettledPeriod"] : null;
  const createdAt = String(data["createdAt"] ?? "");
  const rawStart = typeof data["startPeriod"] === "string" ? data["startPeriod"] : null;
  const hasValidStoredStart = rawStart !== null && isValidPeriodForFrequency(freq, rawStart);
  const startPeriod = effectiveRuleStartPeriod(
    {
      frequency: freq,
      startPeriod: hasValidStoredStart ? rawStart : null,
      lastSettledPeriod,
      createdAt,
    },
    now,
  );

  return {
    rule: {
      id,
      childMemberId,
      amountMinor,
      frequency: freq,
      dayOfWeek: data["dayOfWeek"] === null ? null : Number(data["dayOfWeek"]),
      dayOfMonth: data["dayOfMonth"] === null ? null : Number(data["dayOfMonth"]),
      split,
      active: Boolean(data["active"]),
      pausedUntil: typeof data["pausedUntil"] === "string" ? data["pausedUntil"] : null,
      createdBy: String(data["createdBy"] ?? ""),
      startPeriod,
      lastSettledPeriod,
      createdAt,
      updatedAt: String(data["updatedAt"] ?? ""),
    },
    needsStartPeriodMigration: !hasValidStoredStart,
  };
}

async function handleSettleAllowances(actor: VerifiedActor, body: Record<string, unknown>) {
  const adult = isAdultRole(actor.role);
  const requestedChild = body["childMemberId"];
  const targetChildId = requestedChild ?? (adult ? null : actor.memberId);
  if (!isValidId(targetChildId)) throw new Error("invalid_input");
  await requireMoneyAccess(actor, targetChildId);
  const queryOptions = {
    where: {
      fieldFilter: {
        field: { fieldPath: "childMemberId" },
        op: "EQUAL" as const,
        value: { stringValue: targetChildId } as FirestoreValue,
      },
    },
    limit: 50,
  };

  const ruleDocs = await firestoreRunQuery(
    `families/${actor.familyId}`,
    "allowanceRules",
    actor.idToken,
    queryOptions,
  );

  const now = new Date();
  const settled: SettleSummaryItem[] = [];
  let totalPeriodsSettled = 0;

  for (const row of ruleDocs) {
    const parsedRow = parseAllowanceRuleDoc(row.id, row.data, now);
    if (!parsedRow) continue;
    const { rule, needsStartPeriodMigration } = parsedRow;
    if (rule.childMemberId !== targetChildId) throw new Error("forbidden");

    const duePeriods = rule.active
      ? computeDueAllowancePeriods(rule, now, MAX_MISSED_ALLOWANCE_PERIODS)
      : [];

    // Lazily migrate legacy rules missing startPeriod when an adult runs settlement and no periods are due
    if (duePeriods.length === 0) {
      if (needsStartPeriodMigration && adult) {
        const tx = await beginFirestoreTransaction(actor.idToken);
        try {
          const freshDoc = await getDocInTransaction(
            `families/${actor.familyId}/allowanceRules/${rule.id}`,
            tx,
            actor.idToken,
          );
          if (freshDoc?.updateTime) {
            const freshParsed = parseAllowanceRuleDoc(freshDoc.id, freshDoc.data, now);
            if (freshParsed?.needsStartPeriodMigration) {
              await commitFirestoreTransaction(
                tx,
                [
                  buildUpdateWrite(
                    `families/${actor.familyId}/allowanceRules/${rule.id}`,
                    { startPeriod: strVal(freshParsed.rule.startPeriod) },
                    freshDoc.updateTime,
                    ["updatedAt"],
                    ["startPeriod"],
                  ),
                ],
                actor.idToken,
              );
            } else {
              await rollbackFirestoreTransaction(tx, actor.idToken);
            }
          } else {
            await rollbackFirestoreTransaction(tx, actor.idToken);
          }
        } catch {
          await rollbackFirestoreTransaction(tx, actor.idToken);
        }
      }
      continue;
    }

    const item: SettleSummaryItem = {
      ruleId: rule.id,
      childMemberId: rule.childMemberId,
      periodsSettled: [],
      totalAddedMinor: 0,
      skippedAlreadyPaid: [],
    };

    for (const period of duePeriods) {
      const tx = await beginFirestoreTransaction(actor.idToken);
      try {
        const freshRuleDoc = await getDocInTransaction(
          `families/${actor.familyId}/allowanceRules/${rule.id}`,
          tx,
          actor.idToken,
        );
        if (!freshRuleDoc || !freshRuleDoc.updateTime) {
          await rollbackFirestoreTransaction(tx, actor.idToken);
          break;
        }
        const freshParsed = parseAllowanceRuleDoc(freshRuleDoc.id, freshRuleDoc.data, now);
        if (!freshParsed) {
          await rollbackFirestoreTransaction(tx, actor.idToken);
          break;
        }
        const freshRule = freshParsed.rule;
        if (
          freshRule.childMemberId !== targetChildId ||
          !freshRule.active ||
          (freshRule.pausedUntil && Date.parse(freshRule.pausedUntil) > now.getTime())
        ) {
          await rollbackFirestoreTransaction(tx, actor.idToken);
          break;
        }
        if (freshRule.lastSettledPeriod && freshRule.lastSettledPeriod >= period) {
          await rollbackFirestoreTransaction(tx, actor.idToken);
          item.skippedAlreadyPaid.push(period);
          continue;
        }
        if (
          !isAllowedAllowanceSettlementPeriod(freshRule, period, now, MAX_MISSED_ALLOWANCE_PERIODS)
        ) {
          await rollbackFirestoreTransaction(tx, actor.idToken);
          continue;
        }

        const splitAmounts = calcAllowanceSplit(freshRule.amountMinor, freshRule.split);
        const accDoc = await getDocInTransaction(
          `families/${actor.familyId}/moneyAccounts/${freshRule.childMemberId}`,
          tx,
          actor.idToken,
        );
        const current = parseAccountDoc(accDoc);

        const deltas: Array<{ bucket: MoneyBucket; amountMinor: number; type: MoneyLedgerType }> =
          [];
        const ledgerWrites: FirestoreRestWrite[] = [];
        const entryIds: string[] = [];

        for (const bucket of VALID_BUCKETS) {
          const amt = splitAmounts[bucket];
          if (amt <= 0) continue;
          const entryId = allowanceEntryId(freshRule.id, period, bucket);
          entryIds.push(entryId);
          deltas.push({ bucket, amountMinor: amt, type: "allowance" });
          ledgerWrites.push(
            buildLedgerWrite(actor.familyId, entryId, {
              accountMemberId: freshRule.childMemberId,
              bucket,
              type: "allowance",
              amountMinor: amt,
              note: period,
              createdBy: actor.memberId,
              relatedRequestId: null,
              reversalOf: null,
            }),
          );
        }

        const nextBalances = applyLedgerDeltas(current, deltas, actor.role);
        const ruleUpdateFields: Record<string, FirestoreValue> = {
          lastSettledPeriod: strVal(period),
        };
        const ruleUpdateMask = ["lastSettledPeriod"];
        if (freshParsed.needsStartPeriodMigration) {
          ruleUpdateFields["startPeriod"] = strVal(freshRule.startPeriod);
          ruleUpdateMask.push("startPeriod");
        }

        const writes: FirestoreRestWrite[] = [
          ...ledgerWrites,
          buildAccountWrite(
            actor.familyId,
            freshRule.childMemberId,
            current,
            nextBalances,
            entryIds,
          ),
          buildUpdateWrite(
            `families/${actor.familyId}/allowanceRules/${freshRule.id}`,
            ruleUpdateFields,
            freshRuleDoc.updateTime,
            ["updatedAt"],
            ruleUpdateMask,
          ),
          buildAuditWrite(actor, {
            action: "money_allowance_settled",
            targetType: "allowance_rule",
            targetId: freshRule.id,
            detail: `${period}:+${freshRule.amountMinor}`,
          }),
        ];

        if (!Number.isSafeInteger(item.totalAddedMinor + freshRule.amountMinor))
          throw new Error("invalid_amount");
        await commitFirestoreTransaction(tx, writes, actor.idToken);
        item.periodsSettled.push(period);
        item.totalAddedMinor += freshRule.amountMinor;
        totalPeriodsSettled += 1;
      } catch (err) {
        await rollbackFirestoreTransaction(tx, actor.idToken);
        if (err instanceof Error && err.message === "tx_conflict") {
          // An unrelated balance edit can abort a transaction too.
          const latest = await firestoreGetDoc(
            `families/${actor.familyId}/allowanceRules/${rule.id}`,
            actor.idToken,
          );
          const paid = latest?.data["lastSettledPeriod"];
          if (
            typeof paid !== "string" ||
            paid < period ||
            latest?.data["childMemberId"] !== targetChildId ||
            latest.data["frequency"] !== rule.frequency
          )
            throw err;
          item.skippedAlreadyPaid.push(period);
          continue;
        }
        throw err;
      }
    }

    if (item.periodsSettled.length > 0 || item.skippedAlreadyPaid.length > 0) {
      settled.push(item);
    }
  }

  const result: SettleAllowancesResult = { settled, totalPeriodsSettled };
  return jsonResponse({ ok: true, ...result });
}

async function handleReverseEntry(actor: VerifiedActor, body: Record<string, unknown>) {
  if (!isAdultRole(actor.role)) {
    return jsonResponse({ error: "forbidden" }, 403);
  }
  const entryId = body["entryId"];
  const note = cleanNote(body["note"], 100);
  if (!isValidCompositeId(entryId)) {
    return jsonResponse({ error: "invalid_input" }, 400);
  }

  const revId = reversalEntryId(entryId);
  const tx = await beginFirestoreTransaction(actor.idToken);
  try {
    const origDoc = await getDocInTransaction(
      `families/${actor.familyId}/moneyLedger/${entryId}`,
      tx,
      actor.idToken,
    );
    if (!origDoc) {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      return jsonResponse({ error: "not_found" }, 404);
    }

    await requireMoneyAccess(actor, String(origDoc.data["accountMemberId"] ?? ""));
    // The create-only rev_<id> precondition prevents a second reversal.
    const origEntry: Pick<MoneyLedgerEntry, "id" | "reversalOf"> = {
      id: origDoc.id,
      reversalOf:
        typeof origDoc.data["reversalOf"] === "string" ? origDoc.data["reversalOf"] : null,
    };
    const check = canReverseLedgerEntry(origEntry, false);
    if (!check.ok) {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      return jsonResponse({ error: check.reason }, check.reason === "already_reversed" ? 409 : 400);
    }

    const accountMemberId = String(origDoc.data["accountMemberId"] ?? "");
    const bucket = String(origDoc.data["bucket"] ?? "") as MoneyBucket;
    const origAmount = Number(origDoc.data["amountMinor"] ?? 0);
    const reverseAmount = -origAmount;

    const accDoc = await getDocInTransaction(
      `families/${actor.familyId}/moneyAccounts/${accountMemberId}`,
      tx,
      actor.idToken,
    );
    const current = parseAccountDoc(accDoc);
    const next = applyLedgerDeltas(
      current,
      [{ bucket, amountMinor: reverseAmount, type: "adjustment" }],
      actor.role,
    );

    const writes: FirestoreRestWrite[] = [
      buildLedgerWrite(actor.familyId, revId, {
        accountMemberId,
        bucket,
        type: "adjustment",
        amountMinor: reverseAmount,
        note: note || `Reversal of ${entryId}`.slice(0, 100),
        createdBy: actor.memberId,
        relatedRequestId: null,
        reversalOf: entryId,
      }),
      buildAccountWrite(actor.familyId, accountMemberId, current, next, [revId]),
      buildAuditWrite(actor, {
        action: "money_entry_reversed",
        targetType: "money_ledger",
        targetId: revId,
        detail: `reversed:${entryId}:${reverseAmount}`,
      }),
    ];

    const { commitTime } = await commitFirestoreTransaction(tx, writes, actor.idToken);
    return jsonResponse({ ok: true, reversalEntryId: revId, balances: next, commitTime });
  } catch (err) {
    await rollbackFirestoreTransaction(tx, actor.idToken);
    if (
      err instanceof Error &&
      err.message === "tx_conflict" &&
      (await firestoreGetDoc(
        `families/${actor.familyId}/moneyLedger/${revId}`,
        actor.idToken,
      ).catch(() => null))
    ) {
      return jsonResponse({ error: "already_reversed" }, 409);
    }
    throw err;
  }
}

async function handleGiveOut(actor: VerifiedActor, body: Record<string, unknown>) {
  const childMemberId = body["childMemberId"];
  const recipient = cleanNote(body["recipient"], 80);
  const amountMinor = body["amountMinor"];
  const note = cleanNote(body["note"], 200);
  const mode = body["mode"] === "direct" ? "direct" : "request";

  if (
    !isValidId(childMemberId) ||
    !recipient ||
    typeof amountMinor !== "number" ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor <= 0 ||
    amountMinor > MAX_SAFE_MINOR
  ) {
    return jsonResponse({ error: "invalid_input" }, 400);
  }

  await requireMoneyAccess(actor, childMemberId);
  const adult = isAdultRole(actor.role);
  if (mode === "direct") {
    if (!adult) return jsonResponse({ error: "forbidden" }, 403);
    const tx = await beginFirestoreTransaction(actor.idToken);
    try {
      const accDoc = await getDocInTransaction(
        `families/${actor.familyId}/moneyAccounts/${childMemberId}`,
        tx,
        actor.idToken,
      );
      const current = parseAccountDoc(accDoc);
      if (current.giveMinor < amountMinor) {
        await rollbackFirestoreTransaction(tx, actor.idToken);
        return jsonResponse({ error: "insufficient_balance" }, 400);
      }
      const next = applyLedgerDeltas(
        current,
        [{ bucket: "give", amountMinor: -amountMinor, type: "given" }],
        actor.role,
      );
      const entryId = makeShortId("giv");
      const ledgerNote = note ? `${recipient} — ${note}`.slice(0, 100) : recipient;
      const writes: FirestoreRestWrite[] = [
        buildLedgerWrite(actor.familyId, entryId, {
          accountMemberId: childMemberId,
          bucket: "give",
          type: "given",
          amountMinor: -amountMinor,
          note: ledgerNote,
          createdBy: actor.memberId,
          relatedRequestId: null,
          reversalOf: null,
        }),
        buildAccountWrite(actor.familyId, childMemberId, current, next, [entryId]),
        buildAuditWrite(actor, {
          action: "money_given_out",
          targetType: "money_ledger",
          targetId: entryId,
          detail: `${childMemberId}:give:${amountMinor}`,
        }),
      ];
      const { commitTime } = await commitFirestoreTransaction(tx, writes, actor.idToken);
      return jsonResponse({ ok: true, mode: "direct", entryId, balances: next, commitTime });
    } catch (err) {
      await rollbackFirestoreTransaction(tx, actor.idToken);
      throw err;
    }
  }

  // Child (or own requester) creates a pending give_out request for adult confirmation
  if (childMemberId !== actor.memberId) {
    return jsonResponse({ error: "forbidden" }, 403);
  }
  const accDoc = await firestoreGetDoc(
    `families/${actor.familyId}/moneyAccounts/${childMemberId}`,
    actor.idToken,
  );
  const current = parseAccountDoc(accDoc);
  if (current.giveMinor < amountMinor) {
    return jsonResponse({ error: "insufficient_balance" }, 400);
  }

  const requestId = makeShortId("req");
  const tx = await beginFirestoreTransaction(actor.idToken);
  try {
    const writes: FirestoreRestWrite[] = [
      buildCreateWrite(
        `families/${actor.familyId}/purchaseRequests/${requestId}`,
        {
          childMemberId: strVal(childMemberId),
          kind: strVal("give_out"),
          title: strVal(recipient),
          amountMinor: intVal(amountMinor),
          note: strVal(note),
          fromBucket: strVal("give"),
          toBucket: { nullValue: null },
          status: strVal("pending"),
          decidedBy: { nullValue: null },
          decisionNote: { nullValue: null },
          decidedAt: { nullValue: null },
        },
        ["createdAt"],
      ),
    ];
    await commitFirestoreTransaction(tx, writes, actor.idToken);
    return jsonResponse({ ok: true, mode: "pending_request", requestId });
  } catch (err) {
    await rollbackFirestoreTransaction(tx, actor.idToken);
    throw err;
  }
}

export async function handleMoneyRequest(request: Request, pathname: string): Promise<Response> {
  if (request.method !== "POST") {
    return jsonResponse({ error: "method_not_allowed" }, 405);
  }

  let body: Record<string, unknown>;
  try {
    const parsed = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return jsonResponse({ error: "invalid_input" }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return jsonResponse({ error: "invalid_input" }, 400);
  }

  let actor: VerifiedActor;
  try {
    actor = await verifyFamilyActor(request, body["familyId"]);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "unauthorized";
    if (msg === "forbidden") return jsonResponse({ error: "forbidden" }, 403);
    if (msg === "invalid_input") return jsonResponse({ error: "invalid_input" }, 400);
    return jsonResponse({ error: "unauthorized" }, 401);
  }

  try {
    switch (pathname) {
      case "/api/money/add-entry":
        return await handleAddMoneyEntry(actor, body);
      case "/api/money/move":
        return await handleMoveBetweenBuckets(actor, body);
      case "/api/money/decide-request":
        return await handleDecidePurchaseRequest(actor, body);
      case "/api/money/settle-allowances":
        return await handleSettleAllowances(actor, body);
      case "/api/money/reverse-entry":
        return await handleReverseEntry(actor, body);
      case "/api/money/give-out":
        return await handleGiveOut(actor, body);
      default:
        return jsonResponse({ error: "not_found" }, 404);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "internal_error";
    if (msg === "insufficient_balance") return jsonResponse({ error: "insufficient_balance" }, 400);
    if (msg === "forbidden") return jsonResponse({ error: "forbidden" }, 403);
    if (msg === "unauthorized") return jsonResponse({ error: "unauthorized" }, 401);
    if (msg === "tx_conflict") return jsonResponse({ error: "conflict" }, 409);
    if (msg === "invalid_input" || msg === "invalid_amount" || msg === "invalid_split") {
      return jsonResponse({ error: msg }, 400);
    }
    return jsonResponse({ error: "money_action_failed" }, 500);
  }
}
