/**
 * Profile Repository
 *
 * All profile data access is routed strictly through the typed ProfileRepository interface.
 * The InMemoryDemoProfileRepository below provides local in-memory storage for design preview
 * and demo mode. A Firebase/Firestore version will replace it tomorrow without touching the UI.
 *
 * Note: isPersistent() returns false to signal to the UI that changes are kept in-memory
 * and "will save once sync is on".
 */

import type {
  AvatarInput,
  EmergencyContact,
  FamilyMemberProfile,
  ProfileRepository,
  UserProfile,
} from "./types";

export class InMemoryDemoProfileRepository implements ProfileRepository {
  private profile: UserProfile;
  private members: FamilyMemberProfile[];
  private listeners: Set<() => void> = new Set();

  constructor(initialRole: "owner" | "adult" | "teen" | "child" = "owner") {
    const isChild = initialRole === "child";
    const isTeen = initialRole === "teen";

    this.profile = {
      id: isChild ? "ali" : isTeen ? "rashad" : "leyla",
      displayName: isChild ? "Əli Əliyev" : isTeen ? "Rəşad Əliyev" : "Leyla Əliyeva",
      nickname: isChild ? "Əli" : isTeen ? "Rəşad" : "Leyla",
      aboutMe: isChild
        ? "Məktəbdə saat 3-ə qədər"
        : isTeen
          ? "İmtahanlara hazırlaşıram"
          : "Evdə və ailə qayğısında",
      phone: isChild ? "+994 50 123 45 67" : "+994 50 987 65 43",
      email: isChild ? undefined : "leyla.aliyeva@example.com",
      birthday: isChild ? "2015-06-14" : "1988-04-22",
      role: initialRole,
      familyId: "fam-baku",
      familyName: "Bakı Ailəsi",
      mapColor: isChild ? "amber" : "forest",
      avatar: {
        kind: "sticker",
        sticker: isChild ? "turtle" : "clover",
        color: isChild ? "amber" : "forest",
      },
      emergencyContacts: [
        {
          id: "ec-1",
          name: "Rəşad Əliyev",
          relationship: "Həyat yoldaşı",
          phone: "+994 50 999 11 22",
        },
        {
          id: "ec-2",
          name: "Nənə Zərifə",
          relationship: "Nənə",
          phone: "+994 50 888 33 44",
        },
      ],
      preferences: {
        language: "az",
        appearance: "system",
        units: "kmh",
        timeFormat: "24h",
        locationAudience: "family",
      },
    };

    this.members = [
      {
        id: "leyla",
        displayName: "Leyla Əliyeva",
        nickname: "Leyla",
        aboutMe: "Evdə və ailə qayğısında",
        role: "owner",
        phone: "+994 50 987 65 43",
        email: "leyla.aliyeva@example.com",
        birthday: "1988-04-22",
        mapColor: "forest",
        avatar: { kind: "sticker", sticker: "clover", color: "forest" },
        isSharingLocation: true,
      },
      {
        id: "rashad",
        displayName: "Rəşad Əliyev",
        nickname: "Rəşad",
        aboutMe: "İşdə saat 6-ya qədər",
        role: "adult",
        phone: "+994 50 999 11 22",
        email: "rashad.aliyev@example.com",
        birthday: "1985-09-12",
        mapColor: "sky",
        avatar: { kind: "sticker", sticker: "car", color: "sky" },
        isSharingLocation: true,
      },
      {
        id: "ali",
        displayName: "Əli Əliyev",
        nickname: "Əli",
        aboutMe: "Məktəbdə saat 3-ə qədər",
        role: "child",
        phone: "+994 50 123 45 67",
        birthday: "2015-06-14",
        mapColor: "amber",
        avatar: { kind: "sticker", sticker: "turtle", color: "amber" },
        isSharingLocation: true,
      },
      {
        id: "grandma",
        displayName: "Zərifə Nənə",
        nickname: "Nənə",
        aboutMe: "Gözəl bağ və nəvələr",
        role: "adult",
        phone: "+994 50 888 33 44",
        birthday: "1958-12-05",
        mapColor: "rose",
        avatar: { kind: "sticker", sticker: "heart", color: "rose" },
        isSharingLocation: false,
      },
    ];
  }

  isPersistent(): boolean {
    return false; // In-memory demo repository: changes will save once sync is on
  }

