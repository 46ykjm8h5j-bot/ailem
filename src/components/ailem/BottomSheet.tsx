import { createPortal } from "react-dom";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  acquireSheet,
  exitSheetSnapshot,
  focusSheet,
  nearestSheetSnap,
  sheetDuration,
  sheetStops,
  type SheetSnap,
} from "@/lib/sheetLifecycle";
import { cn } from "@/lib/utils";

export type Snap = SheetSnap;
type Phase = "closed" | "entering" | "open" | "closing";
type Props = {
  open: boolean;
  onClose: () => void;
  initial?: Snap;
  children: ReactNode;
  label?: string;
  presentation?: "modal" | "embedded" | "fullscreen";
  snapPoints?: Record<Snap, number>;
  snap?: Snap;
  onSnapChange?: (snap: Snap) => void;
  onVisibleChange?: (visible: number) => void;
  contentClassName?: string;
};
export function BottomSheet({
  open,
  onClose,
  initial = "half",
  children,
  label,
  presentation = "modal",
  snapPoints = sheetStops,
  snap: controlledSnap,
  onSnapChange,
  onVisibleChange,
  contentClassName,
}: Props) {
  const [snap, setSnap] = useState<Snap>(initial);
  const [drag, setDrag] = useState<number | null>(null);
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<Phase>("closed");
  const root = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const start = useRef(0);
  const height = useRef(1);
  const last = useRef({ children, label });
  const close = useRef(onClose);
  close.current = onClose;
  const currentPhase = useRef(phase);
  currentPhase.current = phase;
  const release = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const frames = useRef<number[]>([]);
  const actualSnap = controlledSnap ?? snap;
  const visible = presentation === "fullscreen" ? 1 : (drag ?? snapPoints[actualSnap]);
  const full = presentation === "fullscreen" ? 1 : snapPoints.full;
  const changeSnap = (next: Snap) => {
    setSnap(next);
    onSnapChange?.(next);
  };
  useEffect(() => setMounted(true), []);
  useLayoutEffect(() => {
    if (open) last.current = { children, label };
  }, [open, children, label]);
  useEffect(() => {
    onVisibleChange?.(open ? visible : 0);
  }, [open, visible, onVisibleChange]);

  useLayoutEffect(() => {
    if (!mounted) return;
    const element = root.current;
    if (!element) return;
    return () => {
      if (timer.current) clearTimeout(timer.current);
      frames.current.forEach(cancelAnimationFrame);
      const finish = release.current;
      release.current = null;
      if (finish) {
        if (currentPhase.current !== "closed") exitSheetSnapshot(element, finish);
        else finish();
      }
    };
  }, [mounted]);

  useLayoutEffect(() => {
    if (!mounted) return;
    const element = root.current;
    if (!element) return;
    if (timer.current) clearTimeout(timer.current);
    frames.current.forEach(cancelAnimationFrame);
    frames.current = [];
    if (open) {
      if (!release.current)
        release.current = acquireSheet(element, () => close.current(), presentation !== "embedded");
      if (controlledSnap === undefined) setSnap(initial);
      setPhase("entering");
      frames.current.push(
        requestAnimationFrame(() => {
          frames.current.push(
            requestAnimationFrame(() => {
              setPhase("open");
              if (presentation !== "embedded") focusSheet(element);
            }),
          );
        }),
      );
    } else if (release.current) {
      setPhase("closing");
      timer.current = setTimeout(
        () => {
          setPhase("closed");
          release.current?.();
          release.current = null;
        },
        sheetDuration(element, true),
      );
    }
  }, [open, mounted, presentation]);

  useEffect(() => {
    if (!mounted || !open || presentation === "embedded") return;
    const element = root.current;
    if (!element) return;
    const viewport = window.visualViewport;
    const update = () => {
      const viewportHeight = viewport?.height ?? window.innerHeight;
      const offset = viewport?.offsetTop ?? 0;
      element.style.setProperty("--sheet-viewport", `${viewportHeight}px`);
      element.style.setProperty(
        "--sheet-keyboard",
        `${Math.max(0, window.innerHeight - viewportHeight - offset)}px`,
      );
      const focused = document.activeElement;
      if (
        focused instanceof HTMLElement &&
        element.contains(focused) &&
        focused.matches("input,textarea,select")
      ) {
        requestAnimationFrame(() =>
          focused.scrollIntoView({ block: "nearest", inline: "nearest" }),
        );
      }
    };
    update();
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    element.addEventListener("focusin", update);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      element.removeEventListener("focusin", update);
    };
  }, [open, mounted, presentation]);
  const endDrag = () => {
    if (drag === null) return;
    setDrag(null);
    if (drag < snapPoints.peek * 0.6) {
      close.current();
      return;
    }
    changeSnap(nearestSheetSnap(drag, snapPoints));
  };
  if (!mounted) return null;
  const embedded = presentation === "embedded";
  const body = open ? children : last.current.children;
  const accessible = phase !== "closed";
  const style = {
    "--sheet-height": embedded ? `${full * 100}%` : `calc(var(--sheet-viewport, 100dvh) * ${full})`,
    "--sheet-translate": `${((full - visible) / full) * 100}%`,
    "--sheet-visible": embedded
      ? `${(visible / full) * 100}%`
      : `calc(var(--sheet-viewport, 100dvh) * ${visible})`,
  } as CSSProperties;
  const layer = (
    <div
      ref={root}
      data-sheet-layer
      data-state={phase}
      data-presentation={presentation}
      data-dragging={drag !== null}
      className={cn(
        "sheet-layer",
        embedded ? "absolute inset-0 pointer-events-none" : "fixed inset-0",
      )}
      style={style}
      aria-hidden={!accessible}
      inert={!accessible}
    >
      {!embedded && (
        <div
          data-sheet-backdrop
          className="sheet-backdrop absolute inset-0 bg-ink/25"
          onClick={() => close.current()}
        />
      )}
      <div
        data-sheet-panel
        data-snap={actualSnap}
        data-testid={embedded ? "people-sheet" : undefined}
        role={embedded ? "region" : "dialog"}
        aria-modal={!embedded && accessible ? true : undefined}
        aria-label={open ? label : last.current.label}
        tabIndex={-1}
        className={cn(
          "sheet-panel absolute inset-x-0 bottom-0 mx-auto max-w-lg flex flex-col bg-white shadow-sheet",
          presentation !== "fullscreen" && "rounded-t-3xl",
          embedded && "pointer-events-auto",
        )}
      >
        {presentation !== "fullscreen" && (
          <div
            data-sheet-handle
            role="slider"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={2}
            aria-valuenow={["peek", "half", "full"].indexOf(actualSnap)}
            tabIndex={0}
            className={cn(
              "flex shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing",
              embedded ? "min-h-9" : "min-h-8",
            )}
            onKeyDown={(event) => {
              const order: Snap[] = ["peek", "half", "full"];
              if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                const next =
                  order[
                    Math.max(
                      0,
                      Math.min(2, order.indexOf(actualSnap) + (event.key === "ArrowUp" ? 1 : -1)),
                    )
                  ];
                if (next) changeSnap(next);
              }
            }}
            onPointerDown={(event) => {
              start.current = event.clientY;
              height.current =
                (event.currentTarget.parentElement?.getBoundingClientRect().height ?? 1) / full;
              setDrag(snapPoints[actualSnap]);
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              if (drag !== null)
                setDrag(
                  Math.max(
                    0,
                    Math.min(
                      full,
                      snapPoints[actualSnap] - (event.clientY - start.current) / height.current,
                    ),
                  ),
                );
            }}
            onPointerUp={endDrag}
            onPointerCancel={() => setDrag(null)}
          >
            <span className="h-1.5 w-10 rounded-full bg-surface-strong" />
          </div>
        )}
        <div
          ref={content}
          data-sheet-content
          className={cn(
            "sheet-content min-h-0 overscroll-contain",
            presentation === "modal"
              ? "overflow-y-auto px-5 pb-[max(2rem,env(safe-area-inset-bottom))]"
              : "relative flex flex-1 flex-col",
            contentClassName,
          )}
        >
          {body}
        </div>
      </div>
    </div>
  );
  return embedded ? layer : createPortal(layer, document.body);
}
