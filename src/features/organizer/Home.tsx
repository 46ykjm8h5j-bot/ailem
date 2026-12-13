import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ListTodo, MessageCircle, Plus, RefreshCw, ShoppingBasket, Sparkles } from "lucide-react";
import { InboxBellButton } from "@/components/ailem/InboxBellButton";
import { Avatar, SegmentedControl, Skeleton } from "@/components/ailem/primitives";
import { RealMomentsSection } from "@/features/account/RealMomentsSection";
import type { AccountData } from "@/features/account/functions";
import { initials } from "@/features/account/rules";
import { AdultPendingRequestsBanner } from "@/features/money/AdultMoneyScreen";
import { ChildMoneyHomeCard } from "@/features/money/ChildMoneyScreen";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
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
  isHomeHintDismissed,
  readPrunedDoneMap,
  setEventDone,
  type DoneEntry,
} from "./homeEvents";
import { addDate, expandEvent, instantRange, todayInZone, type Occurrence } from "./time";

const PULL_TRIGGER = 64;
const MEMBER_TONES = ["mint", "blue", "peach"] as const;

const isReducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function RealHome({
  account,
  onCalendar,
  pendingMoneyCount = 0,
  onOpenFinance,
  onOpenChildMoney,
  onOpenInbox,
  unreadAlertsCount = 0,
  onOpenMessages,
  onGoToAi,
}: {
  account: AccountData;
  onCalendar: () => void;
  pendingMoneyCount?: number;
  onOpenFinance?: () => void;
  onOpenChildMoney?: () => void;
  onOpenInbox?: () => void;
  unreadAlertsCount?: number;
  onOpenMessages?: () => void;
  onGoToAi?: () => void;
}) {
  const { t } = useT();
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
  const greeting = dayPart(new Date().getHours());
  const selected = chosen ? events.find((e) => e.id === chosen.event.id) : undefined;
  const displayName = account.profile?.display_name ?? "";
  const activeMembers = account.members.filter((m) => m.status === "active");
  const hasAnyDoneOnDevice = Object.keys(doneMap).length > 0;
  const showDeviceNote = hasAnyDoneOnDevice && !deviceNoteDismissed;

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
        <span className="inline-flex size-8 items-center justify-center rounded-full bg-white shadow-soft">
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

  const greetingHeader = (
    <div className="space-y-2.5">
      <div className="flex items-center gap-3">
        <Avatar initials={initials(displayName)} tone="mint" size={44} />
        <div className="min-w-0 flex-1">
          <h1 className="break-words text-[22px] font-extrabold leading-tight tracking-[-0.03em] text-ink">
            {isYouth
              ? t(`youth.${youthTone}.greeting`).replace("{name}", displayName)
              : t(`home.greeting.${greeting}`).replace("{name}", displayName)}
          </h1>
          {account.family?.name && (
            <span
              data-testid="home-family-chip"
              className="mt-1 inline-flex max-w-full items-center truncate rounded-full bg-surface px-2.5 py-0.5 text-xs font-semibold text-muted-foreground"
            >
              {account.family.name}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <InboxBellButton count={unreadAlertsCount} onClick={onOpenInbox} />
          <button
            type="button"
            data-testid="home-messages-btn"
            aria-label={t("real.home.openMessages")}
            onClick={onOpenMessages}
            className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-ink shadow-float"
          >
            <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
          </button>
        </div>
      </div>

      {/* At most ONE non-wrapping suggestion chip for Ayla */}
      {onGoToAi && (
        <div className="flex min-w-0">
          <button
            type="button"
            data-testid="home-ayla-suggestion"
            onClick={onGoToAi}
            className="pressable inline-flex max-w-full min-h-10 items-center gap-2 overflow-hidden whitespace-nowrap rounded-full bg-mint px-3.5 text-sm font-semibold text-forest"
          >
            <Sparkles className="size-3.5 shrink-0 text-forest" strokeWidth={2} aria-hidden />
            <span className="truncate">
              {isYouth ? t(`youth.${youthTone}.plan`) : t("home.suggest.plan")}
            </span>
          </button>
        </div>
      )}
    </div>
  );

  const tasksCard = (
    <HomeSection
      title={t("home.tasks")}
      icon={ListTodo}
      count={tasks.length}
      action={
        <button
          type="button"
          onClick={() => navigate({ to: "/tasks" })}
          className="pressable min-h-11 rounded-full px-3 text-sm font-semibold text-forest"
        >
          {t("home.seeAll")}
        </button>
      }
    >
      {tasks.length === 0 ? (
        <div
          data-testid="home-tasks-empty"
          className="flex flex-col items-center gap-2.5 rounded-[20px] bg-white p-4 text-center shadow-soft"
        >
          <Sticker name="check" size={38} />
          <p className="text-sm font-medium text-muted-foreground">{t("real.home.emptyTasks")}</p>
          <button
            type="button"
            data-testid="home-empty-add-task"
            onClick={() => setInlineRecordKind("task")}
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-mint px-4 text-sm font-semibold text-forest"
          >
            <Plus className="size-4" strokeWidth={2.2} aria-hidden />
            <span>{t("real.home.addTask")}</span>
          </button>
        </div>
      ) : (
        <div
          data-testid="home-tasks-card"
          className="divide-y divide-hairline rounded-[20px] bg-white p-4 shadow-soft"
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
      {/* ONE floating "+" button above bottom nav */}
      <button
        type="button"
        data-testid="home-floating-add-btn"
        aria-label={t("real.home.quickAddAria")}
        onClick={() => setQuick(true)}
        className="pressable calendar-add-dock inline-flex size-14 items-center justify-center rounded-full bg-forest text-white shadow-float"
      >
        <Plus className="size-6" strokeWidth={2.4} aria-hidden />
      </button>

      {quick && (
        <QuickAdd
          account={account}
          date={today}
          onClose={() => setQuick(false)}
          {...(onGoToAi ? { onAskAyla: onGoToAi } : {})}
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
        className="youth-experience min-h-full space-y-4 pb-24"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {pullIndicator}
        {greetingHeader}
        <RealMomentsSection />

        <ErrorNotice error={op.error} />

        {busy ? (
          <HomeSkeleton label={t("home.loading")} />
        ) : (
          <div className="space-y-4">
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
              sectionTitle={t("school.schedule")}
              deviceNoteVisible={showDeviceNote}
              onDismissDeviceNote={handleDismissDeviceNote}
            />

            {tasksCard}

            {familyId && member && onOpenChildMoney && (
              <ChildMoneyHomeCard
                familyId={familyId}
                childMemberId={member}
                onOpen={onOpenChildMoney}
              />
            )}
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
      className="space-y-4 pb-24"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
    >
      {pullIndicator}
      {greetingHeader}

      {busy ? (
        <HomeSkeleton label={t("home.loading")} />
      ) : (
        <div className="space-y-4">
          {/* Moments card, compact */}
          <RealMomentsSection />

          {pendingMoneyCount > 0 && onOpenFinance && (
            <AdultPendingRequestsBanner count={pendingMoneyCount} onOpenFinance={onOpenFinance} />
          )}

          {/* Scope switch (Mine / Family) */}
          <SegmentedControl
            value={mode}
            onChange={setMode}
            options={[
              { value: "mine", label: t("seg.myDay") },
              { value: "family", label: t("seg.ourFamily") },
            ]}
          />

          <ErrorNotice error={op.error} />

          <div key={mode} className="scope-in space-y-4">
            {/* Active family members strip on Family scope */}
            {mode === "family" && activeMembers.length > 0 && (
              <div className="no-scrollbar -mx-5 flex gap-3.5 overflow-x-auto px-5 pb-1">
                {activeMembers.map((m, idx) => (
                  <div key={m.id} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5">
                    <Avatar
                      initials={initials(m.display_name)}
                      tone={MEMBER_TONES[idx % MEMBER_TONES.length]!}
                      size={54}
                    />
                    <span className="w-full truncate text-center text-xs font-semibold text-ink">
                      {m.display_name}
                    </span>
                  </div>
                ))}
              </div>
            )}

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
              sectionTitle={t("home.calendar")}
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
                icon={ShoppingBasket}
                count={groceries.length}
                action={
                  <button
                    type="button"
                    onClick={() => navigate({ to: "/groceries" })}
                    className="pressable min-h-11 rounded-full px-3 text-sm font-semibold text-forest"
                  >
                    {t("home.seeAll")}
                  </button>
                }
              >
                {groceries.length === 0 ? (
                  <div
                    data-testid="home-groceries-empty"
                    className="flex flex-col items-center gap-2.5 rounded-[20px] bg-white p-4 text-center shadow-soft"
                  >
                    <Sticker name="cloche" size={38} />
                    <p className="text-sm font-medium text-muted-foreground">
                      {t("real.home.emptyGroceries")}
                    </p>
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
                      className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full bg-mint px-4 text-sm font-semibold text-forest"
                    >
                      <Plus className="size-4" strokeWidth={2.2} aria-hidden />
                      <span>{t("real.home.addGrocery")}</span>
                    </button>
                  </div>
                ) : (
                  <div
                    data-testid="home-groceries-card"
                    className="divide-y divide-hairline rounded-[20px] bg-white p-4 shadow-soft"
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
  icon: Icon,
  count,
  action,
  className,
  children,
}: {
  title: string;
  icon?: typeof ListTodo;
  count?: number;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={className}>
      <div className="mb-2 flex min-h-10 items-center gap-2">
        {Icon && <Icon className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden />}
        <h2 className="text-[12px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
          {title}
        </h2>
        {typeof count === "number" && (
          <span className="rounded-full bg-surface-strong px-2 py-0.5 text-[11px] font-bold tabular-nums text-muted-foreground">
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
      <Skeleton className="h-16 w-full rounded-[20px]" />
      <Skeleton className="h-12 w-full rounded-full" />
      {[0, 1].map((i) => (
        <div key={i} className="space-y-2.5">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-24 w-full rounded-[20px]" />
        </div>
      ))}
    </div>
  );
}
