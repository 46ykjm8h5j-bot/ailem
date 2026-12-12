import { useEffect } from "react";
import { X } from "lucide-react";

interface PhotoViewerProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  photoUrl?: string;
}

export function PhotoViewer({ open, onClose, title, photoUrl }: PhotoViewerProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || "Photo viewer"}
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-black/92 p-4 text-white backdrop-blur-md animate-in fade-in duration-200"
    >
      {/* Top action bar */}
      <div className="flex w-full max-w-lg items-center justify-between pt-safe">
        <h3 className="truncate text-sm font-semibold tracking-wide text-white/90">
          {title || "Photo"}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close photo"
          className="pressable inline-flex size-11 items-center justify-center rounded-full bg-white/15 text-white hover:bg-white/25 focus:outline-none"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>

      {/* Main photo view */}
      <div className="flex min-h-0 flex-1 items-center justify-center p-2">
        {photoUrl ? (
          <img
            src={photoUrl}
            alt={title || "Full photo"}
            className="max-h-[78vh] w-auto max-w-full rounded-2xl object-contain shadow-float"
          />
        ) : (
          <div className="flex aspect-4/3 w-full max-w-md items-center justify-center rounded-2xl bg-gradient-to-br from-[#2e6b3a]/40 to-[#14231a] p-8 text-center text-sm font-medium text-white/80">
            {title || "Photo preview"}
          </div>
        )}
      </div>

      {/* Bottom caption / hint */}
      <div className="pb-safe pt-2 text-center text-xs text-white/60">AILEM Family Photo</div>
    </div>
  );
}
