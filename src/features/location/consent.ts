import {
  doc,
  getDocFromServer,
  serverTimestamp,
  writeBatch,
  type Timestamp,
} from "firebase/firestore";
import { db } from "@/integrations/firebase/firebase";

export const stampKey = (value: Timestamp | undefined) =>
  value ? value.seconds + "." + value.nanoseconds : "";

export async function visibleDocument(familyId: string, collection: string, member: string) {
  try {
    const snap = await getDocFromServer(doc(db, "families", familyId, collection, member));
    return snap.data();
  } catch (error) {
    if ((error as { code?: string }).code === "permission-denied") return undefined;
    throw error;
  }
}

export async function readAuthorization(familyId: string, member: string) {
  const [proof, grant] = await Promise.all(
    ["locationVerifications", "locationGrants"].map((name) =>
      visibleDocument(familyId, name, member),
    ),
  );
  const guardian = String(proof?.["guardian_id"] ?? "");
  const granted =
    !!guardian &&
    guardian === grant?.["guardian_id"] &&
    !!proof?.["verified_at"] &&
    stampKey(proof["verified_at"]) === stampKey(grant?.["verified_at"]) &&
    !!grant?.["granted_at"];
  return {
    member,
    guardian,
    verifiedAt: proof?.["verified_at"] as Timestamp | undefined,
    grantedAt: granted ? (grant?.["granted_at"] as Timestamp) : undefined,
  };
}

export async function authorizeLocation(
  familyId: string,
  pair: Awaited<ReturnType<typeof readAuthorization>>,
) {
  if (!pair.verifiedAt) throw Error("Verification required");
  const batch = writeBatch(db);
  const ref = doc(db, "families", familyId, "locationGrants", pair.member);
  if (pair.grantedAt) batch.delete(ref);
  else
    batch.set(ref, {
      guardian_id: pair.guardian,
      verified_at: pair.verifiedAt,
      granted_at: serverTimestamp(),
    });
  batch.delete(doc(db, "families", familyId, "memberLocations", pair.member));
  await batch.commit();
}
