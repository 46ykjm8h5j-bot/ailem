import { BottomSheet } from "@/components/ailem/BottomSheet";
import { STICKER_SVG } from "@/features/stickers/ailemStickers";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";

export type StickerKey = keyof typeof STICKER_SVG;
const ALL_STICKER_KEYS = Object.keys(STICKER_SVG) as StickerKey[];

export interface RealStickerSheetProps {
  open: boolean;
  onClose: () => void;
  onSelect: (sticker: StickerKey) => void;
}

/**
 * Sample-free sticker picker backed strictly by the 25 Firestore-validated AILEM sticker keys.
 */
export function RealStickerSheet({ open, onClose, onSelect }: RealStickerSheetProps) {
  const { t } = useT();

  return (
    <BottomSheet open={open} onClose={onClose} label={t("real.messages.stickerPickerTitle")}>
      <div data-testid="real-sticker-sheet" className="pb-2">
        <h3 className="mb-3 text-[16px] font-semibold text-ink">
          {t("real.messages.stickerPickerTitle")}
        </h3>
        <div className="grid grid-cols-5 gap-2">
          {ALL_STICKER_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              data-testid={`real-sticker-opt-${key}`}
              aria-label={key}
              onClick={() => {
                onSelect(key);
                onClose();
              }}
              className="pressable flex aspect-square min-h-[52px] items-center justify-center rounded-2xl bg-tint/50 transition-colors hover:bg-tint active:scale-95"
            >
              <Sticker name={key} size={36} />
            </button>
          ))}
        </div>
      </div>
    </BottomSheet>
  );
}
