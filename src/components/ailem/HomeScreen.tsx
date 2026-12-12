import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import {
  Bell,
  CalendarDays,
  Gift,
  MessageCircle,
  Plus,
  RefreshCw,
  ShoppingBasket,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Avatar, Checkbox, SegmentedControl, Skeleton } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import { dayPart, type DayPart } from "@/lib/greeting";
import { cn } from "@/lib/utils";
import * as sample from "@/lib/sampleData";
import type { Scope, SampleItem } from "@/lib/sampleData";

type SheetKind = "notifications" | "inbox" | "moments" | null;
const LOAD_MS = 900;
const PULL_TRIGGER = 64;

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function HomeScreen({ onGoTo }: { onGoTo: (tab: "ai" | "calendar") => void }) {
  const { t } = useT();
  const [loading, setLoading] = useState(true);
  const [part, setPart] = useState<DayPart>("morning");
  const [scope, setScope] = useState<Scope>("me");
  const [sheet, setSheet] = useState<SheetKind>(null);
  const [tasks, setTasks] = useState(sample.tasks);
  const [groceries, setGroceries] = useState(sample.groceries);
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const touchStart = useRef<number | null>(null);

  useEffect(() => {
    setPart(dayPart(new Date().getHours()));
    const id = window.setTimeout(() => setLoading(false), LOAD_MS);
    return () => window.clearTimeout(id);
  }, []);

  const refresh = () => {
    setRefreshing(true);
    setPart(dayPart(new Date().getHours()));
    window.setTimeout(() => setRefreshing(false), LOAD_MS);
  };

  const scroller = () => rootRef.current?.closest(".tab-panel") as HTMLElement | null;

  const toggle = (setter: typeof setTasks, id: string) =>
    setter((prev) => ({
      ...prev,
      [scope]: prev[scope].map((i) => (i.id === id ? { ...i, done: !i.done } : i)),
    }));

  const busy = loading || refreshing;
  const sheetTitle =
    sheet === "notifications"
      ? t("home.notifications")
      : sheet === "inbox"
        ? t("home.inbox")
        : t("home.moments");

  return (
    <div
      ref={rootRef}
      className="px-5 pb-10 pt-2"
      onTouchStart={(e) => {
        touchStart.current =
          (scroller()?.scrollTop ?? 0) <= 0 && !busy ? (e.touches[0]?.clientY ?? null) : null;
      }}
      onTouchMove={(e) => {
        if (touchStart.current === null) return;
        const dy = (e.touches[0]?.clientY ?? 0) - touchStart.current;
        setPull(dy > 0 ? Math.min(96, dy * 0.5) : 0);
      }}
      onTouchEnd={() => {
        if (touchStart.current !== null && pull >= PULL_TRIGGER) refresh();
        touchStart.current = null;
        setPull(0);
      }}
    >
      <div
        className="flex items-center justify-center overflow-hidden text-forest"
        style={{
          height: refreshing ? 40 : pull * 0.6,
          transition: pull ? "none" : "height var(--dur-regular) var(--ease-out)",
        }}
        aria-live="polite"
      >
        {(pull > 0 || refreshing) && (
          <span className="inline-flex size-8 items-center justify-center rounded-full bg-white shadow-soft">
            <RefreshCw
              className={cn("size-4", refreshing && "refresh-spin")}
              style={refreshing ? undefined : { transform: `rotate(${pull * 3}deg)` }}
              aria-hidden
            />
            <span className="sr-only">{t("home.refreshing")}</span>
          </span>
        )}
      </div>

      {/* Greeting */}
      <div className="flex items-center gap-3">
        <Avatar initials={sample.currentUser.initials} tone={sample.currentUser.tone} size={44} />
        <h1 className="min-w-0 flex-1 text-[22px] font-extrabold leading-tight tracking-[-0.03em] text-ink">
          {t(`home.greeting.${part}`).replace("{name}", sample.currentUser.name)}
        </h1>
        <RoundDotButton
          icon={Bell}
          label={`${t("home.notifications")}, ${t("home.unread")}`}
          onClick={() => setSheet("notifications")}
        />
        <RoundDotButton
          icon={MessageCircle}
          label={`${t("home.inbox")}, ${t("home.unread")}`}
          onClick={() => setSheet("inbox")}
        />
      </div>
      <p className="mt-3 inline-flex rounded-full bg-pastel-peach px-3 py-1 text-xs font-semibold text-ink">
        {t("home.resetNote")}
      </p>

      {busy ? (
        <HomeSkeleton label={t("home.loading")} />
      ) : (
        <>
          {/* Moments */}
          <Section title={t("home.moments")} className="mt-6">
            <div className="no-scrollbar -mx-5 flex gap-4 overflow-x-auto px-5 pb-1">
              <MomentBubble label={t("home.moments.yours")} onClick={() => setSheet("moments")}>
                <span className="relative">
                  <Avatar
                    initials={sample.currentUser.initials}
                    tone={sample.currentUser.tone}
                    size={60}
                  />
                  <span className="absolute -bottom-0.5 -right-0.5 inline-flex size-6 items-center justify-center rounded-full bg-forest text-white ring-2 ring-white">
                    <Plus className="size-3.5" strokeWidth={2.5} aria-hidden />
                  </span>
                </span>
              </MomentBubble>
              {sample.moments.map((m) => {
                const p = sample.personById(m.personId);
                if (!p) return null;
                return (
                  <MomentBubble
                    key={m.personId}
                    label={p.name}
                    srExtra={t(m.isNew ? "home.moments.new" : "home.moments.viewed")}
                    onClick={() => setSheet("moments")}
                  >
                    <span
                      className={cn(
                        "rounded-full p-[3px]",
                        m.isNew ? "bg-accent" : "bg-surface-strong",
                      )}
                    >
                      <Avatar initials={p.initials} tone={p.tone} size={56} />
                    </span>
                  </MomentBubble>
                );
              })}
            </div>
          </Section>

          {/* AI suggestions */}
          <div className="mt-5 flex flex-wrap gap-2">
            {(["home.suggest.plan", "home.suggest.milk"] as const).map((k) => (
              <button
                key={k}
                onClick={() => onGoTo("ai")}
                className="pressable inline-flex min-h-11 items-center gap-2 rounded-full bg-mint px-4 text-sm font-semibold text-forest"
              >
                <span className="size-2 rounded-full bg-orb-core" aria-hidden />
                {t(k)}
              </button>
            ))}
          </div>

          <div className="mt-7">
            <SegmentedControl
              options={[
                { value: "me", label: t("seg.myDay") },
                { value: "family", label: t("seg.ourFamily") },
              ]}
              value={scope}
              onChange={setScope}
            />
          </div>

          <div key={scope} className="scope-in">
            {scope === "family" && (
              <div className="mt-6 flex items-center gap-3 rounded-full bg-pastel-lavender py-2 pl-2 pr-4">
                <span className="inline-flex size-9 items-center justify-center rounded-full bg-white text-forest">
                  <Gift className="size-4" strokeWidth={1.75} aria-hidden />
                </span>
                <span className="min-w-0 flex-1 text-sm font-semibold text-ink">
                  {t("home.birthday")}
                </span>
                <SampleTag />
              </div>
            )}

            <Section
              title={t("home.calendar")}
              icon={CalendarDays}
              className="mt-7"
              action={
                <button
                  onClick={() => onGoTo("calendar")}
                  className="pressable min-h-11 rounded-full px-3 text-sm font-semibold text-forest"
                >
                  {t("home.seeAll")}
                </button>
              }
            >
              <div>
                {sample.events[scope].slice(0, 2).map((e) => {
                  const p = sample.personById(e.personId);
                  const marker = { forest: "bg-forest", accent: "bg-accent", orb: "bg-orb-core" }[
                    e.marker
                  ];
                  return (
                    <div
                      key={e.id}
                      className="flex min-h-[64px] items-center gap-4 border-b border-hairline py-3 last:border-0"
                    >
                      <span
                        className={cn("h-10 w-1.5 shrink-0 rounded-full", marker)}
                        aria-hidden
                      />
                      <span className="w-12 shrink-0 text-[15px] font-bold tabular-nums text-ink">
                        {e.time}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-ink">
                          {t(e.titleKey)}
                        </span>
                        {p && (
                          <span className="block truncate text-sm text-muted-foreground">
                            {p.name}
                          </span>
                        )}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Section>

            <Section title={t("home.tasks")} className="mt-7">
              <div className="flex flex-col">
                {tasks[scope].slice(0, 3).map((i) => (
                  <Checkbox
                    key={i.id}
                    checked={i.done}
                    label={t(i.labelKey)}
                    onChange={() => toggle(setTasks, i.id)}
                  />
                ))}
              </div>
            </Section>

            <Section title={t("home.groceries")} icon={ShoppingBasket} className="mt-7">
              <GroceryList
                items={groceries[scope].slice(0, 4)}
                onToggle={(id) => toggle(setGroceries, id)}
              />
            </Section>
          </div>
        </>
      )}

      <BottomSheet open={sheet !== null} onClose={() => setSheet(null)} label={sheetTitle}>
        <h2 className="text-2xl font-extrabold tracking-tight text-ink">{sheetTitle}</h2>
        <div className="mt-8 flex flex-col items-center text-center">
          <span className="inline-flex size-16 items-center justify-center rounded-full bg-mint text-forest">
            {sheet === "inbox" ? (
              <MessageCircle className="size-7" strokeWidth={1.6} aria-hidden />
            ) : sheet === "notifications" ? (
              <Bell className="size-7" strokeWidth={1.6} aria-hidden />
            ) : (
              <Plus className="size-7" strokeWidth={1.6} aria-hidden />
            )}
          </span>
          <p className="mt-4 text-[17px] font-bold text-ink">
            {sheet === "inbox"
              ? t("home.inbox.empty")
              : sheet === "notifications"
                ? t("home.notifications.empty")
                : t("home.moments.sheetBody")}
          </p>
          <p className="mt-3 inline-flex rounded-full bg-pastel-peach px-3 py-1 text-xs font-semibold text-ink">
            {t("home.sheetNote")}
          </p>
        </div>
      </BottomSheet>
    </div>
  );
}

function GroceryList({ items, onToggle }: { items: SampleItem[]; onToggle: (id: string) => void }) {
  const { t } = useT();
  const ordered = [...items.filter((i) => !i.done), ...items.filter((i) => i.done)];
  const refs = useRef(new Map<string, HTMLDivElement>());
  const lastTops = useRef(new Map<string, number>());
  const orderKey = ordered.map((i) => i.id).join();

  useLayoutEffect(() => {
    const animate = !reducedMotion();
    refs.current.forEach((el, id) => {
      const top = el.offsetTop;
      const prev = lastTops.current.get(id);
      if (animate && prev !== undefined && prev !== top) {
        el.animate([{ transform: `translateY(${prev - top}px)` }, { transform: "translateY(0)" }], {
          duration: 360,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        });
      }
      lastTops.current.set(id, top);
    });
  }, [orderKey]);

  return (
    <div className="relative flex flex-col">
      {ordered.map((i) => (
        <div
          key={i.id}
          ref={(el) => {
            if (el) refs.current.set(i.id, el);
            else refs.current.delete(i.id);
          }}
        >
          <Checkbox
            checked={i.done}
            label={t(i.labelKey)}
            onChange={() => onToggle(i.id)}
            drawStrike
          />
        </div>
      ))}
    </div>
  );
}

function Section({
  title,
  icon: Icon,
  action,
  className,
  children,
}: {
  title: string;
  icon?: typeof Bell;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={className}>
      <div className="mb-1 flex min-h-11 items-center gap-2">
        {Icon && <Icon className="size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden />}
        <h2 className="text-[13px] font-bold uppercase tracking-[0.1em] text-muted-foreground">
          {title}
        </h2>
        <SampleTag />
        <span className="flex-1" />
        {action}
      </div>
      {children}
    </section>
  );
}

function SampleTag() {
  const { t } = useT();
  return (
    <span className="rounded-full bg-surface-strong px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
      {t("sample.label")}
    </span>
  );
}

function RoundDotButton({
  icon: Icon,
  label,
  onClick,
}: {
  icon: typeof Bell;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      aria-label={label}
      className="pressable relative inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-ink shadow-float"
    >
      <Icon className="size-5" strokeWidth={1.75} aria-hidden />
      <span
        className="absolute right-2.5 top-2.5 size-2 rounded-full bg-accent ring-2 ring-white"
        aria-hidden
      />
    </button>
  );
}

function MomentBubble({
  label,
  srExtra,
  onClick,
  children,
}: {
  label: string;
  srExtra?: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="pressable flex w-[72px] shrink-0 flex-col items-center gap-1.5"
    >
      {children}
      <span className="w-full truncate text-center text-xs font-semibold text-ink">{label}</span>
      {srExtra && <span className="sr-only">{srExtra}</span>}
    </button>
  );
}

function HomeSkeleton({ label }: { label: string }) {
  return (
    <div className="mt-6" role="status" aria-label={label}>
      <div className="flex gap-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex flex-col items-center gap-2">
            <Skeleton className="size-[62px] rounded-full" />
            <Skeleton className="h-3 w-12" />
          </div>
        ))}
      </div>
      <div className="mt-5 flex gap-2">
        <Skeleton className="h-11 w-44 rounded-full" />
        <Skeleton className="h-11 w-36 rounded-full" />
      </div>
      <Skeleton className="mt-7 h-12 rounded-full" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="mt-6 space-y-3">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-11" />
          <Skeleton className="h-11 w-4/5" />
        </div>
      ))}
    </div>
  );
}
