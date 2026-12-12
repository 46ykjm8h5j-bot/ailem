import { afterEach, describe, expect, it, vi } from "vitest";
import { acquireSheet, nearestSheetSnap, sheetStops } from "@/lib/sheetLifecycle";

const releases: (() => void)[] = [];
function fixture() {
  const root = document.createElement("div");
  const panel = document.createElement("div");
  panel.dataset["sheetPanel"] = "";
  panel.tabIndex = -1;
  root.appendChild(panel);
  document.body.appendChild(root);
  return { root, panel };
}
afterEach(() => {
  releases.reverse().forEach((release) => release());
  releases.length = 0;
  document.body.replaceChildren();
  vi.restoreAllMocks();
});
describe("Shared sheet interaction lifecycle", () => {
  it("only Escape-dismisses the top nested sheet", () => {
    vi.spyOn(window.history, "back").mockImplementation(() => {});
    const parent = fixture();
    const parentClose = vi.fn();
    releases.push(acquireSheet(parent.root, parentClose));
    const child = fixture();
    const childClose = vi.fn();
    releases.push(acquireSheet(child.root, childClose));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(childClose).toHaveBeenCalledOnce();
    expect(parentClose).not.toHaveBeenCalled();
  });
  it("restores the previous page scroll and overflow after the last modal closes", () => {
    const scroller = document.createElement("div");
    scroller.className = "tab-panel";
    scroller.scrollTop = 137;
    scroller.style.overflow = "auto";
    document.body.appendChild(scroller);
    const sheet = fixture();
    const release = acquireSheet(sheet.root, vi.fn(), false);
    release();
    const modalRelease = acquireSheet(sheet.root, vi.fn());
    releases.push(modalRelease);
    expect(scroller.style.overflow).toBe("hidden");
    scroller.scrollTop = 0;
    modalRelease();
    expect(scroller.scrollTop).toBe(137);
    expect(scroller.style.overflow).toBe("auto");
  });
  it("restores focus to the opening button", () => {
    const button = document.createElement("button");
    document.body.appendChild(button);
    button.focus();
    const sheet = fixture();
    const release = acquireSheet(sheet.root, vi.fn());
    releases.push(release);
    sheet.panel.focus();
    release();
    expect(document.activeElement).toBe(button);
  });
  it("closes the top sheet through the native-wrapper back event", () => {
    const sheet = fixture();
    const close = vi.fn();
    releases.push(acquireSheet(sheet.root, close));
    window.dispatchEvent(new Event("ailem:back"));
    expect(close).toHaveBeenCalledOnce();
  });
  it("returns focus to a recreated opener after replacing a sheet", () => {
    const opener = document.createElement("button");
    opener.setAttribute("aria-label", "fixture-opener");
    document.body.appendChild(opener);
    opener.focus();
    const form = fixture();
    const closeForm = acquireSheet(form.root, vi.fn());
    releases.push(closeForm);
    opener.remove();
    const overview = fixture();
    const replacement = document.createElement("button");
    replacement.setAttribute("aria-label", "fixture-opener");
    overview.panel.appendChild(replacement);
    releases.push(acquireSheet(overview.root, vi.fn()));
    closeForm();
    expect(document.activeElement).toBe(replacement);
  });
  it("keeps peek, half and full snapping, including map-local stops", () => {
    expect(nearestSheetSnap(0.26, sheetStops)).toBe("peek");
    expect(nearestSheetSnap(0.6, sheetStops)).toBe("half");
    expect(nearestSheetSnap(0.9, sheetStops)).toBe("full");
    expect(nearestSheetSnap(0.51, { peek: 0.24, half: 0.5, full: 0.94 })).toBe("half");
  });
});
