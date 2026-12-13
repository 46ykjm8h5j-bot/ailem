import { useEffect, useMemo, useState } from "react";
import { BellOff, Pin, Search, X } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { IconButton } from "@/components/ailem/primitives";
import type { AccountData } from "@/features/account/functions";
import { canDirectMessage, makeDirectThreadId } from "@/features/messages/messagingLogic";
import {
  RealConversationView,
  type ConversationAvatarInfo,
} from "@/features/messages/RealConversationView";
import type { RealMessageRepository, RealMessageThread } from "@/features/messages/types";
import { useFamilyMessages, type FamilyMessagesState } from "@/features/messages/useFamilyMessages";
import { resolveMemberAvatarProps } from "@/features/profile/firebaseRepository";
import { MemberAvatar } from "@/features/profile/MemberAvatar";
import type { MapColor } from "@/features/profile/types";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import type { MemberRow } from "@/integrations/firebase/types";

const MEMBER_COLORS: readonly MapColor[] = ["mint", "sky", "coral", "amber", "forest", "rose"];
const EMPTY_IDS: readonly string[] = [];

function ThreadAvatarBadge({ info, size }: { info: ConversationAvatarInfo; size: number }) {
  return (
    <MemberAvatar
      name={info.name}
      avatar={info.avatar}
      mapColor={info.mapColor}
      size={size}
      {...(info.familyId ? { familyId: info.familyId } : {})}
      {...(info.memberId ? { memberId: info.memberId } : {})}
    />
  );
}

type ThreadListRow = {
  threadId: string;
  rowTestId: string;
  isGroup: boolean;
  partnerMemberId: string | null;
  title: string;
  subtitle: string;
  previewText: string | null;
  previewIsSticker: boolean;
  lastAtIso: string | null;
  pinned: boolean;
  muted: boolean;
  unread: boolean;
  canSend: boolean;
  avatar: ConversationAvatarInfo;
  groupAvatars?: ConversationAvatarInfo[];
};

export interface RealMessagesSheetProps {
  open: boolean;
  onClose: () => void;
  account: AccountData;
  initialMemberId?: string | null;
  guardianChildIds?: readonly string[];
  messagesState?: FamilyMessagesState;
  repository?: RealMessageRepository;
}

function formatThreadTime(iso: string | null, locale: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  try {
    if (sameDay) {
      return new Intl.DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(date);
    }
    return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric" }).format(date);
  } catch {
    return "";
  }
}

/**
 * Sample-free, live Firebase-backed Messages sheet for the real authenticated app.
 * Builds threads strictly from active real family members + the Family group.
 */
