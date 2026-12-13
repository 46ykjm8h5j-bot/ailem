import type { AylaMessageRow, Lang } from "@/integrations/firebase/types";

export const AYLA_IDLE_RESET_MS = 10 * 60_000;
export const AYLA_SESSION_GAP_MS = 3 * 60 * 60_000;
export const AYLA_CONTINUE_WINDOW_MS = 24 * 60 * 60_000;
export const AYLA_RECENT_CHATS_LIMIT = 5;
export const AYLA_SNIPPET_MAX_CHARS = 40;

export interface AylaSession {
  id: string;
  title: string;
  lastUserSnippet: string;
  startedAt: string;
  updatedAt: string;
  messageCount: number;
  messageIds: string[];
  firstCreatedAt: string;
  lastCreatedAt: string;
  isLatest: boolean;
}

export type AylaSessionView =
  | { kind: "landing" }
  | { kind: "active_new"; excludedIds: ReadonlySet<string> }
  | { kind: "latest"; excludedIds: ReadonlySet<string> }
  | { kind: "readonly"; messageIds: ReadonlySet<string> };

export function truncateAylaSnippet(
  text: string,
  maxChars: number = AYLA_SNIPPET_MAX_CHARS,
): string {
  const collapsed = text.replace(/\s+/g, " ").trim();
  if (!collapsed) return "";
  const chars = Array.from(collapsed);
  if (chars.length <= maxChars) return collapsed;
  return `${chars
    .slice(0, Math.max(1, maxChars - 1))
    .join("")
    .trimEnd()}…`;
}

export function splitAylaSessions(messages: AylaMessageRow[], fallbackTitle = ""): AylaSession[] {
  if (messages.length === 0) return [];

  const sorted = messages
    .map((m, idx) => ({ m, idx, ms: Date.parse(m.created_at) }))
    .sort((a, b) => {
      if (Number.isNaN(a.ms) || Number.isNaN(b.ms)) return a.idx - b.idx;
      if (a.ms !== b.ms) return a.ms - b.ms;
      return a.idx - b.idx;
    });

  const groups: AylaMessageRow[][] = [];
  let current: AylaMessageRow[] = [];
  let prevMs = Number.NaN;

  for (const item of sorted) {
    if (
      current.length > 0 &&
      !Number.isNaN(item.ms) &&
      !Number.isNaN(prevMs) &&
      item.ms - prevMs >= AYLA_SESSION_GAP_MS
    ) {
      groups.push(current);
      current = [item.m];
    } else {
      current.push(item.m);
    }
    prevMs = item.ms;
  }
  if (current.length > 0) {
    groups.push(current);
  }

  const sessions: AylaSession[] = groups.map((group, idx) => {
    const first = group[0]!;
    const last = group[group.length - 1]!;
    const firstUser = group.find((m) => m.role === "user" && m.text.trim().length > 0);
    const reversedUser = [...group]
      .reverse()
      .find((m) => m.role === "user" && m.text.trim().length > 0);
    const anyTextMsg = group.find((m) => m.text.trim().length > 0);

    const rawTitle = firstUser?.text || anyTextMsg?.text || fallbackTitle;
    const rawLastUser = reversedUser?.text || rawTitle;

    return {
      id: `session-${first.id}`,
      title: truncateAylaSnippet(rawTitle),
      lastUserSnippet: truncateAylaSnippet(rawLastUser),
      startedAt: first.created_at,
      updatedAt: last.created_at,
      messageCount: group.length,
      messageIds: group.map((m) => m.id),
      firstCreatedAt: first.created_at,
      lastCreatedAt: last.created_at,
      isLatest: idx === groups.length - 1,
    };
  });

  return sessions.reverse();
}

export function openSessionView(
  session: AylaSession,
  allMessages: AylaMessageRow[],
): AylaSessionView {
  const sessionIdSet = new Set(session.messageIds);
  if (session.isLatest) {
    const excludedIds = new Set(
      allMessages.filter((m) => !sessionIdSet.has(m.id)).map((m) => m.id),
    );
    return { kind: "latest", excludedIds };
  }
  return { kind: "readonly", messageIds: sessionIdSet };
}

export function filterMessagesForSessionView(
  savedMessages: AylaMessageRow[],
  view: AylaSessionView,
): AylaMessageRow[] {
  if (view.kind === "landing") return [];
  if (view.kind === "active_new" || view.kind === "latest") {
    return savedMessages.filter((m) => !view.excludedIds.has(m.id));
  }
  return savedMessages.filter((m) => view.messageIds.has(m.id));
}

export function isSessionWithinContinueWindow(
  session: AylaSession | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!session) return false;
  const updatedMs = Date.parse(session.updatedAt);
  if (Number.isNaN(updatedMs)) return false;
  return nowMs - updatedMs <= AYLA_CONTINUE_WINDOW_MS;
}

export function shouldResetToLandingOnOpen({
  prevActive,
  active,
  busy,
  lastInteractionMs,
  nowMs = Date.now(),
}: {
  prevActive: boolean;
  active: boolean;
  busy: boolean;
  lastInteractionMs: number;
  nowMs?: number;
}): boolean {
  if (prevActive || !active || busy) return false;
  if (!Number.isFinite(lastInteractionMs) || lastInteractionMs <= 0) return false;
  return nowMs - lastInteractionMs >= AYLA_IDLE_RESET_MS;
}

const LOCALE_BY_LANG: Record<Lang, string> = {
  az: "az-Latn-AZ",
  en: "en-US",
  ru: "ru-RU",
  tr: "tr-TR",
};

export function formatAylaSessionDate(iso: string, lang: Lang, nowMs: number = Date.now()): string {
  const targetMs = Date.parse(iso);
  if (Number.isNaN(targetMs)) return "";

  const locale = LOCALE_BY_LANG[lang] ?? "en-US";
  const diffMs = Math.max(0, nowMs - targetMs);
  const diffMin = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMs / 3_600_000);

  if (typeof Intl !== "undefined" && typeof Intl.RelativeTimeFormat === "function") {
    const rtf = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
    if (diffMin < 1) return rtf.format(0, "minute");
    if (diffMin < 60) return rtf.format(-diffMin, "minute");
    if (diffHours < 24) return rtf.format(-diffHours, "hour");
  }

  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
  }).format(new Date(targetMs));
}
