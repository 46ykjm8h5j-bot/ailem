import type { WriteBatch } from "firebase/firestore";
import type { User } from "firebase/auth";
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { z } from "zod";
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  tsToIso,
  tsToIsoRequired,
} from "@/integrations/firebase/firebase";
import type {
  FamilyRow,
  GuardianRow,
  InvitationRow,
  Lang,
  MemberIndexRow,
  MemberRow,
  PreferencesRow,
  ProfileRow,
} from "@/integrations/firebase/types";
import { type AccountError, invitationRules } from "./rules";

// A removed guardian cannot leave a last known point behind.
async function clearWardPoint(
  batch: WriteBatch,
  familyId: string,
  guardian: string,
  child: string,
) {
  const grant = await getDocFromServer(doc(db, "families", familyId, "locationGrants", child));
  if (grant.data()?.["guardian_id"] === guardian)
    batch.delete(doc(db, "families", familyId, "memberLocations", child));
}

const name = z.string().trim().min(1).max(80);
const idSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const codeSchema = z
  .string()
  .trim()
  .regex(/^[a-zA-Z0-9_-]{16,128}$/);

const profileInput = z.object({
  display_name: name,
  language: z.enum(["az", "en", "ru", "tr"]),
  birthday: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullable(),
  timezone: z.string().min(1).max(100),
});

const preferencesInput = z.object({
  start: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable(),
  end: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .nullable(),
  family: z.boolean(),
  reminders: z.boolean(),
});

const actionInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), name, requestId: idSchema }),
  z.object({
    action: z.literal("invite"),
    familyId: idSchema,
    name,
    role: z.enum(["adult", "teen", "child"]),
    relationship: z.string().trim().max(80),
    requestId: idSchema,
  }),
  z.object({ action: z.literal("accept"), code: z.string().trim().max(128), requestId: idSchema }),
  z.object({ action: z.literal("revoke"), id: idSchema }),
  z.object({ action: z.literal("assign"), guardianId: idSchema, childId: idSchema }),
  z.object({ action: z.literal("unassign"), guardianId: idSchema, childId: idSchema }),
  z.object({ action: z.literal("remove"), id: idSchema }),
  z.object({ action: z.literal("role"), id: idSchema, role: z.enum(["adult", "teen", "child"]) }),
  z.object({ action: z.literal("leave") }),
  z.object({ action: z.literal("rename"), familyId: idSchema, name }),
]);

export type FamilyAction = z.infer<typeof actionInput>;

export interface AccountData {
  profile: ProfileRow;
  preferences: PreferencesRow | null;
  membership: MemberRow | null;
  family: FamilyRow | null;
  members: MemberRow[];
  invitations: InvitationRow[];
  guardians: GuardianRow[];
}

export type AccountActionResult = {
  ok: boolean;
  error?: AccountError;
  familyName?: string;
  code?: string;
};

function randomInviteCode(length = invitationRules.codeLength): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789_-";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i]! % alphabet.length];
  }
  return out;
}

export function mapProfile(id: string, d: DocumentData): ProfileRow {
  return {
    id,
    display_name: typeof d["display_name"] === "string" ? d["display_name"] : "AILEM",
    language: (["az", "en", "ru", "tr"].includes(String(d["language"]))
      ? d["language"]
      : "az") as Lang,
    birthday: typeof d["birthday"] === "string" ? d["birthday"] : null,
    timezone: typeof d["timezone"] === "string" ? d["timezone"] : "Asia/Baku",
    timezone_initialized: Boolean(d["timezone_initialized"]),
    avatar_url: typeof d["avatar_url"] === "string" ? d["avatar_url"] : null,
    family_id: typeof d["family_id"] === "string" ? d["family_id"] : null,
    created_at: tsToIsoRequired(d["created_at"]),
    updated_at: tsToIsoRequired(d["updated_at"]),
  };
}

export function mapPreferences(uid: string, d: DocumentData): PreferencesRow {
  const ns =
    d["notification_settings"] && typeof d["notification_settings"] === "object"
      ? (d["notification_settings"] as Record<string, unknown>)
      : {};
  return {
    user_id: uid,
    quiet_hours_start: typeof d["quiet_hours_start"] === "string" ? d["quiet_hours_start"] : null,
    quiet_hours_end: typeof d["quiet_hours_end"] === "string" ? d["quiet_hours_end"] : null,
    notification_settings: {
      family: ns["family"] !== false,
      reminders: ns["reminders"] !== false,
    },
    created_at: tsToIsoRequired(d["created_at"]),
    updated_at: tsToIsoRequired(d["updated_at"]),
  };
}

