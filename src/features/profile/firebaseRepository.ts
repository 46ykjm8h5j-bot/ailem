import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { auth, db, handleFirestoreError, OperationType } from "@/integrations/firebase/firebase";
import type { Lang, MemberAvatarField, MemberRow } from "@/integrations/firebase/types";
import { STICKER_SVG } from "@/features/stickers/ailemStickers";
import { deleteEmergencyContactClient, saveEmergencyContactClient } from "@/features/safety/api";
import {
  evictMemberAvatarCache,
  getCachedMemberAvatar,
  setCachedMemberAvatar,
} from "./avatarCache";
import {
  AVATAR_OUTPUT_SIZE,
  computeNextAvatarVersion,
  encodeAvatarToJpegDataUrl,
  type EncodeAvatarOptions,
} from "./photoPipeline";
import type {
  AvatarData,
  AvatarInput,
  EmergencyContact,
  FamilyMemberProfile,
  MapColor,
  ProfileRepository,
  RoleType,
  UserPreferences,
  UserProfile,
} from "./types";

export const VALID_MAP_COLORS: readonly MapColor[] = [
  "mint",
  "sky",
  "coral",
  "amber",
  "forest",
  "rose",
] as const;

export const VALID_STICKER_KEYS: ReadonlySet<string> = new Set(Object.keys(STICKER_SVG));

const PHONE_REGEX = /^[+0-9()\-\s]{3,30}$/;
const BIRTHDAY_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_PREFS_STORAGE_KEY = "ailem:profile:localPrefs:v1";

const DEFAULT_PREFERENCES: UserPreferences = {
  language: "az",
  appearance: "system",
  units: "kmh",
  timeFormat: "24h",
  locationAudience: "family",
};

export function normalizeMapColor(raw: unknown, fallback: MapColor = "forest"): MapColor {
  if (typeof raw === "string" && (VALID_MAP_COLORS as readonly string[]).includes(raw)) {
    return raw as MapColor;
  }
  return fallback;
}

export function normalizeStickerKey(raw: unknown): string {
  const candidate = raw === "medal" ? "well_done" : typeof raw === "string" ? raw : "";
  if (VALID_STICKER_KEYS.has(candidate)) {
    return candidate;
  }
  return "heart";
}

export function normalizeDisplayName(raw: string): string {
  const trimmed = raw.trim().slice(0, 80);
  if (trimmed.length === 0) {
    throw new Error("invalid_display_name");
  }
  return trimmed;
}

export function normalizeOptionalText(
  raw: string | null | undefined,
  maxLen: number,
): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeOptionalPhone(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (!PHONE_REGEX.test(trimmed)) {
    throw new Error("invalid_phone");
  }
  return trimmed;
}

export function normalizeOptionalBirthday(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  if (!BIRTHDAY_REGEX.test(trimmed)) {
    throw new Error("invalid_birthday");
  }
  return trimmed;
}

/**
 * Mirrors firestore.rules `memberContacts/{memberId}` read rule so non-adult
 * clients never issue denied reads for another child's or teen's phone number.
 */
export function canReadMemberPhone(params: {
  viewerRole: RoleType;
  viewerMemberId: string;
  targetRole: RoleType;
  targetMemberId: string;
  targetStatus?: string;
}): boolean {
  const {
    viewerRole,
    viewerMemberId,
    targetRole,
    targetMemberId,
    targetStatus = "active",
  } = params;
  if (viewerMemberId === targetMemberId) return true;
  if (viewerRole === "owner" || viewerRole === "adult") return true;
  return targetStatus === "active" && (targetRole === "owner" || targetRole === "adult");
}

/**
 * Mirrors firestore.rules `memberContacts/{memberId}` write rule.
 */
