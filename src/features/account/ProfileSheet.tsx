import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { signOut as firebaseSignOut } from "firebase/auth";
import {
  AlertTriangle,
  ArrowLeft,
  Bell,
  Cake,
  ChevronRight,
  Download,
  Globe,
  HelpCircle,
  Info,
  Lock,
  LogOut,
  Palette,
  Phone,
  Shield,
  ShieldCheck,
  Trash2,
  User,
  Users,
  X,
} from "lucide-react";
import { auth } from "@/integrations/firebase/firebase";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, IconButton } from "@/components/ailem/primitives";
import { AppearanceSheet } from "@/features/profile/AppearanceSheet";
import { AvatarEditor } from "@/features/profile/AvatarEditor";
import { ContactSheet } from "@/features/profile/ContactSheet";
import { EditProfile } from "@/features/profile/EditProfile";
import { EmergencyContacts } from "@/features/profile/EmergencyContacts";
import {
  createFirebaseProfileRepository,
  resolveMemberAvatarProps,
} from "@/features/profile/firebaseRepository";
import { LanguageSheet } from "@/features/profile/LanguageSheet";
import { MemberAvatar } from "@/features/profile/MemberAvatar";
import { MemberCard } from "@/features/profile/MemberCard";
import type {
  AvatarInput,
  EmergencyContact,
  FamilyMemberProfile,
  MapColor,
  UserProfile,
} from "@/features/profile/types";
import { FamilySafetySettings } from "@/features/safety/FamilySafetySettings";
import type { SavedPlaceGeo } from "@/features/safety/types";
import { Sticker } from "@/features/stickers/Sticker";
import { languageNames, useT, type Lang } from "@/i18n";
import { cn } from "@/lib/utils";
import { saveProfile, type AccountData } from "./functions";
import { PreferencesForm } from "./ProfileForms";
import { InviteForm, InvitationList, GuardianControls, useFamilyAction } from "./FamilyControls";
import { AccountField, Feedback, PendingButton } from "./UI";

export type ProfileSheetView = "profile" | "family" | "safety" | "preferences";

type ActiveSubSheet = "family" | "safety" | "preferences" | null;

const AILEM_VERSION = "1.0.0";
const THEME_KEY = "ailem_theme";
const FALLBACK_COLORS: readonly MapColor[] = ["mint", "sky", "coral", "amber", "forest", "rose"];

function loadLocalTheme(): "system" | "light" | "dark" {
  if (typeof window === "undefined") return "system";
  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    if (raw === "light" || raw === "dark" || raw === "system") return raw;
  } catch {
    // ignore storage errors
  }
  return "system";
}

function buildBaselineProfile(
  account: AccountData,
  appearance: "system" | "light" | "dark",
): UserProfile {
  const familyId = account.family?.id ?? "";
  const membership = account.membership;
  const memberId = membership?.id ?? account.profile?.id ?? "";
  const resolved = membership
    ? resolveMemberAvatarProps(membership, "forest", familyId)
    : {
        name: account.profile?.display_name ?? "",
        avatar: { kind: "initials" as const, color: "forest" as const },
        mapColor: "forest" as const,
        familyId,
        memberId,
      };

  return {
    id: memberId,
    displayName: account.profile?.display_name || membership?.display_name || "",
    nickname: typeof membership?.nickname === "string" ? membership.nickname : undefined,
    aboutMe: typeof membership?.about === "string" ? membership.about : undefined,
    phone: undefined,
    email: auth.currentUser?.email ?? undefined,
    birthday: account.profile?.birthday ?? undefined,
    role: membership?.role ?? "adult",
    familyId,
    familyName: account.family?.name ?? "",
    mapColor: resolved.mapColor,
    avatar: resolved.avatar,
    emergencyContacts: [],
    preferences: {
      language: account.profile?.language ?? "az",
      appearance,
      units: "kmh",
      timeFormat: "24h",
      locationAudience: "family",
    },
  };
}

