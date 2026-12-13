import { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Mic, Plus, Search, Smile, Sparkles, X } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Avatar, IconButton } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import type { AccountData } from "@/features/account/functions";
import { initials } from "@/features/account/rules";
import { useT } from "@/i18n";

const MEMBER_TONES = ["mint", "blue", "peach", "sage"] as const;

type RealThread = {
  id: string;
  isGroup: boolean;
  title: string;
  subtitle: string;
  initials: string;
  tone: (typeof MEMBER_TONES)[number];
  groupAvatars?: { initials: string; tone: (typeof MEMBER_TONES)[number] }[];
};

export interface RealMessagesSheetProps {
  open: boolean;
  onClose: () => void;
  account: AccountData;
  initialMemberId?: string | null;
}

/**
 * Sample-free Messages sheet for the real authenticated app.
 * Builds threads strictly from active real family members + a Family group.
 * Because messaging sync backend is not built yet, conversations show an honest empty state,
 * a disabled composer (nothing typed is shown as sent), and a quiet Preview chip.
 */
export function RealMessagesSheet({
  open,
  onClose,
  account,
  initialMemberId = null,
}: RealMessagesSheetProps) {
  const { t } = useT();
  const [search, setSearch] = useState("");
  const [activeThreadId, setActiveThreadId] = useState<string | null>(initialMemberId);

  useEffect(() => {
    if (open) {
      setActiveThreadId(initialMemberId ?? null);
      setSearch("");
    }
  }, [open, initialMemberId]);

  const activeMembers = useMemo(
    () => account.members.filter((m) => m.status === "active"),
    [account.members],
  );

  const myMemberId = account.membership?.id;

  const threads = useMemo<RealThread[]>(() => {
    const familyAvatars = activeMembers.slice(0, 2).map((m, idx) => ({
      initials: initials(m.display_name),
      tone: MEMBER_TONES[idx % MEMBER_TONES.length]!,
    }));

    const familyThread: RealThread = {
      id: "family",
      isGroup: true,
      title: t("real.messages.familyGroup"),
      subtitle: t("real.messages.familySubtitle").replace("{n}", String(activeMembers.length)),
      initials: initials(account.family?.name ?? t("real.messages.familyGroup")),
      tone: "mint",
      groupAvatars: familyAvatars,
    };

    const directThreads: RealThread[] = activeMembers
      .filter((m) => m.id !== myMemberId)
      .map((m, idx) => ({
        id: m.id,
        isGroup: false,
        title: m.display_name,
        subtitle: `${t(`acct.role.${m.role}`)} · ${t("real.messages.memberSubtitle")}`,
        initials: initials(m.display_name),
        tone: MEMBER_TONES[(idx + 1) % MEMBER_TONES.length]!,
      }));

    return [familyThread, ...directThreads];
  }, [activeMembers, account.family?.name, myMemberId, t]);

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLocaleLowerCase();
    if (!q) return threads;
    return threads.filter(
      (th) =>
        th.title.toLocaleLowerCase().includes(q) || th.subtitle.toLocaleLowerCase().includes(q),
    );
  }, [threads, search]);

  const activeThread = useMemo(
    () => threads.find((th) => th.id === activeThreadId) ?? null,
    [threads, activeThreadId],
  );

  return (
    <BottomSheet open={open} onClose={onClose} label={t("chat.title")} initial="full">
      {!activeThread ? (
        <div data-testid="real-messages-thread-list" className="flex flex-col gap-4 pb-6">
          {/* Header */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="truncate text-2xl font-extrabold tracking-tight text-ink">
                {t("chat.title")}
              </h2>
              <span
                data-testid="messages-preview-badge"
                className="inline-flex shrink-0 items-center gap-1 rounded-full bg-forest/10 px-2.5 py-0.5 text-[11px] font-bold text-forest"
              >
                <Sparkles className="size-3" aria-hidden />
                {t("profile.previewBadge")}
              </span>
            </div>
            <IconButton icon={X} label={t("sheet.close")} onClick={onClose} />
          </div>

          {/* Search bar */}
          <label className="relative flex min-h-11 items-center rounded-full bg-surface px-4 text-ink shadow-soft">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("chat.searchPlaceholder")}
              aria-label={t("chat.searchPlaceholder")}
              className="w-full bg-transparent px-2.5 py-2.5 text-sm text-ink placeholder:text-muted-foreground focus:outline-none"
            />
          </label>

          {/* Threads built strictly from real active family members */}
          <div className="flex flex-col gap-2.5">
            {filteredThreads.map((thread) => (
              <button
                key={thread.id}
                type="button"
                data-testid={`real-chat-row-${thread.id}`}
                onClick={() => setActiveThreadId(thread.id)}
                className="pressable flex min-h-[78px] w-full items-center gap-3.5 rounded-3xl bg-white px-3.5 py-3 text-left shadow-soft transition-all hover:shadow-md active:scale-[0.99]"
              >
                {thread.isGroup ? (
                  <div className="relative flex size-[52px] shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-mint to-forest/20 p-[2px]">
                    <span className="absolute left-1 top-1">
                      <Avatar
                        initials={thread.groupAvatars?.[0]?.initials ?? thread.initials}
                        tone={thread.groupAvatars?.[0]?.tone ?? "mint"}
                        size={30}
                      />
                    </span>
                    {thread.groupAvatars?.[1] && (
                      <span className="absolute bottom-1 right-1">
                        <Avatar
                          initials={thread.groupAvatars[1].initials}
                          tone={thread.groupAvatars[1].tone}
                          size={26}
                        />
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="flex size-[52px] shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-mint via-forest/15 to-[#5bbe7a]/30 p-[2px]">
                    <Avatar initials={thread.initials} tone={thread.tone} size={48} />
                  </div>
                )}

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-[15.5px] font-bold tracking-tight text-ink">
                      {thread.title}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-sm text-muted-foreground">{thread.subtitle}</p>
                </div>
              </button>
            ))}
          </div>

          <p className="text-center text-xs text-muted-foreground">
            {t("real.messages.syncNotice")}
          </p>
        </div>
      ) : (
        <div
          data-testid="real-messages-conversation"
          className="flex min-h-[72vh] flex-col justify-between gap-4 pb-4"
        >
          {/* Conversation header */}
          <div className="flex items-center justify-between gap-2 border-b border-hairline pb-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <IconButton
                icon={ArrowLeft}
                label={t("m2.back")}
                onClick={() => setActiveThreadId(null)}
              />
              <Avatar initials={activeThread.initials} tone={activeThread.tone} size={40} />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <h2 className="truncate text-base font-extrabold text-ink">
                    {activeThread.title}
                  </h2>
                  <span
                    data-testid="messages-preview-badge"
                    className="inline-flex shrink-0 items-center gap-1 rounded-full bg-forest/10 px-2 py-0.5 text-[10px] font-bold text-forest"
                  >
                    {t("profile.previewBadge")}
                  </span>
                </div>
                <p className="truncate text-xs text-muted-foreground">{activeThread.subtitle}</p>
              </div>
            </div>
            <IconButton icon={X} label={t("sheet.close")} onClick={onClose} />
          </div>

          {/* Honest empty conversation state */}
          <div className="flex flex-1 flex-col items-center justify-center px-4 py-10 text-center">
            <div className="mb-4 flex size-24 items-center justify-center rounded-full bg-mint/70 shadow-soft">
              <Sticker name="wave" size={68} />
            </div>
            <h3 className="text-lg font-extrabold text-ink">{t("real.messages.emptyTitle")}</h3>
            <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted-foreground">
              {t("real.messages.emptyBody").replace("{name}", activeThread.title)}
            </p>
          </div>

          {/* Disabled floating composer bar (nothing typed is shown as sent) */}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 rounded-full border border-hairline/70 bg-white px-2 py-1.5 opacity-75 shadow-float">
              <button
                type="button"
                disabled
                aria-label={t("chat.composer.attach")}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground"
              >
                <Plus className="size-5" aria-hidden />
              </button>
              <textarea
                rows={1}
                value=""
                readOnly
                disabled
                data-testid="real-messages-composer-input"
                placeholder={t("chat.composer.placeholder")}
                aria-label={t("chat.composer.placeholder")}
                className="min-h-[38px] w-full resize-none bg-transparent px-1 py-2 text-[15px] leading-snug text-muted-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <button
                type="button"
                disabled
                aria-label={t("chat.stickers")}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface/60 text-muted-foreground"
              >
                <Smile className="size-5" aria-hidden />
              </button>
              <button
                type="button"
                disabled
                aria-label={t("chat.composer.mic")}
                className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground"
              >
                <Mic className="size-5" aria-hidden />
              </button>
            </div>
            <p
              data-testid="real-messages-sync-notice"
              className="text-center text-xs font-medium text-muted-foreground"
            >
              {t("real.messages.syncNotice")}
            </p>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
