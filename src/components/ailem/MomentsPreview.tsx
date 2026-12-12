import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Eye,
  Heart,
  Image as ImageIcon,
  Laugh,
  MessageCircle,
  MoreHorizontal,
  Plus,
  ShieldCheck,
  Star,
  ThumbsUp,
  Trash2,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Avatar, Button } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import {
  MOMENT_CAPTION_MAX,
  MOMENT_DURATION_MS,
  avatarRingState,
  clampMomentCaption,
  nextMomentPosition,
  nextPersonPosition,
  prevMomentPosition,
  prevPersonPosition,
  toggleSelectedPerson,
  type MomentAudience,
  type MomentGradient,
  type MomentIllustration,
  type MomentReactionKind,
} from "@/lib/momentsPreview";
import * as sample from "@/lib/sampleData";
import type { SampleMomentGroup, SampleMomentItem } from "@/lib/sampleData";
import { cn } from "@/lib/utils";

const GRADIENT_STYLES: Record<MomentGradient, string> = {
  meadow: "linear-gradient(155deg, var(--forest) 0%, #3b854c 50%, var(--accent) 100%)",
  sunrise: "linear-gradient(155deg, #2d5e3a 0%, #689f68 44%, #f4d3b2 100%)",
  breeze: "linear-gradient(155deg, #1f4f46 0%, #4d9185 52%, #cfe6ea 100%)",
  orchard: "linear-gradient(155deg, #234e2c 0%, #5bbe7a 56%, #eaf7de 100%)",
  twilight: "linear-gradient(155deg, #14231a 0%, #275c32 58%, #4d9170 100%)",
};

const CANVAS_CHOICES: MomentGradient[] = ["meadow", "sunrise", "breeze", "orchard", "twilight"];

const REACTIONS: {
  kind: MomentReactionKind;
  icon: typeof Heart;
  labelKey: "mom.react.heart" | "mom.react.laugh" | "mom.react.wow" | "mom.react.thumbs";
}[] = [
  { kind: "heart", icon: Heart, labelKey: "mom.react.heart" },
  { kind: "laugh", icon: Laugh, labelKey: "mom.react.laugh" },
  { kind: "wow", icon: Star, labelKey: "mom.react.wow" },
  { kind: "thumbs", icon: ThumbsUp, labelKey: "mom.react.thumbs" },
];

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReduced(event.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

function ReactionGlyph({ kind, className }: { kind: MomentReactionKind; className?: string }) {
  const entry = REACTIONS.find((r) => r.kind === kind) ?? REACTIONS[0];
  const Icon = entry.icon;
  return <Icon className={className} strokeWidth={2} aria-hidden />;
}

function StoryIllustration({ kind }: { kind: MomentIllustration }) {
  return (
    <svg
      viewBox="0 0 320 420"
      className="pointer-events-none absolute inset-0 h-full w-full opacity-90"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="255" cy="95" r="78" fill="white" fillOpacity="0.12" />
      <circle cx="65" cy="305" r="96" fill="white" fillOpacity="0.08" />
      {kind === "teaTable" && (
        <g stroke="white" strokeOpacity="0.55" strokeWidth="3" strokeLinecap="round">
          <rect x="96" y="210" width="96" height="68" rx="22" fill="white" fillOpacity="0.14" />
          <path d="M192 226h18a16 16 0 0 1 0 32h-18" />
          <path d="M124 188c0-14 12-16 12-30M152 184c0-14 12-16 12-30" />
          <line x1="72" y1="294" x2="248" y2="294" />
        </g>
      )}
      {kind === "gardenPot" && (
        <g stroke="white" strokeOpacity="0.55" strokeWidth="3" strokeLinecap="round">
          <path d="M112 246h96l-14 68h-68l-14-68Z" fill="white" fillOpacity="0.14" />
          <path d="M160 246v-86" />
          <path d="M160 202c-34 0-48-26-48-48 28 0 48 18 48 48Z" fill="white" fillOpacity="0.18" />
          <path d="M160 184c34 0 48-26 48-48-28 0-48 18-48 48Z" fill="white" fillOpacity="0.18" />
        </g>
      )}
      {kind === "parkWalk" && (
        <g stroke="white" strokeOpacity="0.55" strokeWidth="3" strokeLinecap="round">
          <path d="M40 296c60-52 180-52 240 0" fill="white" fillOpacity="0.12" />
          <circle cx="116" cy="184" r="38" fill="white" fillOpacity="0.16" />
          <line x1="116" y1="222" x2="116" y2="264" />
          <circle cx="212" cy="198" r="28" fill="white" fillOpacity="0.14" />
          <line x1="212" y1="226" x2="212" y2="262" />
        </g>
      )}
      {kind === "studyDesk" && (
        <g stroke="white" strokeOpacity="0.55" strokeWidth="3" strokeLinecap="round">
          <rect x="84" y="168" width="152" height="106" rx="18" fill="white" fillOpacity="0.14" />
          <line x1="160" y1="168" x2="160" y2="274" />
          <line x1="104" y1="202" x2="142" y2="202" />
          <line x1="104" y1="224" x2="138" y2="224" />
          <line x1="178" y1="202" x2="216" y2="202" />
          <circle cx="197" cy="236" r="14" />
        </g>
      )}
      {kind === "footballField" && (
        <g stroke="white" strokeOpacity="0.55" strokeWidth="3" strokeLinecap="round">
          <circle cx="160" cy="214" r="56" fill="white" fillOpacity="0.12" />
          <polygon
            points="160,182 186,202 176,232 144,232 134,202"
            fill="white"
            fillOpacity="0.2"
          />
          <line x1="60" y1="300" x2="260" y2="300" />
        </g>
      )}
    </svg>
  );
}

function MomentSampleBadge({ light = false }: { light?: boolean }) {
  const { t } = useT();
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
        light ? "bg-white/20 text-white" : "bg-surface-strong text-muted-foreground",
      )}
    >
      {t("sample.label")}
    </span>
  );
}

