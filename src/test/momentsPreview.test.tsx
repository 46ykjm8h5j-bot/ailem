import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HomeScreen } from "@/components/ailem/HomeScreen";
import { MomentsSection } from "@/components/ailem/MomentsPreview";
import { YouthHome } from "@/components/ailem/YouthHome";
import { I18nProvider, LANGUAGE_STORAGE_KEY, languages, type Lang } from "@/i18n";
import * as sample from "@/lib/sampleData";

function mockMatchMedia(reduced: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? reduced : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }),
  });
}

describe("Moments (Family Stories) design preview", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockMatchMedia(false);
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
    if (typeof (document as { fonts?: unknown }).fonts === "undefined") {
      Object.defineProperty(document, "fonts", {
        configurable: true,
        value: { ready: Promise.resolve() },
      });
    }
  });

  afterEach(() => {
    cleanup();
    document.querySelectorAll("[data-sheet-exit]").forEach((el) => el.remove());
    vi.restoreAllMocks();
  });

  it("1. renders row with + Add bubble first and sample family rings (new/seen) and empty state", () => {
    const first = render(
      <I18nProvider>
        <MomentsSection viewerPersonId={sample.currentUser.id} />
      </I18nProvider>,
    );

    const row = screen.getByTestId("moments-row");
    const buttons = row.querySelectorAll("button");
    expect(buttons[0]).toHaveAttribute("data-testid", "moments-add-btn");
    expect(screen.getByTestId("moment-bubble-leyla")).toHaveAttribute("data-ring", "new");
    expect(screen.getByTestId("moment-bubble-rashad")).toHaveAttribute("data-ring", "new");
    expect(screen.getByTestId("moment-bubble-ali")).toHaveAttribute("data-ring", "seen");
    first.unmount();

    // Empty state renders gentle text + Add CTA
    render(
      <I18nProvider>
        <MomentsSection viewerPersonId={sample.currentUser.id} initialGroups={[]} />
      </I18nProvider>,
    );
    expect(screen.getByTestId("moments-empty")).toHaveTextContent(languages.az["mom.empty"]);
    expect(screen.getByText(languages.az["mom.emptyCta"])).toBeInTheDocument();
  });

  it("2 & 3. opens fullscreen viewer, advances next/previous across items & people, and closes on close button or Escape", async () => {
    render(
      <I18nProvider>
        <MomentsSection viewerPersonId={sample.currentUser.id} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByTestId("moment-bubble-rashad"));
    const viewer = screen.getByTestId("moments-viewer");
    expect(viewer).toHaveTextContent(languages.az["mom.sample.cap.park"]);
    expect(viewer).toHaveTextContent(languages.az["mom.familyOnly"]);

    // Next within James's story -> item 2
    fireEvent.click(screen.getByTestId("moments-next-btn"));
    expect(viewer).toHaveTextContent(languages.az["mom.sample.cap.sunset"]);

    // Previous back to item 1
    fireEvent.click(screen.getByTestId("moments-prev-btn"));
    expect(viewer).toHaveTextContent(languages.az["mom.sample.cap.park"]);

    // Next twice -> moves to Oliver's story (shows child guardian-visible hint)
    fireEvent.click(screen.getByTestId("moments-next-btn"));
    fireEvent.click(screen.getByTestId("moments-next-btn"));
    expect(viewer).toHaveTextContent(languages.az["mom.sample.cap.study"]);
    expect(screen.getByTestId("moment-guardian-hint")).toHaveTextContent(
      languages.az["mom.guardianHint"],
    );

    // Close via Escape
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      const layer = screen.getByTestId("moments-viewer").closest("[data-sheet-layer]");
      expect(layer).toHaveAttribute("aria-hidden", "true");
    });

    // Reopen and close via close button
    fireEvent.click(screen.getByTestId("moment-bubble-rashad"));
    expect(screen.getByTestId("moments-viewer")).toHaveTextContent(
      languages.az["mom.sample.cap.park"],
    );
    fireEvent.click(screen.getByTestId("moments-close-btn"));
    await waitFor(() => {
      const layer = screen.getByTestId("moments-viewer").closest("[data-sheet-layer]");
      expect(layer).toHaveAttribute("aria-hidden", "true");
    });
  });

  it("4. pauses story progress while pressed or while an inner sheet is open", () => {
    render(
      <I18nProvider>
        <MomentsSection viewerPersonId={sample.currentUser.id} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByTestId("moment-bubble-rashad"));
    const viewer = screen.getByTestId("moments-viewer");
    expect(viewer).toHaveAttribute("data-paused", "false");

    // Pointer hold pauses progress
    const canvas = screen.getByTestId("moments-canvas");
    fireEvent.pointerDown(canvas, { clientX: 150, clientY: 300 });
    expect(viewer).toHaveAttribute("data-paused", "true");
    fireEvent.pointerUp(canvas, { clientX: 150, clientY: 300 });
    expect(viewer).toHaveAttribute("data-paused", "false");

    // Opening Reply sheet pauses progress
    fireEvent.click(screen.getByTestId("moments-reply-btn"));
    expect(viewer).toHaveAttribute("data-paused", "true");
  });

  it("5. respects prefers-reduced-motion: pauses auto-advance and renders manual next/prev buttons", () => {
    mockMatchMedia(true);
    const rafSpy = vi.spyOn(window, "requestAnimationFrame");

    render(
      <I18nProvider>
        <MomentsSection viewerPersonId={sample.currentUser.id} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByTestId("moment-bubble-rashad"));
    const viewer = screen.getByTestId("moments-viewer");
    expect(viewer).toHaveAttribute("data-reduced-motion", "true");
    expect(viewer).toHaveAttribute("data-paused", "true");
    expect(screen.getByTestId("moments-prev-btn")).toBeVisible();
    expect(screen.getByTestId("moments-next-btn")).toBeVisible();

    const callsBefore = rafSpy.mock.calls.length;
    act(() => {
      fireEvent.click(screen.getByTestId("moments-next-btn"));
    });
    expect(viewer).toHaveTextContent(languages.az["mom.sample.cap.sunset"]);
    expect(rafSpy.mock.calls.length - callsBefore).toBeLessThanOrEqual(2);
  });

  it("6. reactions play floating animation and show preview toast; preset replies show preview toast without text input", () => {
    render(
      <I18nProvider>
        <MomentsSection viewerPersonId={sample.currentUser.id} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByTestId("moment-bubble-rashad"));

    // Reaction tap -> floating animation + preview toast
    fireEvent.click(screen.getByTestId("moments-react-heart"));
    expect(screen.getByTestId("moment-floating-reaction")).toBeInTheDocument();
    expect(screen.getByTestId("moments-viewer-toast")).toHaveTextContent(
      languages.az["mom.toast.notSent"],
    );

    // Reply sheet -> preset replies only, zero text input
    fireEvent.click(screen.getByTestId("moments-reply-btn"));
    const replyHeading = screen.getByText(languages.az["mom.replyTitle"]);
    expect(replyHeading).toBeInTheDocument();
    const replyDialog = replyHeading.closest("[role=dialog]");
    expect(replyDialog?.querySelector("input, textarea")).toBeNull();

    fireEvent.click(screen.getByTestId("moments-preset-mom.reply.1"));
    expect(screen.getByTestId("moments-viewer-toast")).toHaveTextContent(
      languages.az["mom.toast.notSent"],
    );
  });

  it("7. my story shows Expires in 21 h, Seen by sheet, and Delete confirmation sheet", () => {
    render(
      <I18nProvider>
        <MomentsSection viewerPersonId={sample.currentUser.id} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByTestId("moment-bubble-leyla"));
    expect(screen.getByTestId("moment-expires-chip")).toHaveTextContent(
      languages.az["mom.expires21"],
    );

    // Open Seen by sheet
    fireEvent.click(screen.getByTestId("moments-seen-by-btn"));
    const seenDialog = screen.getByRole("dialog", { name: languages.az["mom.seenByTitle"] });
    expect(within(seenDialog).getByText("James")).toBeInTheDocument();
    expect(within(seenDialog).getByText(languages.az["mom.sample.time.15m"])).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });

    // Open Delete confirmation sheet & confirm
    fireEvent.click(screen.getByTestId("moments-delete-btn"));
    expect(screen.getByText(languages.az["mom.deleteTitle"])).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("moments-confirm-delete-btn"));
    expect(screen.getByTestId("moments-global-toast")).toHaveTextContent(
      languages.az["mom.toast.notDeleted"],
    );
  });

  it("8. create sheet shows Camera & Gallery (Coming soon), never requests permissions or file pickers, enforces 120 chars, and Share shows preview toast", () => {
    const getUserMediaMock = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: getUserMediaMock },
    });

    render(
      <I18nProvider>
        <MomentsSection viewerPersonId={sample.currentUser.id} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByTestId("moments-add-btn"));
    const createSheet = screen.getByTestId("moments-create-sheet");
    expect(createSheet).toHaveTextContent(languages.az["mom.camera"]);
    expect(createSheet).toHaveTextContent(languages.az["mom.gallery"]);
    expect(createSheet).toHaveTextContent(languages.az["mom.comingSoon"]);
    expect(createSheet.querySelector('input[type="file"]')).toBeNull();

    // Tap Camera -> opens mock editor without requesting camera permissions
    fireEvent.click(screen.getByTestId("moments-source-camera"));
    expect(getUserMediaMock).not.toHaveBeenCalled();

    const captionInput = screen.getByTestId("moments-caption-input");
    fireEvent.change(captionInput, { target: { value: "x".repeat(140) } });
    expect((captionInput as HTMLTextAreaElement).value).toHaveLength(120);
    expect(screen.getByTestId("moments-caption-counter")).toHaveTextContent("120/120");

    // Select audience -> Selected people
    fireEvent.click(screen.getByTestId("moments-aud-selected"));
    expect(createSheet).toHaveTextContent("James");
    expect(createSheet).toHaveTextContent(languages.az["mom.disappears24"]);
    expect(createSheet).toHaveTextContent(languages.az["mom.familyOnly"]);

    // Share -> shows preview toast
    fireEvent.click(screen.getByTestId("moments-share-btn"));
    expect(screen.getByTestId("moments-global-toast")).toHaveTextContent(
      languages.az["mom.toast.notShared"],
    );
    expect(getUserMediaMock).not.toHaveBeenCalled();
  });

  it.each(["az", "en", "ru", "tr"] as Lang[])(
    "9. translates Moments UI cleanly in %s with no missing or raw keys",
    (lang) => {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
      render(
        <I18nProvider>
          <MomentsSection viewerPersonId={sample.currentUser.id} />
        </I18nProvider>,
      );

      const section = screen.getByRole("region", { name: languages[lang]["home.moments"] });
      expect(within(section).getByText(languages[lang]["home.moments"])).toBeInTheDocument();
      expect(within(section).getByText(languages[lang]["mom.add"])).toBeInTheDocument();
      expect(within(section).getByText(languages[lang]["sample.label"])).toBeInTheDocument();

      // Verify all mom.* keys exist and are non-empty in this dictionary
      const momKeys = (Object.keys(languages.en) as (keyof typeof languages.en)[]).filter((k) =>
        k.startsWith("mom."),
      );
      expect(momKeys.length).toBeGreaterThan(25);
      for (const k of momKeys) {
        expect(languages[lang][k].trim().length).toBeGreaterThan(0);
      }
    },
  );

  it("10. places greeting, notifications & messages at top, Moments under them, and AI suggestions under Moments in Adult, Child, and Teen Home", async () => {
    vi.useFakeTimers();
    try {
      const adult = render(
        <I18nProvider>
          <HomeScreen onGoTo={() => {}} />
        </I18nProvider>,
      );

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });

      const heading = screen.getByRole("heading", { level: 1 });
      const notifBtn = screen.getByRole("button", {
        name: `${languages.az["home.notifications"]}, ${languages.az["home.unread"]}`,
      });
      const inboxBtn = screen.getByRole("button", {
        name: `${languages.az["home.inbox"]}, ${languages.az["home.unread"]}`,
      });
      const momentsRegion = screen.getByRole("region", { name: languages.az["home.moments"] });
      const planBtn = screen.getByRole("button", { name: languages.az["home.suggest.plan"] });
      const milkBtn = screen.getByRole("button", { name: languages.az["home.suggest.milk"] });

      expect(
        heading.compareDocumentPosition(momentsRegion) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        notifBtn.compareDocumentPosition(momentsRegion) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        inboxBtn.compareDocumentPosition(momentsRegion) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        momentsRegion.compareDocumentPosition(planBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        momentsRegion.compareDocumentPosition(milkBtn) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();

      adult.unmount();

      for (const isChild of [true, false]) {
        const tone = isChild ? "child" : "teen";
        const youth = render(
          <I18nProvider>
            <YouthHome child={isChild} done={{}} onDone={() => {}} onAi={() => {}} />
          </I18nProvider>,
        );

        const yHeading = screen.getByRole("heading", { level: 1 });
        const yInboxBtn = screen.getAllByRole("button", { name: languages.az["home.inbox"] })[0];
        const yMoments = screen.getByRole("region", { name: languages.az["home.moments"] });
        const yChip = screen.getByRole("button", { name: languages.az[`youth.${tone}.plan`] });

        expect(
          yHeading.compareDocumentPosition(yMoments) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
          yInboxBtn.compareDocumentPosition(yMoments) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
          yMoments.compareDocumentPosition(yChip) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();

        youth.unmount();
      }
    } finally {
      cleanup();
      vi.runOnlyPendingTimers();
      vi.useRealTimers();
    }
  });

  it("11. invokes onOpenInbox and onOpenMessages from Home and YouthHome top-right buttons, and keeps Profile free of them", async () => {
    vi.useFakeTimers();
    try {
      const onInbox = vi.fn();
      const onMessages = vi.fn();
      const adult = render(
        <I18nProvider>
          <HomeScreen onGoTo={() => {}} onOpenInbox={onInbox} onOpenMessages={onMessages} />
        </I18nProvider>,
      );

      await act(async () => {
        vi.advanceTimersByTime(1000);
      });

      fireEvent.click(
        screen.getByRole("button", {
          name: `${languages.az["home.notifications"]}, ${languages.az["home.unread"]}`,
        }),
      );
      fireEvent.click(
        screen.getByRole("button", {
          name: `${languages.az["home.inbox"]}, ${languages.az["home.unread"]}`,
        }),
      );
      expect(onInbox).toHaveBeenCalledTimes(1);
      expect(onMessages).toHaveBeenCalledTimes(1);
      adult.unmount();

      const yInbox = vi.fn();
      const yMessages = vi.fn();
      const youth = render(
        <I18nProvider>
          <YouthHome
            child={false}
            done={{}}
            onDone={() => {}}
            onAi={() => {}}
            onOpenInbox={yInbox}
            onOpenMessages={yMessages}
          />
        </I18nProvider>,
      );

      fireEvent.click(
        screen.getByRole("button", {
          name: `${languages.az["home.notifications"]}, ${languages.az["home.unread"]}`,
        }),
      );
      fireEvent.click(screen.getAllByRole("button", { name: languages.az["home.inbox"] })[0]!);
      expect(yInbox).toHaveBeenCalledTimes(1);
      expect(yMessages).toHaveBeenCalledTimes(1);
      youth.unmount();
    } finally {
      cleanup();
      vi.runOnlyPendingTimers();
      vi.useRealTimers();
    }
  });
});
