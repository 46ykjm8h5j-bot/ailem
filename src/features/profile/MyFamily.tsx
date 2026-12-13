import { Users, UserPlus, LogOut, ChevronRight } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { useT } from "@/i18n";
import { MemberAvatar } from "./MemberAvatar";
import type { FamilyMemberProfile, RoleType } from "./types";

export interface MyFamilyProps {
  open: boolean;
  onClose: () => void;
  familyId?: string;
  familyName: string;
  myRole: RoleType;
  members: FamilyMemberProfile[];
  onSelectMember: (member: FamilyMemberProfile) => void;
}

export function MyFamily({
  open,
  onClose,
  familyId,
  familyName,
  members,
  onSelectMember,
}: MyFamilyProps) {
  const { t } = useT();

  const getRoleLabel = (role: RoleType) => {
    switch (role) {
      case "owner":
        return t("profile.family.roleOwner");
      case "adult":
        return t("profile.family.roleAdult");
      case "teen":
        return t("profile.family.roleTeen");
      default:
        return t("profile.family.roleChild");
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} label={t("profile.family.title")} initial="full">
      <div className="flex flex-col gap-4 pb-4">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-ink">
            {t("profile.family.title")}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("profile.family.membersCount").replace("{n}", String(members.length))}
          </p>
        </div>

        {/* Family Header Card */}
        <div className="flex items-center gap-3.5 rounded-3xl bg-forest/10 p-4 text-forest">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-2xl bg-forest text-white shadow-soft">
            <Users className="size-6" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-extrabold text-ink">{familyName}</h3>
            <span className="text-xs font-semibold text-forest">
              {t("profile.family.membersCount").replace("{n}", String(members.length))}
            </span>
          </div>
        </div>

        {/* Members List */}
        <div className="flex flex-col gap-2">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground px-1">
            {t("m2.family")}
          </h4>
          <div className="flex flex-col gap-1.5 rounded-3xl bg-surface p-2">
            {members.map((member) => (
              <button
                key={member.id}
                type="button"
                onClick={() => onSelectMember(member)}
                className="pressable flex min-h-[56px] w-full items-center justify-between gap-3 rounded-2xl px-3 py-2 text-left transition-all hover:bg-surface-strong active:scale-[0.97]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <MemberAvatar
                    name={member.displayName}
                    avatar={member.avatar}
                    mapColor={member.mapColor}
                    familyId={familyId}
                    memberId={member.id}
                    size={42}
                  />
                  <div className="min-w-0 truncate">
                    <span className="truncate text-sm font-bold text-ink">
                      {member.displayName}
                    </span>
                    {member.nickname && member.nickname !== member.displayName && (
                      <span className="ml-1.5 text-xs text-muted-foreground">
                        ({member.nickname})
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className="rounded-full bg-forest/10 px-2.5 py-0.5 text-[10px] font-bold text-forest">
                    {getRoleLabel(member.role)}
                  </span>
                  <ChevronRight className="size-4 text-muted-foreground" />
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Disabled Rows: Invite & Leave Family with "Coming soon" */}
        <div className="flex flex-col gap-2 mt-2">
          <div
            aria-disabled="true"
            className="flex min-h-[56px] w-full items-center justify-between rounded-2xl bg-surface/60 px-4 text-muted-foreground opacity-70 cursor-not-allowed select-none"
          >
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-xl bg-muted/20 text-muted-foreground">
                <UserPlus className="size-4" />
              </div>
              <span className="text-sm font-semibold">{t("profile.family.invite")}</span>
            </div>
            <span className="rounded-full bg-surface-strong px-2.5 py-0.5 text-[10px] font-bold text-muted-foreground">
              {t("profile.tag.comingSoon")}
            </span>
          </div>

          <div
            aria-disabled="true"
            className="flex min-h-[56px] w-full items-center justify-between rounded-2xl bg-surface/60 px-4 text-muted-foreground opacity-70 cursor-not-allowed select-none"
          >
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-xl bg-destructive/10 text-destructive/60">
                <LogOut className="size-4" />
              </div>
              <span className="text-sm font-semibold">{t("profile.family.leave")}</span>
            </div>
            <span className="rounded-full bg-surface-strong px-2.5 py-0.5 text-[10px] font-bold text-muted-foreground">
              {t("profile.tag.comingSoon")}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="pressable mt-2 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-surface-strong text-sm font-semibold text-ink"
        >
          {t("m2.back")}
        </button>
      </div>
    </BottomSheet>
  );
}
