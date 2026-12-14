import firebaseConfig from "../../../firebase-applet-config.json";

export interface FirestoreValue {
  nullValue?: null;
  booleanValue?: boolean;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
  stringValue?: string;
  arrayValue?: { values?: FirestoreValue[] };
  mapValue?: { fields?: Record<string, FirestoreValue> };
}

export interface FirestoreDoc {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
}

const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents`;

export function docResourceName(docPath: string): string {
  return `projects/${firebaseConfig.projectId}/databases/${firebaseConfig.firestoreDatabaseId}/documents/${docPath}`;
}

export function extractDocId(name: string): string {
  const parts = name.split("/");
  return parts[parts.length - 1] ?? "";
}

export function decodeFirestoreValue(v: FirestoreValue | undefined): unknown {
  if (!v) return null;
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("timestampValue" in v) return v.timestampValue;
  if ("stringValue" in v) return v.stringValue;
  if ("arrayValue" in v) {
    return (v.arrayValue?.values ?? []).map((item) => decodeFirestoreValue(item));
  }
  if ("mapValue" in v) {
    const out: Record<string, unknown> = {};
    const fields = v.mapValue?.fields ?? {};
    for (const [k, val] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(val);
    }
    return out;
  }
  return null;
}

export function decodeFirestoreFields(
  fields: Record<string, FirestoreValue> | undefined,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields) return out;
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

export function encodeFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => encodeFirestoreValue(item)) } };
  }
  if (typeof val === "object") {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export async function verifyFirebaseBearerToken(authHeader: string | null): Promise<{
  uid: string;
  idToken: string;
}> {
  const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
  if (!token || token.length > 8192) {
    throw new Error("unauthorized");
  }

  const res = await fetch(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ idToken: token }),
      signal: AbortSignal.timeout(5000),
    },
  );
  if (!res.ok) {
    throw new Error("unauthorized");
  }

  const data = (await res.json()) as {
    users?: Array<{ localId?: string; emailVerified?: boolean }>;
  };
  const user = data.users?.[0];
  if (!user?.localId || user.emailVerified !== true) {
    throw new Error("unauthorized");
  }

  return { uid: user.localId, idToken: token };
}

export async function firestoreGetDoc(
  docPath: string,
  idToken: string,
): Promise<{ id: string; data: Record<string, unknown>; updateTime?: string } | null> {
  const res = await fetch(`${FIRESTORE_BASE}/${docPath}`, {
    method: "GET",
    headers: { Authorization: `Bearer ${idToken}` },
    signal: AbortSignal.timeout(6000),
  });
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

export type StructuredQueryFilter =
  | {
      fieldFilter: {
        field: { fieldPath: string };
        op: "GREATER_THAN_OR_EQUAL" | "LESS_THAN_OR_EQUAL" | "EQUAL" | "ARRAY_CONTAINS" | "IN";
        value: FirestoreValue;
      };
    }
  | {
      compositeFilter: {
        op: "AND";
        filters: StructuredQueryFilter[];
      };
    };

export async function firestoreRunQuery(
  parentDocPath: string | null,
  collectionId: string,
  idToken: string,
  options?: { where?: StructuredQueryFilter; limit?: number | null },
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const base = parentDocPath
    ? `${FIRESTORE_BASE}/${parentDocPath}:runQuery`
    : `${FIRESTORE_BASE}:runQuery`;
  const structuredQuery: Record<string, unknown> = {
    from: [{ collectionId }],
    ...(options?.limit === null ? {} : { limit: options?.limit ?? 200 }),
  };
  if (options?.where) {
    structuredQuery["where"] = options.where;
  }

  const res = await fetch(base, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ structuredQuery }),
    signal: AbortSignal.timeout(8000),
  });
  if (res.status === 401) throw new Error("unauthorized");
  if (res.status === 403) throw new Error("forbidden");
  if (!res.ok) throw new Error("firestore_error");

  const rows = (await res.json()) as Array<{ document?: FirestoreDoc }>;
  const docs: Array<{ id: string; data: Record<string, unknown> }> = [];
  for (const row of rows) {
    if (!row.document) continue;
    docs.push({
      id: extractDocId(row.document.name),
      data: decodeFirestoreFields(row.document.fields),
    });
  }
  return docs;
}

export async function firestoreCommitUsageIncrement(params: {
  familyId: string;
  uid: string;
  date: string;
  idToken: string;
  currentCount: number;
  existingUpdateTime?: string;
  counters: Array<{ period: string; count: number; updateTime?: string }>;
}): Promise<void> {
  const usageId = `${params.uid}_${params.date}`;
  const path = `families/${params.familyId}/aylaUsage/${usageId}`;
  const nextCount = params.currentCount + 1;

  const fields: Record<string, FirestoreValue> = {
    id: { stringValue: usageId },
    family_id: { stringValue: params.familyId },
    user_id: { stringValue: params.uid },
    date: { stringValue: params.date },
    count: { integerValue: String(nextCount) },
  };

  const write = {
    update: {
      name: docResourceName(path),
      fields,
    },
    currentDocument: params.existingUpdateTime
      ? { updateTime: params.existingUpdateTime }
      : { exists: false },
    updateTransforms: [{ fieldPath: "updated_at", setToServerValue: "REQUEST_TIME" }],
  };

  const counters = params.counters.map(({ period, count, updateTime }) => ({
    update: {
      name: docResourceName(`families/${params.familyId}/aylaUsage/${period}`),
      fields: { count: { integerValue: String(count + 1) }, day: { stringValue: params.date } },
    },
    currentDocument: updateTime ? { updateTime } : { exists: false },
    updateTransforms: [{ fieldPath: "updated_at", setToServerValue: "REQUEST_TIME" }],
  }));
  const res = await fetch(`${FIRESTORE_BASE}:commit`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${params.idToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ writes: [write, ...counters] }),
    signal: AbortSignal.timeout(6000),
  });
  if (res.status === 401) throw new Error("unauthorized");
  if (res.status === 403) throw new Error("forbidden");
  if ([400, 409, 412].includes(res.status)) {
    const body = await res.json().catch(() => null);
    if (["ABORTED", "ALREADY_EXISTS", "FAILED_PRECONDITION"].includes(body?.error?.status))
      throw new Error("usage_conflict");
  }
  if (!res.ok) throw new Error("firestore_error");
}