export function MomentsSection({
  viewerPersonId,
  initialGroups,
  isYouth = false,
  className,
}: {
  viewerPersonId: string;
  initialGroups?: SampleMomentGroup[];
  isYouth?: boolean;
  className?: string;
}) {
  const { t } = useT();
  const [groups, setGroups] = useState<SampleMomentGroup[]>(() => {
    const source = initialGroups ?? sample.momentGroups;
    // Order viewer's own story first among story avatars, then remaining family members.
    const own = source.filter((g) => g.personId === viewerPersonId);
    const others = source.filter((g) => g.personId !== viewerPersonId);
    return [...own, ...others].filter((g) => g.items.length > 0);
  });

  // Seed seen state: items from groups marked isNew=false start as seen.
  const [seenIds, setSeenIds] = useState<Set<string>>(() => {
    const seeded = new Set<string>();
    for (const group of initialGroups ?? sample.momentGroups) {
      if (!group.isNew) {
        for (const item of group.items) seeded.add(item.id);
      }
    }
    return seeded;
  });

  const [viewerCursor, setViewerCursor] = useState<{
    personIndex: number;
    itemIndex: number;
  } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = setTimeout(() => setToast(null), 2500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const markSeen = useCallback((itemId: string) => {
    setSeenIds((prev) => {
      if (prev.has(itemId)) return prev;
      const next = new Set(prev);
      next.add(itemId);
      return next;
    });
  }, []);

  const me = sample.personById(viewerPersonId) ?? sample.currentUser;

  const openGroup = (personIndex: number) => {
    const group = groups[personIndex];
    const first = group?.items[0];
    if (!group || !first) return;
    markSeen(first.id);
    setViewerCursor({ personIndex, itemIndex: 0 });
  };

  const deleteItem = (itemId: string) => {
    setGroups((prev) => {
      const nextGroups = prev
        .map((g) => ({ ...g, items: g.items.filter((i) => i.id !== itemId) }))
        .filter((g) => g.items.length > 0);

      setViewerCursor((cur) => {
        if (!cur || nextGroups.length === 0) return null;
        const nextPersonIdx = Math.min(cur.personIndex, nextGroups.length - 1);
        const itemsLen = nextGroups[nextPersonIdx]?.items.length ?? 0;
        if (itemsLen === 0) return null;
        return {
          personIndex: nextPersonIdx,
          itemIndex: Math.min(cur.itemIndex, itemsLen - 1),
        };
      });

      return nextGroups;
    });
    showToast(t("mom.toast.notDeleted"));
  };

  return (
    <section aria-label={t("home.moments")} className={cn(className)}>
      <div className="mb-2 flex min-h-11 items-center gap-2">
        <h2 className="text-[13px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
          {t("home.moments")}
        </h2>
        <MomentSampleBadge />
      </div>

      {groups.length === 0 ? (
        <div
          data-testid="moments-empty"
          className="flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-surface p-4"
        >
          <p className="min-w-0 flex-1 text-sm leading-relaxed text-muted-foreground">
            {t("mom.empty")}
          </p>
          <Button variant="soft" icon={Plus} onClick={() => setCreateOpen(true)}>
            {t("mom.emptyCta")}
          </Button>
        </div>
      ) : (
        <div
          data-testid="moments-row"
          className="no-scrollbar -mx-5 flex items-start gap-3.5 overflow-x-auto px-5 py-1.5"
        >
          {/* + Add bubble for me first */}
          <button
            type="button"
            data-testid="moments-add-btn"
            aria-label={`${t("mom.add")} — ${t("home.moments.yours")}`}
            onClick={() => setCreateOpen(true)}
            className="pressable flex min-h-11 w-[72px] shrink-0 flex-col items-center gap-1 rounded-2xl py-0.5"
          >
            <span className="relative inline-flex size-[62px] items-center justify-center rounded-full">
              <Avatar initials={me.initials} tone={me.tone} size={56} />
              <span className="absolute bottom-0 right-0 inline-flex size-6 items-center justify-center rounded-full bg-forest text-white ring-2 ring-white">
                <Plus className="size-3.5" strokeWidth={2.5} aria-hidden />
              </span>
            </span>
            <span className="w-full truncate text-center text-xs font-semibold text-ink">
              {t("mom.add")}
            </span>
            <span className="text-[10px] font-medium text-muted-foreground">
              {t("home.moments.yours")}
            </span>
          </button>

          {groups.map((group, idx) => {
            const person = sample.personById(group.personId);
            if (!person) return null;
            const ring = avatarRingState(group, seenIds);
            const isOwn = person.id === viewerPersonId;
            const displayLabel = isOwn ? t("home.moments.yours") : person.name;
            const stateLabel =
              ring === "new"
                ? t("home.moments.new")
                : ring === "seen"
                  ? t("home.moments.viewed")
                  : t("mom.noStory");
            return (
              <button
                key={group.personId}
                type="button"
                data-testid={`moment-bubble-${group.personId}`}
                data-ring={ring}
                aria-label={`${displayLabel} (${stateLabel})`}
                onClick={() => openGroup(idx)}
                className="pressable flex min-h-11 w-[72px] shrink-0 flex-col items-center gap-1 rounded-2xl py-0.5"
              >
                <span className="relative inline-flex size-[62px] items-center justify-center rounded-full">
                  <span
                    className={cn(
                      "inline-flex rounded-full p-[2px]",
                      ring === "new" && "ring-[2.5px] ring-forest",
                      ring === "seen" && "ring-[1.5px] ring-muted-foreground/45",
                    )}
                  >
                    <Avatar initials={person.initials} tone={person.tone} size={56} />
                  </span>
                </span>
                <span className="w-full truncate text-center text-xs font-semibold text-ink">
                  {displayLabel}
                </span>
                <span
                  className={cn(
                    "text-[10px]",
                    ring === "new" ? "font-bold text-forest" : "font-medium text-muted-foreground",
                  )}
                >
                  {stateLabel}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="moments-global-toast"
          className="fixed bottom-24 left-1/2 z-[80] -translate-x-1/2 rounded-full bg-ink px-4 py-2.5 text-xs font-semibold text-white shadow-float"
        >
          {toast}
        </div>
      )}

      <MomentsViewer
        open={viewerCursor !== null}
        groups={groups}
        cursor={viewerCursor}
        viewerPersonId={viewerPersonId}
        onCursorChange={(next) => {
          if (!next) {
            setViewerCursor(null);
            return;
          }
          const item = groups[next.personIndex]?.items[next.itemIndex];
          if (item) markSeen(item.id);
          setViewerCursor(next);
        }}
        onDeleteItem={deleteItem}
        onToast={showToast}
      />

      <CreateMomentSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        viewerPersonId={viewerPersonId}
        isYouth={isYouth}
        onShared={() => {
          setCreateOpen(false);
          showToast(t("mom.toast.notShared"));
        }}
      />
    </section>
  );
}

function MomentsViewer({
  open,
  groups,
  cursor,
  viewerPersonId,
  onCursorChange,
  onDeleteItem,
  onToast,
}: {
  open: boolean;
  groups: SampleMomentGroup[];
  cursor: { personIndex: number; itemIndex: number } | null;
  viewerPersonId: string;
  onCursorChange: (next: { personIndex: number; itemIndex: number } | null) => void;
  onDeleteItem: (itemId: string) => void;
  onToast: (message: string) => void;
}) {
  const { t } = useT();
  const reducedMotion = usePrefersReducedMotion();
  const [subSheet, setSubSheet] = useState<"reply" | "seenBy" | "delete" | "more" | null>(null);
  const [pointerHeld, setPointerHeld] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [floatingReaction, setFloatingReaction] = useState<{
    id: number;
    kind: MomentReactionKind;
  } | null>(null);
  const [viewerToast, setViewerToast] = useState<string | null>(null);

  const pointerStart = useRef<{ x: number; y: number; time: number } | null>(null);
  const floatSeq = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeGroup = cursor ? groups[cursor.personIndex] : undefined;
  const activeItem: SampleMomentItem | undefined =
    activeGroup && cursor ? activeGroup.items[cursor.itemIndex] : undefined;
  const activePerson = activeGroup ? sample.personById(activeGroup.personId) : undefined;
  const isOwn = activeGroup?.personId === viewerPersonId;

  const notifyViewer = useCallback(
    (msg: string) => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setViewerToast(msg);
      toastTimer.current = setTimeout(() => setViewerToast(null), 2400);
      onToast(msg);
    },
    [onToast],
  );

  useEffect(() => {
    if (!open) {
      setSubSheet(null);
      setPointerHeld(false);
      setElapsedMs(0);
      setViewerToast(null);
    }
  }, [open]);

  useEffect(() => {
    setElapsedMs(0);
  }, [activeItem?.id]);

  useEffect(() => {
    return () => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, []);

  const goNext = useCallback(() => {
    if (!cursor) return;
    onCursorChange(nextMomentPosition(groups, cursor.personIndex, cursor.itemIndex));
  }, [cursor, groups, onCursorChange]);

  const goPrev = useCallback(() => {
    if (!cursor) return;
    onCursorChange(prevMomentPosition(groups, cursor.personIndex, cursor.itemIndex));
  }, [cursor, groups, onCursorChange]);

  const paused = !open || !activeItem || pointerHeld || subSheet !== null || reducedMotion;

  useEffect(() => {
    if (!paused && elapsedMs >= MOMENT_DURATION_MS) {
      goNext();
    }
  }, [paused, elapsedMs, goNext]);

  useEffect(() => {
    if (paused) return;
    let last = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      setElapsedMs((prev) => Math.min(MOMENT_DURATION_MS, prev + dt));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [paused]);

  // Keyboard Left/Right navigation inside viewer when no inner sheet is open.
  useEffect(() => {
    if (!open || subSheet !== null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrev();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, subSheet, goNext, goPrev]);

  const triggerReaction = (kind: MomentReactionKind) => {
    const id = ++floatSeq.current;
    setFloatingReaction({ id, kind });
    notifyViewer(t("mom.toast.notSent"));
    window.setTimeout(() => {
      setFloatingReaction((cur) => (cur?.id === id ? null : cur));
    }, 950);
  };

  return (
    <>
      <BottomSheet
        open={open}
        onClose={() => onCursorChange(null)}
        presentation="fullscreen"
        label={t("mom.viewerLabel")}
      >
        <div
          data-testid="moments-viewer"
          data-reduced-motion={reducedMotion}
          data-paused={paused}
          className="relative flex h-full w-full flex-col overflow-hidden bg-ink text-white select-none"
        >
          {activeItem && activeGroup && activePerson && cursor && (
            <div className="relative mx-auto flex h-full w-full max-w-lg flex-col overflow-hidden">
              {/* Background CSS gradient + geometric SVG illustration */}
              <div
                aria-hidden="true"
                className="absolute inset-0"
                style={{ background: GRADIENT_STYLES[activeItem.gradient] }}
              >
                <StoryIllustration kind={activeItem.illustration} />
              </div>

              {/* Top chrome: segmented progress bars + author header */}
              <div
                className="relative z-20 flex flex-col gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))]"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div
                  data-testid="moments-progress-bars"
                  className="flex gap-1.5"
                  aria-label={t("mom.viewerLabel")}
                >
                  {activeGroup.items.map((item, index) => {
                    const pct =
                      index < cursor.itemIndex
                        ? 100
                        : index > cursor.itemIndex
                          ? 0
                          : reducedMotion
                            ? 100
                            : Math.min(100, (elapsedMs / MOMENT_DURATION_MS) * 100);
                    return (
                      <div
                        key={item.id}
                        data-testid={`moment-progress-${index}`}
                        data-active={index === cursor.itemIndex}
                        className="h-1 flex-1 overflow-hidden rounded-full bg-white/30"
                      >
                        <div
                          className="h-full rounded-full bg-white"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    );
                  })}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar initials={activePerson.initials} tone={activePerson.tone} size={40} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-white">
                          {isOwn ? t("home.moments.yours") : activePerson.name}
                        </span>
                        <span className="text-xs text-white/80">{t(activeItem.timeAgoKey)}</span>
                        <MomentSampleBadge light />
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-white/85">
                        <span>{t("mom.familyOnly")}</span>
                        {isOwn && (
                          <span
                            data-testid="moment-expires-chip"
                            className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold text-white"
                          >
                            <Clock className="size-3" aria-hidden />
                            {t("mom.expires21")}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="moments-more-btn"
                      aria-label={t("mom.more")}
                      onClick={() => setSubSheet("more")}
                      className="pressable inline-flex size-11 items-center justify-center rounded-full bg-ink/30 text-white backdrop-blur-xs"
                    >
                      <MoreHorizontal className="size-5" aria-hidden />
                    </button>
                    <button
                      type="button"
                      data-testid="moments-close-btn"
                      aria-label={t("mom.close")}
                      onClick={() => onCursorChange(null)}
                      className="pressable inline-flex size-11 items-center justify-center rounded-full bg-ink/30 text-white backdrop-blur-xs"
                    >
                      <X className="size-5" aria-hidden />
                    </button>
                  </div>
                </div>

                {activeItem.isChildPost && (
                  <div
                    data-testid="moment-guardian-hint"
                    className="inline-flex w-fit items-center gap-1.5 rounded-full bg-ink/35 px-3 py-1 text-xs font-medium text-white backdrop-blur-xs"
                  >
                    <ShieldCheck className="size-3.5" aria-hidden />
                    <span>{t("mom.guardianHint")}</span>
                  </div>
                )}

                {pointerHeld && !reducedMotion && (
                  <span className="sr-only">{t("mom.paused")}</span>
                )}
              </div>

              {/* Interactive tap & swipe canvas */}
              <div
                data-testid="moments-canvas"
                className="relative z-10 flex flex-1 touch-none items-center justify-between px-3"
                onPointerDown={(event) => {
                  pointerStart.current = {
                    x: event.clientX,
                    y: event.clientY,
                    time: Date.now(),
                  };
                  setPointerHeld(true);
                }}
                onPointerUp={(event) => {
                  setPointerHeld(false);
                  const start = pointerStart.current;
                  pointerStart.current = null;
                  if (!start) return;
                  const dx = event.clientX - start.x;
                  const dy = event.clientY - start.y;
                  const dt = Date.now() - start.time;

                  if (dy > 70 && Math.abs(dy) > Math.abs(dx)) {
                    onCursorChange(null);
                    return;
                  }
                  if (Math.abs(dx) > 55 && Math.abs(dx) > Math.abs(dy)) {
                    if (dx < 0) {
                      onCursorChange(nextPersonPosition(groups, cursor.personIndex));
                    } else {
                      onCursorChange(prevPersonPosition(groups, cursor.personIndex));
                    }
                    return;
                  }
                  if (Math.hypot(dx, dy) < 12 && dt < 280) {
                    const rect = event.currentTarget.getBoundingClientRect();
                    const isLeft = event.clientX - rect.left < rect.width / 2;
                    if (isLeft) goPrev();
                    else goNext();
                  }
                }}
                onPointerCancel={() => {
                  pointerStart.current = null;
                  setPointerHeld(false);
                }}
              >
                <button
                  type="button"
                  data-testid="moments-prev-btn"
                  aria-label={t("mom.prev")}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={goPrev}
                  className={cn(
                    "pressable inline-flex size-11 items-center justify-center rounded-full text-white",
                    reducedMotion
                      ? "bg-ink/45 shadow-soft backdrop-blur-xs"
                      : "bg-ink/20 opacity-80 hover:opacity-100",
                  )}
                >
                  <ChevronLeft className="size-5" aria-hidden />
                </button>

                <button
                  type="button"
                  data-testid="moments-next-btn"
                  aria-label={t("mom.next")}
                  onPointerDown={(e) => e.stopPropagation()}
                  onPointerUp={(e) => e.stopPropagation()}
                  onClick={goNext}
                  className={cn(
                    "pressable inline-flex size-11 items-center justify-center rounded-full text-white",
                    reducedMotion
                      ? "bg-ink/45 shadow-soft backdrop-blur-xs"
                      : "bg-ink/20 opacity-80 hover:opacity-100",
                  )}
                >
                  <ChevronRight className="size-5" aria-hidden />
                </button>

                {floatingReaction && (
                  <div
                    key={floatingReaction.id}
                    data-testid="moment-floating-reaction"
                    className="moment-float pointer-events-none absolute bottom-10 right-12 inline-flex size-12 items-center justify-center rounded-full bg-white text-forest shadow-float"
                  >
                    <ReactionGlyph kind={floatingReaction.kind} className="size-6" />
                  </div>
                )}
              </div>

              {/* Caption scrim + bottom action bar */}
              <div
                className="relative z-20 bg-gradient-to-t from-ink/80 via-ink/45 to-transparent px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-8"
                onPointerDown={(e) => e.stopPropagation()}
              >
                {activeItem.captionKey && (
                  <p className="mb-4 text-[15px] font-medium leading-relaxed text-white">
                    {t(activeItem.captionKey)}
                  </p>
                )}

                {viewerToast && (
                  <div
                    role="status"
                    aria-live="polite"
                    data-testid="moments-viewer-toast"
                    className="mb-3 rounded-full bg-white px-4 py-2 text-center text-xs font-semibold text-ink shadow-soft"
                  >
                    {viewerToast}
                  </div>
                )}

                {isOwn ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      data-testid="moments-seen-by-btn"
                      onClick={() => setSubSheet("seenBy")}
                      className="pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-white/20 px-4 text-sm font-semibold text-white backdrop-blur-xs"
                    >
                      <Eye className="size-4" aria-hidden />
                      <span>
                        {t("mom.seenBy")} ({sample.momentSeenBy.length})
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="moments-delete-btn"
                      onClick={() => setSubSheet("delete")}
                      className="pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-destructive/90 px-4 text-sm font-semibold text-white"
                    >
                      <Trash2 className="size-4" aria-hidden />
                      <span>{t("mom.deleteBtn")}</span>
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      data-testid="moments-reply-btn"
                      onClick={() => setSubSheet("reply")}
                      className="pressable inline-flex min-h-11 flex-1 items-center gap-2 rounded-full bg-white/20 px-4 text-sm font-semibold text-white backdrop-blur-xs"
                    >
                      <MessageCircle className="size-4 shrink-0" aria-hidden />
                      <span className="truncate">{t("mom.replyBtn")}</span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {REACTIONS.map((reaction) => {
                        const Icon = reaction.icon;
                        return (
                          <button
                            key={reaction.kind}
                            type="button"
                            data-testid={`moments-react-${reaction.kind}`}
                            aria-label={t(reaction.labelKey)}
                            onClick={() => triggerReaction(reaction.kind)}
                            className="pressable inline-flex size-11 items-center justify-center rounded-full bg-white/20 text-white backdrop-blur-xs"
                          >
                            <Icon className="size-5" strokeWidth={1.9} aria-hidden />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </BottomSheet>

      {/* Preset replies sheet (no keyboard input) */}
      <BottomSheet
        open={open && subSheet === "reply"}
        onClose={() => setSubSheet(null)}
        label={t("mom.replyTitle")}
      >
        <div className="flex items-center gap-2">
          <h2 className="text-xl font-extrabold text-ink">{t("mom.replyTitle")}</h2>
          <MomentSampleBadge />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{t("mom.familyOnly")}</p>
        <div className="mt-4 flex flex-col gap-2">
          {sample.momentReplyKeys.map((key) => (
            <button
              key={key}
              type="button"
              data-testid={`moments-preset-${key}`}
              onClick={() => {
                setSubSheet(null);
                notifyViewer(t("mom.toast.notSent"));
              }}
              className="pressable flex min-h-12 w-full items-center justify-between rounded-full bg-surface px-5 text-left text-[15px] font-semibold text-ink hover:bg-mint"
            >
              <span>{t(key)}</span>
            </button>
          ))}
        </div>
      </BottomSheet>

      {/* Seen by sheet (My story only) */}
      <BottomSheet
        open={open && subSheet === "seenBy"}
        onClose={() => setSubSheet(null)}
        label={t("mom.seenByTitle")}
      >
        <div className="flex items-center gap-2">
          <h2 className="text-xl font-extrabold text-ink">{t("mom.seenByTitle")}</h2>
          <MomentSampleBadge />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{t("mom.familyOnly")}</p>
        <div className="mt-4 divide-y divide-hairline">
          {sample.momentSeenBy.map((entry) => {
            const person = sample.personById(entry.personId);
            if (!person) return null;
            return (
              <div
                key={entry.personId}
                className="flex min-h-[60px] items-center justify-between gap-3 py-2"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar initials={person.initials} tone={person.tone} size={42} />
                  <div className="min-w-0">
                    <div className="truncate text-[15px] font-bold text-ink">{person.name}</div>
                    <div className="text-xs text-muted-foreground">{t(entry.timeAgoKey)}</div>
                  </div>
                </div>
                {entry.reaction && (
                  <span
                    className="inline-flex size-9 items-center justify-center rounded-full bg-mint text-forest"
                    aria-label={t(`mom.react.${entry.reaction}`)}
                  >
                    <ReactionGlyph kind={entry.reaction} className="size-4" />
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </BottomSheet>

      {/* Delete confirmation sheet (My story only) */}
      <BottomSheet
        open={open && subSheet === "delete"}
        onClose={() => setSubSheet(null)}
        label={t("mom.deleteTitle")}
      >
        <h2 className="text-xl font-extrabold text-ink">{t("mom.deleteTitle")}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t("mom.deleteBody")}</p>
        <p className="mt-3 inline-flex rounded-full bg-pastel-peach px-3 py-1 text-xs font-semibold text-ink">
          {t("design.preview")}
        </p>
        <div className="mt-6 flex gap-3">
          <Button variant="soft" className="min-h-12 flex-1" onClick={() => setSubSheet(null)}>
            {t("m2.cancel")}
          </Button>
          <Button
            data-testid="moments-confirm-delete-btn"
            className="min-h-12 flex-1 bg-destructive text-white"
            onClick={() => {
              const id = activeItem?.id;
              setSubSheet(null);
              if (id) onDeleteItem(id);
            }}
          >
            {t("mom.deleteConfirm")}
          </Button>
        </div>
      </BottomSheet>

      {/* More menu sheet */}
      <BottomSheet
        open={open && subSheet === "more"}
        onClose={() => setSubSheet(null)}
        label={t("mom.moreTitle")}
      >
        <h2 className="text-xl font-extrabold text-ink">{t("mom.moreTitle")}</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{t("mom.morePrivacy")}</p>
        <div className="mt-4 flex flex-col gap-2 rounded-3xl bg-surface p-4 text-xs font-medium text-ink">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-4 text-forest" aria-hidden />
            <span>{t("mom.familyOnly")}</span>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-forest" aria-hidden />
            <span>{t("mom.disappears24")}</span>
          </div>
        </div>
        <p className="mt-4 inline-flex rounded-full bg-pastel-peach px-3 py-1 text-xs font-semibold text-ink">
          {t("design.preview")}
        </p>
      </BottomSheet>
    </>
  );
}

function CreateMomentSheet({
  open,
  onClose,
  viewerPersonId,
  isYouth,
  onShared,
}: {
  open: boolean;
  onClose: () => void;
  viewerPersonId: string;
  isYouth: boolean;
  onShared: () => void;
}) {
  const { t } = useT();
  const [step, setStep] = useState<"source" | "editor">("source");
  const [canvas, setCanvas] = useState<MomentGradient>("meadow");
  const [caption, setCaption] = useState("");
  const [audience, setAudience] = useState<MomentAudience>("family");
  const [selectedIds, setSelectedIds] = useState<string[]>(() =>
    sample.family.filter((p) => p.id !== viewerPersonId).map((p) => p.id),
  );

  useEffect(() => {
    if (!open) {
      setStep("source");
      setCaption("");
      setAudience("family");
    }
  }, [open]);

  const otherMembers = sample.family.filter((p) => p.id !== viewerPersonId);

  return (
    <BottomSheet open={open} onClose={onClose} label={t("mom.createTitle")}>
      <div data-testid="moments-create-sheet">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold text-ink">{t("mom.createTitle")}</h2>
          <span className="rounded-full bg-pastel-peach px-3 py-1 text-[11px] font-semibold text-ink">
            {t("design.preview")}
          </span>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{t("mom.createSub")}</p>

        {step === "source" ? (
          <div className="mt-5 flex flex-col gap-3">
            <ChoiceCard
              testId="moments-source-camera"
              icon={<Camera className="size-5 text-forest" aria-hidden />}
              title={t("mom.camera")}
              badge={t("mom.comingSoon")}
              onClick={() => setStep("editor")}
            />
            <ChoiceCard
              testId="moments-source-gallery"
              icon={<ImageIcon className="size-5 text-forest" aria-hidden />}
              title={t("mom.gallery")}
              badge={t("mom.comingSoon")}
              onClick={() => setStep("editor")}
            />
            <div className="mt-2 flex flex-col gap-1.5 rounded-3xl bg-surface p-4 text-xs text-muted-foreground">
              <div className="flex items-center gap-2 font-semibold text-ink">
                <ShieldCheck className="size-4 text-forest" aria-hidden />
                <span>{t("mom.familyOnly")}</span>
              </div>
              <span>{t("mom.noPublic")}</span>
              <span>{t("mom.disappears24")}</span>
            </div>
          </div>
        ) : (
          <div className="mt-3 flex flex-col gap-3">
            {/* Mock sample gradient canvas */}
            <div
              className="relative flex h-32 flex-col justify-between overflow-hidden rounded-3xl p-3.5 text-white"
              style={{ background: GRADIENT_STYLES[canvas] }}
            >
              <StoryIllustration kind="parkWalk" />
              <div className="relative z-10 flex items-center justify-between gap-2">
                <MomentSampleBadge light />
                <span className="inline-flex items-center gap-1 rounded-full bg-ink/30 px-2.5 py-0.5 text-[11px] font-medium text-white">
                  <Clock className="size-3" aria-hidden />
                  {t("mom.disappears24")}
                </span>
              </div>
              {caption && (
                <p className="relative z-10 rounded-2xl bg-ink/45 px-3 py-2 text-sm font-medium text-white">
                  {caption}
                </p>
              )}
            </div>

            {/* Canvas gradient picker */}
            <div>
              <span className="text-xs font-semibold text-muted-foreground">
                {t("mom.chooseCanvas")}
              </span>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {CANVAS_CHOICES.map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    aria-label={choice}
                    aria-pressed={canvas === choice}
                    onClick={() => setCanvas(choice)}
                    className={cn(
                      "pressable inline-flex size-11 items-center justify-center rounded-full border-2",
                      canvas === choice ? "border-forest" : "border-transparent",
                    )}
                    style={{ background: GRADIENT_STYLES[choice] }}
                  >
                    {canvas === choice && <Check className="size-4 text-white" aria-hidden />}
                  </button>
                ))}
              </div>
            </div>

            {/* Caption field (max 120 chars with counter) */}
            <div>
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="moment-caption-input"
                  className="font-semibold text-muted-foreground"
                >
                  {t("mom.captionLabel")}
                </label>
                <span
                  data-testid="moments-caption-counter"
                  className="font-semibold tabular-nums text-muted-foreground"
                >
                  {Array.from(caption).length}/{MOMENT_CAPTION_MAX}
                </span>
              </div>
              <textarea
                id="moment-caption-input"
                data-testid="moments-caption-input"
                rows={2}
                maxLength={MOMENT_CAPTION_MAX}
                value={caption}
                placeholder={t("mom.captionPlaceholder")}
                onChange={(e) => setCaption(clampMomentCaption(e.target.value))}
                className="mt-1.5 w-full resize-none rounded-3xl bg-surface px-4 py-3 text-sm text-ink placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-accent"
              />
            </div>

            {/* Audience selector */}
            <div>
              <span className="text-xs font-semibold text-muted-foreground">
                {t("mom.audience")}
              </span>
              <div
                role="radiogroup"
                aria-label={t("mom.audience")}
                className="mt-1.5 flex flex-wrap gap-2"
              >
                {(
                  [
                    { id: "family", key: "mom.aud.family" },
                    { id: "adults", key: "mom.aud.adults" },
                    { id: "selected", key: "mom.aud.selected" },
                  ] as const
                ).map((opt) => {
                  const active = audience === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-testid={`moments-aud-${opt.id}`}
                      onClick={() => setAudience(opt.id)}
                      className={cn(
                        "pressable inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 text-xs font-semibold",
                        active ? "bg-forest text-white" : "bg-surface text-ink",
                      )}
                    >
                      {active && <Check className="size-3.5" aria-hidden />}
                      <span>{t(opt.key)}</span>
                    </button>
                  );
                })}
              </div>

              {audience === "selected" && (
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {otherMembers.map((member) => {
                    const picked = selectedIds.includes(member.id);
                    return (
                      <button
                        key={member.id}
                        type="button"
                        aria-pressed={picked}
                        onClick={() =>
                          setSelectedIds((prev) => toggleSelectedPerson(prev, member.id))
                        }
                        className={cn(
                          "pressable inline-flex min-h-11 items-center gap-2 rounded-full border px-3 text-xs font-semibold",
                          picked
                            ? "border-forest bg-mint text-forest"
                            : "border-hairline bg-surface text-muted-foreground",
                        )}
                      >
                        <Avatar initials={member.initials} tone={member.tone} size={28} />
                        <span>{member.name}</span>
                        {picked && <Check className="size-3.5" aria-hidden />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1 text-xs text-muted-foreground">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="size-3.5 text-forest" aria-hidden />
                <span>{t("mom.familyOnly")}</span>
              </div>
              {isYouth && (
                <div className="flex items-center gap-1.5 text-forest">
                  <ShieldCheck className="size-3.5" aria-hidden />
                  <span>{t("mom.guardianHint")}</span>
                </div>
              )}
            </div>

            <div className="flex gap-3 pt-1">
              <Button variant="soft" className="min-h-12" onClick={() => setStep("source")}>
                {t("mom.back")}
              </Button>
              <Button
                data-testid="moments-share-btn"
                className="min-h-12 flex-1"
                onClick={onShared}
              >
                {t("mom.share")}
              </Button>
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}

function ChoiceCard({
  testId,
  icon,
  title,
  badge,
  onClick,
}: {
  testId: string;
  icon: ReactNode;
  title: string;
  badge: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className="pressable flex min-h-[68px] w-full items-center justify-between gap-3 rounded-3xl bg-surface px-4 py-3 text-left"
    >
      <div className="flex items-center gap-3">
        <span className="inline-flex size-11 items-center justify-center rounded-full bg-mint">
          {icon}
        </span>
        <span className="text-[15px] font-bold text-ink">{title}</span>
      </div>
      <span className="rounded-full bg-surface-strong px-3 py-1 text-xs font-semibold text-muted-foreground">
        {badge}
      </span>
    </button>
  );
}
