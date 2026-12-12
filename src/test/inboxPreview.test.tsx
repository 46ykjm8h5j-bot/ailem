import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InboxBellButton } from "@/components/ailem/InboxBellButton";
import { InboxScreen } from "@/components/ailem/InboxScreen";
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

describe("Family Inbox & Notifications Center design preview", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockMatchMedia(false);
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
  });

  afterEach(() => {
    cleanup();
    document.querySelectorAll("[data-sheet-exit]").forEach((el) => el.remove());
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("1. renders header, segment filter counts, and member chip filtering", () => {
    render(
      <I18nProvider>
        <InboxScreen onBack={() => {}} initialLoadingMs={0} />
      </I18nProvider>,
    );

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(languages.az["inb.title"]);
    const [allTab, actionTab, updatesTab] = screen.getAllByRole("tab");
    expect(allTab).toBeDefined();
    expect(actionTab).toBeDefined();
    expect(updatesTab).toBeDefined();
    expect(allTab).toHaveAttribute("aria-selected", "true");

    // Switch to Needs action
    fireEvent.click(actionTab!);
    expect(actionTab).toHaveAttribute("aria-selected", "true");
    // Allowance paid is an update, not action
    expect(screen.queryByTestId("inbox-row-inb-allowance")).toBeNull();
    expect(screen.getByTestId("inbox-row-inb-purchase")).toBeInTheDocument();

    // Switch to Updates
    fireEvent.click(updatesTab!);
    expect(screen.getByTestId("inbox-row-inb-allowance")).toBeInTheDocument();
    expect(screen.queryByTestId("inbox-row-inb-purchase")).toBeNull();

    // Back to All and filter by Oliver (ali)
    fireEvent.click(allTab!);
    const memberGroup = screen.getByRole("group", { name: languages.az["inb.memberAll"] });
    fireEvent.click(within(memberGroup).getByRole("button", { name: /Oliver/ }));
    expect(screen.getByTestId("inbox-row-inb-purchase")).toBeInTheDocument();
    expect(screen.queryByTestId("inbox-row-inb-invite")).toBeNull();
  });

  it("2. supports Mark all read and swipe gestures when motion is allowed, plus preview toast", () => {
    render(
      <I18nProvider>
        <InboxScreen onBack={() => {}} initialLoadingMs={0} />
      </I18nProvider>,
    );

    const purchaseRow = screen.getByTestId("inbox-row-inb-purchase");
    const swipeCard = purchaseRow.querySelector(".bg-white") as HTMLElement;
    expect(swipeCard).toBeTruthy();

    // Swipe left (<= -72px) snoozes item and displays preview toast
    fireEvent.touchStart(swipeCard, { touches: [{ clientX: 220, clientY: 100 }] });
    fireEvent.touchMove(swipeCard, { touches: [{ clientX: 110, clientY: 102 }] });
    fireEvent.touchEnd(swipeCard);

    expect(screen.queryByTestId("inbox-row-inb-purchase")).toBeNull();
    expect(screen.getByTestId("inbox-preview-toast")).toHaveTextContent(
      languages.az["inb.toast.preview"],
    );

    // Swipe right (>= 72px) marks unread item read
    const allowanceRow = screen.getByTestId("inbox-row-inb-allowance");
    const allowanceCard = allowanceRow.querySelector(".bg-white") as HTMLElement;
    expect(within(allowanceRow).getByLabelText(languages.az["inb.unread"])).toBeInTheDocument();

    fireEvent.touchStart(allowanceCard, { touches: [{ clientX: 60, clientY: 100 }] });
    fireEvent.touchMove(allowanceCard, { touches: [{ clientX: 170, clientY: 101 }] });
    fireEvent.touchEnd(allowanceCard);

    expect(within(allowanceRow).queryByLabelText(languages.az["inb.unread"])).toBeNull();

    // Mark all read clears remaining unread dots
    fireEvent.click(screen.getByRole("button", { name: languages.az["inb.markAllRead"] }));
    expect(screen.queryAllByLabelText(languages.az["inb.unread"])).toHaveLength(0);
  });

  it("3. shows explicit buttons instead of swipe under prefers-reduced-motion", () => {
    mockMatchMedia(true);
    render(
      <I18nProvider>
        <InboxScreen onBack={() => {}} initialLoadingMs={0} />
      </I18nProvider>,
    );

    const purchaseRow = screen.getByTestId("inbox-row-inb-purchase");
    expect(
      within(purchaseRow).getByRole("button", { name: languages.az["inb.act.markRead"] }),
    ).toBeInTheDocument();
    expect(
      within(purchaseRow).getByRole("button", { name: languages.az["inb.act.snooze"] }),
    ).toBeInTheDocument();
    expect(
      within(purchaseRow).getByRole("button", { name: languages.az["inb.act.archive"] }),
    ).toBeInTheDocument();

    fireEvent.click(
      within(purchaseRow).getByRole("button", { name: languages.az["inb.act.archive"] }),
    );
    expect(screen.queryByTestId("inbox-row-inb-purchase")).toBeNull();
    expect(screen.getByTestId("inbox-preview-toast")).toHaveTextContent(
      languages.az["inb.toast.preview"],
    );
  });

  it("4. renders calm pinned SOS card with 112 link and opens all 11 detail BottomSheets", async () => {
    render(
      <I18nProvider>
        <InboxScreen onBack={() => {}} initialLoadingMs={0} />
      </I18nProvider>,
    );

    const sosCard = screen.getByTestId("inbox-sos-card");
    const call112Link = within(sosCard).getByRole("link", {
      name: languages.az["m6.honesty.call112"],
    });
    expect(call112Link).toHaveAttribute("href", "tel:112");
    expect(sosCard.querySelector("audio")).toBeNull();

    // Open SOS detail via "View on map" button on pinned card
    fireEvent.click(
      within(sosCard).getByRole("button", { name: languages.az["m6.sos.viewOnMap"] }),
    );
    expect(screen.getByTestId("inbox-detail-sos_alert")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    await waitFor(() => {
      const layer = screen.getByTestId("inbox-detail-sos_alert").closest("[data-sheet-layer]");
      expect(layer).toHaveAttribute("aria-hidden", "true");
    });

    // Open each of the remaining 10 rows and verify their specific detail sheets
    for (const item of sample.inboxItems.filter((i) => !i.pinned)) {
      const row = screen.getByTestId(`inbox-row-${item.id}`);
      const [trigger] = within(row).getAllByRole("button");
      expect(trigger).toBeDefined();
      fireEvent.click(trigger!);

      const detail = screen.getByTestId(`inbox-detail-${item.type}`);
      expect(detail).toBeInTheDocument();

      if (item.type === "purchase_request") {
        const noteInput = within(detail).getByPlaceholderText(languages.az["m5.noteOptional"]);
        fireEvent.change(noteInput, { target: { value: "Approved for practice" } });
        fireEvent.click(within(detail).getByRole("button", { name: languages.az["m5.approve"] }));
        expect(detail).toHaveTextContent(languages.az["m5.status.approved"]);
      }

      if (item.type === "ayla_suggestion") {
        expect(detail).toHaveTextContent(languages.az["inb.item.ayla.sub"]);
        fireEvent.click(
          within(detail).getByRole("button", { name: languages.az["inb.item.ayla.confirm"] }),
        );
      }

      fireEvent.keyDown(document, { key: "Escape" });
      await waitFor(() => {
        const layer = screen.getByTestId(`inbox-detail-${item.type}`).closest("[data-sheet-layer]");
        expect(layer).toHaveAttribute("aria-hidden", "true");
      });
    }
  });

  it("5. locks Safety ON in Notification Settings, supports mute & quiet hours, and shows honesty note", () => {
    render(
      <I18nProvider>
        <InboxScreen onBack={() => {}} initialLoadingMs={0} />
      </I18nProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: languages.az["inb.settings"] }));
    const safetyToggle = screen.getByRole("switch", { name: languages.az["inb.cat.safety"] });
    expect(safetyToggle).toHaveAttribute("aria-checked", "true");
    expect(safetyToggle).toBeDisabled();
    expect(screen.getByText(languages.az["inb.set.safetyLocked"])).toBeInTheDocument();

    // Pings toggle can be changed
    const pingsToggle = screen.getByRole("switch", { name: languages.az["inb.cat.pings"] });
    expect(pingsToggle).toHaveAttribute("aria-checked", "true");
    fireEvent.click(pingsToggle);
    expect(pingsToggle).toHaveAttribute("aria-checked", "false");

    // Honesty note present
    expect(screen.getByText(languages.az["inb.set.honesty"])).toBeInTheDocument();

    // Member mute toggle + Quiet hours time inputs
    const muteEmma = screen.getByRole("switch", {
      name: `${languages.az["inb.set.muteMembers"]}: Emma`,
    });
    fireEvent.click(muteEmma);
    expect(muteEmma).toHaveAttribute("aria-checked", "true");

    expect(screen.getByLabelText(languages.az["inb.set.from"])).toHaveValue("22:00");
    expect(screen.getByLabelText(languages.az["inb.set.to"])).toHaveValue("07:30");
  });

  it("6. displays skeleton loading, offline banner, and empty states", async () => {
    vi.useFakeTimers();
    render(
      <I18nProvider>
        <InboxScreen onBack={() => {}} initialLoadingMs={300} />
      </I18nProvider>,
    );

    expect(screen.getByTestId("inbox-skeleton")).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(350);
    });
    expect(screen.queryByTestId("inbox-skeleton")).toBeNull();

    // Trigger browser offline event -> banner appears
    await act(async () => {
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
      window.dispatchEvent(new Event("offline"));
    });
    expect(screen.getByTestId("inbox-offline-banner")).toHaveTextContent(
      languages.az["inb.offlineBanner"],
    );

    // Toggle empty state via Filter sheet
    fireEvent.click(screen.getByRole("button", { name: languages.az["inb.filter"] }));
    fireEvent.click(screen.getByRole("switch", { name: languages.az["inb.simEmpty"] }));
    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.getByTestId("inbox-empty-state")).toHaveTextContent(
      languages.az["inb.emptyTitle"],
    );
  });

  it("7. renders standalone InboxBellButton capped at 99+ with subtle ring on count change", () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <I18nProvider>
        <InboxBellButton count={0} />
      </I18nProvider>,
    );

    expect(screen.queryByTestId("inbox-bell-badge")).toBeNull();

    rerender(
      <I18nProvider>
        <InboxBellButton count={140} />
      </I18nProvider>,
    );

    expect(screen.getByTestId("inbox-bell-badge")).toHaveTextContent("99+");
    expect(screen.getByTestId("inbox-bell-button")).toHaveAttribute(
      "aria-label",
      languages.az["inb.bell.aria"].replace("{count}", "99+"),
    );
    const bellIconWrap = screen.getByTestId("inbox-bell-button").querySelector("span");
    expect(bellIconWrap).toHaveClass("inbox-bell-ring");

    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(bellIconWrap).not.toHaveClass("inbox-bell-ring");
  });

  it("8. renders translated copy in all 4 languages (az, en, ru, tr) without purple tokens or raw placeholders", () => {
    for (const lang of ["az", "en", "ru", "tr"] as Lang[]) {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
      const { container, unmount } = render(
        <I18nProvider>
          <InboxScreen onBack={() => {}} initialLoadingMs={0} />
        </I18nProvider>,
      );

      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        languages[lang]["inb.title"],
      );
      expect(screen.getByTestId("inbox-sos-card")).toHaveTextContent(
        languages[lang]["m6.honesty.call112"],
      );
      expect(container.textContent).not.toContain("{name}");
      expect(container.textContent).not.toContain("{count}");
      expect(container.innerHTML).not.toMatch(/lavender|purple/i);
      unmount();
    }
  });
});
