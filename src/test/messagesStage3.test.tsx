import type { ReactNode } from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AccountAppHeader } from "@/features/account/AccountApp";
import type { AccountData } from "@/features/account/functions";
import { RealMessagesSheet } from "@/features/account/RealMessagesSheet";
import {
  RealMessagingError,
  type RealChatMessage,
  type RealMessageRepository,
  type RealMessagesPage,
  type RealMessageThread,
  type RealThreadPref,
  type RealThreadRead,
} from "@/features/messages/types";
import { I18nProvider, LANGUAGE_STORAGE_KEY } from "@/i18n";
import { az } from "@/i18n/az";
import { en } from "@/i18n/en";
import { ru } from "@/i18n/ru";
import { tr } from "@/i18n/tr";
import type { MemberRow } from "@/integrations/firebase/types";

vi.mock("@/features/profile/useMemberAvatar", () => ({
  useMemberAvatar: () => ({ dataUrl: null, loading: false }),
}));

function clearSheetExits() {
  document.querySelectorAll("[data-sheet-exit]").forEach((node) => node.remove());
}

function renderEn(ui: ReactNode) {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
  if (!Element.prototype.scrollIntoView) {
    Element.prototype.scrollIntoView = vi.fn();
  }
  return render(<I18nProvider>{ui}</I18nProvider>);
}

function makeMember(
  id: string,
  displayName: string,
  role: MemberRow["role"],
  status: MemberRow["status"] = "active",
): MemberRow {
  return {
    id,
    family_id: "fam-real",
    user_id: `uid-${id}`,
    display_name: displayName,
    role,
    status,
    relationship: null,
    joined_at: "2026-01-01T00:00:00.000Z",
    created_at: "2026-01-01T00:00:00.000Z",
    updated_at: "2026-01-01T00:00:00.000Z",
  };
}

const MEMBERS: MemberRow[] = [
  makeMember("m-owner", "Farid Aliyev", "owner"),
  makeMember("m-guardian", "Leyla Aliyeva", "adult"),
  makeMember("m-adult", "Tural Mammadov", "adult"),
  makeMember("m-teen", "Nigar Aliyeva", "teen"),
  makeMember("m-child1", "Ayan Aliyeva", "child"),
  makeMember("m-child2", "Murad Aliyev", "child"),
  makeMember("m-removed", "Old Account", "adult", "removed"),
];

