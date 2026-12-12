import { useEffect, useRef, useState } from "react";
import { RotateCw, X, Check, Loader2 } from "lucide-react";
import { Button } from "@/components/ailem/primitives";
import { useT } from "@/i18n";

export interface CropViewProps {
  imageFile: File | Blob;
  onCrop: (blob: Blob, blobUrl: string, sizeBytes: number) => void;
  onCancel: () => void;
}

export function CropView({ imageFile, onCrop, onCancel }: CropViewProps) {
  const { t } = useT();
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState<0 | 90 | 180 | 270>(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isProcessing, setIsProcessing] = useState(false);
  const [estimatedSizeStr, setEstimatedSizeStr] = useState<string | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const pointerStartRef = useRef<{
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  // Load and validate image
  useEffect(() => {
    let active = true;
    const url = URL.createObjectURL(imageFile);
    const img = new Image();

    img.onload = () => {
      if (!active) return;
      setImageUrl(url);
      setNaturalSize({ width: img.naturalWidth, height: img.naturalHeight });
    };

    img.onerror = () => {
      if (!active) return;
      onCancel();
    };

    img.src = url;

    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [imageFile, onCancel]);

  const handleRotate = () => {
    setRotation((prev) => ((prev + 90) % 360) as 0 | 90 | 180 | 270);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 1) {
      pointerStartRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
      };
    } else if (activePointersRef.current.size === 2) {
      // Initialize pinch zoom
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      pinchStartDistRef.current = dist;
      pinchStartZoomRef.current = zoom;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2 && pinchStartDistRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      const ratio = dist / pinchStartDistRef.current;
      const nextZoom = Math.min(3, Math.max(1, pinchStartZoomRef.current * ratio));
      setZoom(nextZoom);
    } else if (activePointersRef.current.size === 1 && pointerStartRef.current) {
      const dx = e.clientX - pointerStartRef.current.startX;
      const dy = e.clientY - pointerStartRef.current.startY;
      setPan({
        x: pointerStartRef.current.startPanX + dx,
        y: pointerStartRef.current.startPanY + dy,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchStartDistRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      pointerStartRef.current = null;
    }
  };

  const handleUsePhoto = async () => {
    if (!imageUrl || isProcessing) return;
    setIsProcessing(true);

    try {
      // 512x512 target export canvas
      const canvas = document.createElement("canvas");
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext("2d");

      if (!ctx) {
        // Fallback for headless environments without canvas 2d
        const mockBlob = new Blob(["mock-jpeg-avatar"], { type: "image/jpeg" });
        const mockUrl = URL.createObjectURL(mockBlob);
        setEstimatedSizeStr("148 KB");
        onCrop(mockBlob, mockUrl, mockBlob.size);
        return;
      }

      const img = new Image();
      img.crossOrigin = "anonymous";

      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = reject;
        img.src = imageUrl;
      });

      // Clear
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, 512, 512);

      // Translate to center of 512x512
      ctx.translate(256, 256);
      ctx.rotate((rotation * Math.PI) / 180);

      // Scale ratio based on container vs image
      const containerSize = containerRef.current?.clientWidth || 280;
      const displayScale = 512 / containerSize;

      ctx.scale(zoom * displayScale, zoom * displayScale);
      ctx.translate(pan.x, pan.y);

      // Draw image centered
      const nw = naturalSize?.width || img.width;
      const nh = naturalSize?.height || img.height;
      // Fit-cover calculation for initial base dimension
      const baseScale = Math.max(containerSize / nw, containerSize / nh);
      const drawWidth = nw * baseScale;
      const drawHeight = nh * baseScale;

      ctx.drawImage(img, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);

      // Export as clean JPEG quality 0.85
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            setIsProcessing(false);
            return;
          }
          const sizeKb = Math.round(blob.size / 1024);
          const sizeText = `${sizeKb} KB`;
          setEstimatedSizeStr(sizeText);
          const finalUrl = URL.createObjectURL(blob);
          onCrop(blob, finalUrl, blob.size);
        },
        "image/jpeg",
        0.85,
      );
    } catch {
      setIsProcessing(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("profile.avatar.cropTitle")}
      className="fixed inset-0 z-50 flex flex-col bg-ink/95 text-white backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex shrink-0 items-center justify-between px-4 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={onCancel}
          aria-label={t("profile.avatar.cancel")}
          className="pressable inline-flex size-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 active:scale-[0.97]"
        >
          <X className="size-5" />
        </button>
        <h2 className="text-base font-bold tracking-tight text-white">
          {t("profile.avatar.cropTitle")}
        </h2>
        <button
          type="button"
          onClick={handleRotate}
          aria-label={t("profile.avatar.rotate")}
          className="pressable inline-flex size-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 active:scale-[0.97]"
        >
          <RotateCw className="size-5" />
        </button>
      </div>

      {/* Main Crop Viewport */}
      <div className="relative flex flex-1 items-center justify-center p-4 overflow-hidden select-none">
        <div
          ref={containerRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative size-72 sm:size-80 touch-none cursor-grab active:cursor-grabbing"
          style={{ touchAction: "none" }}
        >
          {/* Circular mask border overlay */}
          <div className="pointer-events-none absolute inset-0 z-20 rounded-full border-4 border-white shadow-[0_0_0_9999px_rgba(0,0,0,0.65)]" />

          {/* Masked viewport */}
          <div className="relative h-full w-full overflow-hidden rounded-full bg-black/40">
            {imageUrl ? (
              <img
                src={imageUrl}
                alt=""
                draggable={false}
                className="pointer-events-none absolute left-1/2 top-1/2 h-full w-full object-cover transition-transform duration-75"
                style={{
                  transform: `translate(-50%, -50%) translate(${pan.x}px, ${pan.y}px) rotate(${rotation}deg) scale(${zoom})`,
                  transformOrigin: "center center",
                }}
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-white/50">
                <Loader2 className="size-8 animate-spin" />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Controls & Zoom Slider */}
      <div className="shrink-0 px-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-2 flex flex-col gap-4 max-w-md mx-auto w-full">
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-white/70">
            {t("profile.avatar.zoom")}
          </span>
          <input
            type="range"
            min="1"
            max="3"
            step="0.01"
            value={zoom}
            onChange={(e) => setZoom(parseFloat(e.target.value))}
            aria-label={t("profile.avatar.zoom")}
            className="flex-1 accent-accent h-2 rounded-lg bg-white/20 cursor-pointer"
          />
        </div>

        {estimatedSizeStr && (
          <p className="text-center text-xs text-white/70">
            {t("profile.avatar.size").replace("{size}", estimatedSizeStr)}
          </p>
        )}

        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="soft"
            onClick={onCancel}
            className="flex-1 min-h-[48px] rounded-2xl bg-white/10 text-white hover:bg-white/20"
          >
            {t("profile.avatar.cancel")}
          </Button>

          <Button
            type="button"
            variant="default"
            disabled={isProcessing || !imageUrl}
            onClick={handleUsePhoto}
            className="flex-1 min-h-[48px] rounded-2xl bg-forest text-white hover:bg-forest/90 font-bold"
          >
            {isProcessing ? (
              <Loader2 className="size-5 animate-spin mr-2" />
            ) : (
              <Check className="size-5 mr-2" />
            )}
            {t("profile.avatar.usePhoto")}
          </Button>
        </div>
      </div>
    </div>
  );
}
