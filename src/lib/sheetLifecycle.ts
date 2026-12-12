/** Browser-only calls are made from sheet effects; no product state is stored here. */
type SheetLease = {
  root: HTMLElement;
  opener: HTMLElement | null;
  openerLabel: string;
  close: () => void;
  modal: boolean;
  id: string;
  popped: boolean;
};
const layers: SheetLease[] = [];
let sequence = 0;
let pendingBack = 0;
let restoreScroll: (() => void) | null = null;
const originalInert = new Map<HTMLElement, boolean>();
const focusable =
  'button:not(:disabled), [href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])';
export function sheetDuration(element: Element, closing = false): number {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const name = reduced ? "--dur-sheet-reduced" : closing ? "--dur-sheet-close" : "--dur-sheet";
  const value = getComputedStyle(element).getPropertyValue(name).trim();
  const numeric = Number.parseFloat(value);
  return Number.isFinite(numeric) ? numeric * (value.endsWith("ms") ? 1 : 1000) : 0;
}
export const sheetStops = { peek: 0.25, half: 0.55, full: 0.92 } as const;
export type SheetSnap = keyof typeof sheetStops;
export function nearestSheetSnap(value: number, stops: Record<SheetSnap, number>): SheetSnap {
  return (["peek", "half", "full"] as SheetSnap[]).reduce((a, b) =>
    Math.abs(stops[a] - value) < Math.abs(stops[b] - value) ? a : b,
  );
}
export function focusSheet(root: HTMLElement) {
  const active = layers.filter((layer) => layer.modal).at(-1);
  if (active && active.root !== root) return;
  const target = Array.from(root.querySelectorAll<HTMLElement>(focusable)).find(
    (element) => element.getClientRects().length > 0 && !element.closest("[inert]"),
  );
  // Do not open the software keyboard just by opening an informational sheet.
  (target?.matches("input,textarea,select")
    ? root.querySelector<HTMLElement>("[data-sheet-panel]")
    : (target ?? root.querySelector<HTMLElement>("[data-sheet-panel]"))
  )?.focus({ preventScroll: true });
}
function syncInert() {
  if (typeof document === "undefined" || !document.body) return;
  const top = layers.filter((layer) => layer.modal).at(-1);
  for (const child of Array.from(document.body.children)) {
    if (!(child instanceof HTMLElement) || child.matches("script,style,link,[data-sheet-exit]"))
      continue;
    if (!originalInert.has(child)) originalInert.set(child, child.inert);
    child.inert = top ? child !== top.root : (originalInert.get(child) ?? false);
    if (child.hasAttribute("data-sheet-layer"))
      child.setAttribute(
        "aria-hidden",
        top ? String(child !== top.root) : String(child.dataset["state"] === "closed"),
      );
  }
}
function lockScroll() {
  const x = typeof window !== "undefined" ? window.scrollX : 0;
  const y = typeof window !== "undefined" ? window.scrollY : 0;
  const elements = [
    document.documentElement,
    document.body,
    ...document.querySelectorAll<HTMLElement>(".tab-panel"),
  ];
  const before = elements.map((element) => ({
    element,
    overflow: element.style.overflow,
    top: element.scrollTop,
    left: element.scrollLeft,
  }));
  for (const { element } of before) element.style.overflow = "hidden";
  return () => {
    for (const state of before) {
      state.element.style.overflow = state.overflow;
      state.element.scrollTop = state.top;
      state.element.scrollLeft = state.left;
    }
    if (typeof window !== "undefined") {
      window.scrollTo(x, y);
    }
  };
}
function topLayer() {
  return layers.at(-1);
}
function onKey(event: KeyboardEvent) {
  const top = topLayer();
  if (!top) return;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopImmediatePropagation();
    top.close();
    return;
  }
  if (event.key !== "Tab" || !top.modal) return;
  const items = Array.from(top.root.querySelectorAll<HTMLElement>(focusable)).filter(
    (element) => element.getClientRects().length > 0 && !element.closest("[inert]"),
  );
  const first = items[0];
  const last = items.at(-1);
  if (!first || !last) {
    event.preventDefault();
    focusSheet(top.root);
    return;
  }
  if (
    event.shiftKey &&
    (document.activeElement === first || !top.root.contains(document.activeElement))
  ) {
    event.preventDefault();
    last.focus();
  } else if (
    !event.shiftKey &&
    (document.activeElement === last || !top.root.contains(document.activeElement))
  ) {
    event.preventDefault();
    first.focus();
  }
}
function onFocus(event: FocusEvent) {
  const top = layers.filter((layer) => layer.modal).at(-1);
  if (top && event.target instanceof Node && !top.root.contains(event.target)) focusSheet(top.root);
}
function onBack() {
  const top = topLayer();
  if (!top) return;
  top.close();
}
function unwindHistory() {
  if (typeof window === "undefined") return;
  const marker: unknown = window.history.state?.["ailemSheet"];
  if (typeof marker === "string" && !layers.some((layer) => layer.id === marker)) {
    pendingBack++;
    window.history.back();
  }
}
function onHistoryBack(event: PopStateEvent) {
  if (pendingBack > 0) {
    pendingBack--;
    unwindHistory();
    if (!layers.length && !pendingBack) window.removeEventListener("popstate", onHistoryBack);
    return;
  }
  const marker: unknown = event.state?.["ailemSheet"];
  const top = topLayer();
  if (top && !top.popped && marker !== top.id) {
    top.popped = true;
    top.close();
  }
  // Skip obsolete, replaced overlay entries instead of showing a stale sheet.
  else if (typeof marker === "string" && !layers.some((layer) => layer.id === marker))
    unwindHistory();
}
function listen(enabled: boolean) {
  if (typeof document === "undefined") return;
  if (enabled) {
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus, true);
    window.addEventListener("ailem:back", onBack);
  } else {
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("focusin", onFocus, true);
    window.removeEventListener("ailem:back", onBack);
  }
  if (enabled) window.addEventListener("popstate", onHistoryBack);
  else if (!pendingBack) window.removeEventListener("popstate", onHistoryBack);
}
export function acquireSheet(root: HTMLElement, close: () => void, modal = true) {
  const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const lease: SheetLease = {
    root,
    close,
    opener,
    openerLabel: opener?.getAttribute("aria-label") ?? opener?.textContent?.trim() ?? "",
    modal,
    id: `sheet-${++sequence}`,
    popped: false,
  };
  if (!layers.length) listen(true);
  layers.push(lease);
  root.style.zIndex = String(50 + layers.length);
  if (modal && !restoreScroll) restoreScroll = lockScroll();
  syncInert();
  if (modal) {
    window.history.pushState(
      { ...window.history.state, ailemSheet: lease.id },
      "",
      window.location.href,
    );
    focusSheet(root);
  }
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const wasTop = topLayer() === lease;
    const index = layers.indexOf(lease);
    if (index >= 0) layers.splice(index, 1);
    if (
      modal &&
      !lease.popped &&
      typeof window !== "undefined" &&
      window.history?.state?.["ailemSheet"] === lease.id
    ) {
      // The next pop acknowledges this close; it must not also close the parent.
      pendingBack++;
      window.history.back();
    } else unwindHistory();
    syncInert();
    if (!layers.some((layer) => layer.modal)) {
      restoreScroll?.();
      restoreScroll = null;
    }
    if (!layers.length) {
      listen(false);
      for (const [element, inert] of originalInert) element.inert = inert;
      originalInert.clear();
    }
    if (wasTop && modal) {
      if (opener?.isConnected && !opener.closest("[inert]")) opener.focus({ preventScroll: true });
      else {
        const parent = layers.filter((layer) => layer.modal).at(-1);
        if (parent) focusSheet(parent.root);
      }
    } else if (modal && !opener?.isConnected && lease.openerLabel) {
      // A replaced sheet may recreate its opening button (e.g. spending -> My Money).
      const parent = layers.filter((layer) => layer.modal).at(-1);
      Array.from(parent?.root.querySelectorAll<HTMLElement>("button") ?? [])
        .find(
          (button) =>
            (button.getAttribute("aria-label") ?? button.textContent?.trim()) === lease.openerLabel,
        )
        ?.focus({ preventScroll: true });
    }
  };
}