export function canWriteMemberPhone(params: {
  viewerRole: RoleType;
  viewerMemberId: string;
  targetMemberId: string;
  guardianChildIds?: readonly string[];
}): boolean {
  const { viewerRole, viewerMemberId, targetMemberId, guardianChildIds = [] } = params;
  if (viewerMemberId === targetMemberId) return true;
  if (viewerRole === "owner") return true;
  return guardianChildIds.includes(targetMemberId);
}

/**
 * Maps a raw Firestore member `avatar` field into the UI `AvatarData` union.
 */
export function mapFirestoreAvatarToUi(
  rawAvatar: unknown,
  fallbackColor: MapColor,
  familyId?: string,
  memberId?: string,
): AvatarData {
  if (rawAvatar && typeof rawAvatar === "object") {
    const obj = rawAvatar as Record<string, unknown>;
    const kind = obj["kind"];
    const color = normalizeMapColor(obj["color"], fallbackColor);

    if (kind === "photo") {
      const rawVersion = obj["photo_version"];
      if (typeof rawVersion === "number" && Number.isInteger(rawVersion) && rawVersion >= 1) {
        const cached =
          familyId && memberId ? getCachedMemberAvatar(familyId, memberId, rawVersion) : null;
        return {
          kind: "photo",
          photoVersion: rawVersion,
          ...(cached ? { blobUrl: cached } : {}),
        };
      }
    }

    if (kind === "sticker") {
      return {
        kind: "sticker",
        sticker: normalizeStickerKey(obj["sticker"]),
        color,
      };
    }

    if (kind === "initials") {
      return {
        kind: "initials",
        color,
      };
    }
  }

  return {
    kind: "initials",
    color: fallbackColor,
  };
}

/**
 * Shared mapper from a Firestore MemberRow to MemberAvatar props so every screen
 * in the real app renders real photos, stickers, initials, and map_color rings consistently.
 */
export function resolveMemberAvatarProps(
  member: Pick<MemberRow, "id" | "family_id" | "display_name" | "avatar" | "map_color">,
  fallbackColor: MapColor = "forest",
  familyIdOverride?: string | null,
): {
  name: string;
  avatar: AvatarData;
  mapColor: MapColor;
  familyId: string | undefined;
  memberId: string;
} {
  const familyId = familyIdOverride || member.family_id || undefined;
  const mapColor = normalizeMapColor(member.map_color, fallbackColor);
  const avatar = mapFirestoreAvatarToUi(member.avatar, mapColor, familyId, member.id);
  return {
    name: member.display_name,
    avatar,
    mapColor,
    familyId,
    memberId: member.id,
  };
}

interface LocalDevicePreferences {
  appearance?: UserPreferences["appearance"];
  units?: UserPreferences["units"];
  timeFormat?: UserPreferences["timeFormat"];
}