export function mapFamily(id: string, d: DocumentData): FamilyRow {
  return {
    id,
    name: typeof d["name"] === "string" ? d["name"] : "",
    created_by: typeof d["created_by"] === "string" ? d["created_by"] : "",
    created_at: tsToIsoRequired(d["created_at"]),
    updated_at: tsToIsoRequired(d["updated_at"]),
  };
}

export function mapMember(id: string, d: DocumentData): MemberRow {
  const rawMapColor = d["map_color"];
  const mapColor =
    rawMapColor === "mint" ||
    rawMapColor === "sky" ||
    rawMapColor === "coral" ||
    rawMapColor === "amber" ||
    rawMapColor === "forest" ||
    rawMapColor === "rose"
      ? rawMapColor
      : rawMapColor === null
        ? null
        : undefined;

  const rawAvatar = d["avatar"];
  let avatar: MemberRow["avatar"] | undefined;
  if (rawAvatar === null) {
    avatar = null;
  } else if (rawAvatar && typeof rawAvatar === "object") {
    const a = rawAvatar as Record<string, unknown>;
    const kind = a["kind"];
    if (kind === "initials" || kind === "sticker" || kind === "photo") {
      avatar = {
        kind,
        ...(typeof a["sticker"] === "string" ? { sticker: a["sticker"] } : {}),
        ...(typeof a["color"] === "string"
          ? { color: a["color"] as NonNullable<MemberRow["map_color"]> }
          : {}),
        ...(typeof a["photo_version"] === "number" ? { photo_version: a["photo_version"] } : {}),
      };
    }
  }

  return {
    id,
    family_id: typeof d["family_id"] === "string" ? d["family_id"] : "",
    user_id: typeof d["user_id"] === "string" ? d["user_id"] : null,
    display_name: typeof d["display_name"] === "string" ? d["display_name"] : "",
    role: d["role"] as MemberRow["role"],
    status: d["status"] as MemberRow["status"],
    relationship: typeof d["relationship"] === "string" ? d["relationship"] : null,
    joined_at: tsToIso(d["joined_at"]),
    created_at: tsToIsoRequired(d["created_at"]),
    updated_at: tsToIsoRequired(d["updated_at"]),
    ...(typeof d["nickname"] === "string" || d["nickname"] === null
      ? { nickname: d["nickname"] as string | null }
      : {}),
    ...(typeof d["about"] === "string" || d["about"] === null
      ? { about: d["about"] as string | null }
      : {}),
    ...(mapColor !== undefined ? { map_color: mapColor } : {}),
    ...(avatar !== undefined ? { avatar } : {}),
  };
}

function mapInvitation(id: string, d: DocumentData): InvitationRow {
  return {
    id,
    family_id: typeof d["family_id"] === "string" ? d["family_id"] : "",
    member_id: typeof d["member_id"] === "string" ? d["member_id"] : "",
    code: typeof d["code"] === "string" ? d["code"] : "",
    created_by: typeof d["created_by"] === "string" ? d["created_by"] : "",
    expires_at: tsToIsoRequired(d["expires_at"]),
    used_at: tsToIso(d["used_at"]),
    revoked_at: tsToIso(d["revoked_at"]),
    created_at: tsToIsoRequired(d["created_at"]),
  };
}

function mapGuardian(id: string, d: DocumentData): GuardianRow {
  return {
    id,
    family_id: typeof d["family_id"] === "string" ? d["family_id"] : "",
    guardian_member_id: typeof d["guardian_member_id"] === "string" ? d["guardian_member_id"] : "",
    child_member_id: typeof d["child_member_id"] === "string" ? d["child_member_id"] : "",
    assigned_by: typeof d["assigned_by"] === "string" ? d["assigned_by"] : "",
    created_at: tsToIsoRequired(d["created_at"]),
  };
}

async function requireFirebaseUser(): Promise<User> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) throw new Error("unauthorized");
  return user;
}

const bootstrapInFlight = new Map<string, Promise<void>>();

export async function ensureUserBootstrap(user: User, preferredLang: Lang = "az") {
  const existing = bootstrapInFlight.get(user.uid);
  if (existing) return existing;

  const task = runUserBootstrap(user, preferredLang).finally(() => {
    if (bootstrapInFlight.get(user.uid) === task) {
      bootstrapInFlight.delete(user.uid);
    }
  });
  bootstrapInFlight.set(user.uid, task);
  return task;
}