  async getMyProfile(): Promise<UserProfile> {
    return structuredClone(this.profile);
  }

  async updateMyProfile(patch: Partial<UserProfile>): Promise<UserProfile> {
    this.profile = {
      ...this.profile,
      ...patch,
      preferences: {
        ...this.profile.preferences,
        ...(patch.preferences ?? {}),
      },
    };

    // Keep member list in sync for own record
    const selfIdx = this.members.findIndex((m) => m.id === this.profile.id);
    if (selfIdx >= 0) {
      this.members[selfIdx] = {
        ...this.members[selfIdx]!,
        displayName: this.profile.displayName,
        nickname: this.profile.nickname,
        aboutMe: this.profile.aboutMe,
        phone: this.profile.phone,
        email: this.profile.email,
        birthday: this.profile.birthday,
        mapColor: this.profile.mapColor,
        avatar: this.profile.avatar,
      };
    }

    this.notify();
    return structuredClone(this.profile);
  }

  async setAvatar(input: AvatarInput): Promise<UserProfile> {
    if (input.kind === "photo") {
      const blobUrl = URL.createObjectURL(input.blob);
      this.profile.avatar = {
        kind: "photo",
        blobUrl,
        blob: input.blob,
        sizeBytes: input.sizeBytes ?? input.blob.size,
      };
    } else if (input.kind === "sticker") {
      this.profile.avatar = {
        kind: "sticker",
        sticker: input.sticker,
        color: input.color,
      };
    } else {
      this.profile.avatar = {
        kind: "initials",
        color: input.color,
      };
    }

    // Keep member list in sync
    const selfIdx = this.members.findIndex((m) => m.id === this.profile.id);
    if (selfIdx >= 0) {
      this.members[selfIdx]!.avatar = this.profile.avatar;
    }

    this.notify();
    return structuredClone(this.profile);
  }

  async removeAvatar(): Promise<UserProfile> {
    this.profile.avatar = {
      kind: "initials",
      color: this.profile.mapColor,
    };

    const selfIdx = this.members.findIndex((m) => m.id === this.profile.id);
    if (selfIdx >= 0) {
      this.members[selfIdx]!.avatar = this.profile.avatar;
    }

    this.notify();
    return structuredClone(this.profile);
  }

  async getMember(id: string): Promise<FamilyMemberProfile | null> {
    const found = this.members.find((m) => m.id === id);
    return found ? structuredClone(found) : null;
  }

  async listFamilyMembers(): Promise<FamilyMemberProfile[]> {
    return structuredClone(this.members);
  }

  async addEmergencyContact(contact: Omit<EmergencyContact, "id">): Promise<EmergencyContact> {
    const newContact: EmergencyContact = {
      ...contact,
      id: `ec-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    };
    this.profile.emergencyContacts.push(newContact);
    this.notify();
    return structuredClone(newContact);
  }

  async updateEmergencyContact(
    id: string,
    contact: Partial<EmergencyContact>,
  ): Promise<EmergencyContact> {
    const idx = this.profile.emergencyContacts.findIndex((c) => c.id === id);
    if (idx === -1) throw new Error("Contact not found");
    const updated = { ...this.profile.emergencyContacts[idx]!, ...contact };
    this.profile.emergencyContacts[idx] = updated;
    this.notify();
    return structuredClone(updated);
  }

  async deleteEmergencyContact(id: string): Promise<void> {
    this.profile.emergencyContacts = this.profile.emergencyContacts.filter((c) => c.id !== id);
    this.notify();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify() {
    this.listeners.forEach((listener) => {
      try {
        listener();
      } catch {
        // ignore subscriber errors
      }
    });
  }

  /** Helper to switch simulated profile role for preview purposes */
  setSimulatedRole(role: "owner" | "adult" | "teen" | "child") {
    const isChild = role === "child";
    this.profile.role = role;
    if (isChild) {
      this.profile.id = "ali";
      this.profile.displayName = "Əli Əliyev";
      this.profile.nickname = "Əli";
      this.profile.aboutMe = "Məktəbdə saat 3-ə qədər";
      this.profile.mapColor = "amber";
      this.profile.avatar = { kind: "sticker", sticker: "turtle", color: "amber" };
    }
    this.notify();
  }
}

// Global demo repository singleton
export const profileRepository: ProfileRepository = new InMemoryDemoProfileRepository();
