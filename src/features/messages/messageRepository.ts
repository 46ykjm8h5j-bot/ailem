/**
 * Message Repository Interface & In-Memory Demo Implementation
 *
 * ARCHITECTURAL CONTRACT:
 * All messaging UI components interact exclusively through this typed interface.
 * The current in-memory demo uses local state and sample data.
 * To wire to Firebase Firestore later:
 *   - Implement `MessageRepository` against Firestore collections (`families/{familyId}/threads` and `.../messages`).
 *   - Swap the default repository instance or provider.
 *   - Do NOT touch or rewire the UI components.
 */

import type {
  ChatMessageItem,
  ChatMessageKind,
  ChatReactionCount,
  ChatReactionKind,
} from "@/lib/messagesPreview";
import { createPreviewTextMessage, toggleMessageReaction } from "@/lib/messagesPreview";
import * as sample from "@/lib/sampleData";
import type { SampleChatThread } from "@/lib/sampleData";

export interface SendMessagePayload {
  kind: ChatMessageKind;
  text?: string;
  stickerName?: string;
  replyToId?: string;
  photoUrl?: string;
  photoTitle?: string;
  voiceDurationSec?: number;
  voiceHeights?: number[];
  locationTitle?: string;
  locationSub?: string;
  fileName?: string;
  fileMeta?: string;
}

export interface MessageRepository {
  /** Return all visible family threads */
  listThreads(): Promise<SampleChatThread[]>;

  /** Return all messages in a thread in chronological order */
  listMessages(threadId: string): Promise<ChatMessageItem[]>;

  /** Send a message (text, sticker, voice note, photo, etc.) */
  sendMessage(
    threadId: string,
    payload: SendMessagePayload,
    senderId: string,
  ): Promise<ChatMessageItem>;

  /** Mark all unread messages in thread as read */
  markRead(threadId: string): Promise<void>;

  /** Toggle reaction on a message */
  react(
    threadId: string,
    messageId: string,
    reaction: ChatReactionKind,
  ): Promise<ChatReactionCount[]>;

  /** Edit text of sender's own message */
  editMessage?(
    threadId: string,
    messageId: string,
    newText: string,
    senderId: string,
  ): Promise<void>;

  /** Delete sender's own message */
  deleteMessage?(threadId: string, messageId: string, senderId: string): Promise<void>;
}

/**
 * In-memory demo repository seeded from sample data.
 * Clearly marked as Demo: holds state in memory for the session.
 */
export class InMemoryDemoMessageRepository implements MessageRepository {
  private threads: SampleChatThread[];
  private messagesByThread: Record<string, ChatMessageItem[]>;

  constructor() {
    this.threads = [...sample.chatThreads];
    this.messagesByThread = {};

    // Seed messages from sampleData
    for (const thread of sample.chatThreads) {
      const rawList = sample.chatMessagesByThread[thread.id] ?? [];
      this.messagesByThread[thread.id] = rawList.map((raw) => ({
        id: raw.id,
        chatId: raw.chatId,
        senderId: raw.senderId,
        kind: raw.kind,
        day: raw.day,
        time: raw.time,
        text: raw.rawText ?? "",
        replyToId: raw.replyToId,
        status: raw.status,
        edited: raw.edited,
        deleted: raw.deleted,
        reactions: [...raw.reactions],
        voiceDurationSec: raw.voiceDurationSec,
        voiceHeights: raw.voiceHeights ? [...raw.voiceHeights] : undefined,
        locationTitle: raw.locationTitleKey,
        locationSub: raw.locationSubKey,
        eventTitle: raw.eventTitleKey,
        eventTime: raw.eventTimeKey,
        rsvp: raw.rsvp,
        seenByNames: raw.seenByNames ? [...raw.seenByNames] : undefined,
        photoTitle: raw.photoTitleKey,
      }));
    }
  }

  async listThreads(): Promise<SampleChatThread[]> {
    return Promise.resolve([...this.threads]);
  }

  async listMessages(threadId: string): Promise<ChatMessageItem[]> {
    const list = this.messagesByThread[threadId] ?? [];
    return Promise.resolve([...list]);
  }

  async sendMessage(
    threadId: string,
    payload: SendMessagePayload,
    senderId: string,
  ): Promise<ChatMessageItem> {
    const threadMessages = this.messagesByThread[threadId] ?? [];
    const now = new Date();
    const timeStr = `${now.getHours().toString().padStart(2, "0")}:${now
      .getMinutes()
      .toString()
      .padStart(2, "0")}`;

    const newMsg: ChatMessageItem = {
      id: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      chatId: threadId,
      senderId,
      kind: payload.kind,
      day: "today",
      time: timeStr,
      text: (payload.text ?? "").trim(),
      replyToId: payload.replyToId,
      // Honest rule: receipt status included so checks can render
      status: "sent",
      reactions: [],
      stickerName: payload.stickerName,
      photoTitle: payload.photoTitle,
      photoUrl: payload.photoUrl,
      voiceDurationSec: payload.voiceDurationSec,
      voiceHeights: payload.voiceHeights,
      locationTitle: payload.locationTitle,
      locationSub: payload.locationSub,
      fileName: payload.fileName,
      fileMeta: payload.fileMeta,
    };

    threadMessages.push(newMsg);
    this.messagesByThread[threadId] = threadMessages;

    // Update thread last preview
    const threadIdx = this.threads.findIndex((th) => th.id === threadId);
    if (threadIdx >= 0) {
      const th = this.threads[threadIdx]!;
      this.threads[threadIdx] = {
        ...th,
        lastTime: timeStr,
        lastPreviewKind:
          payload.kind === "voice"
            ? "voice"
            : payload.kind === "photo"
              ? "photo"
              : payload.kind === "event"
                ? "event"
                : "text",
      };
    }

    return Promise.resolve({ ...newMsg });
  }

  async markRead(threadId: string): Promise<void> {
    const thread = this.threads.find((th) => th.id === threadId);
    if (thread) {
      thread.initialUnreadCount = 0;
    }
    return Promise.resolve();
  }

  async react(
    threadId: string,
    messageId: string,
    reaction: ChatReactionKind,
  ): Promise<ChatReactionCount[]> {
    const threadMessages = this.messagesByThread[threadId] ?? [];
    const msg = threadMessages.find((m) => m.id === messageId);
    if (!msg) return Promise.resolve([]);

    msg.reactions = toggleMessageReaction(msg.reactions, reaction);
    return Promise.resolve([...msg.reactions]);
  }

  async editMessage(
    threadId: string,
    messageId: string,
    newText: string,
    senderId: string,
  ): Promise<void> {
    const threadMessages = this.messagesByThread[threadId] ?? [];
    const msg = threadMessages.find((m) => m.id === messageId);
    if (msg && msg.senderId === senderId && !msg.deleted) {
      msg.text = newText.trim();
      msg.edited = true;
    }
    return Promise.resolve();
  }

  async deleteMessage(threadId: string, messageId: string, senderId: string): Promise<void> {
    const threadMessages = this.messagesByThread[threadId] ?? [];
    const msg = threadMessages.find((m) => m.id === messageId);
    if (msg && msg.senderId === senderId) {
      msg.deleted = true;
      msg.reactions = [];
    }
    return Promise.resolve();
  }
}

/** Singleton instance of demo in-memory repository for application preview */
export const demoMessageRepository = new InMemoryDemoMessageRepository();
