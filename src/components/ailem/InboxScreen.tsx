import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowLeft,
  BellOff,
  Calendar,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronRight,
  Clock,
  Heart,
  MapPin,
  Phone,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Sparkles,
  WalletCards,
  WifiOff,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import {
  Avatar,
  Button,
  Checkbox,
  IconButton,
  Skeleton,
  Toggle,
} from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import {
  INBOX_CATEGORIES,
  INBOX_SWIPE_THRESHOLD,
  applyItemAction,
  countSegments,
  countUnreadInboxItems,
  createDefaultNotificationSettings,
  createInitialInboxState,
  filterInboxItems,
  groupItemsByDay,
  markAllAsRead,
  resolveSwipeOutcome,
  toggleCategorySetting,
  toggleMutedMember,
  type InboxCategory,
  type InboxDayGroup,
  type InboxNotificationSettings,
  type InboxSegment,
  type InboxStateMap,
  type InboxViewMode,
} from "@/lib/inboxPreview";
import * as sample from "@/lib/sampleData";
import type { SampleInboxItem } from "@/lib/sampleData";
import { cn } from "@/lib/utils";

const PULL_TRIGGER_PX = 64;

const DAY_LABEL_KEYS: Record<InboxDayGroup, keyof Dict> = {
  today: "inb.day.today",
  yesterday: "inb.day.yesterday",
  earlier: "inb.day.earlier",
};

const CATEGORY_META: Record<
  InboxCategory,
  { icon: typeof ShoppingBag; badgeBg: string; labelKey: keyof Dict }
> = {
  requests: {
    icon: ShoppingBag,
    badgeBg: "bg-pastel-peach text-ink",
    labelKey: "inb.cat.requests",
  },
  calendar: {
    icon: Calendar,
    badgeBg: "bg-pastel-blue text-ink",
    labelKey: "inb.cat.calendar",
  },
  tasks: {
    icon: CheckSquare,
    badgeBg: "bg-mint text-forest",
    labelKey: "inb.cat.tasks",
  },
  money: {
    icon: WalletCards,
    badgeBg: "bg-mint text-forest",
    labelKey: "inb.cat.money",
  },
  safety: {
    icon: ShieldAlert,
    badgeBg: "bg-pastel-peach text-danger",
    labelKey: "inb.cat.safety",
  },
  pings: {
    icon: Heart,
    badgeBg: "bg-pastel-peach text-ink",
    labelKey: "inb.cat.pings",
  },
  ayla: {
    icon: Sparkles,
    badgeBg: "bg-surface-strong text-forest",
    labelKey: "inb.cat.ayla",
  },
};

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

