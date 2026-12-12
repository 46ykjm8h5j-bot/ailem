import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import {
  NewChatSheet,
  ThreadActionsSheet,
  TransparencySheet,
} from "@/components/ailem/MessagesSheets";
import { Button, SegmentedControl, Surface } from "@/components/ailem/primitives";
import { ConversationView } from "@/features/messages/ConversationView";
import { ThreadList } from "@/features/messages/ThreadList";
import { useT } from "@/i18n";
import {
  createInitialThreadFlags,
  markThreadRead,
  toggleThreadFlag,
  type ChatPreviewRole,
  type ChatThreadFlagsMap,
} from "@/lib/messagesPreview";
import { previewRoles } from "@/lib/previewRoles";
import * as sample from "@/lib/sampleData";
import { ShieldCheck, SlidersHorizontal, Search } from "lucide-react";

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

export function MessagesScreen({
  onBack,
  initialRole = "adult",
}: {
  onBack: () => void;
  initialRole?: ChatPreviewRole;
}) {
  const { t } = useT();
  const reducedMotion = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);

  const [role, setRole] = useState<ChatPreviewRole>(initialRole);
  const [flagsMap, setFlagsMap] = useState<ChatThreadFlagsMap>(() =>
    createInitialThreadFlags(sample.chatThreads),
  );
  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const [loadingSkeleton, setLoadingSkeleton] = useState(false);
  const [forceEmpty, setForceEmpty] = useState(false);

  // Transparency sheet opens automatically once on first open
  const [transparencyOpen, setTransparencyOpen] = useState(true);
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [listMoreOpen, setListMoreOpen] = useState(false);
  const [actionsThreadId, setActionsThreadId] = useState<string | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skeletonTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (skeletonTimerRef.current) clearTimeout(skeletonTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const viewport = window.visualViewport;
    if (!viewport) return;
    const updateOffset = () => {
      const offset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      containerRef.current?.style.setProperty("--keyboard-offset", `${offset}px`);
    };
    updateOffset();
    viewport.addEventListener("resize", updateOffset);
    viewport.addEventListener("scroll", updateOffset);
    return () => {
      viewport.removeEventListener("resize", updateOffset);
      viewport.removeEventListener("scroll", updateOffset);
    };
  }, []);

  const activeThread = useMemo(
    () => sample.chatThreads.find((th) => th.id === activeChatId) ?? null,
    [activeChatId],
  );
  const actionsThread = useMemo(
    () => sample.chatThreads.find((th) => th.id === actionsThreadId) ?? null,
    [actionsThreadId],
  );

  const openChat = (chatId: string) => {
    setFlagsMap((prev) => markThreadRead(prev, chatId));
    setActiveChatId(chatId);
  };

  const handleToggleThreadFlag = (chatId: string, field: "pinned" | "muted" | "archived") => {
    setFlagsMap((prev) => toggleThreadFlag(prev, chatId, field));
    showToast(t("chat.toast.preview"));
  };

  const triggerSkeleton = () => {
    setListMoreOpen(false);
    setLoadingSkeleton(true);
    if (skeletonTimerRef.current) clearTimeout(skeletonTimerRef.current);
    skeletonTimerRef.current = setTimeout(() => {
      setLoadingSkeleton(false);
    }, 550);
  };

  const resetPreview = () => {
    setFlagsMap(createInitialThreadFlags(sample.chatThreads));
    setForceEmpty(false);
  };

  return (
    <div ref={containerRef} className="relative flex h-full w-full flex-col overflow-hidden">
      {activeThread ? (
        <ConversationView
          thread={activeThread}
          flags={
            flagsMap[activeThread.id] ?? {
              pinned: activeThread.initialPinned,
              muted: activeThread.initialMuted,
              archived: false,
              unreadCount: 0,
            }
          }
          role={role}
          reducedMotion={reducedMotion}
          onChangeRole={setRole}
          onBack={() => setActiveChatId(null)}
          onToggleMute={() => handleToggleThreadFlag(activeThread.id, "muted")}
          onOpenTransparency={() => setTransparencyOpen(true)}
          onToast={showToast}
        />
      ) : (
        <ThreadList
          threads={sample.chatThreads}
          flagsMap={flagsMap}
          role={role}
          onBack={onBack}
          onOpenChat={openChat}
          onNewChat={() => setNewChatOpen(true)}
          onOpenListMore={() => setListMoreOpen(true)}
          onToggleThreadFlag={handleToggleThreadFlag}
          onOpenThreadActions={(id) => setActionsThreadId(id)}
          onResetSampleThreads={resetPreview}
          loadingSkeleton={loadingSkeleton}
          forceEmpty={forceEmpty}
        />
      )}

      {/* Preview Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="chat-preview-toast"
          className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-4"
        >
          <div className="rounded-full bg-ink px-4 py-2 text-xs font-semibold text-white shadow-float">
            {toast}
          </div>
        </div>
      )}

      {/* Family Chat Transparency Sheet (first open + more menu) */}
      <TransparencySheet open={transparencyOpen} onClose={() => setTransparencyOpen(false)} />

      {/* New Chat Sheet */}
      <NewChatSheet
        open={newChatOpen}
        onClose={() => setNewChatOpen(false)}
        onSelectChatId={(chatId) => {
          setNewChatOpen(false);
          openChat(chatId);
          showToast(t("chat.toast.preview"));
        }}
      />

      {/* Row Pin / Mute / Archive Sheet */}
      <ThreadActionsSheet
        thread={actionsThread}
        flags={actionsThread ? flagsMap[actionsThread.id] : undefined}
        onClose={() => setActionsThreadId(null)}
        onTogglePin={() => {
          if (actionsThread) handleToggleThreadFlag(actionsThread.id, "pinned");
          setActionsThreadId(null);
        }}
        onToggleMute={() => {
          if (actionsThread) handleToggleThreadFlag(actionsThread.id, "muted");
          setActionsThreadId(null);
        }}
        onToggleArchive={() => {
          if (actionsThread) handleToggleThreadFlag(actionsThread.id, "archived");
          setActionsThreadId(null);
        }}
      />

      {/* List More / Preview Controls Sheet */}
      <BottomSheet
        open={listMoreOpen}
        onClose={() => setListMoreOpen(false)}
        label={t("chat.more")}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold text-ink">{t("chat.more")}</h2>
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {t("design.preview")}
            </span>
          </div>

          <Surface className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {t("chat.previewRole")}
            </p>
            <SegmentedControl
              value={role}
              onChange={(next) => {
                setRole(next);
                setListMoreOpen(false);
              }}
              options={previewRoles.map((r) => ({ value: r, label: t(`ob.role.${r}`) }))}
            />
          </Surface>

          <div className="space-y-2">
            <Button
              variant="soft"
              icon={ShieldCheck}
              onClick={() => {
                setListMoreOpen(false);
                setTransparencyOpen(true);
              }}
              className="w-full justify-start"
            >
              {t("chat.transparency.title")}
            </Button>
            <Button
              variant="soft"
              icon={SlidersHorizontal}
              onClick={triggerSkeleton}
              className="w-full justify-start"
            >
              {t("chat.reloadSkeleton")}
            </Button>
            <Button
              variant="soft"
              icon={Search}
              onClick={() => {
                setListMoreOpen(false);
                setForceEmpty((v) => !v);
              }}
              className="w-full justify-start"
            >
              {t("chat.showEmpty")}
            </Button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
