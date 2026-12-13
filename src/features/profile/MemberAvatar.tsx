import { Camera } from "lucide-react";
import { Sticker } from "@/features/stickers/Sticker";
import { cn } from "@/lib/utils";
import type { AvatarData, MapColor } from "./types";
import { useMemberAvatar } from "./useMemberAvatar";

export interface MemberAvatarProps {
  name: string;
  avatar?: AvatarData | null;
  mapColor?: MapColor;
  size?: number;
  className?: string;
  withEditBadge?: boolean;
  onEditClick?: () => void;
  editLabel?: string;
  showRing?: boolean;
  /** Optional Firestore scope for lazy-loading photo avatars by photoVersion. */
  familyId?: string | null;
  memberId?: string | null;
}

export const MAP_COLOR_PALETTES: Record<
  MapColor,
  { ring: string; discBg: string; text: string; label: string }
> = {
  mint: { ring: "#2fc16b", discBg: "#e8faf0", text: "#15803d", label: "Mint" },
  sky: { ring: "#38bdf8", discBg: "#f0f9ff", text: "#0284c7", label: "Sky" },
  coral: { ring: "#fb7185", discBg: "#fff1f2", text: "#e11d48", label: "Coral" },
  amber: { ring: "#f59e0b", discBg: "#fffbeb", text: "#b45309", label: "Amber" },
  forest: { ring: "#2e6b3a", discBg: "#eaf4ed", text: "#2e6b3a", label: "Forest" },
  rose: { ring: "#f43f5e", discBg: "#fff1f2", text: "#be123c", label: "Rose" },
};

export function getInitials(name: string): string {
  if (!name) return "";
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) {
    return parts[0]!.slice(0, 2).toLocaleUpperCase();
  }
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toLocaleUpperCase();
}

/**
 * Shared MemberAvatar component.
 * Renders all three avatar kinds:
 * 1. Photo (direct blobUrl/dataUrl, or lazily fetched via useMemberAvatar when photoVersion is set)
 * 2. Sticker (AILEM vector sticker on colored disc)
 * 3. Initials (1-2 uppercase letters on colored disc)
 */
export function MemberAvatar({
  name,
  avatar,
  mapColor = "forest",
  size = 52,
  className,
  withEditBadge = false,
  onEditClick,
  editLabel,
  showRing = true,
  familyId,
  memberId,
}: MemberAvatarProps) {
  const lazyVersion =
    avatar?.kind === "photo" && !avatar.blobUrl ? (avatar.photoVersion ?? null) : null;
  const { dataUrl: lazyPhotoUrl } = useMemberAvatar(familyId, memberId, lazyVersion);

  const chosenColor =
    avatar?.kind === "sticker" || avatar?.kind === "initials" ? avatar.color : mapColor;
  const palette = MAP_COLOR_PALETTES[chosenColor] ?? MAP_COLOR_PALETTES.forest;
  const initials = getInitials(name);
  const stickerSize = Math.max(20, Math.round(size * 0.58));
  const fontSize = Math.max(12, Math.round(size * 0.38));

  const resolvedPhotoSrc = avatar?.kind === "photo" ? avatar.blobUrl || lazyPhotoUrl || null : null;

  const content = (() => {
    if (resolvedPhotoSrc) {
      return (
        <img
          src={resolvedPhotoSrc}
          alt={name}
          className="h-full w-full object-cover"
          draggable={false}
        />
      );
    }
    if (avatar?.kind === "sticker" && avatar.sticker) {
      return (
        <div
          className="flex h-full w-full items-center justify-center"
          style={{ backgroundColor: palette.discBg }}
        >
          <Sticker
            name={avatar.sticker === "medal" ? "well_done" : avatar.sticker}
            size={stickerSize}
          />
        </div>
      );
    }
    // Initials fallback
    return (
      <div
        className="flex h-full w-full items-center justify-center font-bold tracking-tight select-none"
        style={{
          backgroundColor: palette.discBg,
          color: palette.text,
          fontSize: `${fontSize}px`,
        }}
      >
        {initials}
      </div>
    );
  })();

  const ringWidth = size >= 96 ? 4 : size >= 52 ? 3 : 2;

  const container = (
    <div
      className={cn(
        "relative shrink-0 select-none",
        onEditClick && "pressable cursor-pointer active:scale-[0.97]",
        className,
      )}
      style={{ width: size, height: size }}
      onClick={onEditClick}
      role={onEditClick ? "button" : undefined}
      tabIndex={onEditClick ? 0 : undefined}
      onKeyDown={
        onEditClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onEditClick();
              }
            }
          : undefined
      }
      aria-label={onEditClick ? (editLabel ?? name) : undefined}
    >
      <div
        className="h-full w-full overflow-hidden rounded-full shadow-soft"
        style={
          showRing
            ? {
                boxShadow: `0 0 0 ${ringWidth}px ${palette.ring}`,
              }
            : undefined
        }
      >
        {content}
      </div>

      {withEditBadge && (
        <div
          className="absolute -bottom-1 -right-1 flex items-center justify-center rounded-full bg-forest text-white ring-2 ring-card shadow-float"
          style={{
            width: Math.max(26, Math.round(size * 0.28)),
            height: Math.max(26, Math.round(size * 0.28)),
          }}
          aria-hidden="true"
        >
          <Camera
            className="size-3.5"
            style={{
              width: Math.max(12, Math.round(size * 0.14)),
              height: Math.max(12, Math.round(size * 0.14)),
            }}
            strokeWidth={2.2}
          />
        </div>
      )}
    </div>
  );

  return container;
}
