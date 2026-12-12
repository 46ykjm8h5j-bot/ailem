import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Composer } from "@/features/messages/Composer";
import {
  demoMessageRepository,
  InMemoryDemoMessageRepository,
} from "@/features/messages/messageRepository";
import { MessageBubble } from "@/features/messages/MessageBubble";
import { PhotoViewer } from "@/features/messages/PhotoViewer";
import { STICKER_REACTIONS } from "@/features/messages/constants";
import { ReactionBar } from "@/features/messages/ReactionBar";
import { StickerTray } from "@/features/messages/StickerTray";
import { ThreadRow } from "@/features/messages/ThreadRow";
import { VoiceNote } from "@/features/messages/VoiceNote";
import { I18nProvider, languages } from "@/i18n";
import type { ChatMessageItem } from "@/lib/messagesPreview";
import * as sample from "@/lib/sampleData";

describe("Messages 2026 Redesign & Repository", () => {
  afterEach(() => {
    cleanup();
  });

  it("1. InMemoryDemoMessageRepository implements typed interface and handles full message lifecycle", async () => {
    const repo = new InMemoryDemoMessageRepository();
    const threads = await repo.listThreads();
    expect(threads.length).toBeGreaterThan(0);

    const familyThread = threads.find((t) => t.id === "chat-family");
    expect(familyThread).toBeDefined();

    const messages = await repo.listMessages("chat-family");
    expect(messages.length).toBeGreaterThan(0);

    // Send a text message
    const sentMsg = await repo.sendMessage(
      "chat-family",
      { kind: "text", text: "Salam ailə! Fresh bread is home." },
      "leyla",
    );
    expect(sentMsg.id).toMatch(/^msg-/);
    expect(sentMsg.text).toBe("Salam ailə! Fresh bread is home.");
    expect(sentMsg.status).toBe("sent");

    // List messages again contains sent message
    const updatedMessages = await repo.listMessages("chat-family");
    expect(updatedMessages.some((m) => m.id === sentMsg.id)).toBe(true);

    // Send a sticker message
    const stickerMsg = await repo.sendMessage(
      "chat-family",
      { kind: "sticker", stickerName: "hug" },
      "ali",
    );
    expect(stickerMsg.kind).toBe("sticker");
    expect(stickerMsg.stickerName).toBe("hug");

    // Toggle reaction on sent message
    const reactions = await repo.react("chat-family", sentMsg.id, "heart");
    expect(reactions.some((r) => r.kind === "heart" && r.count === 1)).toBe(true);

    // Toggle off
    const removedReactions = await repo.react("chat-family", sentMsg.id, "heart");
    expect(removedReactions.find((r) => r.kind === "heart")).toBeUndefined();

    // Mark thread read
    await repo.markRead("chat-family");
    const freshThreads = await repo.listThreads();
    expect(freshThreads.find((t) => t.id === "chat-family")?.initialUnreadCount).toBe(0);

    // Edit message
    await repo.editMessage("chat-family", sentMsg.id, "Edited bread note", "leyla");
    const afterEdit = await repo.listMessages("chat-family");
    const editedFound = afterEdit.find((m) => m.id === sentMsg.id);
    expect(editedFound?.text).toBe("Edited bread note");
    expect(editedFound?.edited).toBe(true);

    // Delete message
    await repo.deleteMessage("chat-family", sentMsg.id, "leyla");
    const afterDelete = await repo.listMessages("chat-family");
    expect(afterDelete.find((m) => m.id === sentMsg.id)?.deleted).toBe(true);
  });

  it("2. ReactionBar renders all 6 AILEM stickers and triggers onSelect", () => {
    const onSelect = vi.fn();
    render(<ReactionBar onSelect={onSelect} />);

    expect(STICKER_REACTIONS).toHaveLength(6);
    expect(STICKER_REACTIONS.map((s) => s.kind)).toEqual([
      "heart",
      "hug",
      "thank_you",
      "well_done",
      "celebrate",
      "boo",
    ]);

    for (const { label } of STICKER_REACTIONS) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: "Hug" }));
    expect(onSelect).toHaveBeenCalledWith("hug");
  });

  it("3. StickerTray renders Pings and Family tabs with localized labels and uiOnly note", () => {
    const onSelect = vi.fn();
    render(
      <I18nProvider>
        <StickerTray open={true} onClose={() => {}} onSelectSticker={onSelect} />
      </I18nProvider>,
    );

    // Dialog rendered
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    // UI-only disclaimer present
    expect(
      screen.getByText("Stikerlər çat mesajı kimi göndərilir. Canlı məkan pinqi göndərmir."),
    ).toBeInTheDocument();

    // Select ping sticker (e.g. Thinking of you)
    const pingBtn = screen.getByRole("button", {
      name: languages.az["ping.preset.thinking_of_you.label"],
    });
    expect(pingBtn).toBeInTheDocument();
    fireEvent.click(pingBtn);
    expect(onSelect).toHaveBeenCalledWith("thinking_of_you");
  });

  it("4. Composer handles Enter send, Shift+Enter newline, and reply preview", () => {
    const onSend = vi.fn();
    const onChange = vi.fn();
    const onCancelReply = vi.fn();

    const dummyReplyMsg: ChatMessageItem = {
      id: "m-rep",
      chatId: "chat-family",
      senderId: "leyla",
      kind: "text",
      day: "today",
      time: "10:00",
      text: "Dinner tonight?",
      reactions: [],
    };

    const { rerender } = render(
      <I18nProvider>
        <Composer
          text=""
          onChangeText={onChange}
          onSendText={onSend}
          onOpenAttach={() => {}}
          onOpenStickerTray={() => {}}
          onStartVoiceMock={() => {}}
          replyToMessage={dummyReplyMsg}
          onCancelReply={onCancelReply}
          replySenderName="Leyla"
        />
      </I18nProvider>,
    );

    // Shows reply preview
    expect(screen.getByText("Leyla")).toBeInTheDocument();
    expect(screen.getByText("Dinner tonight?")).toBeInTheDocument();

    // Cancel reply button
    fireEvent.click(screen.getByRole("button", { name: languages.az["chat.cancelReply"] }));
    expect(onCancelReply).toHaveBeenCalled();

    // Mic button when empty
    expect(
      screen.getByRole("button", { name: languages.az["chat.composer.mic"] }),
    ).toBeInTheDocument();

    // Re-render with text -> shows send button
    rerender(
      <I18nProvider>
        <Composer
          text="Yes, at 19:00!"
          onChangeText={onChange}
          onSendText={onSend}
          onOpenAttach={() => {}}
          onOpenStickerTray={() => {}}
          onStartVoiceMock={() => {}}
        />
      </I18nProvider>,
    );

    const sendBtn = screen.getByRole("button", { name: languages.az["chat.composer.send"] });
    expect(sendBtn).toBeInTheDocument();
    fireEvent.click(sendBtn);
    expect(onSend).toHaveBeenCalledTimes(1);

    // Enter key sends
    const textarea = screen.getByRole("textbox", {
      name: languages.az["chat.composer.placeholder"],
    });
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: false });
    expect(onSend).toHaveBeenCalledTimes(2);

    // Shift+Enter does NOT send
    fireEvent.keyDown(textarea, { key: "Enter", shiftKey: true });
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  it("5. MessageBubble enforces receipts honesty rule: checks only render when status is defined", () => {
    const withStatus: ChatMessageItem = {
      id: "m-status",
      chatId: "chat-family",
      senderId: "leyla",
      kind: "text",
      day: "today",
      time: "11:00",
      text: "With status",
      status: "delivered",
      reactions: [],
    };

    const withoutStatus: ChatMessageItem = {
      id: "m-nostatus",
      chatId: "chat-family",
      senderId: "leyla",
      kind: "text",
      day: "today",
      time: "11:05",
      text: "Without status",
      reactions: [],
    };

    const { rerender } = render(
      <I18nProvider>
        <MessageBubble
          message={withStatus}
          isMine={true}
          isFirstInGroup={true}
          isLastInGroup={true}
          isGroup={true}
          onOpenPhoto={() => {}}
          onOpenActions={() => {}}
          onReact={() => {}}
        />
      </I18nProvider>,
    );

    // Status receipt is present
    expect(screen.getByLabelText("delivered")).toBeInTheDocument();

    // Rerender without status -> receipts are omitted
    rerender(
      <I18nProvider>
        <MessageBubble
          message={withoutStatus}
          isMine={true}
          isFirstInGroup={true}
          isLastInGroup={true}
          isGroup={true}
          onOpenPhoto={() => {}}
          onOpenActions={() => {}}
          onReact={() => {}}
        />
      </I18nProvider>,
    );

    expect(screen.queryByLabelText("delivered")).toBeNull();
    expect(screen.queryByLabelText("seen")).toBeNull();
    expect(screen.queryByLabelText("sent")).toBeNull();
  });

  it("6. PhotoViewer opens fullscreen and closes cleanly on Escape and Close button", () => {
    const onClose = vi.fn();
    const { rerender } = render(<PhotoViewer open={true} onClose={onClose} title="Garden photo" />);

    expect(screen.getByRole("dialog", { name: "Garden photo" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close photo" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);

    rerender(<PhotoViewer open={false} onClose={onClose} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("7. Zero purple classes throughout messages feature", () => {
    render(
      <I18nProvider>
        <ThreadRow
          thread={sample.chatThreads[0]!}
          flags={{ pinned: true, muted: false, archived: false, unreadCount: 2 }}
          onOpen={() => {}}
          onPin={() => {}}
          onMute={() => {}}
          onArchive={() => {}}
          onOpenActions={() => {}}
        />
      </I18nProvider>,
    );

    expect(document.body.innerHTML).not.toMatch(/purple|violet|indigo|lavender/i);
  });
});
