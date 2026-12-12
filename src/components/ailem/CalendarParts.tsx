import { useState, type ReactNode } from "react";
import {
  CalendarDays,
  Check,
  CheckSquare,
  Clock,
  Dumbbell,
  Gift,
  GraduationCap,
  HeartPulse,
  Home,
  Lock,
  MapPin,
  MoreHorizontal,
  Pencil,
  Repeat2,
  ShoppingBasket,
  Trash2,
  Users,
  WalletCards,
  TrendingUp,
  StickyNote,
  Camera,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { BottomSheet } from "./BottomSheet";
import { Avatar, Button, IconButton, Toggle } from "./primitives";
import { useT } from "@/i18n";
import {
  family,
  personById,
  type CalendarCategory,
  type CalendarEvent,
  type CalendarVisibility,
} from "@/lib/sampleData";
import { localizedDate, localizedTime } from "@/lib/calendar";
import { cn } from "@/lib/utils";

export const categoryIcons: Record<CalendarCategory, LucideIcon> = {
  sport: Dumbbell,
  school: GraduationCap,
  family: Users,
  health: HeartPulse,
  home: Home,
  celebration: Gift,
  other: MoreHorizontal,
};
export const categoryTones: Record<CalendarCategory, string> = {
  sport: "bg-mint text-forest",
  school: "bg-pastel-blue text-ink",
  family: "bg-surface-strong text-forest",
  health: "bg-pastel-peach text-ink",
  home: "bg-surface text-forest",
  celebration: "bg-pastel-peach text-ink",
  other: "bg-pastel-blue text-ink",
};
export function SampleLabel() {
  const { t } = useT();
  return (
    <span className="text-[10px] font-semibold text-muted-foreground">{t("sample.label")}</span>
  );
}
export function CategoryBadge({ category }: { category: CalendarCategory }) {
  const { t } = useT();
  const Icon = categoryIcons[category];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
        categoryTones[category],
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {t(`cal.${category}`)}
    </span>
  );
}
export function Participants({ ids }: { ids: string[] }) {
  return (
    <span className="inline-flex items-center gap-1">
      {ids.map((id) => {
        const person = personById(id);
        return person ? (
          <span key={id} title={person.name}>
            <Avatar initials={person.initials} tone={person.tone} size={24} />
          </span>
        ) : null;
      })}
    </span>
  );
}
export function EventRow({
  event,
  done,
  onClick,
}: {
  event: CalendarEvent;
  done: boolean;
  onClick: () => void;
}) {
  const { t, lang } = useT();
  const Icon = categoryIcons[event.category];
  return (
    <Button
      variant="soft"
      onClick={onClick}
      className="calendar-row w-full justify-start rounded-none bg-transparent px-0 py-5 text-left shadow-none"
    >
      <span className="w-[58px] shrink-0 self-start pt-1 text-[12px] font-semibold text-muted-foreground">
        {event.allDay ? (
          t("cal.allDay")
        ) : (
          <>
            <span className="block text-ink">{localizedTime(event.start, lang)}</span>
            <span className="mt-1 block text-[10px]">{localizedTime(event.end, lang)}</span>
          </>
        )}
      </span>
      <span
        className={cn(
          "mt-1 inline-flex size-9 shrink-0 items-center justify-center rounded-xl",
          categoryTones[event.category],
        )}
      >
        <Icon className="size-[18px]" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span
          className={cn(
            "block break-words text-[15px] font-bold leading-snug text-ink",
            done && "line-through text-muted-foreground",
          )}
        >
          {t(event.titleKey)}
        </span>
        <span className="my-2 flex flex-wrap items-center gap-2 text-[11px] font-medium text-muted-foreground">
          <MapPin className="size-3 shrink-0" aria-hidden />
          {t(event.placeKey)}
          <Participants ids={event.participants} />
        </span>
        <span className="flex flex-wrap items-center gap-2">
          <CategoryBadge category={event.category} />
          {event.visibility === "private" && (
            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
              <Lock className="size-3" aria-hidden />
              {t("cal.private")}
            </span>
          )}
          {event.recurring && (
            <span className="inline-flex items-center gap-1 text-[10px] text-muted-foreground">
              <Repeat2 className="size-3" aria-hidden />
              {t("cal.recurring")}
            </span>
          )}
          {done && (
            <span className="inline-flex items-center gap-1 text-[11px] text-forest">
              <Check className="size-3" />
              {t("cal.done")}
            </span>
          )}
        </span>
      </span>
    </Button>
  );
}
export function CalendarSheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useT();
  return (
    <BottomSheet open={open} onClose={onClose} initial="full" label={title}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <SampleLabel />
          <h2 className="mt-1 break-words text-xl font-extrabold text-ink">{title}</h2>
        </div>
        <IconButton icon={X} label={t("sheet.close")} onClick={onClose} className="shrink-0" />
      </div>
      {children}
    </BottomSheet>
  );
}
export function EventDetails({
  event,
  done,
  onDone,
  onClose,
  preview,
}: {
  event: CalendarEvent;
  done: boolean;
  onDone: () => void;
  onClose: () => void;
  preview: () => void;
}) {
  const { t, lang } = useT();
  const [after, setAfter] = useState(false);
  return (
    <CalendarSheet open title={t(event.titleKey)} onClose={onClose}>
      <p className="mb-5 text-xs text-muted-foreground">{t("home.resetNote")}</p>
      {done && (
        <div
          role="status"
          className="pop-in mb-4 flex items-center gap-2 text-sm font-bold text-forest"
        >
          <Check className="size-5" />
          {t("cal.done")}
        </div>
      )}
      <div className="divide-y divide-hairline">
        <Detail label={t("cal.time")} icon={Clock}>
          <span>
            {localizedDate(event.date, lang, { weekday: "long", day: "numeric", month: "long" })}
            <br />
            {event.allDay
              ? t("cal.allDay")
              : `${localizedTime(event.start, lang)} – ${localizedTime(event.end, lang)}`}
          </span>
        </Detail>
        <Detail label={t("cal.location")} icon={MapPin}>
          {t(event.placeKey)}
        </Detail>
        <Detail label={t("cal.participants")} icon={Users}>
          <div className="flex flex-wrap gap-3">
            {event.participants.map((id) => {
              const p = personById(id);
              return p ? (
                <span key={id} className="inline-flex items-center gap-2">
                  <Avatar initials={p.initials} tone={p.tone} size={28} />
                  {p.name}
                </span>
              ) : null;
            })}
          </div>
        </Detail>
        <Detail label={t("cal.category")} icon={categoryIcons[event.category]}>
          <CategoryBadge category={event.category} />
          {event.recurring && <span className="ml-2 text-xs">{t("cal.recurring")}</span>}
        </Detail>
        <Detail label={t("cal.reminder")} icon={Clock}>
          {t("cal.before")}
        </Detail>
        <Detail label={t("cal.visibility")} icon={event.visibility === "private" ? Lock : Users}>
          <span className="rounded-full bg-surface px-3 py-1 text-xs">
            {t(`cal.${event.visibility}`)}
          </span>
        </Detail>
      </div>
      <div className="mt-3 flex min-h-16 items-center justify-between gap-4 border-t border-hairline">
        <span className="text-sm font-semibold text-ink">{t("cal.complete")}</span>
        <Toggle checked={done} onChange={onDone} label={t("cal.complete")} />
      </div>
      <div className="flex min-h-20 items-center justify-between gap-4 border-t border-hairline">
        <span className="text-sm font-semibold text-ink">{t("cal.after")}</span>
        <Toggle checked={after} onChange={setAfter} label={t("cal.after")} />
      </div>
      <div className="mt-4 flex flex-wrap gap-3">
        <Button icon={Pencil} onClick={preview}>
          {t("cal.edit")}
        </Button>
        <Button variant="soft" icon={Trash2} onClick={preview}>
          {t("cal.delete")}
        </Button>
      </div>
    </CalendarSheet>
  );
}
function Detail({
  label,
  icon: Icon,
  children,
}: {
  label: string;
  icon: LucideIcon;
  children: ReactNode;
}) {
  return (
    <div className="flex gap-3 py-4">
      <Icon className="mt-1 size-5 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0">
        <div className="mb-1 text-xs text-muted-foreground">{label}</div>
        <div className="text-sm font-semibold text-ink">{children}</div>
      </div>
    </div>
  );
}
const quickOptions = [
  { key: "event", icon: CalendarDays },
  { key: "task", icon: CheckSquare },
  { key: "expense", icon: WalletCards },
  { key: "income", icon: TrendingUp },
  { key: "grocery", icon: ShoppingBasket },
  { key: "note", icon: StickyNote },
  { key: "moment", icon: Camera },
] as const;
export function QuickAdd({
  onClose,
  onEvent,
  preview,
}: {
  onClose: () => void;
  onEvent: () => void;
  preview: () => void;
}) {
  const { t } = useT();
  return (
    <CalendarSheet open title={t("cal.quick")} onClose={onClose}>
      <p className="mb-4 text-xs text-muted-foreground">{t("design.preview")}</p>
      <div className="divide-y divide-hairline">
        {quickOptions.map(({ key, icon }) => (
          <Button
            key={key}
            variant="soft"
            icon={icon}
            className="min-h-16 w-full justify-start rounded-none bg-transparent px-2 text-ink"
            onClick={key === "event" ? onEvent : preview}
          >
            {t(`cal.${key}`)}
          </Button>
        ))}
      </div>
    </CalendarSheet>
  );
}
export function AddEvent({
  date,
  onClose,
  onSave,
}: {
  date: string;
  onClose: () => void;
  onSave: () => void;
}) {
  const { t, lang } = useT();
  const [title, setTitle] = useState("");
  const [eventDate, setDate] = useState(date);
  const [time, setTime] = useState("10:00");
  const [people, setPeople] = useState<string[]>([]);
  const [category, setCategory] = useState<CalendarCategory>("family");
  const [visibility, setVisibility] = useState<CalendarVisibility>("family");
  const [reminder, setReminder] = useState("before");
  return (
    <CalendarSheet open title={t("cal.addEvent")} onClose={onClose}>
      <p className="mb-5 text-xs text-muted-foreground">{t("design.preview")}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave();
        }}
        className="space-y-5"
      >
        <label className="block text-xs font-semibold text-muted-foreground">
          {t("cal.title")}
          <input
            className="calendar-input mt-2"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="min-w-0 text-xs font-semibold text-muted-foreground">
            {t("cal.date")}
            <input
              lang={lang}
              type="date"
              required
              className="calendar-input mt-2"
              value={eventDate}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label className="min-w-0 text-xs font-semibold text-muted-foreground">
            {t("cal.time")}
            <input
              lang={lang}
              type="time"
              required
              className="calendar-input mt-2"
              value={time}
              onChange={(e) => setTime(e.target.value)}
            />
          </label>
        </div>
        <fieldset>
          <legend className="mb-2 text-xs font-semibold text-muted-foreground">
            {t("cal.participants")}
          </legend>
          <div className="flex flex-wrap gap-2">
            {family.map((p) => (
              <Button
                key={p.id}
                variant="soft"
                aria-pressed={people.includes(p.id)}
                className={cn("px-3", !people.includes(p.id) && "bg-surface text-ink")}
                onClick={() =>
                  setPeople((prev) =>
                    prev.includes(p.id) ? prev.filter((id) => id !== p.id) : [...prev, p.id],
                  )
                }
              >
                <Avatar initials={p.initials} tone={p.tone} size={24} />
                {p.name}
              </Button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-xs font-semibold text-muted-foreground">
            {t("cal.category")}
          </legend>
          <div className="flex flex-wrap gap-2">
            {(Object.keys(categoryIcons) as CalendarCategory[]).map((c) => (
              <Button
                key={c}
                icon={categoryIcons[c]}
                variant="soft"
                aria-pressed={category === c}
                onClick={() => setCategory(c)}
                className={cn(
                  "px-3 text-xs",
                  category === c ? "ring-2 ring-forest" : categoryTones[c],
                )}
              >
                {t(`cal.${c}`)}
              </Button>
            ))}
          </div>
        </fieldset>
        <label className="block text-xs font-semibold text-muted-foreground">
          {t("cal.visibility")}
          <select
            className="calendar-input mt-2"
            value={visibility}
            onChange={(e) => {
              const v = e.target.value;
              if (v === "family" || v === "private" || v === "selected") setVisibility(v);
            }}
          >
            {(["family", "private", "selected"] as const).map((v) => (
              <option key={v} value={v}>
                {t(`cal.${v}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-semibold text-muted-foreground">
          {t("cal.reminder")}
          <select
            className="calendar-input mt-2"
            value={reminder}
            onChange={(e) => setReminder(e.target.value)}
          >
            <option value="before">{t("cal.before")}</option>
            <option value="none">{t("cal.none")}</option>
          </select>
        </label>
        <Button type="submit" icon={Check} className="w-full">
          {t("cal.save")}
        </Button>
      </form>
    </CalendarSheet>
  );
}