export function ProfileSheet({
  open,
  onClose,
  account,
  initialView = "profile",
  places = [],
  onOpenMessage,
  onShowOnMap,
}: {
  open: boolean;
  onClose: () => void;
  account: AccountData;
  initialView?: ProfileSheetView;
  places?: readonly SavedPlaceGeo[];
  onOpenMessage?: (memberId: string) => void;
  onShowOnMap?: (memberId: string) => void;
}) {
  const { t, lang, setLang } = useT();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [activeSub, setActiveSub] = useState<ActiveSubSheet>(
    initialView === "profile" ? null : initialView,
  );
  const [confirm, setConfirm] = useState<{ kind: "remove"; id: string } | { kind: "leave" } | null>(
    null,
  );
  const [logoutConfirmOpen, setLogoutConfirmOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [emergencyOpen, setEmergencyOpen] = useState(false);
  const [avatarEditorOpen, setAvatarEditorOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [selectedMember, setSelectedMember] = useState<FamilyMemberProfile | null>(null);
  const [appearance, setAppearance] = useState<"system" | "light" | "dark">(() => loadLocalTheme());
  const [familyName, setFamilyName] = useState(account.family?.name ?? "");

  const op = useFamilyAction();
  const userId = account.profile?.id ?? "";
  const familyId = account.family?.id ?? "";
  const myMemberId = account.membership?.id ?? "";
  const owner = account.membership?.role === "owner";
  const role = account.membership?.role ?? "adult";
  const isAdult = role === "owner" || role === "adult";
  const isChild = role === "child";
  const activeMembersCount = account.members.filter((m) => m.status === "active").length;

  const repo = useMemo(() => {
    if (!userId || !familyId || !myMemberId) return null;
    return createFirebaseProfileRepository({
      userId,
      familyId,
      memberId: myMemberId,
      familyName: account.family?.name ?? "",
      userEmail: auth.currentUser?.email ?? undefined,
    });
  }, [userId, familyId, myMemberId, account.family?.name]);

  useEffect(() => {
    return () => {
      repo?.dispose();
    };
  }, [repo]);

  const baselineProfile = useMemo(
    () => buildBaselineProfile(account, appearance),
    [account, appearance],
  );
  const [liveProfile, setLiveProfile] = useState<UserProfile>(baselineProfile);
  const [memberProfilesById, setMemberProfilesById] = useState<Record<string, FamilyMemberProfile>>(
    {},
  );

  // Keep baseline synchronized when AccountData updates from Firestore queries
  useEffect(() => {
    setLiveProfile((prev) => ({
      ...baselineProfile,
      phone: prev.id === baselineProfile.id ? (prev.phone ?? baselineProfile.phone) : undefined,
      emergencyContacts:
        prev.id === baselineProfile.id ? prev.emergencyContacts : baselineProfile.emergencyContacts,
    }));
  }, [baselineProfile]);

  const refreshProfileData = useCallback(async () => {
    if (!repo) return;
    try {
      const [loadedProfile, loadedMembers] = await Promise.all([
        repo.getMyProfile(),
        repo.listFamilyMembers(),
      ]);
      setLiveProfile((prev) => ({
        ...loadedProfile,
        displayName: loadedProfile.displayName || prev.displayName,
        familyName: loadedProfile.familyName || prev.familyName,
        preferences: {
          ...loadedProfile.preferences,
          appearance,
        },
      }));
      const map: Record<string, FamilyMemberProfile> = {};
      for (const member of loadedMembers) {
        map[member.id] = member;
      }
      setMemberProfilesById(map);
    } catch {
      // Keep baseline AccountData fallback if Firestore is temporarily unreachable
    }
  }, [repo, appearance]);

  useEffect(() => {
    if (open) {
      setActiveSub(initialView === "profile" ? null : initialView);
      setFamilyName(account.family?.name ?? "");
      void refreshProfileData();
    }
  }, [open, initialView, account.family?.name, refreshProfileData]);

  const syncAccountCaches = useCallback(async () => {
    await qc.invalidateQueries({ queryKey: ["account"] });
  }, [qc]);

  const handleSaveProfile = async (patch: Partial<UserProfile>) => {
    if (!repo) return;
    const updated = await repo.updateMyProfile(patch);
    setLiveProfile((prev) => ({
      ...updated,
      displayName: updated.displayName || patch.displayName || prev.displayName,
      familyName: updated.familyName || prev.familyName,
    }));
    await syncAccountCaches();
  };

  const handleSaveAvatar = async (input: AvatarInput) => {
    if (!repo) return;
    const updated = await repo.setAvatar(input);
    setLiveProfile((prev) => ({
      ...updated,
      displayName: updated.displayName || prev.displayName,
      familyName: updated.familyName || prev.familyName,
    }));
    await syncAccountCaches();
  };

  const handleRemoveAvatar = async () => {
    if (!repo) return;
    const updated = await repo.removeAvatar();
    setLiveProfile((prev) => ({
      ...updated,
      displayName: updated.displayName || prev.displayName,
      familyName: updated.familyName || prev.familyName,
    }));
    await syncAccountCaches();
  };

  const handleAddEmergencyContact = async (contact: Omit<EmergencyContact, "id">) => {
    if (!repo || !isAdult) return;
    await repo.addEmergencyContact(contact);
    await refreshProfileData();
  };

  const handleUpdateEmergencyContact = async (id: string, contact: Partial<EmergencyContact>) => {
    if (!repo || !isAdult) return;
    await repo.updateEmergencyContact(id, contact);
    await refreshProfileData();
  };

  const handleDeleteEmergencyContact = async (id: string) => {
    if (!repo || !isAdult) return;
    await repo.deleteEmergencyContact(id);
    await refreshProfileData();
  };

  const handleLanguageChange = (nextLang: Lang) => {
    setLang(nextLang);
    if (account.profile) {
      void op.run(
        () =>
          saveProfile({
            display_name: liveProfile.displayName || account.profile!.display_name,
            language: nextLang,
            birthday: liveProfile.birthday ?? account.profile!.birthday ?? null,
            timezone: account.profile!.timezone ?? "Asia/Baku",
          }),
        async () => {
          await syncAccountCaches();
        },
      );
    }
  };

  const handleAppearanceSelect = (mode: "system" | "light" | "dark") => {
    setAppearance(mode);
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(THEME_KEY, mode);
      } catch {
        // ignore storage errors
      }
    }
    if (repo) {
      void repo
        .updateMyProfile({
          preferences: {
            ...liveProfile.preferences,
            appearance: mode,
          },
        })
        .catch(() => {});
    }
  };

  const openMemberCardForRow = (m: AccountData["members"][number], idx: number) => {
    const hydrated = memberProfilesById[m.id];
    if (hydrated) {
      setSelectedMember(hydrated);
      return;
    }
    const fallbackColor = FALLBACK_COLORS[idx % FALLBACK_COLORS.length]!;
    const resolved = resolveMemberAvatarProps(m, fallbackColor, familyId);
    setSelectedMember({
      id: m.id,
      displayName: m.display_name,
      nickname: typeof m.nickname === "string" ? m.nickname : undefined,
      aboutMe: typeof m.about === "string" ? m.about : undefined,
      role: m.role,
      mapColor: resolved.mapColor,
      avatar: resolved.avatar,
    });
  };

  const signOut = () =>
    op.run(
      async () => {
        await qc.cancelQueries();
        qc.clear();
        try {
          await firebaseSignOut(auth);
          return { ok: true };
        } catch {
          return { ok: false, error: "generic" };
        }
      },
      async () => {
        setLogoutConfirmOpen(false);
        onClose();
        await navigate({ to: "/auth", replace: true });
      },
    );

  const displayName = liveProfile.displayName || account.profile?.display_name || "";

  return (
    <BottomSheet open={open} onClose={onClose} label={t("profile.title")} initial="full">
      <div data-testid="real-profile-sheet" className="flex flex-col gap-5 pb-10">
        {/* Top bar */}
        <div className="flex items-center justify-between gap-2">
          {activeSub ? (
            <div className="flex min-w-0 items-center gap-2">
              <IconButton
                icon={ArrowLeft}
                label={t("m2.back")}
                onClick={() => setActiveSub(null)}
              />
              <h2 className="truncate text-xl font-extrabold tracking-tight text-ink">
                {activeSub === "family"
                  ? t("profile.row.myFamily")
                  : activeSub === "safety"
                    ? t("m6.safetyTab")
                    : t("acct.preferences")}
              </h2>
            </div>
          ) : (
            <h2 className="text-2xl font-extrabold tracking-tight text-ink">
              {t("profile.title")}
            </h2>
          )}
          <IconButton icon={X} label={t("sheet.close")} onClick={onClose} />
        </div>

        {/* Overview (ProfileHome design powered by real Firestore ProfileRepository) */}
        {activeSub === null && (
          <div className="flex flex-col gap-5">
            {/* Hero Header Card: 112px avatar, real name, nickname, role chip, family name, aboutMe */}
            <div className="relative overflow-hidden rounded-[32px] bg-gradient-to-b from-[#eaf6ee] to-[#f4fbf6] p-6 shadow-soft">
              <div
                className="pointer-events-none absolute -bottom-4 -right-4 opacity-15"
                aria-hidden="true"
              >
                <Sticker name="house" size={130} />
              </div>

              <div className="relative z-10 flex flex-col items-center text-center">
                <MemberAvatar
                  name={displayName}
                  avatar={liveProfile.avatar}
                  mapColor={liveProfile.mapColor}
                  familyId={familyId}
                  memberId={myMemberId}
                  size={112}
                  withEditBadge
                  editLabel={t("real.profile.editAvatarAria").replace("{name}", displayName)}
                  onEditClick={() => setAvatarEditorOpen(true)}
                />

                <h3 className="mt-3 text-xl font-extrabold tracking-tight text-ink">
                  {displayName}
                </h3>

                {liveProfile.nickname && liveProfile.nickname !== displayName && (
                  <p className="mt-0.5 text-xs font-medium text-muted-foreground">
                    "{liveProfile.nickname}"
                  </p>
                )}

                <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                  <span className="rounded-full bg-forest px-3 py-1 text-xs font-bold text-white shadow-soft">
                    {t(`acct.role.${role}`)}
                  </span>
                  {account.family?.name && (
                    <span className="rounded-full bg-surface/85 px-3 py-1 text-xs font-semibold text-muted-foreground backdrop-blur-sm">
                      {account.family.name}
                    </span>
                  )}
                </div>

                {liveProfile.aboutMe && (
                  <p className="mt-3 max-w-xs text-xs italic text-muted-foreground">
                    "{liveProfile.aboutMe}"
                  </p>
                )}

                <Button
                  type="button"
                  data-testid="real-profile-edit-btn"
                  onClick={() => setEditProfileOpen(true)}
                  className="mt-4 min-h-[48px] w-full rounded-2xl bg-forest font-bold text-white shadow-soft hover:bg-forest/90"
                >
                  {t("profile.edit")}
                </Button>
              </div>
            </div>

            {/* 1. Account Group */}
            <div className="flex flex-col gap-2">
              <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {t("profile.section.account")}
              </h3>
              <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
                <button
                  type="button"
                  data-testid="real-profile-row-edit"
                  onClick={() => setEditProfileOpen(true)}
                  className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                      <User className="size-5" aria-hidden />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[15px] font-semibold text-ink">
                        {t("profile.edit")}
                      </span>
                      <p className="truncate text-xs text-muted-foreground">
                        {account.profile?.timezone ?? "Asia/Baku"}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>

                {/* Birthday row (real value) */}
                {isChild ? (
                  <div
                    aria-disabled="true"
                    className="flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                        <Cake className="size-5" aria-hidden />
                      </div>
                      <div>
                        <span className="text-[15px] font-semibold text-ink">
                          {t("profile.row.birthday")}
                        </span>
                        <p className="text-xs text-muted-foreground">
                          {liveProfile.birthday || "—"}
                        </p>
                      </div>
                    </div>
                    <span className="flex items-center gap-1 rounded-full bg-surface-strong px-2.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                      <Lock className="size-3" aria-hidden />
                      {t("profile.tag.lockedByAdult")}
                    </span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditProfileOpen(true)}
                    className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
                  >
                    <div className="flex items-center gap-3.5">
                      <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                        <Cake className="size-5" aria-hidden />
                      </div>
                      <div>
                        <span className="text-[15px] font-semibold text-ink">
                          {t("profile.row.birthday")}
                        </span>
                        <p className="text-xs text-muted-foreground">
                          {liveProfile.birthday || "—"}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                )}

                {/* Contact details (real memberContacts phone + auth email) */}
                <button
                  type="button"
                  data-testid="real-profile-row-contact"
                  onClick={() => setContactOpen(true)}
                  className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                      <Phone className="size-5" aria-hidden />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[15px] font-semibold text-ink">
                        {t("profile.row.contactDetails")}
                      </span>
                      {liveProfile.phone && (
                        <p className="truncate font-mono text-xs text-muted-foreground">
                          {liveProfile.phone}
                        </p>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </div>
            </div>

            {/* 2. Family Group */}
            <div className="flex flex-col gap-2">
              <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {t("profile.section.family")}
              </h3>
              <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
                <button
                  type="button"
                  data-testid="real-profile-row-family"
                  onClick={() => setActiveSub("family")}
                  className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                      <Users className="size-5" aria-hidden />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[15px] font-semibold text-ink">
                        {t("profile.row.myFamily")}
                      </span>
                      <p className="truncate text-xs text-muted-foreground">
                        {account.family?.name} ·{" "}
                        {t("profile.family.membersCount").replace(
                          "{n}",
                          String(activeMembersCount),
                        )}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>

                <button
                  type="button"
                  data-testid="real-profile-row-safety"
                  onClick={() => setActiveSub("safety")}
                  className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                      <ShieldCheck className="size-5" aria-hidden />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[15px] font-semibold text-ink">
                        {t("m6.safetyTab")}
                      </span>
                      <p className="truncate text-xs text-muted-foreground">
                        {t("real.profile.safetyDesc")}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>

                {/* Emergency contacts (backed by Firestore emergencyContacts via safety/api) */}
                <button
                  type="button"
                  data-testid="real-profile-row-emergency"
                  onClick={() => setEmergencyOpen(true)}
                  className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                      <AlertTriangle className="size-5" aria-hidden />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[15px] font-semibold text-ink">
                        {t("profile.row.emergencyContacts")}
                      </span>
                      {liveProfile.emergencyContacts.length > 0 && (
                        <p className="truncate text-xs text-muted-foreground">
                          {liveProfile.emergencyContacts.length}
                        </p>
                      )}
                    </div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>
              </div>
            </div>

            {/* 3. Preferences Group */}
            <div className="flex flex-col gap-2">
              <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {t("profile.section.preferences")}
              </h3>
              <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
                <button
                  type="button"
                  data-testid="real-profile-row-preferences"
                  onClick={() => setActiveSub("preferences")}
                  className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                      <Bell className="size-5" aria-hidden />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[15px] font-semibold text-ink">
                        {t("profile.row.notifications")}
                      </span>
                      <p className="truncate text-xs text-muted-foreground">
                        {t("real.profile.notificationsDesc")}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                </button>

                <button
                  type="button"
                  data-testid="real-profile-row-language"
                  onClick={() => setLanguageOpen(true)}
                  className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                      <Globe className="size-5" aria-hidden />
                    </div>
                    <span className="text-[15px] font-semibold text-ink">
                      {t("profile.row.language")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      {languageNames[lang]}
                    </span>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                  </div>
                </button>

                <button
                  type="button"
                  data-testid="real-profile-row-appearance"
                  onClick={() => setAppearanceOpen(true)}
                  className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                      <Palette className="size-5" aria-hidden />
                    </div>
                    <span className="text-[15px] font-semibold text-ink">
                      {t("profile.row.appearance")}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-semibold text-muted-foreground">
                      {t(`profile.appearance.${appearance}`)}
                    </span>
                    <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                  </div>
                </button>
              </div>
            </div>

            {/* 4. Privacy & Data Group (all explicitly DISABLED with Coming soon) */}
            <div className="flex flex-col gap-2">
              <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {t("profile.section.privacy")}
              </h3>
              <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
                {[
                  {
                    id: "download",
                    icon: Download,
                    label: t("profile.row.downloadData"),
                    danger: false,
                  },
                  {
                    id: "policy",
                    icon: Shield,
                    label: t("profile.row.privacyPolicy"),
                    danger: false,
                  },
                  {
                    id: "delete",
                    icon: Trash2,
                    label: t("profile.row.deleteAccount"),
                    danger: true,
                  },
                ].map(({ id, icon: Icon, label, danger }) => (
                  <div
                    key={id}
                    aria-disabled="true"
                    data-testid={`real-profile-disabled-${id}`}
                    className="flex min-h-[56px] w-full cursor-not-allowed select-none items-center justify-between px-4 py-2 text-muted-foreground opacity-65"
                  >
                    <div className="flex items-center gap-3.5">
                      <div
                        className={cn(
                          "flex size-10 shrink-0 items-center justify-center rounded-2xl",
                          danger
                            ? "bg-destructive/10 text-destructive/50"
                            : "bg-muted/20 text-muted-foreground",
                        )}
                      >
                        <Icon className="size-5" aria-hidden />
                      </div>
                      <span
                        className={cn("text-[15px] font-medium", danger && "text-destructive/60")}
                      >
                        {label}
                      </span>
                    </div>
                    <span className="rounded-full bg-surface-strong px-2.5 py-0.5 text-[10px] font-bold text-muted-foreground">
                      {t("profile.tag.comingSoon")}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* 5. About & Log out */}
            <div className="flex flex-col gap-2">
              <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {t("profile.section.about")}
              </h3>
              <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
                <button
                  type="button"
                  onClick={() => setHelpOpen(true)}
                  className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-surface-strong active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                      <HelpCircle className="size-5" aria-hidden />
                    </div>
                    <span className="text-[15px] font-semibold text-ink">
                      {t("profile.row.help")}
                    </span>
                  </div>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
                </button>

                <div className="flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left">
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-forest/10 text-forest">
                      <Info className="size-5" aria-hidden />
                    </div>
                    <span className="text-[15px] font-semibold text-ink">
                      {t("profile.row.aboutAilem")}
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-muted-foreground">
                    {t("profile.version").replace("{v}", AILEM_VERSION)}
                  </span>
                </div>

                <button
                  type="button"
                  data-testid="real-profile-signout-row"
                  disabled={op.pending}
                  onClick={() => setLogoutConfirmOpen(true)}
                  className="pressable flex min-h-[56px] w-full items-center justify-between px-4 py-2 text-left hover:bg-destructive/5 active:scale-[0.98]"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
                      <LogOut className="size-5" aria-hidden />
                    </div>
                    <span className="text-[15px] font-semibold text-destructive">
                      {t("acct.signOut")}
                    </span>
                  </div>
                  <ChevronRight className="size-4 text-destructive/60" aria-hidden />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Sub-view: My Family (real MemberAvatar + MemberCard + owner family controls) */}
        {activeSub === "family" && (
          <div data-testid="real-profile-family-panel" className="flex flex-col gap-5">
            {owner && account.family && (
              <form
                className="flex flex-col gap-3 rounded-3xl bg-white p-4 shadow-soft"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (account.family) {
                    void op.submit(
                      { action: "rename", familyId: account.family.id, name: familyName },
                      "acct.saved",
                    );
                  }
                }}
              >
                <AccountField
                  label={t("acct.familyName")}
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  required
                  maxLength={80}
                />
                <PendingButton pending={op.pending} type="submit">
                  {t("acct.save")}
                </PendingButton>
              </form>
            )}

            <div className="rounded-3xl bg-white p-4 shadow-soft">
              <h3 className="mb-2 text-base font-extrabold text-ink">{t("acct.familyMembers")}</h3>
              <div className="divide-y divide-hairline">
                {account.members.map((m, idx) => {
                  const fallbackColor = FALLBACK_COLORS[idx % FALLBACK_COLORS.length]!;
                  const avatarProps = resolveMemberAvatarProps(m, fallbackColor, familyId);
                  return (
                    <div key={m.id} className="flex min-h-[72px] items-center gap-3 py-3">
                      <button
                        type="button"
                        data-testid={`real-family-member-${m.id}`}
                        onClick={() => openMemberCardForRow(m, idx)}
                        className="pressable flex min-w-0 flex-1 items-center gap-3 rounded-2xl py-1 text-left"
                      >
                        <MemberAvatar
                          name={avatarProps.name}
                          avatar={avatarProps.avatar}
                          mapColor={avatarProps.mapColor}
                          familyId={avatarProps.familyId}
                          memberId={avatarProps.memberId}
                          size={44}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="break-words font-semibold text-ink">
                            {m.display_name}
                            {m.nickname && m.nickname !== m.display_name && (
                              <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                                ({m.nickname})
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {t(`acct.role.${m.role}`)} · {t(`acct.status.${m.status}`)}
                          </p>
                        </div>
                      </button>
                      {owner && m.role !== "owner" && m.status !== "removed" && (
                        <div className="flex shrink-0 items-center gap-2">
                          <select
                            aria-label={`${t("ob.s.role")}: ${m.display_name}`}
                            className="min-h-10 rounded-full bg-surface px-3 text-xs font-semibold text-ink"
                            value={m.role}
                            disabled={op.pending}
                            onChange={(e) => {
                              const nextRole = e.target.value as "adult" | "teen" | "child";
                              if (nextRole !== m.role) {
                                void op.submit(
                                  { action: "role", id: m.id, role: nextRole },
                                  "acct.saved",
                                );
                              }
                            }}
                          >
                            {(["adult", "teen", "child"] as const).map((r) => (
                              <option key={r} value={r}>
                                {t(`acct.role.${r}`)}
                              </option>
                            ))}
                          </select>
                          <IconButton
                            icon={X}
                            label={`${t("acct.remove")}: ${m.display_name}`}
                            title={t("acct.remove")}
                            onClick={() => setConfirm({ kind: "remove", id: m.id })}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {owner && (
              <div className="flex flex-col gap-4 rounded-3xl bg-white p-4 shadow-soft">
                <h3 className="text-base font-extrabold text-ink">{t("acct.invitations")}</h3>
                <InviteForm account={account} />
                <InvitationList account={account} />
                <GuardianControls account={account} />
                <Button
                  variant="soft"
                  className="mt-2 w-full"
                  onClick={() => {
                    onClose();
                    void navigate({ to: "/family" });
                  }}
                >
                  {t("acct.setup")}
                </Button>
              </div>
            )}

            {!owner && (
              <Button
                variant="soft"
                className="w-full"
                onClick={() => setConfirm({ kind: "leave" })}
              >
                {t("acct.leave")}
              </Button>
            )}

            <Feedback error={op.error} message={op.message} />
          </div>
        )}

        {/* Sub-view: Safety (existing FamilySafetySettings) */}
        {activeSub === "safety" && (
          <div
            data-testid="real-profile-safety-panel"
            className="rounded-3xl bg-white p-4 shadow-soft"
          >
            <FamilySafetySettings account={account} places={places} />
          </div>
        )}

        {/* Sub-view: Preferences (existing PreferencesForm) */}
        {activeSub === "preferences" && (
          <div
            data-testid="real-profile-preferences-panel"
            className="rounded-3xl bg-white p-4 shadow-soft"
          >
            <PreferencesForm account={account} />
          </div>
        )}
      </div>

      {/* Real EditProfile sheet (persisted to Firestore via FirebaseProfileRepository) */}
      <EditProfile
        open={editProfileOpen}
        onClose={() => setEditProfileOpen(false)}
        profile={liveProfile}
        isPersistent
        onSave={handleSaveProfile}
        onSaveAvatar={handleSaveAvatar}
        onRemoveAvatar={handleRemoveAvatar}
      />

      {/* Direct AvatarEditor sheet (real 256x256 JPEG upload + sticker + initials + remove) */}
      <AvatarEditor
        open={avatarEditorOpen}
        onClose={() => setAvatarEditorOpen(false)}
        currentAvatar={liveProfile.avatar}
        name={displayName}
        role={liveProfile.role}
        mapColor={liveProfile.mapColor}
        onSaveAvatar={handleSaveAvatar}
        onRemoveAvatar={handleRemoveAvatar}
      />

      {/* Real Contact details sheet (memberContacts phone + auth email) */}
      <ContactSheet
        open={contactOpen}
        onClose={() => setContactOpen(false)}
        profile={liveProfile}
        onEdit={() => {
          setContactOpen(false);
          setEditProfileOpen(true);
        }}
      />

      {/* Real Emergency contacts sheet (delegates to safety/api; read-only for youth) */}
      <EmergencyContacts
        open={emergencyOpen}
        onClose={() => setEmergencyOpen(false)}
        contacts={liveProfile.emergencyContacts}
        readOnly={!isAdult}
        onAddContact={handleAddEmergencyContact}
        onUpdateContact={handleUpdateEmergencyContact}
        onDeleteContact={handleDeleteEmergencyContact}
      />

      {/* Family Member Card with real MemberAvatar & permission-gated Call button */}
      <MemberCard
        open={selectedMember !== null}
        onClose={() => setSelectedMember(null)}
        member={selectedMember}
        myRole={role}
        myMemberId={myMemberId}
        familyId={familyId}
        onOpenMessage={
          onOpenMessage
            ? (memberId) => {
                setSelectedMember(null);
                onClose();
                onOpenMessage(memberId);
              }
            : undefined
        }
        onShowOnMap={
          onShowOnMap
            ? (memberId) => {
                setSelectedMember(null);
                onClose();
                onShowOnMap(memberId);
              }
            : undefined
        }
      />

      <LanguageSheet
        open={languageOpen}
        onClose={() => setLanguageOpen(false)}
        onSelectLang={handleLanguageChange}
      />

      <AppearanceSheet
        open={appearanceOpen}
        onClose={() => setAppearanceOpen(false)}
        appearance={appearance}
        onSelect={handleAppearanceSelect}
      />

      {/* Help Sheet */}
      <BottomSheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        label={t("profile.row.help")}
        initial="half"
      >
        <div className="flex flex-col gap-4 pb-2">
          <h2 className="text-xl font-extrabold tracking-tight text-ink">
            {t("profile.row.help")}
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {t("real.profile.helpBody")}
          </p>
          <div className="flex items-center gap-3 rounded-2xl bg-forest/10 p-4 text-forest">
            <Sticker name="house" size={40} />
            <div className="text-xs">
              <span className="font-bold">AILEM</span>
              <p className="text-muted-foreground">
                {t("profile.version").replace("{v}", AILEM_VERSION)}
              </p>
            </div>
          </div>
          <Button variant="soft" className="w-full" onClick={() => setHelpOpen(false)}>
            {t("m2.back")}
          </Button>
        </div>
      </BottomSheet>

      {/* Confirm Remove Member / Leave Family */}
      <BottomSheet
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        label={t(confirm?.kind === "leave" ? "acct.confirmLeave" : "acct.confirmRemove")}
        initial="peek"
      >
        <h2 className="text-xl font-bold text-ink">
          {t(confirm?.kind === "leave" ? "acct.confirmLeave" : "acct.confirmRemove")}
        </h2>
        <div className="mt-5 flex gap-3">
          <Button variant="soft" onClick={() => setConfirm(null)}>
            {t("acct.cancel")}
          </Button>
          <PendingButton
            pending={op.pending}
            onClick={() => {
              const target = confirm;
              if (!target) return;
              void op
                .submit(
                  target.kind === "leave"
                    ? { action: "leave" }
                    : { action: "remove", id: target.id },
                )
                .then((ok) => {
                  if (ok) {
                    setConfirm(null);
                    if (target.kind === "leave") {
                      onClose();
                      void navigate({ to: "/family", replace: true });
                    }
                  }
                });
            }}
          >
            {t("acct.confirm")}
          </PendingButton>
        </div>
        <Feedback error={op.error} />
      </BottomSheet>

      {/* Confirm Sign Out */}
      <BottomSheet
        open={logoutConfirmOpen}
        onClose={() => setLogoutConfirmOpen(false)}
        label={t("profile.logout.confirmTitle")}
        initial="half"
      >
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <LogOut className="size-6" aria-hidden />
          </div>
          <div>
            <h3 className="text-lg font-bold text-ink">{t("profile.logout.confirmTitle")}</h3>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {t("profile.logout.confirmBody")}
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-2">
            <Button
              type="button"
              data-testid="real-profile-confirm-signout"
              disabled={op.pending}
              onClick={() => void signOut()}
              className="min-h-[48px] rounded-2xl bg-destructive font-bold text-white shadow-soft hover:bg-destructive/90"
            >
              {t("acct.signOut")}
            </Button>
            <Button
              type="button"
              variant="soft"
              onClick={() => setLogoutConfirmOpen(false)}
              className="min-h-[48px] rounded-2xl bg-surface-strong font-semibold text-ink"
            >
              {t("acct.cancel")}
            </Button>
          </div>
        </div>
      </BottomSheet>
    </BottomSheet>
  );
}
