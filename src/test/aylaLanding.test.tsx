import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, LANGUAGE_STORAGE_KEY, type Lang } from "@/i18n";
import { az } from "@/i18n/az";
import { en } from "@/i18n/en";
import { ru } from "@/i18n/ru";
import { tr } from "@/i18n/tr";
import type { AccountData } from "@/features/account/functions";
import type { AylaMessageRow } from "@/integrations/firebase/types";
import {
  AYLA_CONTINUE_WINDOW_MS,
  AYLA_IDLE_RESET_MS,
  AYLA_SESSION_GAP_MS,
  filterMessagesForSessionView,
  isSessionWithinContinueWindow,
  openSessionView,
  shouldResetToLandingOnOpen,
  splitAylaSessions,
  truncateAylaSnippet,
} from "@/features/ayla/sessions";

const mockSavedMessages: AylaMessageRow[] = [];
const clearAylaHistoryMock = vi.fn(async () => {});
const saveAylaMessageMock = vi.fn(async () => {});
const sendAylaChatTurnMock = vi.fn(async (_params?: unknown) => ({ ok: true as const }));

vi.mock("@/integrations/firebase/firebase", () => ({
  auth: {
    authStateReady: vi.fn(async () => {}),
    currentUser: {
      uid: "adult-uid",
      getIdToken: vi.fn(async () => "fake-firebase-token"),
    },
  },
}));

vi.mock("@/features/ayla/confirmAction", () => ({
  fetchAylaMessages: vi.fn(async () => [...mockSavedMessages]),
  saveAylaMessage: (...args: unknown[]) => saveAylaMessageMock(...(args as [])),
  clearAylaHistory: (...args: unknown[]) => clearAylaHistoryMock(...(args as [])),
  confirmAylaProposal: vi.fn(async () => ({ ok: true, error: null })),
  setAylaProposalStatus: vi.fn(async () => {}),
}));

vi.mock("@/features/ayla/chat", () => ({
  sendAylaChatTurn: (params: unknown) => sendAylaChatTurnMock(params),
}));

import { RealAiScreen } from "@/features/ayla/RealAiScreen";

