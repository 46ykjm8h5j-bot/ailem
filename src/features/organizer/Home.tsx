import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Plus, CalendarDays, ListTodo, ShoppingBasket } from "lucide-react";
import { Avatar, Button, IconButton, SegmentedControl } from "@/components/ailem/primitives";
import type { AccountData } from "@/features/account/functions";
import { initials } from "@/features/account/rules";
import { useT } from "@/i18n";
import { organizerQuery, type TaskRow } from "./data";
import { todayInZone, instantRange, addDate, expandEvent, type Occurrence } from "./time";
import { OccurrenceRow, EventDetails } from "./Calendar";
import { QuickAdd } from "./QuickAdd";
import { RecordCheckbox, ErrorNotice, LoadingRows, useOrganizerAction } from "./Common";
import { dayPart } from "@/lib/greeting";
import { ChildMoneyHomeCard } from "@/features/money/ChildMoneyScreen";
import { AdultPendingRequestsBanner } from "@/features/money/AdultMoneyScreen";
export function RealHome({
  account,
  onCalendar,
  pendingMoneyCount = 0,
  onOpenFinance,
  onOpenChildMoney,
}: {
  account: AccountData;
  onCalendar: () => void;
  pendingMoneyCount?: number;
  onOpenFinance?: () => void;
  onOpenChildMoney?: () => void;
}) {
  const { t } = useT();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"mine" | "family">("mine"),
    [quick, setQuick] = useState(false),
    [chosen, setChosen] = useState<Occurrence | null>(null),
    [optimistic, setOptimistic] = useState<Record<string, boolean>>({});
  const zone = account.profile?.timezone ?? "Asia/Baku",
    userId = account.profile?.id ?? "",
    familyId = account.family?.id ?? "",
    member = account.membership?.id;
  const today = todayInZone(zone);
  const range = instantRange(today, addDate(today, mode === "mine" ? 1 : 8), zone);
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
            Date.parse(`${addDate(today, mode === "mine" ? 1 : 8)}T00:00:00Z`),
          ),
        ).toISOString(),
        mode,
      },
      userId,
    ),
  );
  const tasksQ = useInfiniteQuery(
    organizerQuery({ familyId, section: "tasks", mode, openOnly: true, take: 5 }, userId),
  );
  const listsQ = useInfiniteQuery({
    ...organizerQuery({ familyId, section: "main_list", mode: "all" }, userId),
    enabled: mode === "family",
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
    enabled: mode === "family" && Boolean(main),
  });
  const events = eventsQ.data?.pages.flatMap((p) => p.events) ?? [];
  const occurrences = events
    .filter((e) =>
      mode === "family"
        ? e.visibility === "family"
        : e.created_by === userId || e.event_participants.some((p) => p.member_id === member),
    )
    .flatMap((e) =>
      expandEvent(
        e,
        today,
        addDate(today, mode === "mine" ? 1 : 8),
        zone,
        e.event_exceptions.map((x) => x.occurrence_date),
      ),
    )
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
    .slice(0, 5);
  const tasks =
    tasksQ.data?.pages.flatMap((p) => p.tasks).filter((task) => task.status === "open") ?? [];
  const groceries =
    itemsQ.data?.pages
      .flatMap((p) => p.items)
      .filter((i) => !i.is_checked)
      .slice(0, 5) ?? [];
  const op = useOrganizerAction(familyId);
  const toggle = async (task: TaskRow, value: boolean) => {
    setOptimistic((old) => ({ ...old, [task.id]: value }));
    await op.run("task_status", task.id, { value });
    setOptimistic((old) => {
      const next = { ...old };
      delete next[task.id];
      return next;
    });
  };
  const greeting = dayPart(new Date().getHours());
  const selected = chosen ? events.find((e) => e.id === chosen.event.id) : undefined;
  return (
    <div>
      <div className="flex items-center gap-3">
        <Avatar initials={initials(account.profile?.display_name ?? "")} size={44} />
        <h1 className="min-w-0 flex-1 break-words text-[22px] font-extrabold leading-tight text-ink">
          {t(`home.greeting.${greeting}`).replace("{name}", account.profile?.display_name ?? "")}
        </h1>
        <IconButton icon={Plus} label={t("m2.quickAdd")} onClick={() => setQuick(true)} />
      </div>
      <p className="mt-3 text-xs font-semibold text-muted-foreground">{account.family?.name}</p>
      <div className="no-scrollbar -mx-5 mt-4 flex gap-4 overflow-x-auto px-5 pb-2">
        {account.members
          .filter((m) => m.status === "active")
          .map((m) => (
            <div key={m.id} className="flex w-20 shrink-0 flex-col items-center gap-2">
              <Avatar initials={initials(m.display_name)} size={56} />
              <span className="max-w-full break-words text-center text-xs font-semibold">
                {m.display_name}
              </span>
            </div>
          ))}
      </div>
      {(account.membership?.role === "child" || account.membership?.role === "teen") &&
        familyId &&
        member &&
        onOpenChildMoney && (
          <ChildMoneyHomeCard
            familyId={familyId}
            childMemberId={member}
            onOpen={onOpenChildMoney}
          />
        )}
      {(account.membership?.role === "owner" || account.membership?.role === "adult") &&
        pendingMoneyCount > 0 &&
        onOpenFinance && (
          <AdultPendingRequestsBanner count={pendingMoneyCount} onOpenFinance={onOpenFinance} />
        )}
      <div className="my-5">
        <SegmentedControl
          value={mode}
          onChange={setMode}
          options={[
            { value: "mine", label: t("seg.myDay") },
            { value: "family", label: t("seg.ourFamily") },
          ]}
        />
      </div>
      <ErrorNotice error={op.error} />
      {eventsQ.isPending || tasksQ.isPending ? (
        <LoadingRows />
      ) : (
        <>
          {eventsQ.isError && <ErrorNotice error="load" onRetry={() => void eventsQ.refetch()} />}{" "}
          {tasksQ.isError && <ErrorNotice error="load" onRetry={() => void tasksQ.refetch()} />}
          {occurrences.length > 0 && (
            <section className="mt-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <CalendarDays className="size-4 text-forest" />
                  {t("home.calendar")}
                </h2>
                <Button variant="soft" className="bg-transparent px-2 text-xs" onClick={onCalendar}>
                  {t("home.seeAll")}
                </Button>
              </div>
              {occurrences.map((o) => (
                <OccurrenceRow
                  key={o.key}
                  occurrence={o}
                  zone={zone}
                  onClick={() => setChosen(o)}
                />
              ))}
            </section>
          )}
          {tasks.length > 0 && (
            <section className="mt-6">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <ListTodo className="size-4 text-forest" />
                  {t("home.tasks")}
                </h2>
                <Button
                  variant="soft"
                  className="bg-transparent px-2 text-xs"
                  onClick={() => navigate({ to: "/tasks" })}
                >
                  {t("home.seeAll")}
                </Button>
              </div>
              {tasks.slice(0, 5).map((task) => (
                <div className="border-b border-hairline py-2" key={task.id}>
                  <RecordCheckbox
                    drawStrike
                    label={task.title}
                    checked={optimistic[task.id] ?? false}
                    disabled={
                      op.pending ||
                      !(
                        task.created_by === userId ||
                        task.assigned_member_id === member ||
                        account.membership?.role === "owner"
                      )
                    }
                    onChange={(v) => void toggle(task, v)}
                  />
                </div>
              ))}
            </section>
          )}
          {mode === "family" && listsQ.isError && (
            <ErrorNotice error="load" onRetry={() => void listsQ.refetch()} />
          )}
          {mode === "family" && itemsQ.isError && (
            <ErrorNotice error="load" onRetry={() => void itemsQ.refetch()} />
          )}
          {mode === "family" && groceries.length > 0 && (
            <section className="mt-6">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-bold">
                  <ShoppingBasket className="size-4 text-forest" />
                  {t("home.groceries")}
                </h2>
                <Button
                  variant="soft"
                  className="bg-transparent px-2 text-xs"
                  onClick={() => navigate({ to: "/groceries" })}
                >
                  {t("home.seeAll")}
                </Button>
              </div>
              {groceries.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 border-b border-hairline py-3 text-sm"
                >
                  <span className="min-w-0 break-words">{item.name}</span>
                  <span className="shrink-0 text-xs text-muted-foreground">{item.quantity}</span>
                </div>
              ))}
            </section>
          )}
          {!occurrences.length &&
            !tasks.length &&
            !groceries.length &&
            !eventsQ.isError &&
            !tasksQ.isError && (
              <p className="py-8 text-sm text-muted-foreground">{t("m2.homeEmpty")}</p>
            )}
        </>
      )}
      <div className="mt-8 flex flex-wrap gap-2">
        <Button variant="soft" icon={ListTodo} onClick={() => navigate({ to: "/tasks" })}>
          {t("m2.tasks")}
        </Button>
        <Button variant="soft" icon={ShoppingBasket} onClick={() => navigate({ to: "/groceries" })}>
          {t("m2.groceries")}
        </Button>
      </div>
      {quick && <QuickAdd account={account} date={today} onClose={() => setQuick(false)} />}{" "}
      {chosen && selected && (
        <EventDetails
          account={account}
          occurrence={chosen}
          event={selected}
          onClose={() => setChosen(null)}
        />
      )}
    </div>
  );
}
