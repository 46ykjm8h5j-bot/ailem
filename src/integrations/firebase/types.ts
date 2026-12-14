export type Lang = "az" | "en" | "ru" | "tr";
export type FamilyRole = "owner" | "adult" | "teen" | "child";
export type MemberStatus = "invited" | "active" | "removed";
export type EventCategory =
  "sport" | "school" | "family" | "health" | "home" | "celebration" | "work" | "other";
export type EventVisibility = "private" | "family" | "selected";
export type TaskVisibility = "private" | "family";
export type TaskStatus = "open" | "done";
export type ListKind = "weekly" | "household" | "travel" | "celebration" | "custom";
export type LocationSharingState = "off" | "sharing" | "paused";
export type LocationAudience = "family" | "adults" | "guardians";
export type PlaceKind = "home" | "school" | "work" | "other";
export type RsvpResponse = "accepted" | "declined" | "maybe";

export interface RecurrenceRule {
  freq: "daily" | "weekly" | "monthly" | "yearly";
  interval: number;
  by_weekday?: number[];
  until?: string;
}

export interface ProfileRow {
  id: string;
  display_name: string;
  language: Lang;
  birthday: string | null;
  timezone: string;
  timezone_initialized: boolean;
  avatar_url: string | null;
  family_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface PreferencesRow {
  user_id: string;
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  notification_settings: {
    family: boolean;
    reminders: boolean;
  };
  created_at: string;
  updated_at: string;
}

export interface FamilyRow {
  id: string;
  name: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export type MemberMapColor = "mint" | "sky" | "coral" | "amber" | "forest" | "rose";
export type MemberAvatarKind = "initials" | "sticker" | "photo";

export interface MemberAvatarField {
  kind: MemberAvatarKind;
  sticker?: string | null;
  color?: MemberMapColor | null;
  photo_version?: number | null;
}

export interface MemberRow {
  id: string;
  family_id: string;
  user_id: string | null;
  display_name: string;
  role: FamilyRole;
  status: MemberStatus;
  relationship: string | null;
  joined_at: string | null;
  nickname?: string | null;
  about?: string | null;
  map_color?: MemberMapColor | null;
  avatar?: MemberAvatarField | null;
  created_at: string;
  updated_at: string;
}

export interface MemberAvatarRow {
  memberId: string;
  dataUrl: string;
  width: 256;
  version: number;
  updatedAt: string;
}

export interface MemberContactRow {
  memberId: string;
  phone: string | null;
  updatedAt: string;
}

export interface MemberIndexRow {
  user_id: string;
  family_id: string;
  member_id: string;
  role: FamilyRole;
  status: "active" | "removed";
  invite_code?: string | null;
  updated_at: string;
}

export interface InvitationRow {
  id: string;
  family_id: string;
  member_id: string;
  code: string;
  created_by: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface InviteCodeRow {
  code: string;
  family_id: string;
  family_name: string;
  invite_id: string;
  member_id: string;
  role: "adult" | "teen" | "child";
  created_by: string;
  expires_at: string;
  used_at: string | null;
  used_by: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface GuardianRow {
  id: string;
  family_id: string;
  guardian_member_id: string;
  child_member_id: string;
  assigned_by: string;
  created_at: string;
}

export interface EventParticipantRow {
  event_id: string;
  member_id: string;
  response: RsvpResponse | null;
}

export interface EventExceptionRow {
  event_id: string;
  family_id: string;
  occurrence_date: string;
  kind: "skip" | "override";
}

export interface EventCompletionRow {
  event_id: string;
  family_id: string;
  occurrence_date: string;
  completed_by_member_id: string;
}

export interface EventDoc {
  id: string;
  family_id: string;
  created_by: string;
  title: string;
  description: string;
  location_text: string;
  category: EventCategory;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  visibility: EventVisibility;
  recurrence: RecurrenceRule | null;
  followup_enabled: boolean;
  participant_member_ids: string[];
  participant_responses: Record<string, RsvpResponse>;
  skipped_dates: string[];
  completions: Record<string, string>;
  created_at: string;
  updated_at: string;
}

export interface EventRow extends EventDoc {
  event_participants: EventParticipantRow[];
  event_exceptions: EventExceptionRow[];
  event_completions: EventCompletionRow[];
}

export interface TaskRow {
  id: string;
  family_id: string;
  created_by: string;
  title: string;
  notes: string;
  assigned_member_id: string | null;
  due_at: string | null;
  visibility: TaskVisibility;
  linked_event_id: string | null;
  status: TaskStatus;
  completed_at: string | null;
  completed_by_member_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ListRow {
  id: string;
  family_id: string;
  created_by: string;
  name: string;
  kind: ListKind;
  archived_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ItemRow {
  id: string;
  family_id: string;
  list_id: string;
  created_by: string;
  name: string;
  quantity: string;
  note: string;
  category: string;
  assigned_member_id: string | null;
  is_checked: boolean;
  checked_at: string | null;
  checked_by_member_id: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

// Firestore timestamps must keep nanosecond precision when used as consent keys.
export interface LocationVerification {
  guardian_id: string;
  guardian_uid: string;
  youth_uid: string;
  assignment_at: import("firebase/firestore").Timestamp;
  verified_at: import("firebase/firestore").Timestamp;
}
export interface LocationGrant {
  guardian_id: string;
  verified_at: import("firebase/firestore").Timestamp;
  granted_at: import("firebase/firestore").Timestamp;
}
export interface LocationSettingRow {
  grant_at?: LocationGrant["granted_at"];
  member_id: string;
  family_id: string;
  user_id: string;
  state: LocationSharingState;
  audience: LocationAudience;
  paused_until: string | null;
  history_enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface MemberLocationRow {
  sharing_at?: import("firebase/firestore").Timestamp;
  member_id: string;
  family_id: string;
  user_id: string;
  lat: number;
  lng: number;
  accuracy_m: number;
  speed_mps: number | null;
  audience: LocationAudience;
  updated_at: string;
}

export interface TripRow {
  sharing_at?: import("firebase/firestore").Timestamp;
  id: string;
  family_id: string;
  member_id: string;
  user_id: string;
  status: "active" | "completed";
  started_at: string;
  ended_at: string | null;
  start_place_id: string | null;
  end_place_id: string | null;
  start_lat: number;
  start_lng: number;
  end_lat: number | null;
  end_lng: number | null;
  distance_m: number;
  duration_s: number | null;
  avg_speed_mps: number | null;
  max_speed_mps: number;
  ended_reason: string | null;
  audience: LocationAudience;
  created_at: string;
}

export interface SavedPlaceRow {
  id: string;
  family_id: string;
  created_by: string;
  name: string;
  kind: PlaceKind;
  lat: number;
  lng: number;
  radius_m: number;
  address_text: string;
  created_at: string;
  updated_at: string;
}

export type AylaProposalKind = "event" | "task" | "grocery_item";
export type AylaProposalStatus = "pending" | "confirmed" | "cancelled";

export interface AylaProposalEventData {
  title: string;
  description: string;
  location_text: string;
  category: EventCategory;
  starts_at: string;
  ends_at: string;
  all_day: boolean;
  timezone: string;
  visibility: EventVisibility;
  participants: string[];
}

export interface AylaProposalTaskData {
  title: string;
  notes: string;
  assigned_member_id: string | null;
  due_at: string | null;
  visibility: TaskVisibility;
}

export interface AylaProposalGroceryData {
  list_id: string | null;
  list_name: string;
  name: string;
  quantity: string;
  note: string;
  category: string;
  assigned_member_id: string | null;
}

export type AylaProposal =
  | {
      kind: "event";
      status: AylaProposalStatus;
      record_id: string;
      data: AylaProposalEventData;
    }
  | {
      kind: "task";
      status: AylaProposalStatus;
      record_id: string;
      data: AylaProposalTaskData;
    }
  | {
      kind: "grocery_item";
      status: AylaProposalStatus;
      record_id: string;
      data: AylaProposalGroceryData;
    };

export interface AylaMessageRow {
  id: string;
  user_id: string;
  role: "user" | "assistant";
  text: string;
  proposal: AylaProposal | null;
  safety_notice: boolean;
  created_at: string;
}

export interface AylaUsageRow {
  id: string;
  family_id: string;
  user_id: string;
  date: string;
  count: number;
  updated_at: string;
}

export type AuditLogAction =
  | "ayla_event_create"
  | "ayla_task_create"
  | "ayla_grocery_item_create"
  | "invite_created"
  | "invite_used"
  | "role_changed"
  | "member_removed"
  | "sharing_changed"
  | "ping_sent";

export interface AuditLogRow {
  id: string;
  family_id: string;
  actor_user_id: string;
  actor_member_id: string;
  action: AuditLogAction;
  source: "created via Ayla" | "account" | "location" | "ping";
  target_type:
    "event" | "task" | "grocery_item" | "invitation" | "member" | "location_setting" | "ping";
  target_id: string;
  detail?: string | null;
  created_at: string;
}

export type PingType =
  "thinking_of_you" | "call_me" | "are_you_ok" | "arrived_safely" | "slow_down" | "snowball";

export interface PingRow {
  id: string;
  fromMemberId: string;
  toMemberId: string;
  type: PingType;
  createdAt: string;
  seenAt: string | null;
}

export interface PingRateLimitRow {
  memberId: string;
  windowStart: string;
  count: number;
  lastPingId: string;
  updatedAt: string;
}

export interface PingCooldownRow {
  fromMemberId: string;
  toMemberId: string;
  lastSentAt: string;
  lastPingId: string;
}

export interface PingSettingsRow {
  memberId: string;
  muteAll: boolean;
  mutedMemberIds: string[];
  updatedAt: string;
}

export type MessageThreadType = "family" | "direct";
export type ThreadMessageKind = "text" | "sticker";
export type MessageReactionKey = "heart" | "hug" | "thank_you" | "well_done" | "celebrate" | "boo";

export interface ThreadLastMessage {
  id: string;
  sender_id: string;
  kind: ThreadMessageKind;
  preview: string;
  at: string;
}

export interface FamilyThreadRow {
  id: "family";
  family_id: string;
  type: "family";
  last_message: ThreadLastMessage | null;
  created_at: string;
  updated_at: string;
}

export interface DirectThreadRow {
  id: string;
  family_id: string;
  type: "direct";
  member_ids: [string, string];
  last_message: ThreadLastMessage | null;
  created_at: string;
  updated_at: string;
}

export type MessageThreadRow = FamilyThreadRow | DirectThreadRow;

export interface ThreadMessageReplyTo {
  id: string;
  sender_id: string;
  preview: string;
}

export interface ThreadMessageRow {
  id: string;
  thread_id: string;
  sender_id: string;
  kind: ThreadMessageKind;
  text: string;
  sticker?: string | null;
  reply_to?: ThreadMessageReplyTo | null;
  reactions: Record<string, MessageReactionKey>;
  deleted: boolean;
  deleted_at?: string | null;
  deleted_by?: string | null;
  created_at: string;
}

export interface ThreadReadRow {
  member_id: string;
  last_read_at: string;
  last_read_message_id: string | null;
}

export interface MessageRateLimitRow {
  memberId: string;
  windowStart: string;
  count: number;
  lastMessageId: string;
  lastSentAt: string;
  updatedAt: string;
}

export interface ThreadPrefRow {
  member_id: string;
  thread_id: string;
  pinned: boolean;
  muted: boolean;
  updated_at: string;
}
