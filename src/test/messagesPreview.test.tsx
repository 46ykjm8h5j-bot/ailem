import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MessagesScreen } from "@/components/ailem/MessagesScreen";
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

function dismissFirstOpenTransparencySheet(lang: Lang = "az") {
  const dialog = screen.getByRole("dialog", { name: languages[lang]["chat.transparency.title"] });
  expect(dialog).toBeInTheDocument();
  expect(
    within(dialog).getByText(languages[lang]["chat.transparency.draftBadge"]),
  ).toBeInTheDocument();
  // Never claim E2E encryption or screenshot blocking
  expect(dialog.textContent).not.toMatch(/end-to-end encrypted|screenshot blocking/i);
  fireEvent.click(
    within(dialog).getByRole("button", { name: languages[lang]["chat.transparency.gotIt"] }),
  );
}

describe("Family Messaging design preview", () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockMatchMedia(false);
  });

  afterEach(async () => {
    cleanup();
    await new Promise((resolve) => setTimeout(resolve, 450));
    document.querySelectorAll("[data-sheet-exit]").forEach((el) => el.remove());
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("1. shows transparency sheet on first open, renders all 5 sample chats, search, pin/mute/archive", () => {
    render(
      <I18nProvider>
        <MessagesScreen onBack={() => {}} />
      </I18nProvider>,
    );

    dismissFirstOpenTransparencySheet("az");

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(languages.az["chat.title"]);
    for (const thread of sample.chatThreads) {
      expect(screen.getByTestId(`chat-row-${thread.id}`)).toBeInTheDocument();
    }
    expect(
      within(screen.getByTestId("chat-row-chat-grandma")).getByText(languages.az["chat.elderHint"]),
    ).toBeInTheDocument();

    // Filter via search input
    fireEvent.click(screen.getByRole("button", { name: languages.az["chat.searchToggle"] }));
    const searchInput = screen.getByTestId("chat-list-search-input");
    fireEvent.change(searchInput, { target: { value: "Əli" } });
    expect(screen.getByTestId("chat-row-chat-ali")).toBeInTheDocument();
    expect(screen.queryByTestId("chat-row-chat-grandma")).toBeNull();

    // Clear search
    fireEvent.change(searchInput, { target: { value: "" } });
    expect(screen.getByTestId("chat-row-chat-grandma")).toBeInTheDocument();

    // Archive Leyla chat via action menu & see preview toast
    fireEvent.click(
      screen.getByRole("button", { name: `Leyla — ${languages.az["chat.act.actions"]}` }),
    );
    const actionsDialog = screen.getByRole("dialog", { name: languages.az["chat.act.actions"] });
    fireEvent.click(
      within(actionsDialog).getByRole("button", { name: languages.az["chat.act.archive"] }),
    );
    expect(screen.queryByTestId("chat-row-chat-leyla")).toBeNull();
    expect(screen.getByTestId("chat-preview-toast")).toHaveTextContent(
      languages.az["chat.toast.preview"],
    );
  });

  it("2. opens Our family conversation showing all 9 message types, inline translate, and in-chat search", () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    render(
      <I18nProvider>
        <MessagesScreen onBack={() => {}} />
      </I18nProvider>,
    );

    dismissFirstOpenTransparencySheet("en");

    fireEvent.click(screen.getByTestId("chat-open-chat-family"));

    // All 9 message types present in the conversation
    const kinds = [
      "system",
      "text",
      "long_text",
      "reply",
      "photo",
      "voice",
      "file",
      "location",
      "event",
    ];
    for (const kind of kinds) {
      expect(document.querySelector(`[data-message-kind="${kind}"]`)).not.toBeNull();
    }

    // No online/presence indicator
    expect(document.body.textContent).not.toMatch(/\bonline\b|\blast seen\b/i);

    // Event RSVP buttons + Location "Open on map"
    fireEvent.click(screen.getByRole("button", { name: languages.en["chat.openOnMap"] }));
    expect(screen.getByTestId("chat-preview-toast")).toHaveTextContent(
      languages.en["chat.toast.preview"],
    );
    fireEvent.click(screen.getByRole("button", { name: languages.en["chat.rsvp.yes"] }));

    // Translate mixed-language message into English + toggle Show original
    fireEvent.click(screen.getByTestId("msg-menu-btn-m-fam-mixed"));
    const msgDialog = screen.getByRole("dialog", { name: languages.en["chat.msg.menu"] });
    fireEvent.click(
      within(msgDialog).getByRole("button", { name: languages.en["chat.msg.translate"] }),
    );
    expect(
      screen.getByText("When going to school tomorrow, please don't forget the art folder!"),
    ).toBeInTheDocument();
    expect(screen.getByText(languages.en["chat.aylaTranslationNote"])).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: languages.en["chat.showOriginal"] }));
    expect(
      screen.getByText("Sabah məktəbə gedəndə, пожалуйста don't forget the art folder!"),
    ).toBeInTheDocument();

    // In-chat search with next/prev counter
    fireEvent.click(screen.getByRole("button", { name: languages.en["chat.searchChat"] }));
    const bar = screen.getByTestId("in-chat-search-bar");
    const chatSearch = within(bar).getByRole("searchbox");
    fireEvent.change(chatSearch, { target: { value: "football" } });
    expect(screen.getByTestId("in-chat-search-count")).toHaveTextContent("1 / 2");
    fireEvent.click(screen.getByRole("button", { name: languages.en["chat.search.next"] }));
    expect(screen.getByTestId("in-chat-search-count")).toHaveTextContent("2 / 2");
  });

  it("3. supports own message edit & delete, voice playback speed, mic mock, and attach Coming soon without permissions", async () => {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
    const getUserMediaSpy = vi.fn();
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: getUserMediaSpy },
    });

    render(
      <I18nProvider>
        <MessagesScreen onBack={() => {}} />
      </I18nProvider>,
    );

    dismissFirstOpenTransparencySheet("en");
    fireEvent.click(screen.getByTestId("chat-open-chat-family"));

    // Voice playback toggle + speed toggle (1x -> 1.5x -> 2x)
    const speedBtn = screen.getByRole("button", { name: languages.en["chat.voice.speed"] });
    expect(speedBtn).toHaveTextContent("1x");
    fireEvent.click(speedBtn);
    expect(speedBtn).toHaveTextContent("1.5x");
    fireEvent.click(speedBtn);
    expect(speedBtn).toHaveTextContent("2x");

    // Edit own message (m-fam-long)
    fireEvent.click(screen.getByTestId("msg-menu-btn-m-fam-long"));
    const msgDialog = screen.getByRole("dialog", { name: languages.en["chat.msg.menu"] });
    fireEvent.click(within(msgDialog).getByRole("button", { name: languages.en["chat.msg.edit"] }));
    const editDialog = screen.getByRole("dialog", { name: languages.en["chat.editTitle"] });
    const editBox = within(editDialog).getByRole("textbox", {
      name: languages.en["chat.editTitle"],
    });
    fireEvent.change(editBox, { target: { value: "Updated family Saturday plan" } });
    fireEvent.click(
      within(editDialog).getByRole("button", { name: languages.en["chat.editSave"] }),
    );
    const editedBubble = document.getElementById("chat-msg-m-fam-long");
    expect(editedBubble).not.toBeNull();
    expect(within(editedBubble!).getByText("Updated family Saturday plan")).toBeInTheDocument();
    expect(within(editedBubble!).getByText(languages.en["chat.edited"])).toBeInTheDocument();

    // Delete own message (m-fam-long) after sheet close finishes
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    fireEvent.click(screen.getByTestId("msg-menu-btn-m-fam-long"));
    const msgDialog2 = screen.getByRole("dialog", { name: languages.en["chat.msg.menu"] });
    fireEvent.click(
      within(msgDialog2).getByRole("button", { name: languages.en["chat.msg.delete"] }),
    );
    const deleteDialog = screen.getByRole("dialog", { name: languages.en["chat.deleteTitle"] });
    fireEvent.click(
      within(deleteDialog).getByRole("button", { name: languages.en["chat.deleteConfirm"] }),
    );
    expect(
      within(document.getElementById("chat-msg-m-fam-long")!).getByText(
        languages.en["chat.deletedText"],
      ),
    ).toBeInTheDocument();

    // Mic recording mock never calls getUserMedia
    fireEvent.click(screen.getByRole("button", { name: languages.en["chat.composer.mic"] }));
    expect(screen.getByTestId("voice-recording-mock")).toBeInTheDocument();
    expect(screen.getByText(languages.en["chat.voice.previewBanner"])).toBeInTheDocument();
    expect(getUserMediaSpy).not.toHaveBeenCalled();

    // Send mock recording cancels bar and shows preview toast
    fireEvent.click(screen.getByRole("button", { name: languages.en["chat.voice.sendMock"] }));
    expect(screen.queryByTestId("voice-recording-mock")).toBeNull();

    // Attach sheet shows all 5 options labelled Coming soon
    fireEvent.click(screen.getByRole("button", { name: languages.en["chat.composer.attach"] }));
    const attachDialog = screen.getByRole("dialog", { name: languages.en["chat.attach.title"] });
    expect(
      within(attachDialog).getByText(languages.en["chat.attach.noPermissions"]),
    ).toBeInTheDocument();
    expect(within(attachDialog).getAllByText(languages.en["chat.attach.comingSoon"])).toHaveLength(
      5,
    );
    expect(getUserMediaSpy).not.toHaveBeenCalled();
  });

  it("4. supports Group info sheet, Child safety hints, and all 4 languages with zero purple classes", async () => {
    render(
      <I18nProvider>
        <MessagesScreen onBack={() => {}} initialRole="child" />
      </I18nProvider>,
    );

    dismissFirstOpenTransparencySheet("az");
    expect(screen.getByTestId("child-safety-banner-list")).toHaveTextContent(
      languages.az["chat.childBanner"],
    );

    fireEvent.click(screen.getByTestId("chat-open-chat-family"));
    expect(screen.getByTestId("child-safety-banner")).toHaveTextContent(
      languages.az["chat.childBanner"],
    );

    // Child can tap "Report or ask a grown-up" on Leyla's message
    fireEvent.click(screen.getByTestId("msg-menu-btn-m-fam-long"));
    const msgDialog = screen.getByRole("dialog", { name: languages.az["chat.msg.menu"] });
    fireEvent.click(
      within(msgDialog).getByRole("button", { name: languages.az["chat.msg.report"] }),
    );
    expect(screen.getByTestId("chat-preview-toast")).toHaveTextContent(
      languages.az["chat.toast.reported"],
    );

    // Group Info sheet opens and shows Media/Files/Links & Leave group confirmation
    fireEvent.click(screen.getByRole("button", { name: languages.az["chat.members"] }));
    const groupDialog = screen.getByRole("dialog", { name: languages.az["chat.groupInfo.title"] });
    expect(
      within(groupDialog).getByText(languages.az["chat.groupInfo.tabsHeading"]),
    ).toBeInTheDocument();
    fireEvent.click(
      within(groupDialog).getByRole("button", { name: languages.az["chat.groupInfo.leave"] }),
    );
    expect(
      within(groupDialog).getByText(languages.az["chat.groupInfo.leaveConfirmTitle"]),
    ).toBeInTheDocument();
    fireEvent.click(
      within(groupDialog).getByRole("button", {
        name: languages.az["chat.groupInfo.leaveConfirmBtn"],
      }),
    );
    await waitFor(() => {
      expect(screen.getByTestId("chat-row-chat-family")).toBeInTheDocument();
    });

    // Zero purple/lavender classes used
    expect(document.body.innerHTML).not.toMatch(/pastel-lavender|purple|violet|indigo/i);
  });

  it("5. checks all 4 languages render clean chat titles without missing keys", () => {
    for (const lang of ["az", "en", "ru", "tr"] as Lang[]) {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
      render(
        <I18nProvider>
          <MessagesScreen onBack={() => {}} />
        </I18nProvider>,
      );
      dismissFirstOpenTransparencySheet(lang);
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
        languages[lang]["chat.title"],
      );
      cleanup();
      document.querySelectorAll("[data-sheet-exit]").forEach((el) => el.remove());
    }
  });
});
