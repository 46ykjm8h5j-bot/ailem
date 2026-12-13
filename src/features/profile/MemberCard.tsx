import { MessageCircle, Phone, MapPin, ShieldAlert } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { sanitizeTelHref } from "@/features/safety/logic";
import { useT } from "@/i18n";
import { canReadMemberPhone } from "./firebaseRepository";
import { MemberAvatar } from "./MemberAvatar";
import type { FamilyMemberProfile, RoleType } from "./types";

export interface MemberCardProps {
  open: boolean;
  onClose: () => void;
  member: FamilyMemberProfile | null;
  myRole: RoleType;
  myMemberId?: string;
  familyId?: string;
  onOpenMessage?: (memberId: string) => void;
  onShowOnMap?: (memberId: string) => void;
}

export function MemberCard({
  open,
  onClose,
  member,
  myRole,
  myMemberId,
  familyId,
  onOpenMessage,
  onShowOnMap,
}: MemberCardProps) {
  const { t } = useT();

  if (!member) return null;

  // Honesty & Safety: Mirrors firestore.rules memberContacts read rule
  // (adults/owner see all; child/teen see own phone and active adults/owner only)
  const canSeeContactAndBirthday = canReadMemberPhone({
    viewerRole: myRole,
    viewerMemberId: myMemberId ?? "",
    targetRole: member.role,
    targetMemberId: member.id,
  });

  const telHref = canSeeContactAndBirthday && member.phone ? sanitizeTelHref(member.phone) : null;

  const roleLabel =
    member.role === "owner"
      ? t("profile.family.roleOwner")
      : member.role === "adult"
        ? t("profile.family.roleAdult")
        : member.role === "teen"
          ? t("profile.family.roleTeen")
          : t("profile.family.roleChild");

  return (
    <BottomSheet open={open} onClose={onClose} label={member.displayName} initial="half">
      <div className="flex flex-col items-center text-center pb-3">
        {/* Big Avatar */}
        <div className="my-2">
          <MemberAvatar
            name={member.displayName}
            avatar={member.avatar}
            mapColor={member.mapColor}
            familyId={familyId}
            memberId={member.id}
            size={96}
          />
        </div>

        {/* Display name & Nickname */}
        <h2 className="text-xl font-extrabold text-ink tracking-tight mt-1">
          {member.displayName}
        </h2>
        {member.nickname && member.nickname !== member.displayName && (
          <p className="text-xs text-muted-foreground font-medium">"{member.nickname}"</p>
        )}

        {/* Role chip */}
        <span className="mt-2 inline-flex items-center rounded-full bg-forest/10 px-3 py-1 text-xs font-bold text-forest">
          {roleLabel}
        </span>

        {/* About Me line */}
        {member.aboutMe && (
          <p className="mt-3 max-w-xs text-xs text-muted-foreground leading-relaxed italic">
            "{member.aboutMe}"
          </p>
        )}

        {/* Action buttons row */}
        <div className="mt-5 flex w-full items-center justify-center gap-3 px-2">
          {/* Message action */}
          {onOpenMessage && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenMessage(member.id);
              }}
              className="pressable flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-surface px-3 text-xs font-bold text-ink hover:bg-surface-strong active:scale-[0.97]"
            >
              <MessageCircle className="size-4 text-forest" />
              <span>{t("profile.member.message")}</span>
            </button>
          )}

          {/* Call action (permission-gated via canReadMemberPhone) */}
          {telHref ? (
            <a
              href={telHref}
              className="pressable flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-surface px-3 text-xs font-bold text-ink hover:bg-surface-strong active:scale-[0.97]"
            >
              <Phone className="size-4 text-forest" />
              <span>{t("profile.member.call")}</span>
            </a>
          ) : null}

          {/* Show on Map action */}
          {member.isSharingLocation && onShowOnMap ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onShowOnMap(member.id);
              }}
              className="pressable flex flex-1 min-h-[48px] items-center justify-center gap-2 rounded-2xl bg-surface px-3 text-xs font-bold text-ink hover:bg-surface-strong active:scale-[0.97]"
            >
              <MapPin className="size-4 text-forest" />
              <span>{t("profile.member.showMap")}</span>
            </button>
          ) : null}
        </div>

        {/* Privacy notice for hidden data if child viewing */}
        {!canSeeContactAndBirthday && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl bg-surface p-3 text-left">
            <ShieldAlert className="size-4 shrink-0 text-muted-foreground" />
            <p className="text-[11px] text-muted-foreground">{t("profile.member.hiddenPrivate")}</p>
          </div>
        )}

        {/* Additional info when permitted */}
        {canSeeContactAndBirthday && (member.phone || member.birthday) && (
          <div className="mt-5 w-full flex flex-col gap-2 rounded-2xl bg-surface p-3.5 text-left text-xs">
            {member.phone && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t("profile.field.phone")}</span>
                <span className="font-semibold text-ink font-mono">{member.phone}</span>
              </div>
            )}
            {member.birthday && (
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">{t("profile.field.birthday")}</span>
                <span className="font-semibold text-ink">{member.birthday}</span>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="pressable mt-4 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-surface-strong text-sm font-semibold text-ink"
        >
          {t("m2.back")}
        </button>
      </div>
    </BottomSheet>
  );
}
