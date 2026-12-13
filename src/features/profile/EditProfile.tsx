import { useEffect, useState } from "react";
import { Check, X, MapPin, AlertCircle, Lock } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { MemberAvatar, MAP_COLOR_PALETTES } from "./MemberAvatar";
import { AvatarEditor } from "./AvatarEditor";
import { RING_COLORS } from "./StickerAvatarPicker";
import type { AvatarData, AvatarInput, MapColor, UserProfile } from "./types";

export interface EditProfileProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  onSave: (patch: Partial<UserProfile>) => Promise<void>;
  onSaveAvatar: (input: AvatarInput) => Promise<void>;
  onRemoveAvatar: () => Promise<void>;
  /** Hide the local-preview sync disclaimer when backed by real Firestore persistence. */
  isPersistent?: boolean;
}

// Name regex accepting Azerbaijani, Russian, Turkish, and Latin characters
const NAME_REGEX = /^[a-zA-ZçəğışöüÇƏĞIŞÖÜа-яА-ЯёЁ\s\-'.]+$/u;
const PHONE_REGEX = /^[+0-9()\-\s]{3,30}$/;

export function EditProfile({
  open,
  onClose,
  profile,
  onSave,
  onSaveAvatar,
  onRemoveAvatar,
  isPersistent = false,
}: EditProfileProps) {
  const { t } = useT();

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [nickname, setNickname] = useState(profile.nickname || "");
  const [aboutMe, setAboutMe] = useState(profile.aboutMe || "");
  const [phone, setPhone] = useState(profile.phone || "");
  const [birthday, setBirthday] = useState(profile.birthday || "");
  const [mapColor, setMapColor] = useState<MapColor>(profile.mapColor);
  const [avatar, setAvatar] = useState<AvatarData>(profile.avatar);

  const [avatarEditorOpen, setAvatarEditorOpen] = useState(false);
  const [unsavedGuardOpen, setUnsavedGuardOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (open) {
      setDisplayName(profile.displayName);
      setNickname(profile.nickname || "");
      setAboutMe(profile.aboutMe || "");
      setPhone(profile.phone || "");
      setBirthday(profile.birthday || "");
      setMapColor(profile.mapColor);
      setAvatar(profile.avatar);
      setSaveSuccess(false);
      setSaveError(null);
      setTouched({});
    }
  }, [open, profile.id]);

  useEffect(() => {
    if (open) {
      setAvatar(profile.avatar);
    }
  }, [open, profile.avatar]);

  const isChild = profile.role === "child";

  // Name validation
  const trimmedName = displayName.trim();
  let nameError: string | null = null;
  if (!trimmedName) {
    nameError = t("profile.error.nameRequired");
  } else if (trimmedName.length < 2 || trimmedName.length > 30) {
    nameError = t("profile.error.nameLength");
  } else if (!NAME_REGEX.test(trimmedName)) {
    nameError = t("profile.error.nameInvalid");
  }

  // Nickname validation
  const nicknameError = nickname.length > 20 ? t("profile.error.nicknameLength") : null;

  // About me validation
  const aboutMeError = aboutMe.length > 80 ? t("profile.error.aboutMeLength") : null;

  // Phone validation (mirrors Firestore isValidPhone)
  const trimmedPhone = phone.trim();
  const phoneError =
    trimmedPhone.length > 0 && !PHONE_REGEX.test(trimmedPhone)
      ? t("profile.error.phoneInvalid")
      : null;

  const isValid = !nameError && !nicknameError && !aboutMeError && !phoneError;

  const isDirty =
    displayName !== profile.displayName ||
    nickname !== (profile.nickname || "") ||
    aboutMe !== (profile.aboutMe || "") ||
    phone !== (profile.phone || "") ||
    birthday !== (profile.birthday || "") ||
    mapColor !== profile.mapColor ||
    (!isPersistent && JSON.stringify(avatar) !== JSON.stringify(profile.avatar));

  const handleAttemptClose = () => {
    if (isDirty) {
      setUnsavedGuardOpen(true);
    } else {
      onClose();
    }
  };

  const handleDiscard = () => {
    setUnsavedGuardOpen(false);
    onClose();
  };

  const handleSaveAvatar = async (input: AvatarInput) => {
    setSaveError(null);
    await onSaveAvatar(input);
    if (input.kind === "photo") {
      setAvatar({
        kind: "photo",
        blobUrl: URL.createObjectURL(input.blob),
        blob: input.blob,
        sizeBytes: input.sizeBytes ?? input.blob.size,
      });
    } else if (input.kind === "sticker") {
      setAvatar({
        kind: "sticker",
        sticker: input.sticker,
        color: input.color,
      });
    } else {
      setAvatar({
        kind: "initials",
        color: input.color,
      });
    }
  };

  const handleRemoveAvatar = async () => {
    setSaveError(null);
    await onRemoveAvatar();
    setAvatar({
      kind: "initials",
      color: mapColor,
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || !isDirty || isSaving) return;

    setIsSaving(true);
    setSaveError(null);
    try {
      const nextNickname = nickname.trim();
      const nextAboutMe = aboutMe.trim();
      const nextPhone = phone.trim();
      const nextBirthday = birthday.trim();

      await onSave({
        displayName: trimmedName,
        nickname: nextNickname || (profile.nickname ? "" : undefined),
        aboutMe: nextAboutMe || (profile.aboutMe ? "" : undefined),
        phone: nextPhone || (profile.phone ? "" : undefined),
        birthday: isChild ? profile.birthday : nextBirthday || (profile.birthday ? "" : undefined),
        mapColor,
        avatar,
      });
      setSaveSuccess(true);
      setTimeout(() => {
        onClose();
      }, 400);
    } catch {
      setSaveError(t("profile.error.saveFailed"));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <BottomSheet
        open={open}
        onClose={handleAttemptClose}
        label={t("profile.edit")}
        initial="full"
      >
        <form onSubmit={handleSubmit} className="flex flex-col gap-6 pb-6">
          {/* Header */}
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold tracking-tight text-ink">{t("profile.edit")}</h2>
            <button
              type="button"
              onClick={handleAttemptClose}
              aria-label={t("sheet.close")}
              className="pressable flex size-9 items-center justify-center rounded-full bg-surface-strong text-ink hover:bg-surface active:scale-[0.97]"
            >
              <X className="size-5" />
            </button>
          </div>

          {/* Avatar editor at top with edit badge */}
          <div className="flex flex-col items-center justify-center gap-2 py-2">
            <MemberAvatar
              name={displayName || profile.displayName}
              avatar={avatar}
              mapColor={mapColor}
              familyId={profile.familyId}
              memberId={profile.id}
              size={104}
              withEditBadge
              onEditClick={() => setAvatarEditorOpen(true)}
            />
            <button
              type="button"
              onClick={() => setAvatarEditorOpen(true)}
              className="pressable text-xs font-bold text-forest hover:underline active:scale-[0.97]"
            >
              {t("profile.editAvatar")}
            </button>
          </div>

          {/* Form Fields */}
          <div className="flex flex-col gap-4">
            {/* Display Name */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label htmlFor="edit-displayName" className="text-xs font-bold text-ink">
                  {t("profile.field.displayName")} <span className="text-destructive">*</span>
                </label>
                <span className="text-[11px] text-muted-foreground">{displayName.length}/30</span>
              </div>
              <input
                id="edit-displayName"
                type="text"
                required
                maxLength={30}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, displayName: true }))}
                aria-invalid={Boolean(nameError && touched.displayName)}
                aria-describedby={
                  nameError && touched.displayName ? "displayName-error" : "displayName-desc"
                }
                className={cn(
                  "flex h-12 w-full rounded-2xl bg-surface px-4 text-sm font-semibold text-ink outline-none transition-all ring-1 focus:ring-2",
                  nameError && touched.displayName
                    ? "ring-destructive focus:ring-destructive"
                    : "ring-border focus:ring-forest",
                )}
              />
              {nameError && touched.displayName ? (
                <p
                  id="displayName-error"
                  role="alert"
                  className="flex items-center gap-1 text-xs text-destructive mt-0.5"
                >
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>{nameError}</span>
                </p>
              ) : (
                <p id="displayName-desc" className="text-[11px] text-muted-foreground">
                  {t("profile.field.displayNameDesc")}
                </p>
              )}
            </div>

            {/* Nickname */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label htmlFor="edit-nickname" className="text-xs font-bold text-ink">
                  {t("profile.field.nickname")}
                </label>
                <span className="text-[11px] text-muted-foreground">{nickname.length}/20</span>
              </div>
              <input
                id="edit-nickname"
                type="text"
                maxLength={20}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                aria-describedby="nickname-desc"
                className="flex h-12 w-full rounded-2xl bg-surface px-4 text-sm font-semibold text-ink outline-none ring-1 ring-border focus:ring-2 focus:ring-forest"
              />
              <p id="nickname-desc" className="text-[11px] text-muted-foreground">
                {t("profile.field.nicknameDesc")}
              </p>
            </div>

            {/* About Me */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label htmlFor="edit-aboutMe" className="text-xs font-bold text-ink">
                  {t("profile.field.aboutMe")}
                </label>
                <span className="text-[11px] text-muted-foreground">{aboutMe.length}/80</span>
              </div>
              <input
                id="edit-aboutMe"
                type="text"
                maxLength={80}
                value={aboutMe}
                onChange={(e) => setAboutMe(e.target.value)}
                placeholder={t("profile.about.placeholder")}
                aria-describedby="aboutMe-desc"
                className="flex h-12 w-full rounded-2xl bg-surface px-4 text-sm font-semibold text-ink outline-none ring-1 ring-border focus:ring-2 focus:ring-forest"
              />
              <p id="aboutMe-desc" className="text-[11px] text-muted-foreground">
                {t("profile.field.aboutMeDesc")}
              </p>
            </div>

            {/* Phone */}
            <div className="flex flex-col gap-1">
              <label htmlFor="edit-phone" className="text-xs font-bold text-ink">
                {t("profile.field.phone")}
              </label>
              <input
                id="edit-phone"
                type="tel"
                maxLength={30}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                onBlur={() => setTouched((prev) => ({ ...prev, phone: true }))}
                aria-invalid={Boolean(phoneError && touched.phone)}
                placeholder="+994 50 123 45 67"
                aria-describedby={phoneError && touched.phone ? "phone-error" : "phone-hint"}
                className={cn(
                  "flex h-12 w-full rounded-2xl bg-surface px-4 text-sm font-semibold text-ink outline-none ring-1 focus:ring-2",
                  phoneError && touched.phone
                    ? "ring-destructive focus:ring-destructive"
                    : "ring-border focus:ring-forest",
                )}
              />
              {phoneError && touched.phone ? (
                <p
                  id="phone-error"
                  role="alert"
                  className="mt-0.5 flex items-center gap-1 text-xs text-destructive"
                >
                  <AlertCircle className="size-3.5 shrink-0" />
                  <span>{phoneError}</span>
                </p>
              ) : (
                <p id="phone-hint" className="text-[11px] text-muted-foreground">
                  {t("profile.field.phoneHint")}
                </p>
              )}
            </div>

            {/* Birthday */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label htmlFor="edit-birthday" className="text-xs font-bold text-ink">
                  {t("profile.field.birthday")}
                </label>
                {isChild && (
                  <span className="flex items-center gap-1 text-[11px] font-semibold text-muted-foreground">
                    <Lock className="size-3" />
                    {t("profile.tag.lockedByAdult")}
                  </span>
                )}
              </div>
              <input
                id="edit-birthday"
                type="date"
                disabled={isChild}
                value={birthday}
                onChange={(e) => setBirthday(e.target.value)}
                aria-describedby="birthday-desc"
                className={cn(
                  "flex h-12 w-full rounded-2xl bg-surface px-4 text-sm font-semibold text-ink outline-none ring-1 ring-border focus:ring-2 focus:ring-forest",
                  isChild && "opacity-60 cursor-not-allowed bg-surface/50",
                )}
              />
              <p id="birthday-desc" className="text-[11px] text-muted-foreground">
                {t("profile.field.birthdayVisibility")}
              </p>
            </div>

            {/* Favourite Colour for Map Ring */}
            <div className="flex flex-col gap-2 pt-1">
              <div className="flex items-center justify-between">
                <div>
                  <label className="text-xs font-bold text-ink">
                    {t("profile.field.mapColor")}
                  </label>
                  <p className="text-[11px] text-muted-foreground">
                    {t("profile.field.mapColorDesc")}
                  </p>
                </div>

                {/* Small Map-marker preview */}
                <div className="flex items-center gap-2 rounded-2xl bg-surface px-3 py-1.5">
                  <div
                    className="flex size-7 items-center justify-center rounded-full text-white shadow-soft"
                    style={{ backgroundColor: MAP_COLOR_PALETTES[mapColor].ring }}
                  >
                    <MapPin className="size-4" />
                  </div>
                  <span className="text-xs font-bold text-ink">
                    {t(`profile.color.${mapColor}`)}
                  </span>
                </div>
              </div>

              {/* 6 Color Choices - NO PURPLE */}
              <div className="flex items-center justify-between gap-2 px-1 py-1">
                {RING_COLORS.map((color) => {
                  const p = MAP_COLOR_PALETTES[color];
                  const isSelected = mapColor === color;
                  return (
                    <button
                      key={color}
                      type="button"
                      onClick={() => setMapColor(color)}
                      aria-label={t(`profile.color.${color}`)}
                      aria-pressed={isSelected}
                      className={cn(
                        "pressable flex size-11 items-center justify-center rounded-full transition-all active:scale-[0.97]",
                        isSelected
                          ? "ring-2 ring-forest ring-offset-2 scale-110 shadow-soft"
                          : "opacity-80 hover:opacity-100",
                      )}
                      style={{ backgroundColor: p.ring }}
                    >
                      {isSelected && <Check className="size-5 text-white" strokeWidth={2.5} />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {saveError && (
            <p
              role="alert"
              className="flex items-center justify-center gap-1.5 text-xs font-semibold text-destructive"
            >
              <AlertCircle className="size-4 shrink-0" />
              <span>{saveError}</span>
            </p>
          )}

          {/* Sync disclaimer note (demo / preview only) */}
          {!isPersistent && (
            <p className="text-center text-[11px] text-muted-foreground">
              {t("profile.saveOnceSync")}
            </p>
          )}

          {/* Save / Cancel buttons */}
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="soft"
              onClick={handleAttemptClose}
              aria-label={t("m2.cancel")}
              className="flex-1 min-h-[50px] rounded-2xl text-sm font-semibold"
            >
              {t("m2.cancel")}
            </Button>
            <Button
              type="default"
              disabled={!isValid || !isDirty || isSaving}
              className={cn(
                "flex-1 min-h-[50px] rounded-2xl text-sm font-bold text-white transition-all shadow-soft",
                isValid && isDirty
                  ? "bg-forest hover:bg-forest/90"
                  : "bg-muted text-muted-foreground opacity-50 cursor-not-allowed",
              )}
            >
              {saveSuccess ? (
                <>
                  <Check className="size-4 mr-1.5" />
                  {t("profile.saveSuccess")}
                </>
              ) : isSaving ? (
                t("m2.saving")
              ) : (
                t("m2.save")
              )}
            </Button>
          </div>
        </form>
      </BottomSheet>

      {/* Avatar Editor BottomSheet */}
      <AvatarEditor
        open={avatarEditorOpen}
        onClose={() => setAvatarEditorOpen(false)}
        currentAvatar={avatar}
        name={displayName || profile.displayName}
        role={profile.role}
        mapColor={mapColor}
        onSaveAvatar={handleSaveAvatar}
        onRemoveAvatar={handleRemoveAvatar}
      />

      {/* Unsaved Changes Guard Sheet */}
      <BottomSheet
        open={unsavedGuardOpen}
        onClose={() => setUnsavedGuardOpen(false)}
        label={t("profile.unsaved.title")}
        initial="half"
      >
        <div className="flex flex-col gap-4 pb-2">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-destructive/10 text-destructive">
            <AlertCircle className="size-6" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-ink">{t("profile.unsaved.title")}</h3>
            <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
              {t("profile.unsaved.body")}
            </p>
          </div>

          <div className="flex flex-col gap-2 pt-2">
            <Button
              type="button"
              variant="default"
              onClick={handleDiscard}
              aria-label={t("profile.unsaved.discard")}
              className="min-h-[48px] rounded-2xl bg-destructive text-white font-bold hover:bg-destructive/90"
            >
              {t("profile.unsaved.discard")}
            </Button>
            <Button
              type="button"
              variant="soft"
              onClick={() => setUnsavedGuardOpen(false)}
              aria-label={t("profile.unsaved.keep")}
              className="min-h-[48px] rounded-2xl bg-surface-strong text-ink font-semibold"
            >
              {t("profile.unsaved.keep")}
            </Button>
          </div>
        </div>
      </BottomSheet>
    </>
  );
}
