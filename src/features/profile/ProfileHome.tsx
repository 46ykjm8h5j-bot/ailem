import { useEffect, useState } from "react";
import {
  User,
  Phone,
  Cake,
  Users,
  AlertTriangle,
  Globe,
  Palette,
  Clock,
  Bell,
  MapPin,
  Download,
  Shield,
  Trash2,
  HelpCircle,
  Info,
  LogOut,
  ChevronRight,
  Lock,
  Sparkles,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { MemberAvatar } from "./MemberAvatar";
import { EditProfile } from "./EditProfile";
import { ContactSheet } from "./ContactSheet";
import { EmergencyContacts } from "./EmergencyContacts";
import { LanguageSheet } from "./LanguageSheet";
import { AppearanceSheet } from "./AppearanceSheet";
import { MyFamily } from "./MyFamily";
import { MemberCard } from "./MemberCard";
import { profileRepository } from "./profileRepository";
import type { EmergencyContact, FamilyMemberProfile, RoleType, UserProfile } from "./types";

export const AILEM_VERSION = "1.0.0";

export interface ProfileHomeProps {
  onBack?: () => void;
  onLogout?: () => void;
  initialRole?: RoleType;
  onOpenMessage?: (memberId: string) => void;
  onShowOnMap?: (memberId: string) => void;
}

export function ProfileHome({
  onBack,
  onLogout,
  initialRole,
  onOpenMessage,
  onShowOnMap,
}: ProfileHomeProps) {
  const { t } = useT();

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [members, setMembers] = useState<FamilyMemberProfile[]>([]);
  const [isPersistent, setIsPersistent] = useState(false);

  // Sheets state
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [familyOpen, setFamilyOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<FamilyMemberProfile | null>(null);
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [unitsSheetOpen, setUnitsSheetOpen] = useState(false);

  // Load and subscribe to profile data
  useEffect(() => {
    if (initialRole && "setSimulatedRole" in profileRepository) {
      (profileRepository as { setSimulatedRole: (role: RoleType) => void }).setSimulatedRole(
        initialRole,
      );
    }

    const loadData = async () => {
      const p = await profileRepository.getMyProfile();
      const m = await profileRepository.listFamilyMembers();
      setProfile(p);
      setMembers(m);
      setIsPersistent(profileRepository.isPersistent());
    };

    void loadData();
    const unsubscribe = profileRepository.subscribe(() => {
      void loadData();
    });

    return unsubscribe;
  }, [initialRole]);

  if (!profile) return null;

  const isChild = profile.role === "child";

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

  const handleSaveProfile = async (patch: Partial<UserProfile>) => {
    const updated = await profileRepository.updateMyProfile(patch);
    setProfile(updated);
  };

  const handleSaveAvatar = async (input: Parameters<typeof profileRepository.setAvatar>[0]) => {
    const updated = await profileRepository.setAvatar(input);
    setProfile(updated);
  };

  const handleRemoveAvatar = async () => {
    const updated = await profileRepository.removeAvatar();
    setProfile(updated);
  };

  const handleAddEmergencyContact = async (contact: Omit<EmergencyContact, "id">) => {
    await profileRepository.addEmergencyContact(contact);
  };

  const handleUpdateEmergencyContact = async (id: string, contact: Partial<EmergencyContact>) => {
    await profileRepository.updateEmergencyContact(id, contact);
  };

  const handleDeleteEmergencyContact = async (id: string) => {
    await profileRepository.deleteEmergencyContact(id);
  };

  const handleSelectAppearance = async (mode: "system" | "light" | "dark") => {
    await profileRepository.updateMyProfile({
      preferences: {
        ...profile.preferences,
        appearance: mode,
      },
    });
  };

  const handleToggleUnits = async (units: "kmh" | "mph") => {
    await profileRepository.updateMyProfile({
      preferences: {
        ...profile.preferences,
        units,
      },
    });
  };

  const handleToggleTime = async (timeFormat: "24h" | "12h") => {
    await profileRepository.updateMyProfile({
      preferences: {
        ...profile.preferences,
        timeFormat,
      },
    });
  };

  const handlePerformLogout = () => {
    setLogoutConfirmOpen(false);
    if (onLogout) {
      onLogout();
    } else if (typeof window !== "undefined") {
      window.location.href = "/";
    }
  };

  return (
    <div className="flex min-h-full flex-col pb-16">
      {/* Top Header Row with Quiet "Preview" Chip */}
      <div className="flex items-center justify-between px-5 pt-3 pb-2">
        <h1 className="text-xl font-extrabold tracking-tight text-ink">{t("profile.title")}</h1>
        <div className="flex items-center gap-2">
          {!isPersistent && (
            <span
              data-testid="profile-preview-badge"
              className="inline-flex items-center gap-1 rounded-full bg-forest/10 px-2.5 py-0.5 text-[11px] font-bold text-forest"
            >
              <Sparkles className="size-3" />
              {t("profile.previewBadge")}
            </span>
          )}
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label={t("m2.back")}
              className="pressable flex size-9 items-center justify-center rounded-full bg-surface-strong text-ink active:scale-[0.97]"
            >
              <ChevronRight className="size-5 rotate-180" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-5 px-4 pt-1">
        {/* Large Header Card: 112px avatar, name, role chip, family name, soft mint gradient */}
        <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-b from-[#eaf6ee] to-[#f4fbf6] p-6 shadow-soft">
          {/* Subtle Sticker background decoration */}
          <div
            className="pointer-events-none absolute -bottom-4 -right-4 opacity-15"
            aria-hidden="true"
          >
            <Sticker name="house" size={130} />
          </div>

          <div className="relative z-10 flex flex-col items-center text-center">
            {/* 112 px avatar with edit badge */}
            <MemberAvatar
              name={profile.displayName}
              avatar={profile.avatar}
              mapColor={profile.mapColor}
              familyId={profile.familyId}
              memberId={profile.id}
              size={112}
              withEditBadge
              onEditClick={() => setEditProfileOpen(true)}
            />

            <h2 className="mt-3 text-xl font-extrabold text-ink tracking-tight">
              {profile.displayName}
            </h2>

            {profile.nickname && profile.nickname !== profile.displayName && (
              <p className="text-xs text-muted-foreground font-medium">"{profile.nickname}"</p>
            )}

            {/* Role Chip & Family Name */}
            <div className="mt-2.5 flex items-center gap-2">
              <span className="rounded-full bg-forest px-3 py-1 text-xs font-bold text-white shadow-soft">
                {getRoleLabel(profile.role)}
              </span>
              <span className="rounded-full bg-surface/80 px-3 py-1 text-xs font-semibold text-muted-foreground backdrop-blur-sm">
                {profile.familyName}
              </span>
            </div>

            {profile.aboutMe && (
              <p className="mt-3 max-w-xs text-xs text-muted-foreground italic">
                "{profile.aboutMe}"
              </p>
            )}

            {/* "Edit profile" primary button */}
            <Button
              type="button"
              variant="default"
              onClick={() => setEditProfileOpen(true)}
              className="mt-5 w-full min-h-[48px] rounded-2xl bg-forest font-bold text-white shadow-soft hover:bg-forest/90 active:scale-[0.97]"
            >
              {t("profile.edit")}
            </Button>
          </div>
        </div>

        {/* Sync disclaimer note */}
        {!isPersistent && (
          <p className="text-center text-[11px] text-muted-foreground">
            {t("profile.saveOnceSync")}
          </p>
        )}

        {/* Grouped Settings Lists (iOS-like grouped cards) */}

        {/* 1. Account Group */}
        <div className="flex flex-col gap-2">
          <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t("profile.section.account")}
          </h3>
          <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
            {/* Edit profile row */}
            <button
              type="button"
              onClick={() => setEditProfileOpen(true)}
              className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <User className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">{t("profile.edit")}</span>
              </div>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>

            {/* Contact details row */}
            <button
              type="button"
              onClick={() => setContactOpen(true)}
              className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <Phone className="size-5" />
                </div>
                <div>
                  <span className="text-[15px] font-semibold text-ink">
                    {t("profile.row.contactDetails")}
                  </span>
                  <p className="text-xs text-muted-foreground">{profile.phone || "—"}</p>
                </div>
              </div>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>

            {/* Birthday row */}
            <button
              type="button"
              onClick={() => {
                if (!isChild) setEditProfileOpen(true);
              }}
              className={cn(
                "pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left",
                isChild ? "cursor-default" : "hover:bg-surface-strong active:scale-[0.98]",
              )}
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <Cake className="size-5" />
                </div>
                <div>
                  <span className="text-[15px] font-semibold text-ink">
                    {t("profile.row.birthday")}
                  </span>
                  <p className="text-xs text-muted-foreground">{profile.birthday || "—"}</p>
                </div>
              </div>
              {isChild ? (
                <span className="flex items-center gap-1 rounded-full bg-surface-strong px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  <Lock className="size-3" />
                  {t("profile.tag.lockedByAdult")}
                </span>
              ) : (
                <ChevronRight className="size-4 text-muted-foreground" />
              )}
            </button>
          </div>
        </div>

        {/* 2. Family Group */}
        <div className="flex flex-col gap-2">
          <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t("profile.section.family")}
          </h3>
          <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
            {/* My family row */}
            <button
              type="button"
              onClick={() => setFamilyOpen(true)}
              className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <Users className="size-5" />
                </div>
                <div>
                  <span className="text-[15px] font-semibold text-ink">
                    {t("profile.row.myFamily")}
                  </span>
                  <p className="text-xs text-muted-foreground">
                    {profile.familyName} • {members.length}{" "}
                    {t("profile.family.roleAdult").toLowerCase()}
                  </p>
                </div>
              </div>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>

            {/* Emergency contacts row */}
            <button
              type="button"
              onClick={() => setEmergencyOpen(true)}
              className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600">
                  <AlertTriangle className="size-5" />
                </div>
                <div>
                  <span className="text-[15px] font-semibold text-ink">
                    {t("profile.row.emergencyContacts")}
                  </span>
                  <p className="text-xs text-muted-foreground">
                    {profile.emergencyContacts.length}/3
                  </p>
                </div>
              </div>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>
          </div>
        </div>

        {/* 3. Preferences Group */}
        <div className="flex flex-col gap-2">
          <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t("profile.section.preferences")}
          </h3>
          <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
            {/* Language row */}
            <button
              type="button"
              onClick={() => setLanguageOpen(true)}
              className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <Globe className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">
                  {t("profile.row.language")}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground font-semibold">
                  {profile.preferences.language.toUpperCase()}
                </span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </div>
            </button>

            {/* Appearance row */}
            <button
              type="button"
              onClick={() => setAppearanceOpen(true)}
              className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <Palette className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">
                  {t("profile.row.appearance")}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground font-semibold capitalize">
                  {t(`profile.appearance.${profile.preferences.appearance}`)}
                </span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </div>
            </button>

            {/* Units & Time format row */}
            <button
              type="button"
              onClick={() => setUnitsSheetOpen(true)}
              className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <Clock className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">
                  {t("profile.row.unitsAndTime")}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground font-semibold">
                  {profile.preferences.units === "kmh" ? "km/h" : "mph"} •{" "}
                  {profile.preferences.timeFormat}
                </span>
                <ChevronRight className="size-4 text-muted-foreground" />
              </div>
            </button>

            {/* Notifications row */}
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <Bell className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">
                  {t("profile.row.notifications")}
                </span>
              </div>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>

            {/* Location sharing row - locked for children */}
            <button
              type="button"
              onClick={() => {
                if (!isChild) setHelpOpen(true);
              }}
              className={cn(
                "pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left",
                isChild ? "cursor-default" : "hover:bg-surface-strong active:scale-[0.98]",
              )}
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <MapPin className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">
                  {t("profile.row.locationSharing")}
                </span>
              </div>
              {isChild ? (
                <span className="flex items-center gap-1 rounded-full bg-surface-strong px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                  <Lock className="size-3" />
                  {t("profile.tag.lockedByAdult")}
                </span>
              ) : (
                <ChevronRight className="size-4 text-muted-foreground" />
              )}
            </button>
          </div>
        </div>

        {/* 4. Privacy and Data Group (All rows explicitly DISABLED with "Coming soon") */}
        <div className="flex flex-col gap-2">
          <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t("profile.section.privacy")}
          </h3>
          <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
            {/* Download my data */}
            <div
              aria-disabled="true"
              className="flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-muted-foreground opacity-65 cursor-not-allowed select-none"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-muted/20 text-muted-foreground">
                  <Download className="size-5" />
                </div>
                <span className="text-[15px] font-medium">{t("profile.row.downloadData")}</span>
              </div>
              <span className="rounded-full bg-surface-strong px-2.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                {t("profile.tag.comingSoon")}
              </span>
            </div>

            {/* Privacy policy */}
            <div
              aria-disabled="true"
              className="flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-muted-foreground opacity-65 cursor-not-allowed select-none"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-muted/20 text-muted-foreground">
                  <Shield className="size-5" />
                </div>
                <span className="text-[15px] font-medium">{t("profile.row.privacyPolicy")}</span>
              </div>
              <span className="rounded-full bg-surface-strong px-2.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                {t("profile.tag.comingSoon")}
              </span>
            </div>

            {/* Delete my account */}
            <div
              aria-disabled="true"
              className="flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-muted-foreground opacity-65 cursor-not-allowed select-none"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-destructive/10 text-destructive/50">
                  <Trash2 className="size-5" />
                </div>
                <span className="text-[15px] font-medium text-destructive/60">
                  {t("profile.row.deleteAccount")}
                </span>
              </div>
              <span className="rounded-full bg-surface-strong px-2.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                {t("profile.tag.comingSoon")}
              </span>
            </div>
          </div>
        </div>

        {/* 5. About Group */}
        <div className="flex flex-col gap-2">
          <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t("profile.section.about")}
          </h3>
          <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
            {/* Help */}
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <HelpCircle className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">{t("profile.row.help")}</span>
              </div>
              <ChevronRight className="size-4 text-muted-foreground" />
            </button>

            {/* About AILEM (version from package.json) */}
            <div className="flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left">
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                  <Info className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">
                  {t("profile.row.aboutAilem")}
                </span>
              </div>
              <span className="text-xs font-semibold text-muted-foreground">
                {t("profile.version").replace("{v}", AILEM_VERSION)}
              </span>
            </div>

            {/* Log out */}
            <button
              type="button"
              onClick={() => setLogoutConfirmOpen(true)}
              className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-destructive/5 active:scale-[0.98]"
            >
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                  <LogOut className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-destructive">
                  {t("profile.row.logOut")}
                </span>
              </div>
              <ChevronRight className="size-4 text-destructive/60" />
            </button>
          </div>
        </div>
      </div>

      {/* Sheets Integration */}
      <EditProfile
        open={editProfileOpen}
        onClose={() => setEditProfileOpen(false)}
        profile={profile}
        isPersistent={isPersistent}
        onSave={handleSaveProfile}
        onSaveAvatar={handleSaveAvatar}
        onRemoveAvatar={handleRemoveAvatar}
      />

      <ContactSheet open={contactOpen} onClose={() => setContactOpen(false)} profile={profile} />

      <EmergencyContacts
        open={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        contacts={profile.emergencyContacts}
        readOnly={isPersistent && profile.role !== "owner" && profile.role !== "adult"}
        onAddContact={handleAddEmergencyContact}
        onUpdateContact={handleUpdateEmergencyContact}
        onDeleteContact={handleDeleteEmergencyContact}
      />

      <LanguageSheet open={languageOpen} onClose={() => setLanguageOpen(false)} />

      <AppearanceSheet
        open={appearanceOpen}
        onClose={() => setAppearanceOpen(false)}
        appearance={profile.preferences.appearance}
        onSelect={handleSelectAppearance}
      />

      <MyFamily
        open={familyOpen}
        onClose={() => setFamilyOpen(false)}
        familyId={profile.familyId}
        familyName={profile.familyName}
        myRole={profile.role}
        members={members}
        onSelectMember={(m) => {
          setSelectedMember(m);
        }}
      />

      <MemberCard
        open={selectedMember !== null}
        onClose={() => setSelectedMember(null)}
        member={selectedMember}
        myRole={profile.role}
        myMemberId={profile.id}
        familyId={profile.familyId}
        onOpenMessage={onOpenMessage}
        onShowOnMap={onShowOnMap}
      />

      {/* Units & Time Format Sheet */}
      <BottomSheet
        open={unitsSheetOpen}
        onClose={() => setUnitsSheetOpen(false)}
        label={t("profile.units.title")}
        initial="half"
      >
        <div className="flex flex-col gap-4 pb-2">
          <h2 className="text-xl font-extrabold text-ink tracking-tight">
            {t("profile.units.title")}
          </h2>

          <div className="flex flex-col gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              {t("profile.row.unitsAndTime")}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => handleToggleUnits("kmh")}
                className={cn(
                  "pressable flex-1 min-h-[48px] rounded-2xl text-xs font-bold transition-all",
                  profile.preferences.units === "kmh"
                    ? "bg-forest text-white shadow-soft"
                    : "bg-surface text-ink hover:bg-surface-strong",
                )}
              >
                {t("profile.units.kmh")}
              </button>
              <button
                type="button"
                onClick={() => handleToggleUnits("mph")}
                className={cn(
                  "pressable flex-1 min-h-[48px] rounded-2xl text-xs font-bold transition-all",
                  profile.preferences.units === "mph"
                    ? "bg-forest text-white shadow-soft"
                    : "bg-surface text-ink hover:bg-surface-strong",
                )}
              >
                {t("profile.units.mph")}
              </button>
            </div>

            <div className="flex gap-2 mt-2">
              <button
                type="button"
                onClick={() => handleToggleTime("24h")}
                className={cn(
                  "pressable flex-1 min-h-[48px] rounded-2xl text-xs font-bold transition-all",
                  profile.preferences.timeFormat === "24h"
                    ? "bg-forest text-white shadow-soft"
                    : "bg-surface text-ink hover:bg-surface-strong",
                )}
              >
                {t("profile.units.24h")}
              </button>
              <button
                type="button"
                onClick={() => handleToggleTime("12h")}
                className={cn(
                  "pressable flex-1 min-h-[48px] rounded-2xl text-xs font-bold transition-all",
                  profile.preferences.timeFormat === "12h"
                    ? "bg-forest text-white shadow-soft"
                    : "bg-surface text-ink hover:bg-surface-strong",
                )}
              >
                {t("profile.units.12h")}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setUnitsSheetOpen(false)}
            className="pressable mt-2 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-surface-strong text-sm font-semibold text-ink"
          >
            {t("m2.back")}
          </button>
        </div>
      </BottomSheet>

      {/* Help Sheet */}
      <BottomSheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        label={t("profile.row.help")}
        initial="half"
      >
        <div className="flex flex-col gap-4 pb-2">
          <h2 className="text-xl font-extrabold text-ink tracking-tight">
            {t("profile.row.help")}
          </h2>
          <p className="text-xs text-muted-foreground leading-relaxed">
            AILEM is your private family space designed to keep families safe, organized, and
            connected. For immediate emergency assistance, always call 112 directly.
          </p>
          <div className="flex items-center gap-3 rounded-2xl bg-forest/10 p-4 text-forest">
            <Sticker name="house" size={40} />
            <div className="text-xs">
              <span className="font-bold">AILEM Family Space</span>
              <p className="text-muted-foreground">Version {AILEM_VERSION}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setHelpOpen(false)}
            className="pressable mt-2 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-surface-strong text-sm font-semibold text-ink"
          >
            {t("m2.back")}
          </button>
        </div>
      </BottomSheet>

      {/* Logout Confirmation Sheet */}
      <BottomSheet
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        label={t("profile.logout.confirmTitle")}
        initial="half"
      >
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <LogOut className="size-6" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-ink">{t("profile.logout.confirmTitle")}</h3>
            <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
              {t("profile.logout.confirmBody")}
            </p>
          </div>

          <div className="flex flex-col gap-2 pt-2">
            <Button
              type="button"
              variant="default"
              onClick={handlePerformLogout}
              className="min-h-[48px] rounded-2xl bg-destructive text-white font-bold hover:bg-destructive/90 shadow-soft"
            >
              {t("profile.logout.action")}
            </Button>
            <Button
              type="button"
              variant="soft"
              onClick={() => setLogoutConfirmOpen(false)}
              className="min-h-[48px] rounded-2xl bg-surface-strong text-ink font-semibold"
            >
              {t("m2.cancel")}
            </Button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
