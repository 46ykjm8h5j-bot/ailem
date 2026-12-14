import {
  collection,
  doc,
  getDocs,
  getDocsFromServer,
  startAfter,
  type QueryDocumentSnapshot,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import {
  db,
  handleFirestoreError,
  OperationType,
  tsToIsoRequired,
} from "@/integrations/firebase/firebase";
import type {
  AuditLogRow,
  AylaMessageRow,
  AylaProposal,
  AylaProposalStatus,
} from "@/integrations/firebase/types";
import { AYLA_REPLY_MAX } from "./config";
import { organizerAction, readOrganizer } from "@/features/organizer/functions";

function parseProposal(raw: unknown): AylaProposal | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (
    (r["kind"] !== "event" && r["kind"] !== "task" && r["kind"] !== "grocery_item") ||
    (r["status"] !== "pending" && r["status"] !== "confirmed" && r["status"] !== "cancelled") ||
    typeof r["record_id"] !== "string" ||
    !r["data"] ||
    typeof r["data"] !== "object"
  ) {
    return null;
  }
  return raw as AylaProposal;
}

function mapAylaMessage(id: string, d: DocumentData): AylaMessageRow {
  return {
    id,
    user_id: String(d["user_id"] ?? ""),
    role: d["role"] === "user" ? "user" : "assistant",
    text: String(d["text"] ?? ""),
    proposal: parseProposal(d["proposal"]),
    safety_notice: Boolean(d["safety_notice"]),
    created_at: tsToIsoRequired(d["created_at"]),
  };
}

export async function fetchAylaMessages(userId: string): Promise<AylaMessageRow[]> {
  const messages = collection(db, "profiles", userId, "aylaMessages");
  const result: AylaMessageRow[] = [];
  let cursor: QueryDocumentSnapshot | undefined;
  for (;;) {
    const page = await getDocs(
      query(
        messages,
        orderBy("created_at", "desc"),
        ...(cursor ? [startAfter(cursor)] : []),
        limit(100),
      ),
    );
    for (const row of page.docs) result.push(mapAylaMessage(row.id, row.data()));
    if (page.size < 100) return result.reverse();
    cursor = page.docs.at(-1);
  }
}

export async function saveAylaMessage(
  userId: string,
  msg: Omit<AylaMessageRow, "created_at" | "user_id">,
): Promise<void> {
  if (msg.text.length > AYLA_REPLY_MAX) throw new Error("history_message_too_long");
  await setDoc(doc(db, "profiles", userId, "aylaMessages", msg.id), {
    id: msg.id,
    user_id: userId,
    role: msg.role,
    text: msg.text,
    proposal: msg.proposal,
    safety_notice: msg.safety_notice,
    created_at: serverTimestamp(),
  });
}

export async function setAylaProposalStatus(
  userId: string,
  messageId: string,
  proposal: AylaProposal,
  status: AylaProposalStatus,
): Promise<AylaProposal> {
  const updated: AylaProposal = { ...proposal, status };
  await updateDoc(doc(db, "profiles", userId, "aylaMessages", messageId), { proposal: updated });
  return updated;
}

export async function clearAylaHistory(userId: string): Promise<void> {
  const messages = collection(db, "profiles", userId, "aylaMessages");
  // Drain the first remaining page each time. A retry starts with the first
  // uncommitted page, and an offline cache can never signal completion.
  for (;;) {
    const page = await getDocsFromServer(query(messages, limit(200)));
    if (page.empty) return;
    const batch = writeBatch(db);
    for (const row of page.docs) batch.delete(row.ref);
    await batch.commit();
  }
}

export interface AylaActionDeps {
  runOrganizerAction?: typeof organizerAction;
  runReadOrganizer?: typeof readOrganizer;
  writeAuditLog?: (familyId: string, entry: Omit<AuditLogRow, "created_at">) => Promise<void>;
}

async function defaultWriteAuditLog(
  familyId: string,
  entry: Omit<AuditLogRow, "created_at">,
): Promise<void> {
  const path = `families/${familyId}/auditLog/${entry.id}`;
  try {
    await setDoc(doc(db, "families", familyId, "auditLog", entry.id), {
      ...entry,
      created_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function confirmAylaProposal(
  params: {
    familyId: string;
    userId: string;
    memberId: string;
    proposal: AylaProposal;
    defaultListName: string;
  },
  deps: AylaActionDeps = {},
): Promise<{ ok: boolean; error: "save" | "invalid" | "forbidden" | null }> {
  if (params.proposal.status !== "pending") {
    return { ok: false, error: "invalid" };
  }

  const runOrganizer = deps.runOrganizerAction ?? organizerAction;
  const runRead = deps.runReadOrganizer ?? readOrganizer;
  const writeAudit = deps.writeAuditLog ?? defaultWriteAuditLog;

  let auditAction: AuditLogRow["action"];
  let targetType: AuditLogRow["target_type"];

  if (params.proposal.kind === "event") {
    const res = await runOrganizer({
      familyId: params.familyId,
      id: params.proposal.record_id,
      action: "event_create",
      payload: {
        ...params.proposal.data,
        recurrence: null,
        followup_enabled: false,
        participants: [],
      },
    });
    if (!res.ok) return res;
    auditAction = "ayla_event_create";
    targetType = "event";
  } else if (params.proposal.kind === "task") {
    const res = await runOrganizer({
      familyId: params.familyId,
      id: params.proposal.record_id,
      action: "task_create",
      payload: {
        ...params.proposal.data,
        linked_event_id: null,
      },
    });
    if (!res.ok) return res;
    auditAction = "ayla_task_create";
    targetType = "task";
  } else {
    let listId = params.proposal.data.list_id;
    if (!listId) {
      const mainRes = await runRead({ familyId: params.familyId, section: "main_list" });
      if (mainRes.lists[0]) {
        listId = mainRes.lists[0].id;
      } else {
        listId = crypto.randomUUID();
        const createdList = await runOrganizer({
          familyId: params.familyId,
          id: listId,
          action: "list_create",
          payload: {
            name: params.defaultListName,
            kind: "weekly",
          },
        });
        if (!createdList.ok) return createdList;
      }
    }

    const res = await runOrganizer({
      familyId: params.familyId,
      id: params.proposal.record_id,
      action: "item_create",
      payload: {
        list_id: listId,
        name: params.proposal.data.name,
        quantity: params.proposal.data.quantity,
        note: params.proposal.data.note,
        category: params.proposal.data.category,
        assigned_member_id: params.proposal.data.assigned_member_id,
      },
    });
    if (!res.ok) return res;
    auditAction = "ayla_grocery_item_create";
    targetType = "grocery_item";
  }

  await writeAudit(params.familyId, {
    id: crypto.randomUUID(),
    family_id: params.familyId,
    actor_user_id: params.userId,
    actor_member_id: params.memberId,
    action: auditAction,
    source: "created via Ayla",
    target_type: targetType,
    target_id: params.proposal.record_id,
  });

  return { ok: true, error: null };
}