function readLocalDevicePrefs(): LocalDevicePreferences {
  try {
    if (typeof window === "undefined" || !window.localStorage) return {};
    const raw = window.localStorage.getItem(LOCAL_PREFS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as LocalDevicePreferences;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalDevicePrefs(patch: LocalDevicePreferences): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    const prev = readLocalDevicePrefs();
    window.localStorage.setItem(LOCAL_PREFS_STORAGE_KEY, JSON.stringify({ ...prev, ...patch }));
  } catch {
    // ignore storage errors
  }
}

export interface FirebaseProfileRepositoryOptions {
  userId: string;
  familyId: string;
  memberId: string;
  familyName?: string;
  userEmail?: string;
  encodePhoto?: (blob: Blob) => Promise<{ dataUrl: string; width: 256; byteEstimate: number }>;
  encodeOptions?: EncodeAvatarOptions;
  now?: () => number;
}

export class FirebaseProfileRepository implements ProfileRepository {
  private readonly userId: string;
  private readonly familyId: string;
  private readonly memberId: string;
  private readonly fallbackFamilyName: string;
  private readonly fallbackEmail?: string;
  private readonly encodePhotoFn: (
    blob: Blob,
  ) => Promise<{ dataUrl: string; width: 256; byteEstimate: number }>;
  private readonly nowFn: () => number;

  private listeners = new Set<() => void>();
  private unsubscribeMembers: (() => void) | null = null;
  private cachedRole: RoleType = "adult";
  private cachedMapColor: MapColor = "forest";
  private lastKnownPhotoVersion: number | null = null;
  private lastKnownAvatarKind: AvatarData["kind"] = "initials";

  constructor(options: FirebaseProfileRepositoryOptions) {
    this.userId = options.userId;
    this.familyId = options.familyId;
    this.memberId = options.memberId;
    this.fallbackFamilyName = options.familyName ?? "";
    this.fallbackEmail = options.userEmail;
    this.encodePhotoFn =
      options.encodePhoto ??
      ((blob: Blob) => encodeAvatarToJpegDataUrl(blob, options.encodeOptions));
    this.nowFn = options.now ?? (() => Date.now());
  }

  isPersistent(): boolean {
    return true;
  }

  async getMyProfile(): Promise<UserProfile> {
    const profilePath = `profiles/${this.userId}`;
    const familyPath = `families/${this.familyId}`;
    const memberPath = `families/${this.familyId}/members/${this.memberId}`;
    const contactPath = `families/${this.familyId}/memberContacts/${this.memberId}`;
    const locationSettingPath = `families/${this.familyId}/locationSettings/${this.memberId}`;

    const [profileSnap, familySnap, memberSnap, contactSnap, locationSnap] = await Promise.all([
      getDoc(doc(db, "profiles", this.userId)).catch((err) => {
        handleFirestoreError(err, OperationType.GET, profilePath);
        return null;
      }),
      getDoc(doc(db, "families", this.familyId)).catch((err) => {
        handleFirestoreError(err, OperationType.GET, familyPath);
        return null;
      }),
      getDoc(doc(db, "families", this.familyId, "members", this.memberId)).catch((err) => {
        handleFirestoreError(err, OperationType.GET, memberPath);
        return null;
      }),
      getDoc(doc(db, "families", this.familyId, "memberContacts", this.memberId)).catch(() => null),
      getDoc(doc(db, "families", this.familyId, "locationSettings", this.memberId)).catch(
        () => null,
      ),
    ]);

    const profileData = profileSnap?.exists() ? profileSnap.data() : {};
    const familyData = familySnap?.exists() ? familySnap.data() : {};
    const memberData = memberSnap?.exists() ? memberSnap.data() : {};
    const contactData = contactSnap?.exists() ? contactSnap.data() : {};
    const locationData = locationSnap?.exists() ? locationSnap.data() : {};

    const role = (
      ["owner", "adult", "teen", "child"].includes(String(memberData["role"]))
        ? memberData["role"]
        : "adult"
    ) as RoleType;
    this.cachedRole = role;

    const mapColor = normalizeMapColor(memberData["map_color"], "forest");
    this.cachedMapColor = mapColor;

    const avatar = mapFirestoreAvatarToUi(
      memberData["avatar"],
      mapColor,
      this.familyId,
      this.memberId,
    );
    this.lastKnownAvatarKind = avatar.kind;
    if (avatar.kind === "photo" && avatar.photoVersion) {
      this.lastKnownPhotoVersion = avatar.photoVersion;
    }

    const emergencyContacts = await this.loadEmergencyContacts(role);
    const localPrefs = readLocalDevicePrefs();

    const rawLang = profileData["language"];
    const language: Lang =
      rawLang === "az" || rawLang === "en" || rawLang === "ru" || rawLang === "tr" ? rawLang : "az";

    const rawAudience = locationData["audience"];
    const locationAudience: UserPreferences["locationAudience"] =
      rawAudience === "adults" || rawAudience === "guardians" || rawAudience === "family"
        ? rawAudience
        : DEFAULT_PREFERENCES.locationAudience;

    const displayName =
      typeof memberData["display_name"] === "string" && memberData["display_name"].trim()
        ? memberData["display_name"]
        : typeof profileData["display_name"] === "string" && profileData["display_name"].trim()
          ? profileData["display_name"]
          : "";

    const email = this.fallbackEmail ?? auth.currentUser?.email ?? undefined;

    return {
      id: this.memberId,
      displayName,
      nickname: typeof memberData["nickname"] === "string" ? memberData["nickname"] : undefined,
      aboutMe: typeof memberData["about"] === "string" ? memberData["about"] : undefined,
      phone: typeof contactData["phone"] === "string" ? contactData["phone"] : undefined,
      email,
      birthday: typeof profileData["birthday"] === "string" ? profileData["birthday"] : undefined,
      role,
      familyId: this.familyId,
      familyName:
        typeof familyData["name"] === "string" && familyData["name"].trim()
          ? familyData["name"]
          : this.fallbackFamilyName,
      mapColor,
      avatar,
      emergencyContacts,
      preferences: {
        language,
        appearance: localPrefs.appearance ?? DEFAULT_PREFERENCES.appearance,
        units: localPrefs.units ?? DEFAULT_PREFERENCES.units,
        timeFormat: localPrefs.timeFormat ?? DEFAULT_PREFERENCES.timeFormat,
        locationAudience,
      },
    };
  }

  async updateMyProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
    const memberUpdate: Record<string, unknown> = {};
    const profileUpdate: Record<string, unknown> = {};
    let shouldWriteContact = false;
    let nextPhone: string | null = null;

    if (patch.displayName !== undefined) {
      const cleanName = normalizeDisplayName(patch.displayName);
      memberUpdate["display_name"] = cleanName;
      profileUpdate["display_name"] = cleanName;
    }

    if (patch.nickname !== undefined) {
      memberUpdate["nickname"] = normalizeOptionalText(patch.nickname, 20);
    }

    if (patch.aboutMe !== undefined) {
      memberUpdate["about"] = normalizeOptionalText(patch.aboutMe, 80);
    }

    if (patch.mapColor !== undefined) {
      const cleanColor = normalizeMapColor(patch.mapColor, this.cachedMapColor);
      memberUpdate["map_color"] = cleanColor;
      this.cachedMapColor = cleanColor;
    }

    if (patch.birthday !== undefined) {
      profileUpdate["birthday"] = normalizeOptionalBirthday(patch.birthday);
    }

    if (patch.preferences) {
      if (patch.preferences.language !== undefined) {
        const lang = patch.preferences.language;
        if (lang === "az" || lang === "en" || lang === "ru" || lang === "tr") {
          profileUpdate["language"] = lang;
        }
      }
      const localPatch: LocalDevicePreferences = {};
      if (patch.preferences.appearance) localPatch.appearance = patch.preferences.appearance;
      if (patch.preferences.units) localPatch.units = patch.preferences.units;
      if (patch.preferences.timeFormat) localPatch.timeFormat = patch.preferences.timeFormat;
      if (Object.keys(localPatch).length > 0) {
        writeLocalDevicePrefs(localPatch);
      }
    }

    if (patch.phone !== undefined) {
      nextPhone = normalizeOptionalPhone(patch.phone);
      shouldWriteContact = true;
    }

    const hasMemberChanges = Object.keys(memberUpdate).length > 0;
    const hasProfileChanges = Object.keys(profileUpdate).length > 0;

    if (hasMemberChanges || hasProfileChanges || shouldWriteContact) {
      const batch = writeBatch(db);

      if (hasMemberChanges) {
        memberUpdate["updated_at"] = serverTimestamp();
        batch.update(doc(db, "families", this.familyId, "members", this.memberId), memberUpdate);
      }

      if (hasProfileChanges) {
        profileUpdate["updated_at"] = serverTimestamp();
        batch.update(doc(db, "profiles", this.userId), profileUpdate);
      }

      if (shouldWriteContact) {
        batch.set(doc(db, "families", this.familyId, "memberContacts", this.memberId), {
          memberId: this.memberId,
          phone: nextPhone,
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `families/${this.familyId}/members/${this.memberId}`,
        );
        throw err;
      }
    }

    this.notify();
    return this.getMyProfile();
  }

  async setAvatar(input: AvatarInput): Promise<UserProfile> {
    const memberRef = doc(db, "families", this.familyId, "members", this.memberId);
    const avatarRef = doc(db, "families", this.familyId, "memberAvatars", this.memberId);

    if (input.kind === "photo") {
      const encoded = await this.encodePhotoFn(input.blob);

      // Determine whether memberAvatars/{memberId} already exists (update -> +1, create -> timestamp)
      let existingDocVersion: number | null = null;
      try {
        const existingSnap = await getDoc(avatarRef);
        if (existingSnap.exists()) {
          const v = existingSnap.data()["version"];
          if (typeof v === "number" && Number.isInteger(v) && v >= 1) {
            existingDocVersion = v;
          }
        }
      } catch {
        existingDocVersion = null;
      }

      const nextVersion = computeNextAvatarVersion(
        existingDocVersion,
        this.nowFn(),
        this.lastKnownPhotoVersion,
      );

      const avatarField: MemberAvatarField = {
        kind: "photo",
        color: this.cachedMapColor,
        photo_version: nextVersion,
      };

      const batch = writeBatch(db);
      batch.set(avatarRef, {
        memberId: this.memberId,
        dataUrl: encoded.dataUrl,
        width: AVATAR_OUTPUT_SIZE,
        version: nextVersion,
        updatedAt: serverTimestamp(),
      });
      batch.update(memberRef, {
        avatar: avatarField,
        updated_at: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.WRITE,
          `families/${this.familyId}/memberAvatars/${this.memberId}`,
        );
        throw err;
      }

      this.lastKnownPhotoVersion = nextVersion;
      this.lastKnownAvatarKind = "photo";
      setCachedMemberAvatar(this.familyId, this.memberId, nextVersion, encoded.dataUrl);
      this.notify();
      return this.getMyProfile();
    }

    const avatarField: MemberAvatarField =
      input.kind === "sticker"
        ? {
            kind: "sticker",
            sticker: normalizeStickerKey(input.sticker),
            color: normalizeMapColor(input.color, this.cachedMapColor),
          }
        : {
            kind: "initials",
            color: normalizeMapColor(input.color, this.cachedMapColor),
          };

    const batch = writeBatch(db);
    batch.update(memberRef, {
      avatar: avatarField,
      updated_at: serverTimestamp(),
    });
    // Always delete memberAvatars/{memberId} whenever leaving "photo" (rules allow deleting a missing doc)
    batch.delete(avatarRef);

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.UPDATE,
        `families/${this.familyId}/members/${this.memberId}`,
      );
      throw err;
    }

    evictMemberAvatarCache(this.familyId, this.memberId);
    this.lastKnownAvatarKind = input.kind;
    this.notify();
    return this.getMyProfile();
  }

  async removeAvatar(): Promise<UserProfile> {
    const memberRef = doc(db, "families", this.familyId, "members", this.memberId);
    const avatarRef = doc(db, "families", this.familyId, "memberAvatars", this.memberId);

    const avatarField: MemberAvatarField = {
      kind: "initials",
      color: this.cachedMapColor,
    };

    const batch = writeBatch(db);
    batch.update(memberRef, {
      avatar: avatarField,
      updated_at: serverTimestamp(),
    });
    batch.delete(avatarRef);

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.DELETE,
        `families/${this.familyId}/memberAvatars/${this.memberId}`,
      );
      throw err;
    }

    evictMemberAvatarCache(this.familyId, this.memberId);
    this.lastKnownAvatarKind = "initials";
    this.notify();
    return this.getMyProfile();
  }

  async getMember(id: string): Promise<FamilyMemberProfile | null> {
    const memberSnap = await getDoc(doc(db, "families", this.familyId, "members", id)).catch(
      (err) => {
        handleFirestoreError(err, OperationType.GET, `families/${this.familyId}/members/${id}`);
        return null;
      },
    );
    if (!memberSnap?.exists()) return null;

    const data = memberSnap.data();
    const role = (
      ["owner", "adult", "teen", "child"].includes(String(data["role"])) ? data["role"] : "adult"
    ) as RoleType;
    const status = typeof data["status"] === "string" ? data["status"] : "active";

    let phone: string | undefined;
    if (
      canReadMemberPhone({
        viewerRole: this.cachedRole,
        viewerMemberId: this.memberId,
        targetRole: role,
        targetMemberId: id,
        targetStatus: status,
      })
    ) {
      const contactSnap = await getDoc(
        doc(db, "families", this.familyId, "memberContacts", id),
      ).catch(() => null);
      if (contactSnap?.exists() && typeof contactSnap.data()["phone"] === "string") {
        phone = contactSnap.data()["phone"] as string;
      }
    }

    return this.mapMemberDoc(id, data, phone);
  }

  async listFamilyMembers(): Promise<FamilyMemberProfile[]> {
    const membersSnap = await getDocs(
      query(collection(db, "families", this.familyId, "members"), limit(50)),
    ).catch((err) => {
      handleFirestoreError(err, OperationType.LIST, `families/${this.familyId}/members`);
      return null;
    });
    if (!membersSnap) return [];

    const activeDocs = membersSnap.docs.filter((d) => d.data()["status"] !== "removed");

    // Ensure cachedRole reflects current member document before reading contacts
    const selfDoc = activeDocs.find((d) => d.id === this.memberId);
    if (selfDoc) {
      const r = selfDoc.data()["role"];
      if (r === "owner" || r === "adult" || r === "teen" || r === "child") {
        this.cachedRole = r;
      }
    }

    const phoneByMemberId = new Map<string, string>();
    if (this.cachedRole === "owner" || this.cachedRole === "adult") {
      // Adults and owner may list memberContacts in a single bounded query
      const contactsSnap = await getDocs(
        query(collection(db, "families", this.familyId, "memberContacts"), limit(50)),
      ).catch(() => null);
      if (contactsSnap) {
        for (const cDoc of contactsSnap.docs) {
          const phone = cDoc.data()["phone"];
          if (typeof phone === "string" && phone.trim()) {
            phoneByMemberId.set(cDoc.id, phone);
          }
        }
      }
    } else {
      // Non-adults may NEVER call list on memberContacts; only getDoc for self and active adults/owner
      const readableTargets = activeDocs.filter((d) => {
        const targetRole = d.data()["role"] as RoleType;
        const targetStatus = String(d.data()["status"] ?? "active");
        return canReadMemberPhone({
          viewerRole: this.cachedRole,
          viewerMemberId: this.memberId,
          targetRole,
          targetMemberId: d.id,
          targetStatus,
        });
      });

      await Promise.all(
        readableTargets.map(async (d) => {
          const snap = await getDoc(
            doc(db, "families", this.familyId, "memberContacts", d.id),
          ).catch(() => null);
          if (snap?.exists() && typeof snap.data()["phone"] === "string") {
            phoneByMemberId.set(d.id, snap.data()["phone"] as string);
          }
        }),
      );
    }

    return activeDocs.map((d) => this.mapMemberDoc(d.id, d.data(), phoneByMemberId.get(d.id)));
  }

  async updateMemberPhone(targetMemberId: string, phone: string | null): Promise<void> {
    const cleanPhone = normalizeOptionalPhone(phone);
    const path = `families/${this.familyId}/memberContacts/${targetMemberId}`;
    try {
      await setDoc(doc(db, "families", this.familyId, "memberContacts", targetMemberId), {
        memberId: targetMemberId,
        phone: cleanPhone,
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
      throw err;
    }
    this.notify();
  }

  async addEmergencyContact(contact: Omit<EmergencyContact, "id">): Promise<EmergencyContact> {
    const res = await saveEmergencyContactClient(this.familyId, this.memberId, {
      name: contact.name,
      relation: contact.relationship,
      phone: contact.phone,
      memberVisibility: "family",
    });
    if (!res.ok || !res.id) {
      throw new Error("emergency_contact_save_failed");
    }
    this.notify();
    return {
      id: res.id,
      name: contact.name.trim().slice(0, 80),
      relationship: contact.relationship.trim().slice(0, 60),
      phone: contact.phone.trim().slice(0, 30),
    };
  }

  async updateEmergencyContact(
    id: string,
    contact: Partial<EmergencyContact>,
  ): Promise<EmergencyContact> {
    const existingList = await this.loadEmergencyContacts(this.cachedRole);
    const prev = existingList.find((c) => c.id === id);
    const merged: EmergencyContact = {
      id,
      name: (contact.name ?? prev?.name ?? "").trim().slice(0, 80),
      relationship: (contact.relationship ?? prev?.relationship ?? "").trim().slice(0, 60),
      phone: (contact.phone ?? prev?.phone ?? "").trim().slice(0, 30),
    };
    const res = await saveEmergencyContactClient(this.familyId, this.memberId, {
      id,
      name: merged.name,
      relation: merged.relationship,
      phone: merged.phone,
      memberVisibility: "family",
    });
    if (!res.ok) {
      throw new Error("emergency_contact_save_failed");
    }
    this.notify();
    return merged;
  }

  async deleteEmergencyContact(id: string): Promise<void> {
    const res = await deleteEmergencyContactClient(this.familyId, id);
    if (!res.ok) {
      throw new Error("emergency_contact_delete_failed");
    }
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    if (!this.unsubscribeMembers) {
      const q = query(collection(db, "families", this.familyId, "members"), limit(50));
      this.unsubscribeMembers = onSnapshot(
        q,
        () => {
          this.notify();
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, `families/${this.familyId}/members`);
        },
      );
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0 && this.unsubscribeMembers) {
        this.unsubscribeMembers();
        this.unsubscribeMembers = null;
      }
    };
  }

  dispose(): void {
    this.listeners.clear();
    if (this.unsubscribeMembers) {
      this.unsubscribeMembers();
      this.unsubscribeMembers = null;
    }
  }

  private notify(): void {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch {
        // ignore subscriber errors
      }
    });
  }

  private mapMemberDoc(id: string, data: DocumentData, phone?: string): FamilyMemberProfile {
    const role = (
      ["owner", "adult", "teen", "child"].includes(String(data["role"])) ? data["role"] : "adult"
    ) as RoleType;
    const mapColor = normalizeMapColor(data["map_color"], "forest");
    const avatar = mapFirestoreAvatarToUi(data["avatar"], mapColor, this.familyId, id);

    return {
      id,
      displayName: typeof data["display_name"] === "string" ? data["display_name"] : "",
      nickname: typeof data["nickname"] === "string" ? data["nickname"] : undefined,
      aboutMe: typeof data["about"] === "string" ? data["about"] : undefined,
      role,
      phone,
      mapColor,
      avatar,
    };
  }

  private async loadEmergencyContacts(role: RoleType): Promise<EmergencyContact[]> {
    const q =
      role === "owner" || role === "adult"
        ? query(collection(db, "families", this.familyId, "emergencyContacts"), limit(50))
        : query(
            collection(db, "families", this.familyId, "emergencyContacts"),
            where("memberVisibility", "==", "family"),
            limit(50),
          );

    const snap = await getDocs(q).catch(() => null);
    if (!snap) return [];

    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        name: String(data["name"] ?? ""),
        relationship: String(data["relation"] ?? ""),
        phone: String(data["phone"] ?? ""),
      };
    });
  }
}

export function createFirebaseProfileRepository(
  options: FirebaseProfileRepositoryOptions,
): FirebaseProfileRepository {
  return new FirebaseProfileRepository(options);
}