/** Retain an inert visual snapshot if a caller removes a conditional sheet. */
export function exitSheetSnapshot(root: HTMLElement, release: () => void) {
  const clone = root.cloneNode(true) as HTMLElement;
  const duration = sheetDuration(root, true);
  clone.dataset["sheetExit"] = "true";
  clone.inert = true;
  clone.setAttribute("aria-hidden", "true");
  clone.querySelectorAll("[id]").forEach((element) => element.removeAttribute("id"));
  clone.querySelectorAll("[role=dialog]").forEach((element) => element.removeAttribute("role"));
  const panel = clone.querySelector<HTMLElement>("[data-sheet-panel]");
  if (panel)
    panel.style.transform = getComputedStyle(
      root.querySelector("[data-sheet-panel]") ?? root,
    ).transform;
  root.parentElement?.appendChild(clone);
  const originals = root.querySelectorAll<HTMLElement>("*");
  clone.querySelectorAll<HTMLElement>("*").forEach((element, index) => {
    const source = originals[index];
    if (source) {
      element.scrollTop = source.scrollTop;
      element.scrollLeft = source.scrollLeft;
    }
  });
  const frame = window.requestAnimationFrame(() => {
    clone.dataset["state"] = "closing";
    if (panel) panel.style.removeProperty("transform");
  });
  window.setTimeout(() => {
    if (typeof window !== "undefined") {
      window.cancelAnimationFrame(frame);
    }
    clone.remove();
    release();
  }, duration + 32);
}
