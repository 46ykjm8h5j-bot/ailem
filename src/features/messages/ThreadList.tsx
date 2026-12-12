import { useMemo, useState } from "react";
import {
  Archive,
  ArrowLeft,
  MoreVertical,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  SquarePen,
  X,
} from "lucide-react";
import { Button, IconButton, Skeleton, Surface } from "@/components/ailem/primitives";
import { ThreadRow } from "@/features/messages/ThreadRow";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import {
  filterAndSortThreads,
  type ChatPreviewRole,
  type ChatThreadFlagsMap,
} from "@/lib/messagesPreview";
import type { SampleChatThread } from "@/lib/sampleData";
import { cn } from "@/lib/utils";

interface ThreadListProps {
  threads: SampleChatThread[];
  flagsMap: ChatThreadFlagsMap;
  role: ChatPreviewRole;
  onBack: () => void;
  onOpenChat: (threadId: string) => void;
  onNewChat: () => void;
  onOpenListMore: () => void;
  onToggleThreadFlag: (threadId: string, field: "pinned" | "muted" | "archived") => void;
  onOpenThreadActions: (threadId: string) => void;
  onResetSampleThreads: () => void;
  loadingSkeleton?: boolean;
  forceEmpty?: boolean;
}

export function ThreadList({
  threads,
  flagsMap,
  role,
  onBack,
  onOpenChat,
  onNewChat,
  onOpenListMore,
  onToggleThreadFlag,
  onOpenThreadActions,
  onResetSampleThreads,
  loadingSkeleton = false,
  forceEmpty = false,
}: ThreadListProps) {
  const { t } = useT();
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  const visibleThreads = useMemo(() => {
    if (forceEmpty) return [];
    return filterAndSortThreads(threads, flagsMap, searchQuery, showArchived, (th) => {
      const title = th.titleKey ? t(th.titleKey) : (th.fixedTitle ?? "");
      const preview = th.lastPreviewKey ? t(th.lastPreviewKey) : "";
      return `${title} ${preview}`;
    });
  }, [forceEmpty, threads, flagsMap, searchQuery, showArchived, t]);

  return (
    <div className="mx-auto flex h-full w-full max-w-lg flex-col">
      {/* 2026 Header with clean mint blur */}
      <header className="shrink-0 space-y-2.5 border-b border-hairline/80 bg-white/80 px-4 pb-3 pt-[max(0.85rem,env(safe-area-inset-top))] backdrop-blur-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <IconButton icon={ArrowLeft} label={t("chat.back")} onClick={onBack} />
            <h1 className="text-[21px] font-extrabold tracking-tight text-ink">
              {t("chat.title")}
            </h1>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <IconButton
              icon={Search}
              label={t("chat.searchToggle")}
              onClick={() => setSearchOpen((prev) => !prev)}
            />
            <Button
              variant="primary"
              icon={SquarePen}
              onClick={onNewChat}
              className="min-h-10 whitespace-nowrap px-3 text-xs font-bold sm:px-4 sm:text-sm"
            >
              {t("chat.newChat")}
            </Button>
          </div>
        </div>

        {/* Filter Chips & More */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {t("sample.label")}
            </span>
            <span className="rounded-full bg-mint/70 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-forest">
              {t("design.preview")}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowArchived((v) => !v)}
              className={cn(
                "pressable inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-all",
                showArchived
                  ? "bg-forest text-white shadow-soft"
                  : "bg-surface text-ink hover:bg-mint/40",
              )}
            >
              <Archive className="size-3.5" aria-hidden />
              <span>{showArchived ? t("chat.viewAll") : t("chat.viewArchived")}</span>
            </button>
            <button
              type="button"
              aria-label={t("chat.more")}
              onClick={onOpenListMore}
              className="pressable inline-flex size-9 items-center justify-center rounded-full bg-surface text-ink hover:bg-mint/40"
            >
              <MoreVertical className="size-4" aria-hidden />
            </button>
          </div>
        </div>

        {/* Search input bar */}
        {(searchOpen || searchQuery.length > 0) && (
          <div className="flex items-center gap-2 rounded-full border border-hairline bg-surface/90 px-3.5 py-1.5 shadow-inner">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <input
              type="search"
              data-testid="chat-list-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("chat.searchPlaceholder")}
              aria-label={t("chat.searchPlaceholder")}
              className="min-h-9 min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-muted-foreground focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label={t("chat.search.close")}
                onClick={() => setSearchQuery("")}
                className="pressable inline-flex size-8 items-center justify-center rounded-full bg-white text-ink shadow-xs"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            )}
          </div>
        )}
      </header>

      {/* Child safety hint banner on list */}
      {role === "child" && (
        <div
          data-testid="child-safety-banner-list"
          className="flex shrink-0 items-center justify-center gap-2 border-b border-hairline bg-mint/70 px-4 py-2 text-xs font-semibold text-forest"
        >
          <ShieldCheck className="size-4 shrink-0" aria-hidden />
          <span>{t("chat.childBanner")}</span>
        </div>
      )}

      {/* "Ask Ayla" warm assistant row at top */}
      <div className="px-4 pt-3">
        <button
          type="button"
          onClick={onNewChat}
          className="pressable flex w-full items-center gap-3 rounded-2xl border border-mint bg-gradient-to-r from-mint/40 to-surface/90 p-3 text-left shadow-xs transition-all hover:border-forest/30"
        >
          <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2e6b3a] to-[#5bbe7a] text-white shadow-soft">
            <Sparkles className="size-4" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-extrabold text-forest">
              {t("ayla.title" as keyof Dict) || "Ayla"}
            </p>
            <p className="truncate text-xs text-muted-foreground">
              {t("chat.askAyla" as keyof Dict) || "Ask Ayla a family question…"}
            </p>
          </div>
        </button>
      </div>

      {/* Chat List Body */}
      <main className="min-h-0 flex-1 overflow-y-auto px-4 pb-8 pt-2 overscroll-contain">
        {loadingSkeleton ? (
          <div data-testid="chat-list-skeleton" className="space-y-3 pt-2">
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="flex min-h-[78px] items-center gap-3.5 rounded-3xl bg-white p-3.5 shadow-soft"
              >
                <Skeleton className="size-13 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/5" />
                  <Skeleton className="h-3.5 w-4/5" />
                </div>
              </div>
            ))}
          </div>
        ) : visibleThreads.length === 0 ? (
          <Surface
            data-testid="chat-list-empty"
            className="mt-6 flex flex-col items-center py-10 text-center"
          >
            <div className="flex size-14 items-center justify-center rounded-full bg-mint/50">
              <Sticker name="whats_up" size={44} />
            </div>
            <h2 className="mt-3 text-lg font-extrabold text-ink">{t("chat.emptyTitle")}</h2>
            <p className="mt-1 max-w-xs text-sm text-muted-foreground">{t("chat.emptyBody")}</p>
            <Button variant="soft" icon={RotateCcw} onClick={onResetSampleThreads} className="mt-4">
              {t("chat.emptyReset")}
            </Button>
          </Surface>
        ) : (
          <div className="space-y-2.5 pt-1">
            {visibleThreads.map((thread) => {
              const flags = flagsMap[thread.id] ?? {
                pinned: thread.initialPinned,
                muted: thread.initialMuted,
                archived: false,
                unreadCount: thread.initialUnreadCount,
              };
              return (
                <ThreadRow
                  key={thread.id}
                  thread={thread}
                  flags={flags}
                  onOpen={() => onOpenChat(thread.id)}
                  onPin={() => onToggleThreadFlag(thread.id, "pinned")}
                  onMute={() => onToggleThreadFlag(thread.id, "muted")}
                  onArchive={() => onToggleThreadFlag(thread.id, "archived")}
                  onOpenActions={() => onOpenThreadActions(thread.id)}
                />
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