async function runUserBootstrap(user: User, preferredLang: Lang = "az") {
  await user.getIdToken();
  const profilePath = `profiles/${user.uid}`;
  const prefsPath = `user_preferences/${user.uid}`;
  const profileRef = doc(db, "profiles", user.uid);
  const prefsRef = doc(db, "user_preferences", user.uid);

  let profileSnap;
  try {
    profileSnap = await getDoc(profileRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  if (!profileSnap.exists()) {
    const rawName = (user.displayName ?? user.email?.split("@")[0] ?? "AILEM").trim() || "AILEM";
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Baku";
    try {
      await setDoc(profileRef, {
        id: user.uid,
        display_name: rawName.slice(0, 80),
        language: preferredLang,
        birthday: null,
        timezone: tz.slice(0, 100),
        timezone_initialized: false,
        avatar_url: user.photoURL ? user.photoURL.slice(0, 500) : null,
        family_id: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } catch (error) {
      let existingOnServer = false;
      try {
        const retrySnap = await getDocFromServer(profileRef);
        existingOnServer = retrySnap.exists();
      } catch {
        existingOnServer = false;
      }
      if (!existingOnServer) {
        handleFirestoreError(error, OperationType.CREATE, profilePath);
      }
    }
  }

  let prefsSnap;
  try {
    prefsSnap = await getDoc(prefsRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, prefsPath);
  }

  if (!prefsSnap.exists()) {
    try {
      await setDoc(prefsRef, {
        user_id: user.uid,
        quiet_hours_start: null,
        quiet_hours_end: null,
        notification_settings: { family: true, reminders: true },
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    } catch (error) {
      let existingOnServer = false;
      try {
        const retrySnap = await getDocFromServer(prefsRef);
        existingOnServer = retrySnap.exists();
      } catch {
        existingOnServer = false;
      }
      if (!existingOnServer) {
        handleFirestoreError(error, OperationType.CREATE, prefsPath);
      }
    }
  }
}

export async function readAccount(): Promise<AccountData> {
  const user = await requireFirebaseUser();
  await ensureUserBootstrap(user);

  const profileRef = doc(db, "profiles", user.uid);
  const prefsRef = doc(db, "user_preferences", user.uid);

  let profileSnap;
  let prefsSnap;
  try {
    [profileSnap, prefsSnap] = await Promise.all([getDoc(profileRef), getDoc(prefsRef)]);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `profiles/${user.uid}`);
  }

  if (!profileSnap.exists()) throw new Error("account_unavailable");
  const profile = mapProfile(profileSnap.id, profileSnap.data());
  const preferences = prefsSnap.exists() ? mapPreferences(user.uid, prefsSnap.data()) : null;

  if (!profile.family_id) {
    return {
      profile,
      preferences,
      membership: null,
      family: null,
      members: [],
      invitations: [],
      guardians: [],
    };
  }

  const familyId = profile.family_id;
  const idxPath = `families/${familyId}/memberByUid/${user.uid}`;
  let idxSnap;
  try {
    idxSnap = await getDoc(doc(db, "families", familyId, "memberByUid", user.uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, idxPath);
  }

  if (!idxSnap.exists() || idxSnap.data()["status"] !== "active") {
    try {
      await updateDoc(profileRef, { family_id: null, updated_at: serverTimestamp() });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `profiles/${user.uid}`);
    }
    return {
      profile: { ...profile, family_id: null },
      preferences,
      membership: null,
      family: null,
      members: [],
      invitations: [],
      guardians: [],
    };
  }

  const memberIdx = idxSnap.data() as MemberIndexRow;
  const isOwner = memberIdx.role === "owner";

  let familySnap;
  let membersSnap;
  let guardiansSnap;
  let invitesSnap;

  try {
    [familySnap, membersSnap, guardiansSnap, invitesSnap] = await Promise.all([
      getDoc(doc(db, "families", familyId)),
      getDocs(query(collection(db, "families", familyId, "members"), limit(200))),
      getDocs(query(collection(db, "families", familyId, "guardians"), limit(200))),
      isOwner
        ? getDocs(query(collection(db, "families", familyId, "invitations"), limit(200)))
        : Promise.resolve(null),
    ]);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `families/${familyId}`);
  }

  if (!familySnap.exists()) throw new Error("account_unavailable");

  const family = mapFamily(familySnap.id, familySnap.data());
  const members = membersSnap.docs
    .map((d) => mapMember(d.id, d.data()))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const membership = members.find((m) => m.id === memberIdx.member_id) ?? null;
  const guardians = guardiansSnap.docs
    .map((d) => mapGuardian(d.id, d.data()))
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const invitations = invitesSnap
    ? invitesSnap.docs
        .map((d) => mapInvitation(d.id, d.data()))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
    : [];

  return {
    profile,
    preferences,
    membership,
    family,
    members,
    invitations,
    guardians,
  };
}

export async function saveProfile(
  input: z.infer<typeof profileInput>,
): Promise<AccountActionResult> {
  const parsed = profileInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidProfile" };

  const user = await requireFirebaseUser();
  const profilePath = `profiles/${user.uid}`;
  const profileRef = doc(db, "profiles", user.uid);

  let profileSnap;
  try {
    profileSnap = await getDoc(profileRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  const batch = writeBatch(db);
  batch.update(profileRef, {
    display_name: parsed.data.display_name,
    language: parsed.data.language,
    birthday: parsed.data.birthday,
    timezone: parsed.data.timezone,
    timezone_initialized: true,
    updated_at: serverTimestamp(),
  });

  const familyId = profileSnap.exists() ? (profileSnap.data()["family_id"] as string | null) : null;
  if (familyId) {
    try {
      const idxSnap = await getDoc(doc(db, "families", familyId, "memberByUid", user.uid));
      if (idxSnap.exists() && idxSnap.data()["status"] === "active") {
        const memberId = String(idxSnap.data()["member_id"]);
        batch.update(doc(db, "families", familyId, "members", memberId), {
          display_name: parsed.data.display_name,
          updated_at: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.GET,
        `families/${familyId}/memberByUid/${user.uid}`,
      );
    }
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }
  return { ok: true };
}

export async function savePreferences(
  input: z.infer<typeof preferencesInput>,
): Promise<AccountActionResult> {
  const parsed = preferencesInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidProfile" };

  const user = await requireFirebaseUser();
  const prefsPath = `user_preferences/${user.uid}`;
  const prefsRef = doc(db, "user_preferences", user.uid);

  let snap;
  try {
    snap = await getDoc(prefsRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, prefsPath);
  }

  try {
    if (snap.exists()) {
      await updateDoc(prefsRef, {
        quiet_hours_start: parsed.data.start,
        quiet_hours_end: parsed.data.end,
        notification_settings: {
          family: parsed.data.family,
          reminders: parsed.data.reminders,
        },
        updated_at: serverTimestamp(),
      });
    } else {
      await setDoc(prefsRef, {
        user_id: user.uid,
        quiet_hours_start: parsed.data.start,
        quiet_hours_end: parsed.data.end,
        notification_settings: {
          family: parsed.data.family,
          reminders: parsed.data.reminders,
        },
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, prefsPath);
  }
  return { ok: true };
}

// Membership changes and the durable cleanup request are one atomic batch.
// An unavailable worker leaves the barrier intact for resume-closures.mjs.
async function runDepartureCleanup(user: User) {
  try {
    const token = await user.getIdToken();
    await fetch("/api/account/lifecycle", {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify({ action: "finishDeparture" }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    /* The membership commit has succeeded. The server job remains queued. */
  }
}
export async function actOnFamily(input: FamilyAction): Promise<AccountActionResult> {
  const parsed = actionInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalidName" };
  const data = parsed.data;
  const user = await requireFirebaseUser();
  const uid = user.uid;

  const profileRef = doc(db, "profiles", uid);
  let profileSnap;
  try {
    profileSnap = await getDoc(profileRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `profiles/${uid}`);
  }
  if (!profileSnap.exists()) return { ok: false, error: "generic" };
  const profile = mapProfile(profileSnap.id, profileSnap.data());

  switch (data.action) {
    case "create": {
      if (profile.family_id) return { ok: false, error: "alreadyFamily" };
      const familyId = crypto.randomUUID();
      const batch = writeBatch(db);
      batch.set(doc(db, "families", familyId), {
        id: familyId,
        name: data.name,
        created_by: uid,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      batch.set(doc(db, "families", familyId, "memberByUid", uid), {
        user_id: uid,
        family_id: familyId,
        member_id: uid,
        role: "owner",
        status: "active",
        updated_at: serverTimestamp(),
      });
      batch.set(doc(db, "families", familyId, "members", uid), {
        id: uid,
        family_id: familyId,
        user_id: uid,
        display_name: profile.display_name,
        role: "owner",
        status: "active",
        relationship: null,
        joined_at: serverTimestamp(),
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      batch.update(profileRef, {
        family_id: familyId,
        updated_at: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `families/${familyId}`);
      }
      return { ok: true, familyName: data.name };
    }

    case "invite": {
      let familySnap;
      let idxSnap;
      try {
        [familySnap, idxSnap] = await Promise.all([
          getDoc(doc(db, "families", data.familyId)),
          getDoc(doc(db, "families", data.familyId, "memberByUid", uid)),
        ]);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `families/${data.familyId}`);
      }
      if (!familySnap.exists() || !idxSnap.exists() || idxSnap.data()["status"] !== "active") {
        return { ok: false, error: "forbidden" };
      }
      const actorMemberId = String(idxSnap.data()["member_id"]);

      const memberId = crypto.randomUUID();
      const inviteId = crypto.randomUUID();
      const logId = crypto.randomUUID();
      const code = randomInviteCode(invitationRules.codeLength);
      const expiresAt = Timestamp.fromMillis(
        Date.now() + invitationRules.expiresDays * 24 * 60 * 60 * 1000,
      );

      const batch = writeBatch(db);
      batch.set(doc(db, "families", data.familyId, "members", memberId), {
        id: memberId,
        family_id: data.familyId,
        user_id: null,
        display_name: data.name,
        role: data.role,
        status: "invited",
        relationship: data.relationship || null,
        joined_at: null,
        created_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      batch.set(doc(db, "families", data.familyId, "invitations", inviteId), {
        id: inviteId,
        family_id: data.familyId,
        member_id: memberId,
        code,
        created_by: uid,
        expires_at: expiresAt,
        used_at: null,
        revoked_at: null,
        created_at: serverTimestamp(),
      });
      batch.set(doc(db, "inviteCodes", code), {
        code,
        family_id: data.familyId,
        family_name: String(familySnap.data()["name"] ?? "").slice(0, 80) || "AILEM",
        invite_id: inviteId,
        member_id: memberId,
        role: data.role,
        created_by: uid,
        expires_at: expiresAt,
        used_at: null,
        used_by: null,
        revoked_at: null,
        created_at: serverTimestamp(),
      });
      batch.set(doc(db, "families", data.familyId, "auditLog", logId), {
        id: logId,
        family_id: data.familyId,
        actor_user_id: uid,
        actor_member_id: actorMemberId,
        action: "invite_created",
        source: "account",
        target_type: "invitation",
        target_id: inviteId,
        detail: `${data.role}:${data.name}`.slice(0, 120),
        created_at: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, `families/${data.familyId}/invitations`);
      }
      return { ok: true, code };
    }

    case "accept": {
      if (profile.family_id) return { ok: false, error: "alreadyFamily" };
      const parsedCode = codeSchema.safeParse(data.code);
      if (!parsedCode.success) return { ok: false, error: "invitationInvalid" };
      const cleanCode = parsedCode.data;

      let inviteSnap;
      try {
        inviteSnap = await getDoc(doc(db, "inviteCodes", cleanCode));
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `inviteCodes/${cleanCode}`);
      }
      if (!inviteSnap.exists()) return { ok: false, error: "invitationInvalid" };
      const inv = inviteSnap.data();
      const expiresMs =
        inv["expires_at"] instanceof Timestamp
          ? inv["expires_at"].toMillis()
          : Date.parse(String(inv["expires_at"]));
      if (
        inv["used_at"] ||
        inv["revoked_at"] ||
        !Number.isFinite(expiresMs) ||
        expiresMs <= Date.now()
      ) {
        return { ok: false, error: "invitationInvalid" };
      }

      const targetFamilyId = String(inv["family_id"]);
      const targetInviteId = String(inv["invite_id"]);
      const targetMemberId = String(inv["member_id"]);
      const targetRole = String(inv["role"]) as "adult" | "teen" | "child";
      const targetFamilyName = String(inv["family_name"] ?? "");

      const logId = crypto.randomUUID();
      const batch = writeBatch(db);
      batch.update(doc(db, "inviteCodes", cleanCode), {
        used_at: serverTimestamp(),
        used_by: uid,
      });
      batch.update(doc(db, "families", targetFamilyId, "invitations", targetInviteId), {
        used_at: serverTimestamp(),
      });
      batch.update(doc(db, "families", targetFamilyId, "members", targetMemberId), {
        user_id: uid,
        status: "active",
        joined_at: serverTimestamp(),
        updated_at: serverTimestamp(),
      });
      batch.set(doc(db, "families", targetFamilyId, "memberByUid", uid), {
        user_id: uid,
        family_id: targetFamilyId,
        member_id: targetMemberId,
        role: targetRole,
        status: "active",
        invite_code: cleanCode,
        updated_at: serverTimestamp(),
      });
      batch.set(doc(db, "families", targetFamilyId, "auditLog", logId), {
        id: logId,
        family_id: targetFamilyId,
        actor_user_id: uid,
        actor_member_id: targetMemberId,
        action: "invite_used",
        source: "account",
        target_type: "invitation",
        target_id: targetInviteId,
        detail: targetRole,
        created_at: serverTimestamp(),
      });
      batch.update(profileRef, {
        family_id: targetFamilyId,
        updated_at: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `inviteCodes/${cleanCode}`);
      }
      return { ok: true, familyName: targetFamilyName };
    }

    case "revoke": {
      if (!profile.family_id) return { ok: false, error: "forbidden" };
      const invRef = doc(db, "families", profile.family_id, "invitations", data.id);
      let invSnap;
      try {
        invSnap = await getDoc(invRef);
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.GET,
          `families/${profile.family_id}/invitations/${data.id}`,
        );
      }
      if (!invSnap.exists()) return { ok: false, error: "invitationInvalid" };
      const invCode = String(invSnap.data()["code"]);
      const batch = writeBatch(db);
      batch.update(invRef, { revoked_at: serverTimestamp() });
      batch.update(doc(db, "inviteCodes", invCode), { revoked_at: serverTimestamp() });
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `families/${profile.family_id}/invitations/${data.id}`,
        );
      }
      return { ok: true };
    }

    case "assign": {
      if (!profile.family_id) return { ok: false, error: "forbidden" };
      if (data.guardianId === data.childId || data.guardianId === uid)
        return { ok: false, error: "forbidden" };
      const assignmentId = `${data.guardianId}_${data.childId}`;
      const path = `families/${profile.family_id}/guardians/${assignmentId}`;
      const batch = writeBatch(db);
      batch.set(doc(db, "families", profile.family_id, "guardians", assignmentId), {
        id: assignmentId,
        family_id: profile.family_id,
        guardian_member_id: data.guardianId,
        child_member_id: data.childId,
        assigned_by: uid,
        created_at: serverTimestamp(),
      });
      batch.set(doc(db, "families", profile.family_id, "guardianByMember", data.guardianId), {
        member_id: data.guardianId,
        family_id: profile.family_id,
        updated_at: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, path);
      }
      return { ok: true };
    }

    case "unassign": {
      if (!profile.family_id) return { ok: false, error: "forbidden" };
      const familyId = profile.family_id;
      const assignmentId = `${data.guardianId}_${data.childId}`;
      const path = `families/${familyId}/guardians/${assignmentId}`;
      let guardiansSnap;
      try {
        guardiansSnap = await getDocs(
          query(collection(db, "families", familyId, "guardians"), limit(200)),
        );
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `families/${familyId}/guardians`);
      }
      const remainingForGuardian = guardiansSnap.docs.filter(
        (g) => g.id !== assignmentId && g.data()["guardian_member_id"] === data.guardianId,
      );
      try {
        const batch = writeBatch(db);
        await clearWardPoint(batch, familyId, data.guardianId, data.childId);
        batch.delete(doc(db, "families", familyId, "guardians", assignmentId));
        if (remainingForGuardian.length === 0) {
          batch.delete(doc(db, "families", familyId, "guardianByMember", data.guardianId));
        }
        await batch.commit();
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
      return { ok: true };
    }

    case "role": {
      if (!profile.family_id) return { ok: false, error: "forbidden" };
      const familyId = profile.family_id;
      const memberRef = doc(db, "families", familyId, "members", data.id);
      let idxSnap;
      let memberSnap;
      let guardiansSnap;
      try {
        [idxSnap, memberSnap, guardiansSnap] = await Promise.all([
          getDoc(doc(db, "families", familyId, "memberByUid", uid)),
          getDoc(memberRef),
          getDocs(query(collection(db, "families", familyId, "guardians"), limit(200))),
        ]);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `families/${familyId}/members/${data.id}`);
      }
      if (!idxSnap.exists() || idxSnap.data()["status"] !== "active" || !memberSnap.exists()) {
        return { ok: false, error: "forbidden" };
      }
      const prevRole = String(memberSnap.data()["role"] ?? "");
      if (prevRole === "owner" || memberSnap.data()["status"] === "removed") {
        return { ok: false, error: "forbidden" };
      }
      if (prevRole === data.role) return { ok: true };

      const actorMemberId = String(idxSnap.data()["member_id"]);
      const batch = writeBatch(db);
      if ((prevRole === "adult") !== (data.role === "adult")) {
        batch.delete(doc(db, "families", familyId, "locationSettings", data.id));
        batch.delete(doc(db, "families", familyId, "memberLocations", data.id));
      }
      batch.update(memberRef, { role: data.role, updated_at: serverTimestamp() });
      const targetUid = memberSnap.data()["user_id"];
      if (memberSnap.data()["status"] === "active" && typeof targetUid === "string" && targetUid) {
        batch.update(doc(db, "families", familyId, "memberByUid", targetUid), {
          role: data.role,
          updated_at: serverTimestamp(),
        });
      }

      const deletedAssignmentIds = new Set<string>();
      for (const g of guardiansSnap.docs) {
        const gd = g.data();
        const isGuardianInvalid = data.role !== "adult" && gd["guardian_member_id"] === data.id;
        const isChildInvalid = data.role === "adult" && gd["child_member_id"] === data.id;
        if (isGuardianInvalid)
          await clearWardPoint(batch, familyId, data.id, String(gd["child_member_id"]));
        if (isGuardianInvalid || isChildInvalid) {
          batch.delete(g.ref);
          deletedAssignmentIds.add(g.id);
        }
      }
      if (data.role !== "adult") {
        batch.delete(doc(db, "families", familyId, "guardianByMember", data.id));
      } else {
        const affectedGuardians = new Set(
          guardiansSnap.docs
            .filter((g) => deletedAssignmentIds.has(g.id))
            .map((g) => String(g.data()["guardian_member_id"])),
        );
        for (const gid of affectedGuardians) {
          const stillGuards = guardiansSnap.docs.some(
            (g) => !deletedAssignmentIds.has(g.id) && g.data()["guardian_member_id"] === gid,
          );
          if (!stillGuards) {
            batch.delete(doc(db, "families", familyId, "guardianByMember", gid));
          }
        }
      }

      const logId = crypto.randomUUID();
      batch.set(doc(db, "families", familyId, "auditLog", logId), {
        id: logId,
        family_id: familyId,
        actor_user_id: uid,
        actor_member_id: actorMemberId,
        action: "role_changed",
        source: "account",
        target_type: "member",
        target_id: data.id,
        detail: `${prevRole}->${data.role}`.slice(0, 120),
        created_at: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `families/${familyId}/members/${data.id}`,
        );
      }
      return { ok: true };
    }

    case "remove": {
      if (!profile.family_id) return { ok: false, error: "forbidden" };
      const familyId = profile.family_id;
      const memberRef = doc(db, "families", familyId, "members", data.id);
      let idxSnap;
      let memberSnap;
      let guardiansSnap;
      try {
        [idxSnap, memberSnap, guardiansSnap] = await Promise.all([
          getDoc(doc(db, "families", familyId, "memberByUid", uid)),
          getDoc(memberRef),
          getDocs(query(collection(db, "families", familyId, "guardians"), limit(200))),
        ]);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `families/${familyId}/members/${data.id}`);
      }
      if (!idxSnap.exists() || idxSnap.data()["status"] !== "active" || !memberSnap.exists()) {
        return { ok: false, error: "forbidden" };
      }
      if (memberSnap.data()["role"] === "owner") return { ok: false, error: "ownerCannotLeave" };

      const actorMemberId = String(idxSnap.data()["member_id"]);
      const batch = writeBatch(db);
      batch.update(memberRef, { status: "removed", updated_at: serverTimestamp() });
      const targetUid = memberSnap.data()["user_id"];
      if (typeof targetUid === "string" && targetUid) {
        batch.set(doc(db, "financeDepartures", targetUid), {
          familyId,
          memberId: data.id,
          requestedAt: serverTimestamp(),
          requestedBy: uid,
        });
        batch.delete(doc(db, "families", familyId, "memberByUid", targetUid));
      }
      batch.delete(doc(db, "families", familyId, "locationSettings", data.id));
      batch.delete(doc(db, "families", familyId, "memberLocations", data.id));
      batch.delete(doc(db, "families", familyId, "guardianByMember", data.id));

      const deletedAssignmentIds = new Set<string>();
      for (const g of guardiansSnap.docs) {
        const gd = g.data();
        if (gd["guardian_member_id"] === data.id)
          await clearWardPoint(batch, familyId, data.id, String(gd["child_member_id"]));
        if (gd["guardian_member_id"] === data.id || gd["child_member_id"] === data.id) {
          batch.delete(g.ref);
          deletedAssignmentIds.add(g.id);
        }
      }
      const affectedGuardians = new Set(
        guardiansSnap.docs
          .filter((g) => deletedAssignmentIds.has(g.id))
          .map((g) => String(g.data()["guardian_member_id"])),
      );
      for (const gid of affectedGuardians) {
        if (gid === data.id) continue;
        const stillGuards = guardiansSnap.docs.some(
          (g) => !deletedAssignmentIds.has(g.id) && g.data()["guardian_member_id"] === gid,
        );
        if (!stillGuards) {
          batch.delete(doc(db, "families", familyId, "guardianByMember", gid));
        }
      }

      const logId = crypto.randomUUID();
      batch.set(doc(db, "families", familyId, "auditLog", logId), {
        id: logId,
        family_id: familyId,
        actor_user_id: uid,
        actor_member_id: actorMemberId,
        action: "member_removed",
        source: "account",
        target_type: "member",
        target_id: data.id,
        detail: "removed",
        created_at: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `families/${familyId}/members/${data.id}`,
        );
      }
      if (targetUid) await runDepartureCleanup(user);
      return { ok: true };
    }

    case "leave": {
      if (!profile.family_id) return { ok: false, error: "forbidden" };
      const familyId = profile.family_id;
      let idxSnap;
      let guardiansSnap;
      try {
        [idxSnap, guardiansSnap] = await Promise.all([
          getDoc(doc(db, "families", familyId, "memberByUid", uid)),
          getDocs(query(collection(db, "families", familyId, "guardians"), limit(200))),
        ]);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, `families/${familyId}/memberByUid/${uid}`);
      }
      if (!idxSnap.exists()) return { ok: false, error: "forbidden" };
      if (idxSnap.data()["role"] === "owner") return { ok: false, error: "ownerCannotLeave" };

      const memberId = String(idxSnap.data()["member_id"]);
      const batch = writeBatch(db);
      batch.update(doc(db, "families", familyId, "members", memberId), {
        status: "removed",
        updated_at: serverTimestamp(),
      });
      batch.set(doc(db, "financeDepartures", uid), {
        familyId,
        memberId,
        requestedAt: serverTimestamp(),
        requestedBy: uid,
      });
      batch.delete(doc(db, "families", familyId, "memberByUid", uid));
      batch.delete(doc(db, "families", familyId, "locationSettings", memberId));
      batch.delete(doc(db, "families", familyId, "memberLocations", memberId));
      batch.delete(doc(db, "families", familyId, "guardianByMember", memberId));
      for (const g of guardiansSnap.docs) {
        const gd = g.data();
        if (gd["guardian_member_id"] === memberId)
          await clearWardPoint(batch, familyId, memberId, String(gd["child_member_id"]));
        if (gd["guardian_member_id"] === memberId || gd["child_member_id"] === memberId) {
          batch.delete(g.ref);
        }
      }
      batch.update(profileRef, {
        family_id: null,
        updated_at: serverTimestamp(),
      });
      const logId = crypto.randomUUID();
      batch.set(doc(db, "families", familyId, "auditLog", logId), {
        id: logId,
        family_id: familyId,
        actor_user_id: uid,
        actor_member_id: memberId,
        action: "member_removed",
        source: "account",
        target_type: "member",
        target_id: memberId,
        detail: "left",
        created_at: serverTimestamp(),
      });
      try {
        await batch.commit();
      } catch (error) {
        handleFirestoreError(
          error,
          OperationType.UPDATE,
          `families/${familyId}/members/${memberId}`,
        );
      }
      await runDepartureCleanup(user);
      return { ok: true };
    }

    case "rename": {
      try {
        await updateDoc(doc(db, "families", data.familyId), {
          name: data.name,
          updated_at: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, `families/${data.familyId}`);
      }
      return { ok: true };
    }
  }
}