function makeAccount(nickname: string | null = null): AccountData {
  return {
    profile: {
      id: "adult-uid",
      display_name: "Kamran Əliyev",
      language: "en",
      birthday: null,
      timezone: "Asia/Baku",
      timezone_initialized: true,
      avatar_url: null,
      family_id: "fam-1",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    family: {
      id: "fam-1",
      name: "Əliyev",
      created_by: "adult-uid",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    membership: {
      id: "mem-1",
      family_id: "fam-1",
      user_id: "adult-uid",
      display_name: "Kamran Əliyev",
      nickname,
      role: "owner",
      status: "active",
      relationship: null,
      joined_at: "2026-01-01T00:00:00Z",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    preferences: {
      user_id: "adult-uid",
      quiet_hours_start: "22:00",
      quiet_hours_end: "08:00",
      notification_settings: { family: true, reminders: true },
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    members: [],
    invitations: [],
    guardians: [],
  };
}

function makeMsg(
  id: string,
  role: "user" | "assistant",
  text: string,
  createdAtMs: number,
): AylaMessageRow {
  return {
    id,
    user_id: "adult-uid",
    role,
    text,
    proposal: null,
    safety_notice: false,
    created_at: new Date(createdAtMs).toISOString(),
  };
}

function renderAyla(
  uiProps: Partial<React.ComponentProps<typeof RealAiScreen>> = {},
  lang: Lang = "en",
) {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const account = uiProps.account ?? makeAccount();
  return {
    qc,
    ...render(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <div className="h-[800px]">
            <RealAiScreen account={account} {...uiProps} />
          </div>
        </I18nProvider>
      </QueryClientProvider>,
    ),
  };
}

describe("Ayla Stage 2 — sessions & landing", () => {
  beforeEach(() => {
    mockSavedMessages.length = 0;
    clearAylaHistoryMock.mockClear();
    saveAylaMessageMock.mockClear();
    sendAylaChatTurnMock.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
    document.querySelectorAll("[data-sheet-exit]").forEach((el) => el.remove());
  });

  it("1. Pure session helpers split on 3h gap, truncate at 40 chars, check 24h & 10m boundaries, and isolate views", () => {
    const base = Date.UTC(2026, 11, 13, 10, 0, 0);
    const secondStart = base + 60_000 + AYLA_SESSION_GAP_MS;
    const msgs: AylaMessageRow[] = [
      makeMsg(
        "m1",
        "user",
        "First session user message that is well over forty characters long",
        base,
      ),
      makeMsg("m2", "assistant", "First reply", base + 60_000),
      makeMsg("m3", "user", "Second session", secondStart),
      makeMsg("m4", "assistant", "Second reply", secondStart + 4_000),
    ];

    expect(
      splitAylaSessions([
        msgs[0]!,
        msgs[1]!,
        makeMsg("m3b", "user", "Still same session", secondStart - 1),
      ]),
    ).toHaveLength(1);

    const sessions = splitAylaSessions(msgs, "Conversation");
    expect(sessions).toHaveLength(2);
    expect(sessions[0]!.isLatest).toBe(true);
    expect(sessions[0]!.title).toBe("Second session");
    expect(sessions[1]!.isLatest).toBe(false);
    expect(Array.from(sessions[1]!.title).length).toBeLessThanOrEqual(40);
    expect(sessions[1]!.title.endsWith("…")).toBe(true);
    expect(truncateAylaSnippet("  short   text  ")).toBe("short text");

    // 24h continue window
    const latestUpdated = Date.parse(sessions[0]!.updatedAt);
    expect(
      isSessionWithinContinueWindow(sessions[0], latestUpdated + AYLA_CONTINUE_WINDOW_MS),
    ).toBe(true);
    expect(
      isSessionWithinContinueWindow(sessions[0], latestUpdated + AYLA_CONTINUE_WINDOW_MS + 1),
    ).toBe(false);

    // 10m idle reset rule
    expect(
      shouldResetToLandingOnOpen({
        prevActive: false,
        active: true,
        busy: false,
        lastInteractionMs: base,
        nowMs: base + AYLA_IDLE_RESET_MS - 1,
      }),
    ).toBe(false);
    expect(
      shouldResetToLandingOnOpen({
        prevActive: false,
        active: true,
        busy: false,
        lastInteractionMs: base,
        nowMs: base + AYLA_IDLE_RESET_MS,
      }),
    ).toBe(true);
    expect(
      shouldResetToLandingOnOpen({
        prevActive: false,
        active: true,
        busy: true,
        lastInteractionMs: base,
        nowMs: base + AYLA_IDLE_RESET_MS + 60_000,
      }),
    ).toBe(false);

    // View isolation
    const latestView = openSessionView(sessions[0]!, msgs);
    expect(filterMessagesForSessionView(msgs, latestView).map((m) => m.id)).toEqual(["m3", "m4"]);
    const olderView = openSessionView(sessions[1]!, msgs);
    expect(olderView.kind).toBe("readonly");
    expect(filterMessagesForSessionView(msgs, olderView).map((m) => m.id)).toEqual(["m1", "m2"]);
  });

  it("2. Landing shows personalized first-name/nickname greeting and 2x2 grid (read sends vs Add groceries pre-fills)", async () => {
    renderAyla({ account: makeAccount("Kami") });

    expect(screen.getByTestId("ayla-landing-greeting").textContent).toBe(
      "Hi Kami, how can I help?",
    );
    const grid = screen.getByTestId("ayla-landing-grid");
    expect(within(grid).getAllByRole("button")).toHaveLength(4);

    // Clicking "Add groceries" pre-fills composer and does NOT send
    fireEvent.click(screen.getByTestId("ayla-card-grocery"));
    const input = screen.getByLabelText(en["composer.placeholder"]) as HTMLInputElement;
    expect(input.value).toBe(en["ayla.landing.card.groceryPrompt"]);
    expect(sendAylaChatTurnMock).not.toHaveBeenCalled();

    // Clicking "Today's plan" sends immediately
    await act(async () => {
      fireEvent.click(screen.getByTestId("ayla-card-today"));
    });
    expect(sendAylaChatTurnMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: en["ayla.landing.card.todayPrompt"],
        history: [],
      }),
    );
  });

  it("3. Shows 'Continue where you left off' when <= 24h and hides it when > 24h; limits Recent chats to 5", async () => {
    const now = Date.now();
    // Build 7 sessions spaced 4 hours apart, newest 1h ago
    for (let i = 6; i >= 0; i--) {
      const ts = now - (i * 4 + 1) * 3_600_000;
      mockSavedMessages.push(
        makeMsg(`u-${i}`, "user", `Session topic number ${i}`, ts),
        makeMsg(`a-${i}`, "assistant", `Answer ${i}`, ts + 30_000),
      );
    }

    const { unmount } = renderAyla();

    const continueCard = await screen.findByTestId("ayla-continue-card");
    expect(continueCard.textContent).toContain("Session topic number 0");
    expect(screen.getAllByTestId("ayla-recent-chat-row")).toHaveLength(5);

    // Tap Continue -> restores ONLY latest session (0) interactively
    fireEvent.click(continueCard);
    expect(await screen.findByText("Answer 0")).toBeTruthy();
    expect(screen.queryByText("Answer 1")).toBeNull();
    expect(screen.getByLabelText(en["composer.placeholder"])).toBeTruthy();

    // Back returns to Landing without deleting messages
    fireEvent.click(screen.getByTestId("ayla-back-btn"));
    expect(clearAylaHistoryMock).not.toHaveBeenCalled();
    expect(await screen.findByTestId("ayla-landing-grid")).toBeTruthy();
    expect(screen.getAllByTestId("ayla-recent-chat-row")).toHaveLength(5);
    unmount();

    // Now test > 24h old session -> Continue card hidden
    mockSavedMessages.length = 0;
    const oldTs = now - 26 * 3_600_000;
    mockSavedMessages.push(
      makeMsg("old-u", "user", "Yesterday topic", oldTs),
      makeMsg("old-a", "assistant", "Yesterday reply", oldTs + 10_000),
    );
    renderAyla();
    await screen.findByTestId("ayla-recent-chats");
    expect(screen.queryByTestId("ayla-continue-card")).toBeNull();
  });

  it("4. Opening an older chat shows it read-only with 'Start a new chat', and New chat isolates recentHistory", async () => {
    const now = Date.now();
    mockSavedMessages.push(
      makeMsg("old-u", "user", "Older question", now - 8 * 3_600_000),
      makeMsg("old-a", "assistant", "Older secret context", now - 8 * 3_600_000 + 5_000),
      makeMsg("new-u", "user", "Latest question", now - 60_000),
      makeMsg("new-a", "assistant", "Latest answer", now - 30_000),
    );

    renderAyla();
    const rows = await screen.findAllByTestId("ayla-recent-chat-row");
    // rows[0] is latest, rows[1] is older
    fireEvent.click(rows[1]!);

    expect(await screen.findByText("Older secret context")).toBeTruthy();
    expect(screen.queryByText("Latest answer")).toBeNull();
    expect(screen.getByTestId("ayla-readonly-bar")).toBeTruthy();
    expect(screen.queryByLabelText(en["composer.placeholder"])).toBeNull();

    // Start a new chat -> returns to clean interactive state and sends empty history
    fireEvent.click(screen.getByTestId("ayla-readonly-new-chat"));
    const input = await screen.findByLabelText(en["composer.placeholder"]);
    fireEvent.change(input, { target: { value: "Brand new turn" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: en["composer.send"] }));
    });
    expect(sendAylaChatTurnMock).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "Brand new turn",
        history: [],
      }),
    );

    // Also test header "New chat" button when in active conversation
    expect(screen.getByTestId("ayla-new-chat-btn")).toBeTruthy();
    fireEvent.click(screen.getByTestId("ayla-new-chat-btn"));
    expect(screen.getByTestId("ayla-landing-grid")).toBeTruthy();
    expect(clearAylaHistoryMock).not.toHaveBeenCalled();
  });

  it("5. Returning to tab after 10 min inactivity resets to Landing without deleting messages", async () => {
    let fakeNow = Date.UTC(2026, 11, 13, 12, 0, 0);
    vi.spyOn(Date, "now").mockImplementation(() => fakeNow);

    const now = fakeNow;
    mockSavedMessages.push(
      makeMsg("u1", "user", "Lunch ideas", now - 60_000),
      makeMsg("a1", "assistant", "Try plov or dolma", now - 30_000),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const account = makeAccount();
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");

    const { rerender } = render(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <RealAiScreen account={account} active />
        </I18nProvider>
      </QueryClientProvider>,
    );

    // Open session
    fireEvent.click(await screen.findByTestId("ayla-continue-card"));
    expect(await screen.findByText("Try plov or dolma")).toBeTruthy();

    // Leave tab and come back 3 minutes later -> stays in conversation
    rerender(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <RealAiScreen account={account} active={false} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    fakeNow += 3 * 60_000;
    rerender(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <RealAiScreen account={account} active />
        </I18nProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByText("Try plov or dolma")).toBeTruthy();

    // Leave tab and come back 11 minutes later -> resets cleanly to Landing
    rerender(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <RealAiScreen account={account} active={false} />
        </I18nProvider>
      </QueryClientProvider>,
    );
    fakeNow += 11 * 60_000;
    rerender(
      <QueryClientProvider client={qc}>
        <I18nProvider>
          <RealAiScreen account={account} active />
        </I18nProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("ayla-landing-grid")).toBeTruthy();
    expect(clearAylaHistoryMock).not.toHaveBeenCalled();
  });

  it("6. All ayla.landing.* and ayla.session.* keys are complete and localized across az, en, ru, and tr", () => {
    const keys = Object.keys(en).filter(
      (k) => k.startsWith("ayla.landing.") || k.startsWith("ayla.session."),
    ) as Array<keyof typeof en>;
    expect(keys.length).toBeGreaterThanOrEqual(15);
    for (const key of keys) {
      expect(az[key]?.trim().length).toBeGreaterThan(0);
      expect(en[key]?.trim().length).toBeGreaterThan(0);
      expect(ru[key]?.trim().length).toBeGreaterThan(0);
      expect(tr[key]?.trim().length).toBeGreaterThan(0);
    }

    renderAyla({}, "az");
    expect(screen.getByTestId("ayla-landing-greeting").textContent).toBe(
      az["ayla.landing.greeting"].replace("{name}", "Kamran"),
    );
    expect(screen.getByText(az["ayla.landing.card.todayTitle"])).toBeTruthy();
  });
  it("keeps unsaved messages after a refetch and sends the same mixed-language history without replaying the model", async () => {
    const reply = "Əlbəttə, завтра at five, tamam!";
    const { qc } = renderAyla();
    saveAylaMessageMock
      .mockRejectedValueOnce(Error("denied"))
      .mockRejectedValueOnce(Error("offline"));
    sendAylaChatTurnMock.mockImplementationOnce(async (raw) => {
      (raw as { callbacks: { onDelta: (s: string) => void } }).callbacks.onDelta(reply);
      return { ok: true as const };
    });
    fireEvent.click(screen.getByTestId("ayla-card-today"));
    await screen.findByText(en["ayla.history.unsaved"]);
    await act(async () => {
      await qc.invalidateQueries({ queryKey: ["ayla", "messages"] });
    });
    expect(screen.getByText(reply)).toBeInTheDocument();
    expect(sendAylaChatTurnMock).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText(en["composer.placeholder"]), {
      target: { value: "Davay" },
    });
    await act(async () => fireEvent.click(screen.getByLabelText(en["composer.send"])));
    expect(sendAylaChatTurnMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        history: [
          { role: "user", text: en["ayla.landing.card.todayPrompt"] },
          { role: "assistant", text: reply },
        ],
      }),
    );
  });

  it("does not enable an old proposal or claim history was cleared after a partial failure", async () => {
    const old = makeMsg("old", "assistant", "Old suggestion", Date.now() - 5 * 3600000);
    old.proposal = {
      kind: "grocery_item",
      status: "pending",
      record_id: "r",
      data: {
        name: "Süd",
        quantity: "",
        note: "",
        category: "",
        list_id: null,
        list_name: "Groceries",
        assigned_member_id: null,
      },
    };
    mockSavedMessages.push(old, makeMsg("new", "user", "Today", Date.now()));
    renderAyla();
    const rows = await screen.findAllByTestId("ayla-recent-chat-row");
    fireEvent.click(rows[1]!);
    expect(screen.getByRole("button", { name: en["ai.action.confirm"] })).toBeDisabled();
    expect(screen.getByRole("button", { name: en["ai.action.cancel"] })).toBeDisabled();
    fireEvent.click(screen.getByTestId("ayla-history-btn"));
    fireEvent.click(await screen.findByText(en["ayla.clearHistory"]));
    clearAylaHistoryMock.mockRejectedValueOnce(Error("interrupted"));
    fireEvent.click(screen.getByText(en["acct.confirm"], { selector: "button:enabled" }));
    await screen.findByText(en["ayla.history.clearFailed"]);
    expect(screen.queryByText(en["ayla.cleared"])).toBeNull();
    fireEvent.click(screen.getByText(en["acct.confirm"], { selector: "button:enabled" }));
    await screen.findByText(en["ayla.cleared"]);
    expect(clearAylaHistoryMock).toHaveBeenCalledTimes(2);
  });
});
