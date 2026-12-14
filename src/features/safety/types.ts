import type { FamilyRole as Role } from "@/integrations/firebase/types";
import type { LocationAudience as Audience } from "@/integrations/firebase/types";

export type SosState = "active" | "resolved" | "cancelled";
export type SosAudienceScope = "guardians" | "adults";
export type PlaceEventKind = "arrived" | "left";
export type SafetyAlertKind = "sos" | "arrived" | "left" | "checked_in";
export type EmergencyContactVisibility = "family" | "adults_only";

export const BLOOD_TYPES = ["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"] as const;
export type BloodType = (typeof BLOOD_TYPES)[number];

export interface SosEvent {
  id: string;
  memberId: string;
  senderRole: Role;
  audienceScope: SosAudienceScope;
  state: SosState;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  note: string;
  recipientMemberIds: string[];
  createdAt: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
}

export interface SosRateLimit {
  memberId: string;
  windowStart: string | null;
  count: number;
  lastSosId: string;
  updatedAt: string | null;
}

export interface SosReceipt {
  id: string;
  sosId: string;
  memberId: string;
  sosMemberId: string;
  seenAt: string | null;
}

export interface CheckIn {
  id: string;
  memberId: string;
  placeId: string | null;
  lat: number | null;
  lng: number | null;
  accuracyM: number | null;
  note: string;
  audience: Audience;
  createdAt: string | null;
}

export interface PlacePresence {
  id: string;
  memberId: string;
  placeId: string;
  status: "inside" | "outside";
  lastTransitionAt: string | null;
  lastEventId: string | null;
  updatedAt: string | null;
}

export interface PlaceEvent {
  id: string;
  memberId: string;
  placeId: string;
  kind: PlaceEventKind;
  audience: Audience;
  occurredAt: string | null;
}

export interface SafetyAlert {
  id: string;
  kind: SafetyAlertKind;
  subjectMemberId: string;
  placeId: string | null;
  sosId: string | null;
  checkInId: string | null;
  placeEventId: string | null;
  note: string;
  recipientMemberIds: string[];
  createdAt: string | null;
  readAt?: string | null;
}

export interface PlaceAlertPref {
  arrived: boolean;
  left: boolean;
}

export interface AlertPreferences {
  memberId: string;
  sosEnabled: boolean;
  checkInsEnabled: boolean;
  placeAlertsEnabled: boolean;
  perPlace: Record<string, PlaceAlertPref>;
  updatedAt: string | null;
}

export interface EmergencyContact {
  id: string;
  name: string;
  relation: string;
  phone: string;
  memberVisibility: EmergencyContactVisibility;
  createdBy: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface EmergencyInfo {
  memberId: string;
  bloodType: BloodType | null;
  allergies: string;
  medications: string;
  doctor: string;
  notes: string;
  phone: string | null;
  updatedBy: string;
  updatedAt: string | null;
}

export interface SafetyMemberBrief {
  id: string;
  role: Role;
  status: "invited" | "active" | "removed";
}

export interface SafetyGuardianLink {
  guardian_member_id: string;
  child_member_id: string;
}

export interface SavedPlaceGeo {
  id: string;
  name: string;
  lat: number;
  lng: number;
  radius_m: number;
}
