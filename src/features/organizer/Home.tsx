import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Mic, Plus, RefreshCw } from "lucide-react";
import { Orb } from "@/components/ailem/Orb";
import { Skeleton } from "@/components/ailem/primitives";
import { RealMomentsSection } from "@/features/account/RealMomentsSection";
import type { AccountData } from "@/features/account/functions";
import { resolveMemberAvatarProps } from "@/features/profile/firebaseRepository";
import { MemberAvatar } from "@/features/profile/MemberAvatar";
import type { MapColor } from "@/features/profile/types";
import { AdultPendingRequestsBanner } from "@/features/money/AdultMoneyScreen";
import { ChildMoneyHomeCard } from "@/features/money/ChildMoneyScreen";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import { localizedDate } from "@/lib/calendar";
import { dayPart } from "@/lib/greeting";
import { cn } from "@/lib/utils";
import { EventDetails } from "./Calendar";
import { ErrorNotice, RecordCheckbox, useOrganizerAction } from "./Common";
import { EventEditor } from "./EventEditor";
import { HomeTimeline } from "./HomeTimeline";
import { QuickAdd } from "./QuickAdd";
import { RecordEditor } from "./RecordEditor";
import { organizerQuery, type LoadedEvent, type TaskRow } from "./data";
import {
  canEditHomeEvent,
  dismissHomeHint,
  getContextualAylaSuggestions,
  isHomeHintDismissed,
  readPrunedDoneMap,
  resolveGreetingName,
  setEventDone,
  type DoneEntry,
} from "./homeEvents";
import {
  addDate,
  expandEvent,
  instantRange,
  localFields,
  todayInZone,
  type Occurrence,
} from "./time";

export const AYLA_ENABLED_FOR_YOUTH = true;
export const MOMENTS_ENABLED = false;

const PULL_TRIGGER = 64;
const MEMBER_COLORS: readonly MapColor[] = ["mint", "sky", "coral", "amber", "forest", "rose"];

const isReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function RealHome({
  account,
  onCalendar,
  pendingMoneyCount = 0,
  onOpenFinance,
  onOpenChildMoney,
  overlayOpen = false,
  onGoToAi,
}: {
  account: AccountData;
  onCalendar: () => void;
  pendingMoneyCount?: number;
  onOpenFinance?: () => void;
  onOpenChildMoney?: () => void;
  overlayOpen?: boolean;
  onOpenInbox?: () => void;
  unreadAlertsCount?: number;
  onOpenMessages?: () => void;
  onGoToAi?: (initialPrompt?: string) => void;
}) {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"mine" | "family">("mine");
  const [quick, setQuick] = useState(false);
  const [chosen, setChosen] = useState<Occurrence | null>(null);
  const [editingEvent, setEditingEvent] = useState<LoadedEvent | null>(null);
  const [createEventOpen, setCreateEventOpen] = useState(false);
  const [inlineRecordKind, setInlineRecordKind] = useState<"task" | "item" | null>(null);
  const [optimistic, setOptimistic] = useState<Record<string, boolean>>({});
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [deviceNoteDismissed, setDeviceNoteDismissed] = useState(() =>
    isHomeHintDismissed("deviceDone"),
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<number | null>(null);

  const zone = account.profile?.timezone ?? "Asia/Baku";
  const userId = account.profile?.id ?? "";
  const familyId = account.family?.id ?? "";
  const member = account.membership?.id;
  const memberKey = member ?? userId ?? "self";
  const role = account.membership?.role;
  const isYouth = role === "child" || role === "teen";
  const isChild = role === "child";
  const youthTone = isChild ? "child" : "teen";
  const effectiveMode = isYouth ? "mine" : mode;

  const today = todayInZone(zone);
  const [doneMap, setDoneMap] = useState<Record<string, DoneEntry>>(() => readPrunedDoneMap(today));

  useEffect(() => {
    setDoneMap(readPrunedDoneMap(today));
  }, [today, memberKey]);

  const range = instantRange(today, addDate(today, effectiveMode === "mine" ? 1 : 8), zone);
  const eventsQ = useInfiniteQuery(
    organizerQuery(
      {
        familyId,
        section: "calendar",
        from: new Date(
          Math.min(Date.parse(range.from), Date.parse(`${today}T00:00:00Z`)),
        ).toISOString(),
        to: new Date(
          Math.max(
            Date.parse(range.to),
            Date.parse(`${addDate(today, effectiveMode === "mine" ? 1 : 8)}T00:00:00Z`),
          ),
        ).toISOString(),
        mode: effectiveMode,
      },
      userId,
    ),
  );
  const tasksQ = useInfiniteQuery(
    organizerQuery(
      { familyId, section: "tasks", mode: effectiveMode, openOnly: true, take: 5 },
      userId,
    ),
  );
  const listsQ = useInfiniteQuery({
    ...organizerQuery({ familyId, section: "main_list", mode: "all" }, userId),
    enabled: !isYouth && effectiveMode === "family",
  });
  const lists = listsQ.data?.pages.flatMap((p) => p.lists).filter((l) => !l.archived_at) ?? [];
  const main = lists.find((l) => l.kind === "weekly") ?? lists[0];
  const itemsQ = useInfiniteQuery({
    ...organizerQuery(
      {
        familyId,
        section: "items",
        ...(main ? { listId: main.id } : {}),
        mode: "all",
        openOnly: true,
        take: 5,
      },
      userId,
    ),
    enabled: !isYouth && effectiveMode === "family" && Boolean(main),
  });

  const events = useMemo(() => eventsQ.data?.pages.flatMap((p) => p.events) ?? [], [eventsQ.data]);
  const occurrences = useMemo(() => {
    const expanded = events
      .filter((e) =>
        effectiveMode === "family"
          ? e.visibility === "family"
          : e.created_by === userId || e.event_participants.some((p) => p.member_id === member),
      )
      .flatMap((e) =>
        expandEvent(
          e,
          today,
          addDate(today, effectiveMode === "mine" ? 1 : 8),
          zone,
          e.event_exceptions.map((x) => x.occurrence_date),
        ),
      )
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));

    const tomorrow = addDate(today, 1);
    const todayItems = expanded.filter((o) => o.date < tomorrow);
    const futureItems = expanded.filter((o) => o.date >= tomorrow).slice(0, 5);
    return [...todayItems, ...futureItems];
  }, [events, effectiveMode, userId, member, today, zone]);

  const tasks =
    tasksQ.data?.pages.flatMap((p) => p.tasks).filter((task) => task.status === "open") ?? [];
  const groceries = itemsQ.data?.pages.flatMap((p) => p.items).filter((i) => !i.is_checked) ?? [];

  const op = useOrganizerAction(familyId);
  const toggleTask = async (task: TaskRow, value: boolean) => {
    setOptimistic((old) => ({ ...old, [task.id]: value }));
    await op.run("task_status", task.id, { value });
    setOptimistic((old) => {
      const next = { ...old };
      delete next[task.id];
      return next;
    });
  };

  const handleToggleEventDone = useCallback(
    (occ: Occurrence, nextDone: boolean) => {
      const updated = setEventDone({
        memberId: memberKey,
        eventId: occ.event.id,
        occurrenceDate: occ.date,
        today,
        done: nextDone,
      });
      setDoneMap(updated);
    },
    [memberKey, today],
  );

  const handleOpenSettings = useCallback(
    (occ: Occurrence) => {
      const target = events.find((e) => e.id === occ.event.id) ?? occ.event;
      if (!canEditHomeEvent(target, account)) return;
      setEditingEvent(target);
    },
    [account, events],
  );

  const handleDismissDeviceNote = useCallback(() => {
    dismissHomeHint("deviceDone");
    setDeviceNoteDismissed(true);
  }, []);

  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const calls: Promise<unknown>[] = [eventsQ.refetch(), tasksQ.refetch()];
      if (!isYouth && effectiveMode === "family") {
        calls.push(listsQ.refetch());
        if (main) calls.push(itemsQ.refetch());
      }
      await Promise.all(calls);
    } finally {
      setRefreshing(false);
    }
  };

  const scroller = () =>
    (rootRef.current?.closest("main") as HTMLElement | null) ??
    (rootRef.current?.closest(".tab-panel") as HTMLElement | null);

  const busy = eventsQ.isPending || tasksQ.isPending;
  const currentHour = (() => {
    const hh = Number.parseInt(localFields(new Date().toISOString(), zone).time.slice(0, 2), 10);
    return Number.isFinite(hh) ? hh : new Date().getHours();
  })();
  const greeting = dayPart(currentHour);
  const selected = chosen ? events.find((e) => e.id === chosen.event.id) : undefined;
  const displayName = account.profile?.display_name ?? "";
  const greetingName = resolveGreetingName(displayName, account.membership?.nickname);
  const activeMembers = account.members.filter((m) => m.status === "active");
  const hasAnyDoneOnDevice = Object.keys(doneMap).length > 0;
  const showDeviceNote = hasAnyDoneOnDevice && !deviceNoteDismissed;
  const showAylaStrip = Boolean(onGoToAi) && (!isYouth || AYLA_ENABLED_FOR_YOUTH);
  const anySheetOpen =
    overlayOpen ||
    quick ||
    createEventOpen ||
    Boolean(editingEvent) ||
    inlineRecordKind !== null ||
    Boolean(chosen && selected);

  const groceriesLoadedAndEmpty =
    !isYouth &&
    effectiveMode === "family" &&
    listsQ.isSuccess &&
    (!main || (itemsQ.isSuccess && groceries.length === 0));

  const aylaSuggestions = useMemo(
    () =>
      getContextualAylaSuggestions({
        isYouth,
        hour: currentHour,
        groceriesLoadedAndEmpty,
        openTasksCount: tasks.length,
      }),
    [isYouth, currentHour, groceriesLoadedAndEmpty, tasks.length],
  );

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isReducedMotion()) return;
    touchStart.current =
      (scroller()?.scrollTop ?? 0) <= 0 && !busy && !refreshing
        ? (e.touches[0]?.clientY ?? null)
        : null;
  };
  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (touchStart.current === null) return;
    const dy = (e.touches[0]?.clientY ?? 0) - touchStart.current;
    setPull(dy > 0 ? Math.min(96, dy * 0.5) : 0);
  };
  const handleTouchEnd = () => {
    if (touchStart.current !== null && pull >= PULL_TRIGGER) {
      void refresh();
    }
    touchStart.current = null;
    setPull(0);
  };

  const pullIndicator = (
    <div
      className="flex items-center justify-center overflow-hidden text-forest"
      style={{
        height: refreshing ? 40 : pull * 0.6,
        transition:
          pull || isReducedMotion() ? "none" : "height var(--dur-regular) var(--ease-out)",
      }}
      aria-live="polite"
    >
      {(pull > 0 || refreshing) && (
        <span className="inline-flex size-8 items-center justify-center rounded-full bg-card shadow-soft">
          <RefreshCw
            className={cn("size-4", refreshing && !isReducedMotion() && "refresh-spin")}
            style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)` }}
            aria-hidden
          />
          <span className="sr-only">{t("home.refreshing")}</span>
        </span>
      )}
    </div>
  );

  const formattedFullDate = localizedDate(today, lang, {
    weekday: "long",
    day: "numeric",
    month: "long",
  });

  const greetingHeader = (
    <div className="space-y-1">
      <div className="flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-muted-foreground">
        <span className="shrink-0">{formattedFullDate}</span>
        {account.family?.name && (
          <>
            <span aria-hidden>·</span>
            <span data-testid="home-family-chip" className="min-w-0 truncate">
              {account.family.name}
            </span>
            <Sticker name="house" size={16} className="shrink-0" />
          </>
        )}
      </div>

      <p className="text-[15px] font-medium text-muted-foreground">
        {isYouth ? t(`real.home.greetPrefix.${youthTone}`) : t(`real.home.greetPrefix.${greeting}`)}
      </p>
      <h1
        data-testid="home-greeting-name"
        className="truncate text-[28px] font-extrabold leading-[1.15] tracking-[-0.03em] text-ink"
      >
        {greetingName}
      </h1>
    </div>
  );

  const aylaStrip = showAylaStrip && (
    <div className="space-y-2.5" data-testid="home-ayla-strip-section">
      <button
        type="button"
        data-testid="home-ayla-strip"
        onClick={() => onGoToAi?.()}
        className="pressable flex h-14 w-full items-center gap-3 rounded-full border border-hairline bg-card px-3.5 text-left shadow-soft"
      >
        <Orb state="idle" size={28} />
        <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-muted-foreground">
          {t("real.home.aylaPlaceholder")}
        </span>
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-forest">
          <Mic className="size-4" strokeWidth={2} aria-hidden />
        </span>
      </button>

      {aylaSuggestions.length > 0 && (
        <div
          data-testid="home-ayla-chips-row"
          className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto pb-0.5"
        >
          {aylaSuggestions.slice(0, 2).map((chip) => (
            <button
              type="button"
              key={chip.id}
              data-testid={`home-ayla-suggestion-${chip.id}`}
              onClick={() => onGoToAi?.(t(chip.promptKey))}
              className="pressable inline-flex min-h-9 shrink-0 items-center whitespace-nowrap rounded-full border border-hairline bg-surface px-3.5 py-1.5 text-[13px] font-semibold text-ink"
            >
              {t(chip.labelKey)}
            </button>
          ))}
        </div>
      )}
    </div>
  );

  const adultScopeSwitch = (
    <div
      role="tablist"
      aria-label={t("cal.today")}
      className="relative grid h-9 min-w-[164px] grid-cols-2 rounded-full bg-surface-strong p-0.5"
    >
      <span
        className="absolute inset-y-0.5 left-0.5 rounded-full bg-card shadow-soft"
        style={{
          width: "calc((100% - 4px) / 2)",
          transform: `translateX(${mode === "family" ? 100 : 0}%)`,
          transition: "transform var(--dur-regular) var(--ease-spring)",
        }}
        aria-hidden
      />
      {(
        [
          { value: "mine", label: t("seg.myDay") },
          { value: "family", label: t("seg.ourFamily") },
        ] as const
      ).map((opt) => {
        const selectedOpt = mode === opt.value;
        return (
          <button
            type="button"
            key={opt.value}
            role="tab"
            aria-selected={selectedOpt}
            onClick={() => setMode(opt.value)}
            className={cn(
              "pressable relative z-10 flex h-8 items-center justify-center whitespace-nowrap rounded-full px-2.5 text-xs font-semibold",
              selectedOpt ? "text-forest" : "text-muted-foreground",
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );

  const familyMembersStrip =
    mode === "family" && activeMembers.length > 0 ? (
      <div
        data-testid="home-members-strip"
        className="no-scrollbar -mx-5 flex gap-3.5 overflow-x-auto px-5 pb-1"
      >
        {activeMembers.map((m, idx) => {
          const avatarProps = resolveMemberAvatarProps(
            m,
            MEMBER_COLORS[idx % MEMBER_COLORS.length]!,
            familyId,
          );
          return (
            <div key={m.id} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5">
              <MemberAvatar
                name={avatarProps.name}
                avatar={avatarProps.avatar}
                mapColor={avatarProps.mapColor}
                familyId={avatarProps.familyId}
                memberId={avatarProps.memberId}
                size={54}
              />
              <span className="w-full truncate text-center text-xs font-semibold text-ink">
                {resolveGreetingName(m.display_name, m.nickname) || m.display_name}
              </span>
            </div>
          );
        })}
      </div>
    ) : null;

  const tasksCard = (
    <HomeSection
      title={t("home.tasks")}
      count={tasks.length}
      action={
        <button
          type="button"
          onClick={() => navigate({ to: "/tasks" })}
          className="pressable min-h-11 rounded-full px-2.5 text-sm font-semibold text-forest"
        >
          {t("home.seeAll")}
        </button>
      }
    >
      {tasks.length === 0 ? (
        <div
          data-testid="home-tasks-empty"
          className="flex min-h-12 items-center gap-3 rounded-[20px] border border-hairline bg-card px-4 py-1.5 shadow-soft"
        >
          <Sticker name="check" size={24} className="shrink-0" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium text-muted-foreground">
            {t("real.home.emptyTasksShort")}
          </span>
          <button
            type="button"
            data-testid="home-empty-add-task"
            onClick={() => setInlineRecordKind("task")}
            className="pressable inline-flex min-h-11 shrink-0 items-center whitespace-nowrap px-2 text-sm font-semibold text-forest"
          >
            {t("real.home.addShort")}
          </button>
        </div>
      ) : (
        <div
          data-testid="home-tasks-card"
          className="divide-y divide-hairline rounded-[20px] border border-hairline bg-card p-4 shadow-soft"
        >
          {tasks.slice(0, 3).map((task) => (
            <div className="py-1.5 first:pt-0 last:pb-0" key={task.id}>
              <RecordCheckbox
                drawStrike
                label={task.title}
                checked={optimistic[task.id] ?? false}
                disabled={
                  op.pending ||
                  !(
                    task.created_by === userId ||
                    task.assigned_member_id === member ||
                    role === "owner"
                  )
                }
                onChange={(v) => void toggleTask(task, v)}
              />
            </div>
          ))}
        </div>
      )}
    </HomeSection>
  );

  const floatingAddAndSheets = (
    <>
      {!anySheetOpen && (
        <button
          type="button"
          data-testid="home-floating-add-btn"
          aria-label={t("real.home.quickAddAria")}
          onClick={() => setQuick(true)}
          className="pressable calendar-add-dock inline-flex size-[52px] items-center justify-center rounded-full bg-forest text-primary-foreground shadow-float"
        >
          <Plus className="size-6" strokeWidth={2.4} aria-hidden />
        </button>
      )}

      {quick && (
        <QuickAdd
          account={account}
          date={today}
          onClose={() => setQuick(false)}
          {...(onGoToAi ? { onAskAyla: () => onGoToAi() } : {})}
        />
      )}
      {createEventOpen && (
        <EventEditor account={account} date={today} onClose={() => setCreateEventOpen(false)} />
      )}
      {editingEvent && (
        <EventEditor account={account} event={editingEvent} onClose={() => setEditingEvent(null)} />
      )}
      {inlineRecordKind === "task" && (
        <RecordEditor kind="task" account={account} onClose={() => setInlineRecordKind(null)} />
      )}
      {inlineRecordKind === "item" && main && (
        <RecordEditor
          kind="item"
          account={account}
          listId={main.id}
          onClose={() => setInlineRecordKind(null)}
        />
      )}
      {chosen && selected && (
        <EventDetails
          account={account}
          occurrence={chosen}
          event={selected}
          onClose={() => setChosen(null)}
        />
      )}
    </>
  );

  // Youth Home experience for child & teen accounts
  if (isYouth) {
    return (
      <div
        ref={rootRef}
        data-testid="real-youth-home"
        data-child={isChild}
        className="youth-experience min-h-full space-y-5 pb-28"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {pullIndicator}
        {greetingHeader}
        {aylaStrip}
        {MOMENTS_ENABLED && <RealMomentsSection />}

        <ErrorNotice error={op.error} />

        {busy ? (
          <HomeSkeleton label={t("home.loading")} />
        ) : (
          <div className="space-y-5">
            {eventsQ.isError && <ErrorNotice error="load" onRetry={() => void eventsQ.refetch()} />}
            {tasksQ.isError && <ErrorNotice error="load" onRetry={() => void tasksQ.refetch()} />}

            <HomeTimeline
              account={account}
              occurrences={occurrences}
              today={today}
              zone={zone}
              doneMap={doneMap}
              onToggleDone={handleToggleEventDone}
              onOpenDetails={setChosen}
              onOpenSettings={handleOpenSettings}
              onAddEvent={() => setCreateEventOpen(true)}
              onSeeAll={onCalendar}
              sectionTitle={t("cal.today")}
              deviceNoteVisible={showDeviceNote}
              onDismissDeviceNote={handleDismissDeviceNote}
            />

            {familyId && member && onOpenChildMoney && (
              <ChildMoneyHomeCard
                familyId={familyId}
                childMemberId={member}
                onOpen={onOpenChildMoney}
              />
            )}

            {tasksCard}
          </div>
        )}

        {floatingAddAndSheets}
      </div>
    );
  }

  // Adult Home experience
  return (
    <div
      ref={rootRef}
      data-testid="real-adult-home"
      className="space-y-5 pb-28"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {pullIndicator}
      {greetingHeader}
      {aylaStrip}

      {busy ? (
        <HomeSkeleton label={t("home.loading")} />
      ) : (
        <div className="space-y-5">
          {MOMENTS_ENABLED && <RealMomentsSection />}

          {pendingMoneyCount > 0 && onOpenFinance && (
            <AdultPendingRequestsBanner count={pendingMoneyCount} onOpenFinance={onOpenFinance} />
          )}

          <ErrorNotice error={op.error} />

          <div key={mode} className="scope-in space-y-5">
            {eventsQ.isError && <ErrorNotice error="load" onRetry={() => void eventsQ.refetch()} />}
            {tasksQ.isError && <ErrorNotice error="load" onRetry={() => void tasksQ.refetch()} />}

            <HomeTimeline
              account={account}
              occurrences={occurrences}
              today={today}
              zone={zone}
              doneMap={doneMap}
              onToggleDone={handleToggleEventDone}
              onOpenDetails={setChosen}
              onOpenSettings={handleOpenSettings}
              onAddEvent={() => setCreateEventOpen(true)}
              onSeeAll={onCalendar}
              sectionTitle={t("cal.today")}
              headerRight={adultScopeSwitch}
              afterHeaderSlot={familyMembersStrip}
              deviceNoteVisible={showDeviceNote}
              onDismissDeviceNote={handleDismissDeviceNote}
            />

            {tasksCard}

            {mode === "family" && listsQ.isError && (
              <ErrorNotice error="load" onRetry={() => void listsQ.refetch()} />
            )}
            {mode === "family" && itemsQ.isError && (
              <ErrorNotice error="load" onRetry={() => void itemsQ.refetch()} />
            )}

            {mode === "family" && (
              <HomeSection
                title={t("home.groceries")}
                count={groceries.length}
                action={
                  <button
                    type="button"
                    onClick={() => navigate({ to: "/groceries" })}
                    className="pressable min-h-11 rounded-full px-2.5 text-sm font-semibold text-forest"
                  >
                    {t("home.seeAll")}
                  </button>
                }
              >
                {groceries.length === 0 ? (
                  <div
                    data-testid="home-groceries-empty"
                    className="flex min-h-12 items-center gap-3 rounded-[20px] border border-hairline bg-card px-4 py-1.5 shadow-soft"
                  >
                    <Sticker name="cloche" size={24} className="shrink-0" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium text-muted-foreground">
                      {t("real.home.emptyGroceriesShort")}
                    </span>
                    <button
                      type="button"
                      data-testid="home-empty-add-grocery"
                      onClick={() => {
                        if (main) {
                          setInlineRecordKind("item");
                        } else {
                          setQuick(true);
                        }
                      }}
                      className="pressable inline-flex min-h-11 shrink-0 items-center whitespace-nowrap px-2 text-sm font-semibold text-forest"
                    >
                      {t("real.home.addShort")}
                    </button>
                  </div>
                ) : (
                  <div
                    data-testid="home-groceries-card"
                    className="divide-y divide-hairline rounded-[20px] border border-hairline bg-card p-4 shadow-soft"
                  >
                    {groceries.slice(0, 3).map((item) => (
                      <div
                        key={item.id}
                        className="flex min-h-11 items-center justify-between gap-2 py-2 text-sm first:pt-0 last:pb-0"
                      >
                        <span className="min-w-0 break-words font-medium text-ink">
                          {item.name}
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-muted-foreground">
                          {item.quantity}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </HomeSection>
            )}
          </div>
        </div>
      )}

      {floatingAddAndSheets}
    </div>
  );
}

function HomeSection({
  title,
  count,
  action,
  className,
  children,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={className}>
      <div className="mb-2 flex min-h-10 items-center gap-2">
        <h2 className="text-[17px] font-semibold leading-tight text-ink">{title}</h2>
        {typeof count === "number" && (
          <span className="text-[13px] font-medium tabular-nums text-muted-foreground">
            {count}
          </span>
        )}
        <span className="flex-1" />
        {action}
      </div>
      {children}
    </section>
  );
}

function HomeSkeleton({ label }: { label: string }) {
  return (
    <div className="space-y-4" role="status" aria-label={label}>
      <Skeleton className="h-28 w-full rounded-[22px]" />
      <div className="space-y-2">
        <Skeleton className="h-5 w-24" />
        <Skeleton className="h-12 w-full rounded-[20px]" />
      </div>
    </div>
  );
}
