import { useRef, useState } from "react";
import { Camera, Image as ImageIcon, Smile, Type, Trash2, AlertCircle } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { useT } from "@/i18n";
import { CropView } from "./CropView";
import { StickerAvatarPicker } from "./StickerAvatarPicker";
import type { AvatarData, AvatarInput, MapColor, RoleType } from "./types";

export interface AvatarEditorProps {
  open: boolean;
  onClose: () => void;
  currentAvatar: AvatarData;
  name: string;
  role: RoleType;
  mapColor: MapColor;
  onSaveAvatar: (input: AvatarInput) => void;
  onRemoveAvatar: () => void;
}

export function AvatarEditor({
  open,
  onClose,
  currentAvatar,
  role,
  mapColor,
  onSaveAvatar,
  onRemoveAvatar,
}: AvatarEditorProps) {
  const { t } = useT();
  const [activeView, setActiveView] = useState<"menu" | "crop" | "sticker">("menu");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const libraryInputRef = useRef<HTMLInputElement>(null);

  const isChild = role === "child";
  const hasCustomAvatar = currentAvatar.kind === "photo" || currentAvatar.kind === "sticker";

  const resetState = () => {
    setActiveView("menu");
    setSelectedFile(null);
    setErrorMsg(null);
  };

  const handleClose = () => {
    resetState();
    onClose();
  };

  const validateAndProcessFile = (file: File) => {
    setErrorMsg(null);

    // Max 10 MB
    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg(t("profile.avatar.errorSize"));
      return;
    }

    // Type validation: jpeg, png, webp, heic
    const validTypes = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/jpg"];
    const ext = file.name.split(".").pop()?.toLowerCase();
    const isImage =
      file.type.startsWith("image/") || ["jpg", "jpeg", "png", "webp", "heic"].includes(ext || "");

    if (!isImage && !validTypes.includes(file.type)) {
      setErrorMsg(t("profile.avatar.errorType"));
      return;
    }

    setSelectedFile(file);
    setActiveView("crop");
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      validateAndProcessFile(file);
    }
    // reset input so the same file can be re-selected if cancelled
    e.target.value = "";
  };

  const handleCropComplete = (blob: Blob, _blobUrl: string, sizeBytes: number) => {
    onSaveAvatar({
      kind: "photo",
      blob,
      sizeBytes,
    });
    handleClose();
  };

  const handleStickerComplete = (sticker: string, color: MapColor) => {
    onSaveAvatar({
      kind: "sticker",
      sticker,
      color,
    });
    handleClose();
  };

  const handleUseInitials = () => {
    onSaveAvatar({
      kind: "initials",
      color: mapColor,
    });
    handleClose();
  };

  const handleRemove = () => {
    onRemoveAvatar();
    handleClose();
  };

  return (
    <>
      {/* Hidden file inputs for camera and library picker */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/*"
        capture="user"
        className="hidden"
        onChange={handleFileChange}
      />
      <input
        ref={libraryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/*"
        className="hidden"
        onChange={handleFileChange}
      />

      {/* Main Options BottomSheet */}
      <BottomSheet
        open={open && activeView !== "crop"}
        onClose={handleClose}
        label={t("profile.avatar.title")}
        initial="half"
      >
        {activeView === "menu" && (
          <div className="flex flex-col gap-4 pb-2">
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-ink">
                {t("profile.avatar.title")}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground leading-relaxed">
                {isChild ? t("profile.avatar.childNote") : t("profile.avatar.adultNote")}
              </p>
            </div>

            {errorMsg && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-2xl bg-destructive/10 p-3 text-xs font-semibold text-destructive"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            <div className="flex flex-col gap-2">
              {/* Take Photo */}
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                className="pressable flex min-h-[56px] w-full items-center gap-3.5 rounded-2xl bg-surface px-4 text-left transition-all hover:bg-surface-strong active:scale-[0.97]"
              >
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-forest/10 text-forest">
                  <Camera className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">
                  {t("profile.avatar.takePhoto")}
                </span>
              </button>

              {/* Choose from Library */}
              <button
                type="button"
                onClick={() => libraryInputRef.current?.click()}
                className="pressable flex min-h-[56px] w-full items-center gap-3.5 rounded-2xl bg-surface px-4 text-left transition-all hover:bg-surface-strong active:scale-[0.97]"
              >
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-forest/10 text-forest">
                  <ImageIcon className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">
                  {t("profile.avatar.choosePhoto")}
                </span>
              </button>

              {/* Pick a Sticker Avatar */}
              <button
                type="button"
                onClick={() => setActiveView("sticker")}
                className="pressable flex min-h-[56px] w-full items-center gap-3.5 rounded-2xl bg-surface px-4 text-left transition-all hover:bg-surface-strong active:scale-[0.97]"
              >
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-forest/10 text-forest">
                  <Smile className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">
                  {t("profile.avatar.pickSticker")}
                </span>
              </button>

              {/* Use Initials */}
              <button
                type="button"
                onClick={handleUseInitials}
                className="pressable flex min-h-[56px] w-full items-center gap-3.5 rounded-2xl bg-surface px-4 text-left transition-all hover:bg-surface-strong active:scale-[0.97]"
              >
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-forest/10 text-forest">
                  <Type className="size-5" />
                </div>
                <span className="text-[15px] font-semibold text-ink">
                  {t("profile.avatar.useInitials")}
                </span>
              </button>

              {/* Remove Photo (if set) */}
              {hasCustomAvatar && (
                <button
                  type="button"
                  onClick={handleRemove}
                  className="pressable flex min-h-[56px] w-full items-center gap-3.5 rounded-2xl bg-destructive/5 px-4 text-left transition-all hover:bg-destructive/10 active:scale-[0.97]"
                >
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                    <Trash2 className="size-5" />
                  </div>
                  <span className="text-[15px] font-semibold text-destructive">
                    {t("profile.avatar.remove")}
                  </span>
                </button>
              )}
            </div>
          </div>
        )}

        {activeView === "sticker" && (
          <StickerAvatarPicker
            initialColor={
              currentAvatar.kind === "sticker" || currentAvatar.kind === "initials"
                ? currentAvatar.color
                : mapColor
            }
            initialSticker={currentAvatar.kind === "sticker" ? currentAvatar.sticker : "clover"}
            onSelect={handleStickerComplete}
            onCancel={() => setActiveView("menu")}
          />
        )}
      </BottomSheet>

      {/* Fullscreen Crop View when a photo file is chosen */}
      {open && activeView === "crop" && selectedFile && (
        <CropView
          imageFile={selectedFile}
          onCrop={handleCropComplete}
          onCancel={() => setActiveView("menu")}
        />
      )}
    </>
  );
}