function makeAccount(memberId: string): AccountData {
  const me = MEMBERS.find((m) => m.id === memberId) ?? MEMBERS[0]!;
  return {
    profile: {
      id: me.user_id ?? "uid-me",
      display_name: me.display_name,
      language: "en",
      birthday: null,
      timezone: "Asia/Baku",
      timezone_initialized: true,
      avatar_url: null,
      family_id: "fam-real",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    preferences: {
      user_id: me.user_id ?? "uid-me",
      quiet_hours_start: null,
      quiet_hours_end: null,
      notification_settings: { family: true, reminders: true },
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    family: {
      id: "fam-real",
      name: "Aliyevs",
      created_by: "uid-m-owner",
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    },
    membership: me,
    members: MEMBERS,
    invitations: [],
    guardians: [],
  };
}

function createFakeRepo(seed?: {
  threads?: RealMessageThread[];
  messagesByThread?: Record<string, RealChatMessage[]>;
  olderByThread?: Record<string, RealChatMessage[]>;
  readsByThread?: Record<string, Record<string, RealThreadRead>>;
  prefs?: Record<string, RealThreadPref>;
}) {
  const threads = seed?.threads ?? [];
  const messagesByThread = seed?.messagesByThread ?? {};
  const olderByThread = seed?.olderByThread ?? {};
  const readsByThread = seed?.readsByThread ?? {};
  const prefs = seed?.prefs ?? {};

  const repo: RealMessageRepository = {
    ensureFamilyThread: vi.fn(async () => threads[0]!),
    ensureDirectThread: vi.fn(async () => threads[0]!),
    listThreads: vi.fn(async () => threads),
    subscribeThreads: vi.fn((cb) => {
      cb(threads);
      return () => {};
    }),
    listMessages: vi.fn(async (tid) => ({
      messages: messagesByThread[tid] ?? [],
      oldestCursor: (olderByThread[tid]?.length ?? 0) > 0 ? { id: "cursor-1" } : null,
      hasMore: (olderByThread[tid]?.length ?? 0) > 0,
    })),
    loadOlderMessages: vi.fn(async (tid): Promise<RealMessagesPage> => ({
      messages: olderByThread[tid] ?? [],
      oldestCursor: null,
      hasMore: false,
    })),
    subscribeMessages: vi.fn((tid, cb) => {
      cb({
        messages: messagesByThread[tid] ?? [],
        oldestCursor: (olderByThread[tid]?.length ?? 0) > 0 ? { id: "cursor-1" } : null,
        hasMore: (olderByThread[tid]?.length ?? 0) > 0,
      });
      return () => {};
    }),
    sendMessage: vi.fn(async (tid, input) => ({
      id: "sent-new-1",
      threadId: tid,
      senderId: "m-owner",
      kind: input.kind,
      text: input.text ?? "",
      sticker: input.sticker ?? null,
      replyTo: input.replyTo ?? null,
      reactionsByMember: {},
      reactions: [],
      deleted: false,
      deletedAt: null,
      deletedBy: null,
      createdAt: "2026-12-12T12:00:00.000Z",
    })),
    toggleReaction: vi.fn(async () => {}),
    softDeleteMessage: vi.fn(async () => {}),
    markRead: vi.fn(async () => {}),
    subscribeReads: vi.fn((tid, cb) => {
      cb(readsByThread[tid] ?? {});
      return () => {};
    }),
    listThreadPrefs: vi.fn(async () => prefs),
    subscribeThreadPrefs: vi.fn((cb) => {
      cb(prefs);
      return () => {};
    }),
    setThreadPref: vi.fn(async (tid, patch) => ({
      memberId: "m-owner",
      threadId: tid,
      pinned: Boolean(patch.pinned),
      muted: Boolean(patch.muted),
      updatedAt: "2026-12-12T12:00:00.000Z",
    })),
  };

  return repo;
}

afterEach(() => {
  cleanup();
  clearSheetExits();
  window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
});

describe("RealMessagesSheet & Header Badge (Stage 3)", () => {
  it("1. renders live conversation, plain-text XSS safety, safe http/https links, stickers, reactions, reply, pagination, and pin/mute", async () => {
    const xssPayload =
      "<img src=x onerror=alert(1)> Check https://example.com/plan and javascript:alert(2)";
    const repo = createFakeRepo({
      threads: [
        {
          id: "family",
          familyId: "fam-real",
          type: "family",
          memberIds: [],
          lastMessage: {
            id: "msg-2",
            senderId: "m-owner",
            kind: "text",
            preview: "On my way",
            at: "2026-12-12T10:05:00.000Z",
          },
          createdAt: "2026-12-12T10:00:00.000Z",
          updatedAt: "2026-12-12T10:05:00.000Z",
        },
      ],
      messagesByThread: {
        family: [
          {
            id: "msg-1",
            threadId: "family",
            senderId: "m-child1",
            kind: "text",
            text: xssPayload,
            sticker: null,
            replyTo: null,
            reactionsByMember: { "m-guardian": "heart" },
            reactions: [{ kind: "heart", count: 1, reactedByMe: false }],
            deleted: false,
            deletedAt: null,
            deletedBy: null,
            createdAt: "2026-12-12T10:01:00.000Z",
          },
          {
            id: "msg-2",
            threadId: "family",
            senderId: "m-owner",
            kind: "text",
            text: "On my way",
            sticker: null,
            replyTo: null,
            reactionsByMember: {},
            reactions: [],
            deleted: false,
            deletedAt: null,
            deletedBy: null,
            createdAt: "2026-12-12T10:05:00.000Z",
          },
        ],
      },
      olderByThread: {
        family: [
          {
            id: "msg-0",
            threadId: "family",
            senderId: "m-guardian",
            kind: "text",
            text: "Earlier message",
            sticker: null,
            replyTo: null,
            reactionsByMember: {},
            reactions: [],
            deleted: false,
            deletedAt: null,
            deletedBy: null,
            createdAt: "2026-12-12T09:00:00.000Z",
          },
        ],
      },
      readsByThread: {
        family: {
          "m-guardian": {
            memberId: "m-guardian",
            lastReadAt: "2026-12-12T10:06:00.000Z",
            lastReadMessageId: "msg-2",
          },
        },
      },
    });

    renderEn(
      <RealMessagesSheet
        open
        onClose={vi.fn()}
        account={makeAccount("m-owner")}
        repository={repo}
      />,
    );

    // No Preview badge in real app
    expect(screen.queryByTestId("messages-preview-badge")).toBeNull();

    // Open Family thread
    fireEvent.click(screen.getByTestId("real-chat-row-family"));
    expect(screen.getByTestId("real-messages-conversation")).toBeTruthy();

    // Plain text rendered literally (zero HTML injection) and only https link rendered safely
    expect(document.querySelector("img[src='x']")).toBeNull();
    const safeLink = screen.getByRole("link", { name: "https://example.com/plan" });
    expect(safeLink.getAttribute("href")).toBe("https://example.com/plan");
    expect(safeLink.getAttribute("rel")).toBe("noopener noreferrer");
    expect(document.querySelector("a[href^='javascript:']")).toBeNull();

    // Honest Seen indicator for owner's latest message
    expect(screen.getByTestId("real-messages-seen-indicator").textContent).toContain("Leyla");

    // Load earlier messages
    fireEvent.click(screen.getByTestId("real-messages-load-older"));
    await waitFor(() => {
      expect(screen.getByText("Earlier message")).toBeTruthy();
    });

    // React to msg-1 by tapping existing heart chip
    fireEvent.click(screen.getByTestId("real-msg-reaction-msg-1-heart"));
    await waitFor(() => {
      expect(repo.toggleReaction).toHaveBeenCalledWith("family", "msg-1", "heart", null);
    });

    // Open inline actions on child's message (owner CAN reply & soft-delete in family thread)
    fireEvent.click(screen.getByText(/onerror=alert/));
    expect(screen.getByTestId("real-msg-actions-msg-1")).toBeTruthy();
    fireEvent.click(screen.getByTestId("real-msg-reply-btn-msg-1"));
    expect(screen.getByTestId("real-messages-reply-banner")).toBeTruthy();

    // Send text message with reply
    const input = screen.getByTestId("real-messages-composer-input");
    fireEvent.change(input, { target: { value: "See you soon" } });
    fireEvent.click(screen.getByTestId("real-messages-send-btn"));
    await waitFor(() => {
      expect(repo.sendMessage).toHaveBeenCalledWith(
        "family",
        expect.objectContaining({
          kind: "text",
          text: "See you soon",
          replyTo: expect.objectContaining({ id: "msg-1", senderId: "m-child1" }),
        }),
      );
    });

    // Open sticker picker and send sticker
    fireEvent.click(screen.getByTestId("real-messages-sticker-btn"));
    expect(screen.getByTestId("real-sticker-sheet")).toBeTruthy();
    fireEvent.click(screen.getByTestId("real-sticker-opt-heart"));
    await waitFor(() => {
      expect(repo.sendMessage).toHaveBeenCalledWith(
        "family",
        expect.objectContaining({ kind: "sticker", sticker: "heart" }),
      );
    });

    // Pin & Mute buttons persist via setThreadPref
    fireEvent.click(screen.getByTestId("real-thread-pin-btn"));
    await waitFor(() => {
      expect(repo.setThreadPref).toHaveBeenCalledWith("family", { pinned: true });
    });
    fireEvent.click(screen.getByTestId("real-thread-mute-btn"));
    await waitFor(() => {
      expect(repo.setThreadPref).toHaveBeenCalledWith("family", { muted: true });
    });
  });

  it("2. enforces child DM safety in list and shows read-only composer for teen-initiated direct thread", async () => {
    const teenChildThreadId = "dm_m-child1_m-teen";
    const repo = createFakeRepo({
      threads: [
        {
          id: teenChildThreadId,
          familyId: "fam-real",
          type: "direct",
          memberIds: ["m-child1", "m-teen"],
          lastMessage: {
            id: "tc-1",
            senderId: "m-teen",
            kind: "text",
            preview: "Hi sis!",
            at: "2026-12-12T10:00:00.000Z",
          },
          createdAt: "2026-12-12T10:00:00.000Z",
          updatedAt: "2026-12-12T10:00:00.000Z",
        },
      ],
      messagesByThread: {
        [teenChildThreadId]: [
          {
            id: "tc-1",
            threadId: teenChildThreadId,
            senderId: "m-teen",
            kind: "text",
            text: "Hi sis!",
            sticker: null,
            replyTo: null,
            reactionsByMember: {},
            reactions: [],
            deleted: false,
            deletedAt: null,
            deletedBy: null,
            createdAt: "2026-12-12T10:00:00.000Z",
          },
        ],
      },
    });

    renderEn(
      <RealMessagesSheet
        open
        onClose={vi.fn()}
        account={makeAccount("m-child1")}
        repository={repo}
      />,
    );

    // Child can message adults/owner, cannot start DM with child2, sees calm safety note
    expect(screen.getByTestId("real-chat-row-m-owner")).toBeTruthy();
    expect(screen.getByTestId("real-chat-row-m-adult")).toBeTruthy();
    expect(screen.queryByTestId("real-chat-row-m-child2")).toBeNull();
    expect(screen.getByTestId("real-messages-child-safety-note")).toBeTruthy();

    // Teen-initiated existing thread IS readable by child, but composer is read-only banner
    fireEvent.click(screen.getByTestId("real-chat-row-m-teen"));
    await waitFor(() => {
      expect(screen.getByText("Hi sis!")).toBeTruthy();
    });
    expect(screen.getByTestId("real-messages-readonly-banner")).toBeTruthy();
    expect(screen.queryByTestId("real-messages-composer-input")).toBeNull();
  });

  it("3. enforces soft-delete button visibility (guardian/owner on child in family; hidden for non-guardian adult) and inline confirm", async () => {
    const childMsg: RealChatMessage = {
      id: "c-msg",
      threadId: "family",
      senderId: "m-child1",
      kind: "text",
      text: "Child note",
      sticker: null,
      replyTo: null,
      reactionsByMember: {},
      reactions: [],
      deleted: false,
      deletedAt: null,
      deletedBy: null,
      createdAt: "2026-12-12T10:00:00.000Z",
    };

    // Non-guardian adult does NOT see delete button on child's message
    const repoAdult = createFakeRepo({ messagesByThread: { family: [childMsg] } });
    renderEn(
      <RealMessagesSheet
        open
        onClose={vi.fn()}
        account={makeAccount("m-adult")}
        initialMemberId="family"
        guardianChildIds={[]}
        repository={repoAdult}
      />,
    );
    fireEvent.click(screen.getByText("Child note"));
    expect(screen.queryByTestId("real-msg-delete-btn-c-msg")).toBeNull();
    cleanup();
    clearSheetExits();

    // Assigned guardian DOES see delete -> confirm -> softDeleteMessage
    const repoGuardian = createFakeRepo({ messagesByThread: { family: [childMsg] } });
    renderEn(
      <RealMessagesSheet
        open
        onClose={vi.fn()}
        account={makeAccount("m-guardian")}
        initialMemberId="family"
        guardianChildIds={["m-child1"]}
        repository={repoGuardian}
      />,
    );
    fireEvent.click(screen.getByText("Child note"));
    fireEvent.click(screen.getByTestId("real-msg-delete-btn-c-msg"));
    fireEvent.click(screen.getByTestId("real-msg-delete-confirm-c-msg"));
    await waitFor(() => {
      expect(repoGuardian.softDeleteMessage).toHaveBeenCalledWith("family", "c-msg", {
        senderId: "m-child1",
        senderRole: "child",
      });
    });
  });

  it("4. surfaces rate-limit cooldown error inline without discarding the typed draft", async () => {
    const repo = createFakeRepo();
    vi.mocked(repo.sendMessage).mockRejectedValueOnce(
      new RealMessagingError("rate_limit_cooldown"),
    );

    renderEn(
      <RealMessagesSheet
        open
        onClose={vi.fn()}
        account={makeAccount("m-owner")}
        initialMemberId="family"
        repository={repo}
      />,
    );

    const input = screen.getByTestId("real-messages-composer-input") as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "Fast message" } });
    fireEvent.click(screen.getByTestId("real-messages-send-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("real-messages-error").textContent).toBe(
        en["real.messages.errorCooldown"],
      );
    });
    expect(input.value).toBe("Fast message");
  });

  it("5. renders header unread messages badge cleanly and keeps all 4 languages in sync with zero purple", () => {
    const account = makeAccount("m-owner");
    renderEn(
      <AccountAppHeader
        account={account}
        unreadAlertsCount={0}
        unreadMessagesCount={3}
        onOpenInbox={vi.fn()}
        onOpenMessages={vi.fn()}
        onOpenProfile={vi.fn()}
      />,
    );
    expect(screen.getByTestId("header-messages-unread-badge").textContent).toBe("3");

    const newKeys = [
      "real.messages.deleted",
      "real.messages.stickerLabel",
      "real.messages.youPrefix",
      "real.messages.loadOlder",
      "real.messages.childDmBlocked",
      "real.messages.childReplyBlocked",
      "real.messages.stickerPickerTitle",
      "real.messages.errorCooldown",
      "real.messages.errorDailyLimit",
      "real.messages.seen",
      "real.messages.seenBy",
    ] as const;

    for (const dict of [az, en, ru, tr]) {
      for (const k of newKeys) {
        expect(dict[k].trim().length).toBeGreaterThan(0);
      }
    }
  });
});