export function RealMessagesSheet({
  open,
  onClose,
  account,
  initialMemberId = null,
  guardianChildIds = EMPTY_IDS,
  messagesState: externalState,
  repository: injectedRepository,
}: RealMessagesSheetProps) {
  const { t, lang } = useT();
  const [search, setSearch] = useState("");
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);

  const activeMembers = useMemo(
    () => account.members.filter((m) => m.status === "active"),
    [account.members],
  );

  const myMemberId = account.membership?.id ?? "";
  const myRole = account.membership?.role ?? "child";
  const familyId = account.family?.id ?? "";

  const fallbackState = useFamilyMessages({
    familyId,
    memberId: myMemberId,
    memberRole: myRole,
    members: account.members,
    guardianChildIds,
    enabled: !externalState && open && Boolean(familyId && myMemberId),
    ...(injectedRepository ? { repository: injectedRepository } : {}),
  });

  const live = externalState ?? fallbackState;

  const membersById = useMemo(() => {
    const map: Record<string, MemberRow> = {};
    for (const m of account.members) {
      map[m.id] = m;
    }
    return map;
  }, [account.members]);

  const avatarByMemberId = useMemo(() => {
    const map: Record<string, ConversationAvatarInfo> = {};
    activeMembers.forEach((m, idx) => {
      map[m.id] = resolveMemberAvatarProps(m, MEMBER_COLORS[idx % MEMBER_COLORS.length]!, familyId);
    });
    return map;
  }, [activeMembers, familyId]);

  const meMember = account.membership ?? null;

  // Resolve initialMemberId ("family" or a memberId or an explicit threadId) when opened
  useEffect(() => {
    if (!open) return;
    setSearch("");
    if (!initialMemberId) {
      setActiveThreadId(null);
      return;
    }
    if (initialMemberId === "family" || initialMemberId.startsWith("dm_")) {
      setActiveThreadId(initialMemberId);
      return;
    }
    if (myMemberId && initialMemberId !== myMemberId) {
      try {
        setActiveThreadId(makeDirectThreadId(myMemberId, initialMemberId));
      } catch {
        setActiveThreadId(null);
      }
    } else {
      setActiveThreadId(null);
    }
  }, [open, initialMemberId, myMemberId]);

  const rows = useMemo<ThreadListRow[]>(() => {
    const formatPreview = (th: RealMessageThread | undefined) => {
      const lm = th?.lastMessage;
      if (!lm) return { previewText: null, previewIsSticker: false, lastAtIso: null };
      const isMine = lm.senderId === myMemberId;
      const senderFirst = membersById[lm.senderId]?.display_name.trim().split(/\s+/)[0] ?? "";
      const prefix = isMine
        ? t("real.messages.youPrefix")
        : th.type === "family" && senderFirst
          ? `${senderFirst}: `
          : "";
      if (lm.kind === "sticker") {
        return {
          previewText: `${prefix}${t("real.messages.stickerLabel")}`,
          previewIsSticker: true,
          lastAtIso: lm.at,
        };
      }
      return {
        previewText: `${prefix}${lm.preview}`,
        previewIsSticker: false,
        lastAtIso: lm.at,
      };
    };

    const familyAvatars: ConversationAvatarInfo[] = activeMembers
      .slice(0, 2)
      .map((m, idx) =>
        resolveMemberAvatarProps(m, MEMBER_COLORS[idx % MEMBER_COLORS.length]!, familyId),
      );

    const familyDoc = live.threadsById["family"];
    const familyPref = live.prefsByThreadId["family"];
    const familyPreview = formatPreview(familyDoc);

    const familyRow: ThreadListRow = {
      threadId: "family",
      rowTestId: "real-chat-row-family",
      isGroup: true,
      partnerMemberId: null,
      title: t("real.messages.familyGroup"),
      subtitle: t("real.messages.familySubtitle").replace("{n}", String(activeMembers.length)),
      previewText: familyPreview.previewText,
      previewIsSticker: familyPreview.previewIsSticker,
      lastAtIso: familyPreview.lastAtIso,
      pinned: Boolean(familyPref?.pinned),
      muted: Boolean(familyPref?.muted),
      unread: Boolean(live.unreadByThreadId["family"]),
      canSend: true,
      avatar: familyAvatars[0] ?? {
        name: account.family?.name ?? t("real.messages.familyGroup"),
        avatar: { kind: "initials", color: "mint" },
        mapColor: "mint",
      },
      groupAvatars: familyAvatars,
    };

    const directRows: ThreadListRow[] = [];
    for (let idx = 0; idx < activeMembers.length; idx += 1) {
      const m = activeMembers[idx]!;
      if (m.id === myMemberId || !myMemberId) continue;

      let threadId: string;
      try {
        threadId = makeDirectThreadId(myMemberId, m.id);
      } catch {
        continue;
      }

      const existingDoc = live.threadsById[threadId];
      const allowedToSend = canDirectMessage(meMember, m);

      // Show member if caller can start/send a DM OR if an existing thread already exists (e.g., teen -> child)
      if (!allowedToSend && !existingDoc) continue;

      const pref = live.prefsByThreadId[threadId];
      const preview = formatPreview(existingDoc);
      const avatarInfo =
        avatarByMemberId[m.id] ??
        resolveMemberAvatarProps(m, MEMBER_COLORS[(idx + 1) % MEMBER_COLORS.length]!, familyId);

      directRows.push({
        threadId,
        rowTestId: `real-chat-row-${m.id}`,
        isGroup: false,
        partnerMemberId: m.id,
        title: m.display_name,
        subtitle: `${t(`acct.role.${m.role}`)} · ${t("real.messages.memberSubtitle")}`,
        previewText: preview.previewText,
        previewIsSticker: preview.previewIsSticker,
        lastAtIso: preview.lastAtIso,
        pinned: Boolean(pref?.pinned),
        muted: Boolean(pref?.muted),
        unread: Boolean(live.unreadByThreadId[threadId]),
        canSend: allowedToSend,
        avatar: avatarInfo,
      });
    }

    const all = [familyRow, ...directRows];
    return all.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      const aMs = a.lastAtIso ? Date.parse(a.lastAtIso) || 0 : 0;
      const bMs = b.lastAtIso ? Date.parse(b.lastAtIso) || 0 : 0;
      if (aMs !== bMs) return bMs - aMs;
      if (a.isGroup !== b.isGroup) return a.isGroup ? -1 : 1;
      return a.title.localeCompare(b.title);
    });
  }, [
    activeMembers,
    account.family?.name,
    avatarByMemberId,
    familyId,
    live.prefsByThreadId,
    live.threadsById,
    live.unreadByThreadId,
    meMember,
    membersById,
    myMemberId,
    t,
  ]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (row) =>
        row.title.toLowerCase().includes(q) ||
        row.subtitle.toLowerCase().includes(q) ||
        (row.previewText?.toLowerCase().includes(q) ?? false),
    );
  }, [rows, search]);

  const activeRow = useMemo(
    () => (activeThreadId ? (rows.find((r) => r.threadId === activeThreadId) ?? null) : null),
    [rows, activeThreadId],
  );

  const isChild = myRole === "child";

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      presentation="fullscreen"
      label={t("chat.title")}
      contentClassName="flex h-full min-h-0 flex-col overflow-hidden p-0"
    >
      <div
        data-testid="real-messages-sheet"
        className="flex h-full min-h-0 flex-1 flex-col bg-page-top"
      >
        {activeRow && live.repository ? (
          <RealConversationView
            threadId={activeRow.threadId}
            isGroup={activeRow.isGroup}
            title={activeRow.title}
            subtitle={activeRow.subtitle}
            avatar={activeRow.avatar}
            {...(activeRow.groupAvatars ? { groupAvatars: activeRow.groupAvatars } : {})}
            myMemberId={myMemberId}
            myRole={myRole}
            guardianChildIds={guardianChildIds}
            membersById={membersById}
            avatarByMemberId={avatarByMemberId}
            canSend={activeRow.canSend}
            {...(live.prefsByThreadId[activeRow.threadId]
              ? { pref: live.prefsByThreadId[activeRow.threadId] }
              : {})}
            repository={live.repository}
            onBack={() => setActiveThreadId(null)}
            onClose={onClose}
            onMarkedRead={live.recordLocalRead}
          />
        ) : (
          <div
            data-testid="real-messages-thread-list"
            className="flex h-full min-h-0 flex-1 flex-col"
          >
            {/* Header */}
            <div className="flex shrink-0 items-center justify-between gap-2 px-5 pb-2 pt-4">
              <div className="flex min-w-0 items-center gap-2">
                <h2 className="font-display text-[24px] font-semibold tracking-tight text-ink">
                  {t("chat.title")}
                </h2>
              </div>
              <IconButton
                icon={X}
                label={t("sheet.close")}
                onClick={onClose}
                className="size-10 bg-card text-muted-foreground shadow-sm"
              />
            </div>

            {/* Search */}
            <div className="shrink-0 px-4 pb-2">
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-3.5 size-4 text-muted-foreground"
                  strokeWidth={1.75}
                />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t("chat.searchPlaceholder")}
                  aria-label={t("chat.searchPlaceholder")}
                  className="w-full rounded-full border border-hairline/70 bg-card py-2.5 pl-10 pr-4 text-[14px] text-ink placeholder:text-muted-foreground focus:border-forest/40 focus:outline-none"
                />
              </div>
            </div>

            {/* Calm child safety note */}
            {isChild && (
              <div
                data-testid="real-messages-child-safety-note"
                className="mx-4 mb-2 rounded-2xl border border-hairline/60 bg-tint/55 px-3.5 py-2 text-[12px] text-muted-foreground"
              >
                {t("real.messages.childDmBlocked")}
              </div>
            )}

            {/* Thread list */}
            <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-6">
              {filteredRows.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center px-6 py-12 text-center">
                  <div className="mb-3 flex size-14 items-center justify-center rounded-full bg-tint">
                    <Sticker name="wave" size={32} />
                  </div>
                  <p className="text-[14px] text-muted-foreground">
                    {t("real.messages.searchEmpty")}
                  </p>
                </div>
              ) : (
                filteredRows.map((row) => {
                  const timeLabel = formatThreadTime(row.lastAtIso, lang);
                  return (
                    <button
                      key={row.threadId}
                      type="button"
                      data-testid={row.rowTestId}
                      onClick={() => setActiveThreadId(row.threadId)}
                      className="pressable flex w-full items-center gap-3 rounded-[22px] bg-card/85 px-3.5 py-3 text-left shadow-xs transition-colors hover:bg-card"
                    >
                      {row.isGroup && row.groupAvatars && row.groupAvatars.length > 1 ? (
                        <div className="relative flex size-12 shrink-0 items-center justify-center">
                          <div className="absolute left-0 top-0 rounded-full ring-2 ring-card">
                            <ThreadAvatarBadge info={row.groupAvatars[0]!} size={32} />
                          </div>
                          <div className="absolute bottom-0 right-0 rounded-full ring-2 ring-card">
                            <ThreadAvatarBadge info={row.groupAvatars[1]!} size={32} />
                          </div>
                        </div>
                      ) : (
                        <ThreadAvatarBadge info={row.avatar} size={46} />
                      )}

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="flex min-w-0 items-center gap-1.5">
                            <span className="truncate text-[15px] font-semibold text-ink">
                              {row.title}
                            </span>
                            {row.pinned && (
                              <Pin
                                className="size-3 shrink-0 text-forest"
                                aria-label={t("real.messages.pinnedLabel")}
                              />
                            )}
                            {row.muted && (
                              <BellOff
                                className="size-3 shrink-0 text-muted-foreground"
                                aria-label={t("real.messages.mutedLabel")}
                              />
                            )}
                          </span>
                          {timeLabel && (
                            <span className="shrink-0 text-[11px] text-muted-foreground">
                              {timeLabel}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <p
                            className={`truncate text-[13px] ${
                              row.unread
                                ? "font-semibold text-ink"
                                : "font-normal text-muted-foreground"
                            }`}
                          >
                            {row.previewText ?? row.subtitle}
                          </p>
                          {row.unread && (
                            <span
                              data-testid={`real-chat-unread-${row.threadId}`}
                              className="size-2.5 shrink-0 rounded-full bg-forest"
                              aria-label={t("real.messages.unreadBadgeAria").replace("{n}", "1")}
                            />
                          )}
                        </div>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </BottomSheet>
  );
}
