export type MapColor = "mint" | "sky" | "coral" | "amber" | "forest" | "rose";

export type RoleType = "owner" | "adult" | "teen" | "child";

export type AvatarPhotoData = {
  kind: "photo";
  blobUrl?: string;
  blob?: Blob;
  sizeBytes?: number;
  photoVersion?: number;
};

export type AvatarStickerData = {
  kind: "sticker";
  sticker: string;
  color: MapColor;
};

export type AvatarInitialsData = {
  kind: "initials";
  color: MapColor;
};

export type AvatarData = AvatarPhotoData | AvatarStickerData | AvatarInitialsData;

export type AvatarInput =
  | { kind: "photo"; blob: Blob; sizeBytes?: number }
  | { kind: "sticker"; sticker: string; color: MapColor }
  | { kind: "initials"; color: MapColor };

export type EmergencyContact = {
  id: string;
  name: string;
  relationship: string;
  phone: string;
};

export type UserPreferences = {
  language: "az" | "en" | "ru" | "tr";
  appearance: "system" | "light" | "dark";
  units: "kmh" | "mph";
  timeFormat: "24h" | "12h";
  locationAudience: "family" | "adults" | "guardians";
};

export type UserProfile = {
  id: string;
  displayName: string;
  nickname?: string;
  aboutMe?: string;
  phone?: string;
  email?: string;
  birthday?: string;
  role: RoleType;
  familyId: string;
  familyName: string;
  mapColor: MapColor;
  avatar: AvatarData;
  emergencyContacts: EmergencyContact[];
  preferences: UserPreferences;
};

export type FamilyMemberProfile = {
  id: string;
  displayName: string;
  nickname?: string;
  aboutMe?: string;
  role: RoleType;
  phone?: string;
  email?: string;
  birthday?: string;
  mapColor: MapColor;
  avatar: AvatarData;
  isSharingLocation?: boolean;
};

export interface ProfileRepository {
  getMyProfile(): Promise<UserProfile>;
  updateMyProfile(patch: Partial<UserProfile>): Promise<UserProfile>;
  setAvatar(input: AvatarInput): Promise<UserProfile>;
  removeAvatar(): Promise<UserProfile>;
  getMember(id: string): Promise<FamilyMemberProfile | null>;
  listFamilyMembers(): Promise<FamilyMemberProfile[]>;
  addEmergencyContact(contact: Omit<EmergencyContact, "id">): Promise<EmergencyContact>;
  updateEmergencyContact(id: string, contact: Partial<EmergencyContact>): Promise<EmergencyContact>;
  deleteEmergencyContact(id: string): Promise<void>;
  updateMemberPhone?(memberId: string, phone: string | null): Promise<void>;
  isPersistent(): boolean;
  subscribe(listener: () => void): () => void;
  dispose?(): void;
}
