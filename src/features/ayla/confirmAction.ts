import {
  collection,
  doc,
  getDocs,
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
  const path = `profiles/${userId}/aylaMessages`;
  let snap;
  try {
    snap = await getDocs(
      query(
        collection(db, "profiles", userId, "aylaMessages"),
        orderBy("created_at", "asc"),
        limit(100),
      ),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
  return snap.docs.map((d) => mapAylaMessage(d.id, d.data()));
}

export async function saveAylaMessage(
  userId: string,
  msg: Omit<AylaMessageRow, "created_at" | "user_id">,
): Promise<void> {
  const path = `profiles/${userId}/aylaMessages/${msg.id}`;
  try {
    await setDoc(doc(db, "profiles", userId, "aylaMessages", msg.id), {
      id: msg.id,
      user_id: userId,
      role: msg.role,
      text: msg.text.slice(0, 12000),
      proposal: msg.proposal,
      safety_notice: msg.safety_notice,
      created_at: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function setAylaProposalStatus(
  userId: string,
  messageId: string,
  proposal: AylaProposal,
  status: AylaProposalStatus,
): Promise<AylaProposal> {
  const updated: AylaProposal = { ...proposal, status };
  const path = `profiles/${userId}/aylaMessages/${messageId}`;
  try {
    await updateDoc(doc(db, "profiles", userId, "aylaMessages", messageId), {
      proposal: updated,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return updated;
}

export async function clearAylaHistory(userId: string): Promise<void> {
  const path = `profiles/${userId}/aylaMessages`;
  let snap;
  try {
    snap = await getDocs(query(collection(db, "profiles", userId, "aylaMessages"), limit(400)));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
  if (snap.empty) return;

  const batch = writeBatch(db);
  for (const docSnap of snap.docs) {
    batch.delete(docSnap.ref);
  }
  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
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