function useOnlineState(): boolean {
  const [online, setOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  useEffect(() => {
    if (typeof window === "undefined") return;
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener("online", goOnline);
    window.addEventListener("offline", goOffline);
    return () => {
      window.removeEventListener("online", goOnline);
      window.removeEventListener("offline", goOffline);
    };
  }, []);
  return online;
}

export type InboxScreenProps = {
  onBack: () => void;
  initialLoadingMs?: number;
};

export function InboxScreen({ onBack, initialLoadingMs = 360 }: InboxScreenProps) {
  const { t } = useT();
  const reducedMotion = useReducedMotion();
  const browserOnline = useOnlineState();

  const [stateMap, setStateMap] = useState<InboxStateMap>(() =>
    createInitialInboxState(sample.inboxItems),
  );
  const [segment, setSegment] = useState<InboxSegment>("all");
  const [memberId, setMemberId] = useState<string>("all");
  const [viewMode, setViewMode] = useState<InboxViewMode>("inbox");

  const [loading, setLoading] = useState(initialLoadingMs > 0);
  const [simulateOffline, setSimulateOffline] = useState(false);
  const [simulateEmpty, setSimulateEmpty] = useState(false);

  const [filterOpen, setFilterOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const [settings, setSettings] = useState<InboxNotificationSettings>(() =>
    createDefaultNotificationSettings(),
  );

  // Local preview states inside detail sheets
  const [purchaseNote, setPurchaseNote] = useState("");
  const [purchaseDecision, setPurchaseDecision] = useState<"approved" | "declined" | null>(null);
  const [rsvpChoice, setRsvpChoice] = useState<"yes" | "maybe" | "no" | null>(null);
  const [taskDone, setTaskDone] = useState(false);
  const [sosOnIt, setSosOnIt] = useState(false);
  const [aylaStatus, setAylaStatus] = useState<"confirmed" | "dismissed" | null>(null);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const loadTimerRef = useRef<number | null>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);

  // Pull-to-refresh state
  const pullStartYRef = useRef<number | null>(null);
  const [pullOffset, setPullOffset] = useState(0);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const triggerSkeletonReload = useCallback(() => {
    if (loadTimerRef.current !== null) window.clearTimeout(loadTimerRef.current);
    setLoading(true);
    loadTimerRef.current = window.setTimeout(
      () => setLoading(false),
      Math.max(initialLoadingMs, 320),
    );
  }, [initialLoadingMs]);

  useEffect(() => {
    if (initialLoadingMs <= 0) {
      setLoading(false);
      return;
    }
    loadTimerRef.current = window.setTimeout(() => setLoading(false), initialLoadingMs);
    return () => {
      if (loadTimerRef.current !== null) window.clearTimeout(loadTimerRef.current);
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, [initialLoadingMs]);

  const isOffline = !browserOnline || simulateOffline;

  const segmentCounts = useMemo(
    () => countSegments(sample.inboxItems, stateMap, memberId),
    [stateMap, memberId],
  );

  const totalUnread = useMemo(() => countUnreadInboxItems(sample.inboxItems, stateMap), [stateMap]);

  const viewCounts = useMemo(() => {
    let snoozed = 0;
    let archived = 0;
    for (const item of sample.inboxItems) {
      const st = stateMap[item.id];
      if (!st || st.dismissed) continue;
      if (st.snoozed) snoozed += 1;
      if (st.archived) archived += 1;
    }
    return { snoozed, archived };
  }, [stateMap]);

  const filteredItems = useMemo(() => {
    if (simulateEmpty) return [];
    return filterInboxItems({
      items: sample.inboxItems,
      viewMode,
      segment,
      memberId,
      stateMap,
    }) as SampleInboxItem[];
  }, [simulateEmpty, viewMode, segment, memberId, stateMap]);

  const pinnedSos = useMemo(
    () =>
      viewMode === "inbox"
        ? (filteredItems.find((item) => item.pinned && item.type === "sos_alert") ?? null)
        : null,
    [filteredItems, viewMode],
  );

  const dayGroups = useMemo(() => {
    const nonPinned =
      viewMode === "inbox" ? filteredItems.filter((item) => !item.pinned) : filteredItems;
    if (viewMode !== "inbox") {
      return nonPinned.length > 0 ? [{ day: "today" as InboxDayGroup, items: nonPinned }] : [];
    }
    return groupItemsByDay(nonPinned) as { day: InboxDayGroup; items: SampleInboxItem[] }[];
  }, [filteredItems, viewMode]);

  const selectedItem = useMemo(
    () => sample.inboxItems.find((item) => item.id === selectedItemId) ?? null,
    [selectedItemId],
  );

  const handleMarkAllRead = () => {
    const ids = filteredItems.map((item) => item.id);
    setStateMap((prev) => markAllAsRead(prev, ids));
    showToast(t("inb.toast.preview"));
  };

  const handleAction = (
    itemId: string,
    action: "read" | "unread" | "snooze" | "archive" | "restore" | "dismiss",
  ) => {
    setStateMap((prev) => applyItemAction(prev, itemId, action));
    showToast(t("inb.toast.preview"));
  };

  const handleResetPreview = () => {
    setStateMap(createInitialInboxState(sample.inboxItems));
    setSegment("all");
    setMemberId("all");
    setViewMode("inbox");
    setSimulateEmpty(false);
    setSimulateOffline(false);
    setPurchaseDecision(null);
    setPurchaseNote("");
    setRsvpChoice(null);
    setTaskDone(false);
    setSosOnIt(false);
    setAylaStatus(null);
  };

  const formatItemText = (item: SampleInboxItem, key: keyof Dict) => {
    const person = sample.personById(item.personId) ?? sample.currentUser;
    return t(key).replaceAll("{name}", person.name);
  };

  const onListTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (reducedMotion || loading) return;
    if (listScrollRef.current && listScrollRef.current.scrollTop <= 0 && e.touches[0]) {
      pullStartYRef.current = e.touches[0].clientY;
    }
  };

  const onListTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (pullStartYRef.current === null || !e.touches[0]) return;
    const dy = e.touches[0].clientY - pullStartYRef.current;
    if (dy > 0) {
      setPullOffset(Math.min(84, Math.round(dy * 0.55)));
    } else {
      setPullOffset(0);
    }
  };

  const onListTouchEnd = () => {
    if (pullStartYRef.current !== null && pullOffset >= PULL_TRIGGER_PX) {
      triggerSkeletonReload();
    }
    pullStartYRef.current = null;
    setPullOffset(0);
  };

  const segmentOptions: { value: InboxSegment; label: string; count: number }[] = [
    { value: "all", label: t("inb.seg.all"), count: segmentCounts.all },
    { value: "action", label: t("inb.seg.action"), count: segmentCounts.action },
    { value: "updates", label: t("inb.seg.updates"), count: segmentCounts.updates },
  ];
  const activeSegIndex = Math.max(
    0,
    segmentOptions.findIndex((option) => option.value === segment),
  );

  return (
    <div className="mx-auto flex h-full w-full max-w-lg flex-col overflow-hidden">
      {/* Header */}
      <header className="shrink-0 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <IconButton icon={ArrowLeft} label={t("inb.back")} onClick={onBack} />
            <h1 className="truncate text-xl font-extrabold tracking-tight text-ink sm:text-2xl">
              {t("inb.title")}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <IconButton
              icon={SlidersHorizontal}
              label={t("inb.filter")}
              onClick={() => setFilterOpen(true)}
            />
            <IconButton
              icon={Settings}
              label={t("inb.settings")}
              onClick={() => setSettingsOpen(true)}
            />
          </div>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="shrink-0 rounded-full bg-pastel-peach px-2.5 py-0.5 text-[11px] font-semibold text-ink">
              {t("sample.label")}
            </span>
            <p className="truncate text-xs font-medium text-muted-foreground">
              {viewMode === "inbox"
                ? t("design.preview")
                : `${t(`inb.view.${viewMode}`)} · ${t("design.preview")}`}
            </p>
          </div>
          <button
            type="button"
            onClick={handleMarkAllRead}
            disabled={totalUnread === 0 || loading}
            className={cn(
              "pressable inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-mint px-3.5 text-xs font-semibold text-forest shadow-soft",
              (totalUnread === 0 || loading) && "opacity-50",
            )}
          >
            <CheckCheck className="size-4" strokeWidth={1.9} aria-hidden />
            <span>{t("inb.markAllRead")}</span>
          </button>
        </div>

        {/* Segmented Control with live count badges */}
        <div className="mt-3">
          <div
            role="tablist"
            aria-label={t("inb.title")}
            className="relative grid rounded-full bg-surface-strong p-1"
            style={{ gridTemplateColumns: `repeat(${segmentOptions.length}, minmax(0, 1fr))` }}
          >
            <span
              aria-hidden
              className="absolute inset-y-1 left-1 rounded-full bg-white shadow-soft"
              style={{
                width: `calc((100% - 8px) / ${segmentOptions.length})`,
                transform: `translateX(${activeSegIndex * 100}%)`,
                transition: reducedMotion
                  ? "none"
                  : "transform var(--dur-regular) var(--ease-spring)",
              }}
            />
            {segmentOptions.map((opt) => {
              const selected = segment === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setViewMode("inbox");
                    setSegment(opt.value);
                  }}
                  className={cn(
                    "pressable relative z-10 flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-full px-1.5 text-[11px] font-semibold leading-tight sm:gap-1.5 sm:px-2 sm:text-xs",
                    selected ? "text-forest" : "text-muted-foreground",
                  )}
                >
                  <span className="truncate">{opt.label}</span>
                  <span
                    className={cn(
                      "inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-bold tabular-nums sm:px-1.5 sm:text-[11px]",
                      selected ? "bg-mint text-forest" : "bg-white/80 text-muted-foreground",
                    )}
                  >
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Member filter chips */}
        <div
          className="no-scrollbar mt-3 flex items-center gap-2 overflow-x-auto pb-0.5"
          role="group"
          aria-label={t("inb.memberAll")}
        >
          <button
            type="button"
            aria-pressed={memberId === "all"}
            onClick={() => setMemberId("all")}
            className={cn(
              "pressable inline-flex min-h-11 shrink-0 items-center rounded-full px-3.5 text-[13px] font-semibold",
              memberId === "all"
                ? "bg-forest text-white shadow-soft"
                : "bg-white text-ink shadow-soft",
            )}
          >
            {t("inb.memberAll")}
          </button>
          {sample.family.map((person) => {
            const active = memberId === person.id;
            return (
              <button
                key={person.id}
                type="button"
                aria-pressed={active}
                onClick={() => setMemberId(person.id)}
                className={cn(
                  "pressable inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full pl-2 pr-3 text-[13px] font-semibold",
                  active ? "bg-forest text-white shadow-soft" : "bg-white text-ink shadow-soft",
                )}
              >
                <Avatar initials={person.initials} size={24} tone={person.tone} />
                <span>{person.name}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Scrollable Content */}
      <main
        ref={listScrollRef}
        onTouchStart={onListTouchStart}
        onTouchMove={onListTouchMove}
        onTouchEnd={onListTouchEnd}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-8"
      >
        {/* Pull-to-refresh indicator */}
        {pullOffset > 12 && (
          <div
            className="mb-2 flex items-center justify-center gap-2 text-xs font-semibold text-forest"
            style={{ height: `${Math.min(36, pullOffset * 0.5)}px` }}
          >
            <RefreshCw className="size-4" aria-hidden />
            <span>{t("inb.refreshBtn")}</span>
          </div>
        )}

        {/* Offline Banner */}
        {isOffline && (
          <div
            role="status"
            data-testid="inbox-offline-banner"
            className="mb-3 flex items-center justify-between gap-3 rounded-3xl bg-pastel-peach px-4 py-3 text-xs font-semibold text-ink shadow-soft"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <WifiOff className="size-4 shrink-0 text-ink" strokeWidth={1.8} aria-hidden />
              <span className="leading-snug">{t("inb.offlineBanner")}</span>
            </div>
            <button
              type="button"
              onClick={triggerSkeletonReload}
              className="pressable inline-flex min-h-11 shrink-0 items-center rounded-full bg-white px-3 text-xs font-semibold text-ink shadow-soft"
            >
              {t("inb.refreshBtn")}
            </button>
          </div>
        )}

        {/* View Mode Banner when browsing Snoozed / Archived */}
        {viewMode !== "inbox" && (
          <div className="mb-3 flex items-center justify-between gap-3 rounded-3xl bg-surface-strong px-4 py-2.5">
            <span className="text-sm font-bold text-ink">{t(`inb.view.${viewMode}`)}</span>
            <button
              type="button"
              onClick={() => setViewMode("inbox")}
              className="pressable inline-flex min-h-11 items-center rounded-full bg-white px-4 text-xs font-semibold text-forest shadow-soft"
            >
              {t("inb.view.inbox")}
            </button>
          </div>
        )}

        {/* Loading Skeleton State */}
        {loading ? (
          <div data-testid="inbox-skeleton" className="space-y-3" aria-busy="true">
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="flex items-center gap-3 rounded-3xl bg-white p-4 shadow-soft"
              >
                <Skeleton className="size-11 shrink-0 rounded-full" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/5 rounded-lg" />
                  <Skeleton className="h-3.5 w-4/5 rounded-lg" />
                </div>
                <Skeleton className="h-4 w-12 shrink-0 rounded-lg" />
              </div>
            ))}
          </div>
        ) : !pinnedSos && dayGroups.length === 0 ? (
          /* Empty State */
          <div
            data-testid="inbox-empty-state"
            className="mt-4 flex flex-col items-center rounded-3xl bg-white px-6 py-10 text-center shadow-soft"
          >
            <div className="relative mb-4 flex size-20 items-center justify-center rounded-full bg-mint">
              <svg viewBox="0 0 64 64" className="size-11" aria-hidden>
                <circle cx="32" cy="32" r="24" fill="var(--bg-top)" />
                <path
                  d="M22 33.5L29 40.5L43 24.5"
                  fill="none"
                  stroke="var(--forest)"
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <h2 className="text-lg font-extrabold text-ink">{t("inb.emptyTitle")}</h2>
            <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted-foreground">
              {t("inb.emptyBody")}
            </p>
            <Button variant="soft" className="mt-5" onClick={handleResetPreview}>
              {t("inb.emptyReset")}
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            {/* Calm Pinned SOS Card — never flashing or noisy */}
            {pinnedSos && (
              <section
                aria-label={t("inb.cat.safety")}
                data-testid="inbox-sos-card"
                className="rounded-3xl border border-danger/20 bg-pastel-peach p-4 shadow-soft"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-danger shadow-soft">
                      <ShieldAlert className="size-5" strokeWidth={1.9} aria-hidden />
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-danger">
                          {t("inb.cat.safety")}
                        </span>
                        <span className="rounded-full bg-white/80 px-2 py-0.5 text-[11px] font-semibold text-ink">
                          {t("inb.pinned")}
                        </span>
                      </div>
                      <h2 className="mt-1 text-[16px] font-extrabold text-ink">
                        {formatItemText(pinnedSos, pinnedSos.titleKey)}
                      </h2>
                    </div>
                  </div>
                  <span className="shrink-0 text-xs font-medium text-muted-foreground">
                    {t(pinnedSos.timeKey)}
                  </span>
                </div>

                <p className="mt-2.5 text-sm font-medium text-ink">
                  <a href="tel:112" className="underline decoration-danger/50 underline-offset-2">
                    {t("m6.honesty.call112")}
                  </a>
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                  <a
                    href="tel:112"
                    className="pressable inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-forest px-4 text-sm font-semibold text-white shadow-soft"
                  >
                    <Phone className="size-4" strokeWidth={1.85} aria-hidden />
                    <span>{t("m6.sos.callPerson")}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setSosOnIt(true);
                      handleAction(pinnedSos.id, "read");
                    }}
                    className={cn(
                      "pressable inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold shadow-soft",
                      sosOnIt ? "bg-mint text-forest" : "bg-white text-ink",
                    )}
                  >
                    <Check className="size-4" strokeWidth={2} aria-hidden />
                    <span>{sosOnIt ? t("m6.sos.onItConfirmed") : t("m6.sos.onIt")}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedItemId(pinnedSos.id)}
                    className="pressable inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-ink shadow-soft"
                  >
                    <MapPin className="size-4 text-forest" strokeWidth={1.85} aria-hidden />
                    <span>{t("m6.sos.viewOnMap")}</span>
                  </button>
                </div>
              </section>
            )}

            {/* Day Groups */}
            {dayGroups.map((group) => (
              <section key={group.day} aria-label={t(DAY_LABEL_KEYS[group.day])}>
                {viewMode === "inbox" && (
                  <div className="sticky top-0 z-10 -mx-1 bg-bg-top/85 px-1 py-1.5 backdrop-blur-sm">
                    <h2 className="text-xs font-bold uppercase tracking-[0.12em] text-muted-foreground">
                      {t(DAY_LABEL_KEYS[group.day])}
                    </h2>
                  </div>
                )}
                <div className="mt-1.5 space-y-2.5">
                  {group.items.map((item) => {
                    const st = stateMap[item.id];
                    if (!st) return null;
                    return (
                      <InboxRowCard
                        key={item.id}
                        item={item}
                        unread={!st.read}
                        viewMode={viewMode}
                        reducedMotion={reducedMotion}
                        onOpen={() => setSelectedItemId(item.id)}
                        onAction={(action) => handleAction(item.id, action)}
                      />
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </main>

      {/* Item Detail Sheet (all 11 types) */}
      <BottomSheet
        open={Boolean(selectedItem)}
        onClose={() => setSelectedItemId(null)}
        label={selectedItem ? formatItemText(selectedItem, selectedItem.titleKey) : t("inb.title")}
      >
        {selectedItem && (
          <InboxDetailSheetContent
            item={selectedItem}
            unread={!stateMap[selectedItem.id]?.read}
            viewMode={viewMode}
            purchaseNote={purchaseNote}
            onPurchaseNoteChange={setPurchaseNote}
            purchaseDecision={purchaseDecision}
            onPurchaseDecision={(decision) => {
              setPurchaseDecision(decision);
              handleAction(selectedItem.id, "read");
            }}
            rsvpChoice={rsvpChoice}
            onRsvpChoice={(choice) => {
              setRsvpChoice(choice);
              handleAction(selectedItem.id, "read");
            }}
            taskDone={taskDone}
            onTaskDone={(done) => {
              setTaskDone(done);
              if (done) handleAction(selectedItem.id, "read");
              else showToast(t("inb.toast.preview"));
            }}
            sosOnIt={sosOnIt}
            onSosOnIt={() => {
              setSosOnIt(true);
              handleAction(selectedItem.id, "read");
            }}
            aylaStatus={aylaStatus}
            onAylaStatus={(status) => {
              setAylaStatus(status);
              handleAction(selectedItem.id, "read");
              if (status === "dismissed") setSelectedItemId(null);
            }}
            onSimpleAction={() => {
              handleAction(selectedItem.id, "read");
            }}
            onRowAction={(action) => {
              handleAction(selectedItem.id, action);
              if (action !== "read" && action !== "unread") {
                setSelectedItemId(null);
              }
            }}
          />
        )}
      </BottomSheet>

      {/* Filter & Preview States Sheet */}
      <BottomSheet open={filterOpen} onClose={() => setFilterOpen(false)} label={t("inb.filter")}>
        <h2 className="text-2xl font-extrabold tracking-tight text-ink">{t("inb.filter")}</h2>
        <div className="mt-5 space-y-5">
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {t("inb.title")}
            </h3>
            <div className="grid grid-cols-3 gap-2">
              {(["inbox", "snoozed", "archived"] as InboxViewMode[]).map((mode) => {
                const active = viewMode === mode;
                const badgeCount =
                  mode === "snoozed"
                    ? viewCounts.snoozed
                    : mode === "archived"
                      ? viewCounts.archived
                      : null;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      setViewMode(mode);
                      setFilterOpen(false);
                    }}
                    className={cn(
                      "pressable flex min-h-11 items-center justify-center gap-1.5 rounded-full px-3 text-sm font-semibold",
                      active ? "bg-forest text-white shadow-soft" : "bg-surface text-ink",
                    )}
                  >
                    <span className="truncate">{t(`inb.view.${mode}`)}</span>
                    {badgeCount !== null && (
                      <span
                        className={cn(
                          "rounded-full px-1.5 text-[11px] font-bold tabular-nums",
                          active ? "bg-white/20 text-white" : "bg-white text-muted-foreground",
                        )}
                      >
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {t("inb.previewStates")}
            </h3>
            <div className="space-y-2 rounded-3xl bg-surface p-3">
              <div className="flex min-h-11 items-center justify-between gap-3 px-1">
                <span className="text-sm font-semibold text-ink">{t("inb.simOffline")}</span>
                <Toggle
                  checked={simulateOffline}
                  onChange={setSimulateOffline}
                  label={t("inb.simOffline")}
                />
              </div>
              <div className="flex min-h-11 items-center justify-between gap-3 border-t border-hairline px-1 pt-2">
                <span className="text-sm font-semibold text-ink">{t("inb.simEmpty")}</span>
                <Toggle
                  checked={simulateEmpty}
                  onChange={setSimulateEmpty}
                  label={t("inb.simEmpty")}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="soft"
              icon={RefreshCw}
              onClick={() => {
                setFilterOpen(false);
                triggerSkeletonReload();
              }}
            >
              {t("inb.reloadSkeleton")}
            </Button>
            <Button
              variant="soft"
              icon={RotateCcw}
              onClick={() => {
                handleResetPreview();
                setFilterOpen(false);
              }}
            >
              {t("inb.emptyReset")}
            </Button>
          </div>
        </div>
      </BottomSheet>

      {/* Notification Settings Sheet */}
      <BottomSheet
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        label={t("inb.set.title")}
      >
        <h2 className="text-2xl font-extrabold tracking-tight text-ink">{t("inb.set.title")}</h2>
        <p className="mt-1 text-xs font-medium text-muted-foreground">{t("design.preview")}</p>

        <div className="mt-5 space-y-6">
          {/* Category Toggles — Safety locked ON */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {t("inb.set.categories")}
            </h3>
            <div className="divide-y divide-hairline rounded-3xl bg-surface px-4">
              {INBOX_CATEGORIES.map((category) => {
                const isSafety = category === "safety";
                const meta = CATEGORY_META[category];
                const Icon = meta.icon;
                const label = t(meta.labelKey);
                return (
                  <div
                    key={category}
                    className="flex min-h-[56px] items-center justify-between gap-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={cn(
                          "inline-flex size-9 shrink-0 items-center justify-center rounded-full",
                          meta.badgeBg,
                        )}
                      >
                        <Icon className="size-4" strokeWidth={1.85} aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink">{label}</div>
                        {isSafety && (
                          <div className="text-xs font-medium text-muted-foreground">
                            {t("inb.set.safetyLocked")}
                          </div>
                        )}
                      </div>
                    </div>
                    <Toggle
                      checked={isSafety ? true : settings.categories[category]}
                      disabled={isSafety}
                      onChange={() => {
                        if (isSafety) return;
                        setSettings((prev) => toggleCategorySetting(prev, category));
                      }}
                      label={label}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Per-member mute list */}
          <div>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {t("inb.set.muteMembers")}
            </h3>
            <div className="divide-y divide-hairline rounded-3xl bg-surface px-4">
              {sample.family.map((person) => {
                const muted = settings.mutedMemberIds.includes(person.id);
                return (
                  <div
                    key={person.id}
                    className="flex min-h-[56px] items-center justify-between gap-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar initials={person.initials} size={34} tone={person.tone} />
                      <span className="truncate text-sm font-semibold text-ink">{person.name}</span>
                    </div>
                    <Toggle
                      checked={muted}
                      onChange={() => setSettings((prev) => toggleMutedMember(prev, person.id))}
                      label={`${t("inb.set.muteMembers")}: ${person.name}`}
                    />
                  </div>
                );
              })}
            </div>
          </div>

          {/* Quiet Hours */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <BellOff className="size-4 text-muted-foreground" aria-hidden />
                <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                  {t("inb.set.quietHours")}
                </h3>
              </div>
              <Toggle
                checked={settings.quietHoursEnabled}
                onChange={(v) => setSettings((prev) => ({ ...prev, quietHoursEnabled: v }))}
                label={t("inb.set.quietHours")}
              />
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-3xl bg-surface p-3">
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
                <span>{t("inb.set.from")}</span>
                <input
                  type="time"
                  value={settings.quietFrom}
                  onChange={(e) => setSettings((prev) => ({ ...prev, quietFrom: e.target.value }))}
                  className="min-h-11 rounded-2xl bg-white px-3 text-sm font-semibold text-ink shadow-soft"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs font-semibold text-muted-foreground">
                <span>{t("inb.set.to")}</span>
                <input
                  type="time"
                  value={settings.quietTo}
                  onChange={(e) => setSettings((prev) => ({ ...prev, quietTo: e.target.value }))}
                  className="min-h-11 rounded-2xl bg-white px-3 text-sm font-semibold text-ink shadow-soft"
                />
              </label>
            </div>
          </div>

          {/* Honesty Notice */}
          <p className="rounded-3xl bg-surface-strong px-4 py-3 text-xs leading-relaxed text-muted-foreground">
            {t("inb.set.honesty")}
          </p>
        </div>
      </BottomSheet>

      {/* Preview Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          data-testid="inbox-preview-toast"
          className="pointer-events-none fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-4 py-2.5 text-xs font-semibold text-white shadow-float"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

function InboxRowCard({
  item,
  unread,
  viewMode,
  reducedMotion,
  onOpen,
  onAction,
}: {
  item: SampleInboxItem;
  unread: boolean;
  viewMode: InboxViewMode;
  reducedMotion: boolean;
  onOpen: () => void;
  onAction: (action: "read" | "unread" | "snooze" | "archive" | "restore" | "dismiss") => void;
}) {
  const { t } = useT();
  const meta = CATEGORY_META[item.category];
  const Icon = meta.icon;
  const person = sample.personById(item.personId) ?? sample.currentUser;

  const [dragX, setDragX] = useState(0);
  const startXRef = useRef<number | null>(null);
  const startYRef = useRef<number | null>(null);
  const swipingRef = useRef(false);

  const onTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (reducedMotion || viewMode !== "inbox" || !e.touches[0]) return;
    startXRef.current = e.touches[0].clientX;
    startYRef.current = e.touches[0].clientY;
    swipingRef.current = false;
  };

  const onTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (startXRef.current === null || startYRef.current === null || !e.touches[0]) return;
    const dx = e.touches[0].clientX - startXRef.current;
    const dy = e.touches[0].clientY - startYRef.current;
    if (!swipingRef.current) {
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        swipingRef.current = true;
      } else if (Math.abs(dy) > 12) {
        startXRef.current = null;
        startYRef.current = null;
        return;
      }
    }
    if (swipingRef.current) {
      setDragX(Math.max(-108, Math.min(108, dx)));
    }
  };

  const onTouchEnd = () => {
    if (startXRef.current === null) return;
    const outcome = resolveSwipeOutcome(dragX, INBOX_SWIPE_THRESHOLD);
    startXRef.current = null;
    startYRef.current = null;
    swipingRef.current = false;
    setDragX(0);

    if (outcome === "mark_read") {
      onAction(unread ? "read" : "unread");
    } else if (outcome === "snooze_archive") {
      onAction("snooze");
    }
  };

  const title = t(item.titleKey).replaceAll("{name}", person.name);
  const subtitle = t(item.subtitleKey).replaceAll("{name}", person.name);
  const categoryLabel = t(meta.labelKey);

  return (
    <div
      data-testid={`inbox-row-${item.id}`}
      className="relative overflow-hidden rounded-3xl bg-surface shadow-soft"
    >
      {/* Revealed Swipe Backgrounds (only visible while actively dragging) */}
      {!reducedMotion && dragX !== 0 && (
        <div
          aria-hidden
          className={cn(
            "absolute inset-0 flex items-center justify-between px-5 text-xs font-bold",
            dragX > 0 ? "bg-mint text-forest" : "bg-pastel-peach text-ink",
          )}
        >
          <span className="inline-flex items-center gap-1.5">
            <Check className="size-4" />
            <span>{unread ? t("inb.act.markRead") : t("inb.act.markUnread")}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="size-4" />
            <span>{t("inb.act.snooze")}</span>
          </span>
        </div>
      )}

      <div
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        style={
          reducedMotion
            ? undefined
            : {
                transform: `translateX(${dragX}px)`,
                transition: dragX === 0 ? "transform var(--dur-regular) var(--ease-out)" : "none",
              }
        }
        className="relative rounded-3xl bg-white p-3.5"
      >
        <div className="flex items-start gap-3">
          <div className="relative shrink-0 pt-0.5">
            <span
              className={cn(
                "inline-flex size-11 items-center justify-center rounded-full",
                meta.badgeBg,
              )}
            >
              <Icon className="size-5" strokeWidth={1.85} aria-hidden />
            </span>
          </div>

          <button
            type="button"
            onClick={onOpen}
            className="pressable min-w-0 flex-1 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-forest"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="inline-flex items-center rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-bold text-ink">
                  {categoryLabel}
                </span>
                <span className="truncate text-xs font-medium text-muted-foreground">
                  {person.name}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="text-xs font-medium text-muted-foreground">{t(item.timeKey)}</span>
                {unread ? (
                  <span
                    className="size-2.5 rounded-full bg-forest"
                    aria-label={t("inb.unread")}
                    role="status"
                  />
                ) : (
                  <span className="sr-only">{t("inb.read")}</span>
                )}
              </div>
            </div>

            <div className="mt-1 flex items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p
                  className={cn(
                    "truncate text-[15px] text-ink",
                    unread ? "font-extrabold" : "font-semibold",
                  )}
                >
                  {title}
                </p>
                <p className="mt-0.5 truncate text-sm text-muted-foreground">{subtitle}</p>
              </div>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            </div>
          </button>
        </div>

        {/* Dismiss action for Weekly Summary card */}
        {(item.dismissible || viewMode !== "inbox" || reducedMotion) && (
          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-hairline pt-2.5">
            {viewMode !== "inbox" && (
              <button
                type="button"
                onClick={() => onAction("restore")}
                className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-mint px-3.5 text-xs font-semibold text-forest"
              >
                <RotateCcw className="size-3.5" aria-hidden />
                <span>{t("inb.act.restore")}</span>
              </button>
            )}
            {reducedMotion && viewMode === "inbox" && (
              <>
                <button
                  type="button"
                  onClick={() => onAction(unread ? "read" : "unread")}
                  className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-mint px-3.5 text-xs font-semibold text-forest"
                >
                  <Check className="size-3.5" aria-hidden />
                  <span>{unread ? t("inb.act.markRead") : t("inb.act.markUnread")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAction("snooze")}
                  className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface px-3.5 text-xs font-semibold text-ink"
                >
                  <Clock className="size-3.5" aria-hidden />
                  <span>{t("inb.act.snooze")}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAction("archive")}
                  className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface px-3.5 text-xs font-semibold text-ink"
                >
                  <Archive className="size-3.5" aria-hidden />
                  <span>{t("inb.act.archive")}</span>
                </button>
              </>
            )}
            {item.dismissible && viewMode === "inbox" && (
              <button
                type="button"
                onClick={() => onAction("dismiss")}
                className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface px-3.5 text-xs font-semibold text-muted-foreground"
              >
                <X className="size-3.5" aria-hidden />
                <span>{t("inb.act.dismiss")}</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function InboxDetailSheetContent({
  item,
  unread,
  viewMode,
  purchaseNote,
  onPurchaseNoteChange,
  purchaseDecision,
  onPurchaseDecision,
  rsvpChoice,
  onRsvpChoice,
  taskDone,
  onTaskDone,
  sosOnIt,
  onSosOnIt,
  aylaStatus,
  onAylaStatus,
  onSimpleAction,
  onRowAction,
}: {
  item: SampleInboxItem;
  unread: boolean;
  viewMode: InboxViewMode;
  purchaseNote: string;
  onPurchaseNoteChange: (val: string) => void;
  purchaseDecision: "approved" | "declined" | null;
  onPurchaseDecision: (decision: "approved" | "declined") => void;
  rsvpChoice: "yes" | "maybe" | "no" | null;
  onRsvpChoice: (choice: "yes" | "maybe" | "no") => void;
  taskDone: boolean;
  onTaskDone: (done: boolean) => void;
  sosOnIt: boolean;
  onSosOnIt: () => void;
  aylaStatus: "confirmed" | "dismissed" | null;
  onAylaStatus: (status: "confirmed" | "dismissed") => void;
  onSimpleAction: () => void;
  onRowAction: (action: "read" | "unread" | "snooze" | "archive" | "restore" | "dismiss") => void;
}) {
  const { t } = useT();
  const meta = CATEGORY_META[item.category];
  const Icon = meta.icon;
  const person = sample.personById(item.personId) ?? sample.currentUser;

  const title = t(item.titleKey).replaceAll("{name}", person.name);
  const detail = t(item.detailKey).replaceAll("{name}", person.name);

  return (
    <div data-testid={`inbox-detail-${item.type}`}>
      <div className="flex items-center gap-3">
        <span
          className={cn(
            "inline-flex size-11 shrink-0 items-center justify-center rounded-full",
            meta.badgeBg,
          )}
        >
          <Icon className="size-5" strokeWidth={1.85} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-bold text-ink">
              {t(meta.labelKey)}
            </span>
            <span className="rounded-full bg-pastel-peach px-2.5 py-0.5 text-[11px] font-semibold text-ink">
              {t("sample.label")}
            </span>
            <span className="text-xs font-medium text-muted-foreground">{t(item.timeKey)}</span>
          </div>
          <h2 className="mt-1 text-xl font-extrabold tracking-tight text-ink">{title}</h2>
        </div>
      </div>

      <div className="mt-4 flex items-center gap-3 rounded-3xl bg-surface p-3.5">
        <Avatar initials={person.initials} size={36} tone={person.tone} />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-bold text-ink">{person.name}</div>
          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{detail}</p>
        </div>
      </div>

      {/* Item-specific interactive preview controls */}
      <div className="mt-4 space-y-3">
        {item.type === "purchase_request" && (
          <div className="space-y-3">
            <label className="block">
              <span className="mb-1.5 block text-xs font-semibold text-muted-foreground">
                {t("m5.decisionNote")}
              </span>
              <input
                type="text"
                value={purchaseNote}
                onChange={(e) => onPurchaseNoteChange(e.target.value)}
                placeholder={t("m5.noteOptional")}
                maxLength={100}
                className="min-h-11 w-full rounded-2xl bg-surface px-4 text-sm text-ink placeholder:text-muted-foreground"
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <Button variant="primary" onClick={() => onPurchaseDecision("approved")}>
                {t("m5.approve")}
              </Button>
              <Button variant="soft" onClick={() => onPurchaseDecision("declined")}>
                {t("m5.decline")}
              </Button>
            </div>
            {purchaseDecision && (
              <p className="text-xs font-semibold text-forest">
                {purchaseDecision === "approved"
                  ? t("m5.status.approved")
                  : t("m5.status.declined")}
                {" · "}
                {t("design.preview")}
              </p>
            )}
          </div>
        )}

        {item.type === "allowance_paid" && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-2xl bg-mint p-3 text-center">
                <div className="text-[11px] font-semibold text-forest">{t("m5.bucket.spend")}</div>
                <div className="mt-0.5 text-base font-extrabold tabular-nums text-ink">25 ₼</div>
              </div>
              <div className="rounded-2xl bg-pastel-blue p-3 text-center">
                <div className="text-[11px] font-semibold text-ink">{t("m5.bucket.save")}</div>
                <div className="mt-0.5 text-base font-extrabold tabular-nums text-ink">15 ₼</div>
              </div>
              <div className="rounded-2xl bg-pastel-peach p-3 text-center">
                <div className="text-[11px] font-semibold text-ink">{t("m5.bucket.give")}</div>
                <div className="mt-0.5 text-base font-extrabold tabular-nums text-ink">10 ₼</div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">{t("m5.honesty")}</p>
          </div>
        )}

        {item.type === "event_invite" && (
          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-2">
              {(["yes", "maybe", "no"] as const).map((choice) => {
                const selected = rsvpChoice === choice;
                return (
                  <Button
                    key={choice}
                    variant={selected ? "primary" : "soft"}
                    onClick={() => onRsvpChoice(choice)}
                  >
                    {t(`inb.item.invite.${choice}`)}
                  </Button>
                );
              })}
            </div>
          </div>
        )}

        {item.type === "conflict_notice" && (
          <Button variant="primary" className="w-full" onClick={onSimpleAction}>
            {t("inb.item.conflict.review")}
          </Button>
        )}

        {item.type === "task_assigned" && (
          <div className="rounded-3xl bg-surface px-4 py-2">
            <Checkbox
              checked={taskDone}
              onChange={onTaskDone}
              drawStrike
              label={t("inb.item.task.done")}
            />
          </div>
        )}

        {item.type === "ping_received" && (
          <Button variant="primary" icon={Heart} className="w-full" onClick={onSimpleAction}>
            {t("inb.item.ping.heart")}
          </Button>
        )}

        {item.type === "arrival_alert" && (
          <Button variant="soft" icon={MapPin} className="w-full" onClick={onSimpleAction}>
            {t("m6.sos.viewOnMap")}
          </Button>
        )}

        {item.type === "sos_alert" && (
          <div className="space-y-3 rounded-3xl bg-pastel-peach p-4">
            <p className="text-sm font-bold text-ink">
              <a href="tel:112" className="underline decoration-danger/50 underline-offset-2">
                {t("m6.honesty.call112")}
              </a>
            </p>
            <div className="flex flex-wrap gap-2">
              <a
                href="tel:112"
                className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-forest px-4 text-sm font-semibold text-white shadow-soft"
              >
                <Phone className="size-4" aria-hidden />
                <span>{t("m6.sos.callPerson")}</span>
              </a>
              <Button variant={sosOnIt ? "soft" : "primary"} icon={Check} onClick={onSosOnIt}>
                {sosOnIt ? t("m6.sos.onItConfirmed") : t("m6.sos.onIt")}
              </Button>
              <Button variant="soft" icon={MapPin} onClick={onSimpleAction}>
                {t("m6.sos.viewOnMap")}
              </Button>
            </div>
          </div>
        )}

        {item.type === "grocery_reminder" && (
          <Button variant="primary" icon={ShoppingCart} className="w-full" onClick={onSimpleAction}>
            {t("inb.item.grocery.add")}
          </Button>
        )}

        {item.type === "ayla_suggestion" && (
          <div className="space-y-2.5">
            <p className="text-xs font-medium text-muted-foreground">{t("inb.item.ayla.sub")}</p>
            <div className="grid grid-cols-2 gap-2.5">
              <Button variant="primary" onClick={() => onAylaStatus("confirmed")}>
                {t("inb.item.ayla.confirm")}
              </Button>
              <Button variant="soft" onClick={() => onAylaStatus("dismissed")}>
                {t("inb.act.dismiss")}
              </Button>
            </div>
            {aylaStatus === "confirmed" && (
              <p className="text-xs font-semibold text-forest">{t("inb.toast.preview")}</p>
            )}
          </div>
        )}

        {item.type === "weekly_summary" && (
          <Button variant="soft" icon={X} className="w-full" onClick={() => onRowAction("dismiss")}>
            {t("inb.act.dismiss")}
          </Button>
        )}
      </div>

      {/* Footer row management controls */}
      <div className="mt-5 flex flex-wrap gap-2 border-t border-hairline pt-4">
        <button
          type="button"
          onClick={() => onRowAction(unread ? "read" : "unread")}
          className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface px-4 text-xs font-semibold text-ink"
        >
          <Check className="size-4 text-forest" aria-hidden />
          <span>{unread ? t("inb.act.markRead") : t("inb.act.markUnread")}</span>
        </button>
        {viewMode === "inbox" ? (
          <>
            <button
              type="button"
              onClick={() => onRowAction("snooze")}
              className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface px-4 text-xs font-semibold text-ink"
            >
              <Clock className="size-4 text-muted-foreground" aria-hidden />
              <span>{t("inb.act.snooze")}</span>
            </button>
            <button
              type="button"
              onClick={() => onRowAction("archive")}
              className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-surface px-4 text-xs font-semibold text-ink"
            >
              <Archive className="size-4 text-muted-foreground" aria-hidden />
              <span>{t("inb.act.archive")}</span>
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => onRowAction("restore")}
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-mint px-4 text-xs font-semibold text-forest"
          >
            <RotateCcw className="size-4" aria-hidden />
            <span>{t("inb.act.restore")}</span>
          </button>
        )}
      </div>
    </div>
  );
}
