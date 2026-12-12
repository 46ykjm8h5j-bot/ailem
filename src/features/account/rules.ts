import type { InvitationRow, MemberRow } from "@/integrations/firebase/types";

export const invitationRules = {
  codeLength: 32,
  expiresDays: 7,
  attempts: 5,
  windowMinutes: 15,
} as const;

export type AccountError =
  | "generic"
  | "offline"
  | "credentials"
  | "confirmEmail"
  | "weakPassword"
  | "duplicateEmail"
  | "invalidName"
  | "invalidProfile"
  | "alreadyFamily"
  | "invitationInvalid"
  | "forbidden"
  | "ownerCannotLeave"
  | "passwordMismatch";

export function accountError(code: string | undefined): AccountError {
  switch (code) {
    case "auth/network-request-failed":
    case "unavailable":
      return "offline";
    case "auth/invalid-credential":
    case "invalid_credentials":
      return "credentials";
    case "email_not_confirmed":
      return "confirmEmail";
    case "weak_password":
      return "weakPassword";
    case "user_already_exists":
    case "email_exists":
      return "duplicateEmail";
    case "invalid_name":
      return "invalidName";
    case "invalid_profile":
      return "invalidProfile";
    case "already_in_family":
      return "alreadyFamily";
    case "invitation_invalid":
      return "invitationInvalid";
    case "permission-denied":
    case "forbidden":
    case "unauthorized":
      return "forbidden";
    case "owner_cannot_leave":
      return "ownerCannotLeave";
    default:
      return "generic";
  }
}

export function invitationStatus(
  invite: Pick<InvitationRow, "used_at" | "revoked_at" | "expires_at">,
  now = Date.now(),
) {
  if (invite.used_at) return "used";
  if (invite.revoked_at) return "revoked";
  if (new Date(invite.expires_at).getTime() <= now) return "expired";
  return "pending";
}

export function guardianCandidates(members: MemberRow[]) {
  return {
    adults: members.filter(
      (m) => m.status === "active" && (m.role === "owner" || m.role === "adult"),
    ),
    children: members.filter(
      (m) => m.status === "active" && (m.role === "child" || m.role === "teen"),
    ),
  };
}

export function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0] ?? "")
    .join("")
    .toLocaleUpperCase();
}
