/**
 * StickerTray Component
 *
 * NOTE: Stickers selected here are sent as inline chat message stickers
 * to the family conversation.
 * UI ONLY — THIS DOES NOT SEND A REAL LOCATION PING OR NOTIFICATION.
 */

import { useState } from "react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { SegmentedControl } from "@/components/ailem/primitives";
import { STICKER_FOR } from "@/features/stickers/ailemStickers";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";

interface StickerTrayProps {
  open: boolean;
  onClose: () => void;
  onSelectSticker: (stickerName: string) => void;
}

// All ping presets with localized labels
const PING_STICKERS = [
  "thinking_of_you",
  "hug",
  "miss_you",
  "are_you_ok",
  "call_me",
  "arrived_safely",
  "on_my_way",
  "eta",
  "pick_me_up",
  "come_home",
  "dinner_ready",
  "get_me_food",
  "slow_down",
  "thank_you",
  "well_done",
  "whats_up",
  "celebrate",
  "good_luck",
  "snowball",
  "boo",
  "novruz",
];

// Family atmosphere stickers
const FAMILY_STICKERS = [
  "heart",
  "hug",
  "house",
  "school",
  "car",
  "burger",
  "cloche",
  "footprints",
  "turtle",
  "snowman",
  "clover",
  "sprout",
  "briefcase",
  "phone",
  "pin",
  "sleep",
];

export function StickerTray({ open, onClose, onSelectSticker }: StickerTrayProps) {
  const { t } = useT();
  const [tab, setTab] = useState<"pings" | "family">("pings");

  const items = tab === "pings" ? PING_STICKERS : FAMILY_STICKERS;

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      label={t("chat.stickers" as keyof Dict) || "Stickers"}
    >
      <div className="space-y-4 pb-4">
        {/* Header & Tabs */}
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-extrabold text-ink">
            {t("chat.stickers" as keyof Dict) || "Stickers"}
          </h2>
          <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
            {t("design.preview")}
          </span>
        </div>

        <SegmentedControl
          value={tab}
          onChange={(val) => setTab(val as "pings" | "family")}
          options={[
            {
              value: "pings",
              label: t("chat.stickers.pings" as keyof Dict) || "Pings",
            },
            {
              value: "family",
              label: t("chat.stickers.family" as keyof Dict) || "Family",
            },
          ]}
        />

        {/* Quiet disclaimer that stickers here do NOT trigger live pings */}
        <p className="text-center text-[11px] text-muted-foreground">
          {t("chat.stickers.uiOnlyNote" as keyof Dict) ||
            "Stickers are sent as chat messages. They do not send a live location ping."}
        </p>

        {/* Sticker grid */}
        <div className="grid max-h-[46vh] grid-cols-4 gap-3 overflow-y-auto px-1 py-2 sm:grid-cols-5">
          {items.map((item) => {
            const presetKey = `ping.preset.${item}.label` as keyof Dict;
            const label =
              tab === "pings" ? t(presetKey) || item.replace(/_/g, " ") : item.replace(/_/g, " ");

            return (
              <button
                key={item}
                type="button"
                aria-label={label}
                onClick={() => {
                  onSelectSticker(item);
                  onClose();
                }}
                className="pressable flex flex-col items-center justify-center gap-1.5 rounded-2xl bg-surface/60 p-2.5 text-center transition-all hover:bg-mint/40 active:scale-95 focus:outline-none"
              >
                <div className="flex size-12 items-center justify-center">
                  <Sticker name={item} size={42} />
                </div>
                <span className="line-clamp-1 w-full truncate text-[11px] font-medium leading-tight text-ink/80">
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}
