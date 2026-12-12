import firebaseConfig from "../../../firebase-applet-config.json";
import {
  decodeFirestoreFields,
  docResourceName,
  extractDocId,
  type FirestoreDoc,
  type FirestoreValue,
} from "../ayla/firestoreRest.server";

const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

export interface FirestoreRestWrite {
  update?: {
    name: string;
    fields: Record<string, FirestoreValue>;
  };
  updateMask?: { fieldPaths: string[] };
  currentDocument?: { exists?: boolean; updateTime?: string };
  updateTransforms?: Array<{
    fieldPath: string;
    setToServerValue: "REQUEST_TIME";
  }>;
}

export function tsVal(iso: string): FirestoreValue {
  return { timestampValue: iso };
}

export function intVal(n: number): FirestoreValue {
  if (!Number.isSafeInteger(n)) throw new Error("invalid_integer");
  return { integerValue: String(n) };
}

export function strVal(s: string): FirestoreValue {
  return { stringValue: s };
}

export function nullableStrVal(s: string | null): FirestoreValue {
  return s === null ? { nullValue: null } : { stringValue: s };
}

export function nullableTsVal(iso: string | null): FirestoreValue {
  return iso === null ? { nullValue: null } : { timestampValue: iso };
}

export function strListVal(items: readonly string[]): FirestoreValue {
  return {
    arrayValue: {
      values: items.map((s) => ({ stringValue: s })),
    },
  };
}

export async function beginFirestoreTransaction(idToken: string): Promise<string> {
  const res = await fetch(`${FIRESTORE_BASE}:beginTransaction`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ options: { readWrite: {} } }),
    signal: AbortSignal.timeout(6000),
  });
  if (res.status === 401) throw new Error("unauthorized");
  if (res.status === 403) throw new Error("forbidden");
  if (!res.ok) throw new Error("firestore_error");
  const json = (await res.json()) as { transaction?: string };
  if (!json.transaction) throw new Error("firestore_error");
  return json.transaction;
}

export async function rollbackFirestoreTransaction(
  transaction: string,
  idToken: string,
): Promise<void> {
  try {
    await fetch(`${FIRESTORE_BASE}:rollback`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${idToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ transaction }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // Best-effort rollback on abort
  }
}

export async function getDocInTransaction(
  docPath: string,
  transaction: string,
  idToken: string,
): Promise<{ id: string; data: Record<string, unknown>; updateTime?: string } | null> {
  const res = await fetch(
    `${FIRESTORE_BASE}/${docPath}?transaction=${encodeURIComponent(transaction)}`,
    {
      method: "GET",
      headers: { Authorization: `Bearer ${idToken}` },
      signal: AbortSignal.timeout(6000),
    },
  );
  if (res.status === 404) return null;
  if (res.status === 401) throw new Error("unauthorized");
  if (res.status === 403) throw new Error("forbidden");
  if (!res.ok) throw new Error("firestore_error");
  const doc = (await res.json()) as FirestoreDoc;
  return {
    id: extractDocId(doc.name),
    data: decodeFirestoreFields(doc.fields),
    ...(doc.updateTime ? { updateTime: doc.updateTime } : {}),
  };
}

export async function commitFirestoreTransaction(
  transaction: string,
  writes: FirestoreRestWrite[],
  idToken: string,
): Promise<{ commitTime: string }> {
  const res = await fetch(`${FIRESTORE_BASE}:commit`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ transaction, writes }),
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401) throw new Error("unauthorized");
  if (res.status === 403) throw new Error("forbidden");
  if (res.status === 400 || res.status === 409) {
    const text = await res.text().catch(() => "");
    if (text.includes("ALREADY_EXISTS") || text.includes("ABORTED") || res.status === 409) {
      throw new Error("tx_conflict");
    }
    throw new Error("firestore_rejected");
  }
  if (!res.ok) throw new Error("firestore_error");
  const json = (await res.json()) as { commitTime?: string };
  return { commitTime: json.commitTime ?? new Date().toISOString() };
}

export function buildCreateWrite(
  docPath: string,
  fields: Record<string, FirestoreValue>,
  serverTimeFields: string[],
): FirestoreRestWrite {
  return {
    update: {
      name: docResourceName(docPath),
      fields,
    },
    currentDocument: { exists: false },
    ...(serverTimeFields.length > 0
      ? {
          updateTransforms: serverTimeFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: "REQUEST_TIME" as const,
          })),
        }
      : {}),
  };
}

export function buildUpdateWrite(
  docPath: string,
  fields: Record<string, FirestoreValue>,
  updateTime: string,
  serverTimeFields: string[],
  maskFieldPaths?: string[],
): FirestoreRestWrite {
  return {
    update: {
      name: docResourceName(docPath),
      fields,
    },
    ...(maskFieldPaths ? { updateMask: { fieldPaths: maskFieldPaths } } : {}),
    currentDocument: { updateTime },
    ...(serverTimeFields.length > 0
      ? {
          updateTransforms: serverTimeFields.map((fieldPath) => ({
            fieldPath,
            setToServerValue: "REQUEST_TIME" as const,
          })),
        }
      : {}),
  };
}
