import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { useT } from "@/i18n";
import {
  formatVoiceDuration,
  nextVoiceSpeed,
  type VoicePlaybackSpeed,
} from "@/lib/messagesPreview";
import { cn } from "@/lib/utils";

interface VoiceNoteProps {
  durationSec?: number;
  voiceHeights?: number[];
  isMine?: boolean;
}

const DEFAULT_BARS = [3, 6, 8, 5, 9, 7, 4, 8, 10, 6, 4, 7, 9, 5, 3];

export function VoiceNote({
  durationSec = 15,
  voiceHeights = DEFAULT_BARS,
  isMine = false,
}: VoiceNoteProps) {
  const { t } = useT();
  const [isPlaying, setIsPlaying] = useState(false);
  const [speed, setSpeed] = useState<VoicePlaybackSpeed>(1);
  const [currentSec, setCurrentSec] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const bars = voiceHeights.length > 0 ? voiceHeights : DEFAULT_BARS;

  useEffect(() => {
    if (isPlaying) {
      const intervalMs = Math.round(1000 / speed);
      timerRef.current = setInterval(() => {
        setCurrentSec((prev) => {
          if (prev >= durationSec) {
            setIsPlaying(false);
            return 0;
          }
          return prev + 1;
        });
      }, intervalMs);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isPlaying, speed, durationSec]);

  const togglePlay = () => {
    setIsPlaying((p) => !p);
  };

  const cycleSpeed = () => {
    setSpeed((s) => nextVoiceSpeed(s));
  };

  const progressFraction = durationSec > 0 ? currentSec / durationSec : 0;

  return (
    <div className="flex min-w-[210px] items-center gap-2.5 py-1">
      {/* Play/pause button (40px target) */}
      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? t("chat.voice.pause") : t("chat.voice.play")}
        className={cn(
          "pressable inline-flex size-10 shrink-0 items-center justify-center rounded-full transition-transform",
          isMine
            ? "bg-white text-forest shadow-soft hover:bg-white/90"
            : "bg-forest text-white shadow-soft hover:bg-forest/90",
        )}
      >
        {isPlaying ? (
          <Pause className="size-4 fill-current" aria-hidden />
        ) : (
          <Play className="ml-0.5 size-4 fill-current" aria-hidden />
        )}
      </button>

      {/* Waveform bars */}
      <div className="flex flex-1 flex-col justify-center gap-1">
        <div className="flex h-7 items-center gap-[3px]">
          {bars.map((h, i) => {
            const barFraction = (i + 1) / bars.length;
            const isPassed = isPlaying && barFraction <= progressFraction;
            const heightPx = Math.max(5, Math.min(26, h * 2.6));

            return (
              <span
                key={i}
                style={{ height: `${heightPx}px` }}
                className={cn(
                  "w-[3px] rounded-full transition-all duration-150",
                  isMine
                    ? isPassed
                      ? "bg-white"
                      : "bg-white/45"
                    : isPassed
                      ? "bg-forest"
                      : "bg-forest/30",
                )}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between text-[11px] font-medium leading-none">
          <span className={cn(isMine ? "text-white/80" : "text-muted-foreground")}>
            {formatVoiceDuration(isPlaying ? currentSec : durationSec)}
          </span>
          {isPlaying && (
            <span className={cn("text-[10px]", isMine ? "text-white/70" : "text-forest")}>
              {speed}x
            </span>
          )}
        </div>
      </div>

      {/* Speed cycle button */}
      <button
        type="button"
        onClick={cycleSpeed}
        aria-label={t("chat.voice.speed")}
        className={cn(
          "pressable inline-flex h-7 min-w-8 items-center justify-center rounded-full px-1.5 text-[11px] font-bold transition-all",
          isMine
            ? "bg-white/20 text-white hover:bg-white/30"
            : "bg-surface text-forest hover:bg-mint/40",
        )}
      >
        {speed}x
      </button>
    </div>
  );
}
