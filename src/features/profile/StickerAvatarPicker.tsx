import { useState } from "react";
import { Check } from "lucide-react";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { MAP_COLOR_PALETTES } from "./MemberAvatar";
import type { MapColor } from "./types";

export interface StickerAvatarPickerProps {
  initialColor?: MapColor;
  initialSticker?: string;
  onSelect: (sticker: string, color: MapColor) => void;
  onCancel: () => void;
}

export const STICKER_AVATAR_CHOICES = [
  { id: "heart", nameKey: "ping.preset.thinking_of_you.label" },
  { id: "clover", nameKey: "chat.stickers.pings" },
  { id: "turtle", nameKey: "ping.preset.slow_down.label" },
  { id: "snowman", nameKey: "ping.preset.snowball.label" },
  { id: "ghost", nameKey: "chat.stickers.pings" },
  { id: "party", nameKey: "chat.stickers.pings" },
  { id: "sprout", nameKey: "chat.stickers.pings" },
  { id: "burger", nameKey: "ping.preset.get_me_food.label" },
  { id: "hourglass", nameKey: "ping.preset.eta.label" },
  { id: "house", nameKey: "ping.preset.come_home.label" },
  { id: "car", nameKey: "ping.preset.pick_me_up.label" },
  { id: "medal", nameKey: "ping.preset.well_done.label" },
] as const;

export const RING_COLORS: MapColor[] = ["mint", "sky", "coral", "amber", "forest", "rose"];

export function StickerAvatarPicker({
  initialColor = "forest",
  initialSticker = "clover",
  onSelect,
  onCancel,
}: StickerAvatarPickerProps) {
  const { t } = useT();
  const [selectedColor, setSelectedColor] = useState<MapColor>(initialColor);
  const [selectedSticker, setSelectedSticker] = useState<string>(initialSticker);

  const palette = MAP_COLOR_PALETTES[selectedColor] ?? MAP_COLOR_PALETTES.forest;

  return (
    <div className="flex flex-col gap-5 py-2">
      <div>
        <h3 className="text-lg font-bold text-ink">{t("profile.sticker.title")}</h3>
        <p className="text-xs text-muted-foreground mt-0.5">{t("profile.sticker.subtitle")}</p>
      </div>

      {/* 6 Map Ring Color Discs */}
      <div className="flex items-center justify-between gap-2 px-1">
        {RING_COLORS.map((color) => {
          const p = MAP_COLOR_PALETTES[color];
          const isSelected = selectedColor === color;
          return (
            <button
              key={color}
              type="button"
              onClick={() => setSelectedColor(color)}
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

      {/* 12 Stickers Grid */}
      <div className="grid grid-cols-4 gap-3 sm:gap-4 py-2">
        {STICKER_AVATAR_CHOICES.map(({ id }) => {
          const isSelected = selectedSticker === id;
          const stickerProp = id === "medal" ? "well_done" : id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                setSelectedSticker(id);
                onSelect(id, selectedColor);
              }}
              className={cn(
                "pressable relative flex flex-col items-center justify-center rounded-3xl p-3 transition-all active:scale-[0.97]",
                isSelected ? "ring-2 ring-forest shadow-float" : "hover:bg-surface/60",
              )}
              style={{ backgroundColor: palette.discBg }}
              aria-label={id}
            >
              <div className="size-12 sm:size-14 flex items-center justify-center">
                <Sticker name={stickerProp} size={42} />
              </div>
              {isSelected && (
                <span className="absolute -top-1 -right-1 flex size-5 items-center justify-center rounded-full bg-forest text-white ring-2 ring-white">
                  <Check className="size-3" strokeWidth={3} />
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-3 pt-2">
        <button
          type="button"
          onClick={onCancel}
          className="pressable flex min-h-[48px] flex-1 items-center justify-center rounded-2xl bg-surface-strong text-sm font-semibold text-ink"
        >
          {t("m2.cancel")}
        </button>
        <button
          type="button"
          onClick={() => onSelect(selectedSticker, selectedColor)}
          className="pressable flex min-h-[48px] flex-1 items-center justify-center rounded-2xl bg-forest text-sm font-bold text-white shadow-soft"
        >
          {t("m2.save")}
        </button>
      </div>
    </div>
  );
}
