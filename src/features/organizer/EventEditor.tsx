import { useRef, useState } from "react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, Toggle } from "@/components/ailem/primitives";
import { AccountField } from "@/features/account/UI";
import type { AccountData } from "@/features/account/functions";
import { useT } from "@/i18n";
import { categories } from "./schemas";
import { addDate, localFields, localToUTC, todayInZone, type Repeat } from "./time";
import { RecordCheckbox, ErrorNotice, SelectField, useOrganizerAction } from "./Common";
import type { LoadedEvent } from "./data";
export function EventEditor({
  account,
  event,
  date: initialDate,
  onClose,
}: {
  account: AccountData;
  event?: LoadedEvent;
  date?: string;
  onClose: () => void;
}) {
  const { t } = useT();
  const zone = event?.timezone ?? account.profile?.timezone ?? "Asia/Baku";
  const id = useRef<string | null>(event?.id ?? null);
  const op = useOrganizerAction(account.family?.id ?? "");
  const start = event ? localFields(event.starts_at, event.all_day ? "UTC" : zone) : null,
    end = event ? localFields(event.ends_at, event.all_day ? "UTC" : zone) : null;
  const [title, setTitle] = useState(event?.title ?? ""),
    [description, setDescription] = useState(event?.description ?? ""),
    [location, setLocation] = useState(event?.location_text ?? "");
  const [date, setDate] = useState(start?.date ?? initialDate ?? todayInZone(zone)),
    [endDate, setEndDate] = useState(
      event?.all_day && end
        ? addDate(end.date, -1)
        : (end?.date ?? initialDate ?? todayInZone(zone)),
    );
  const [startTime, setStartTime] = useState(start?.time ?? "09:00"),
    [endTime, setEndTime] = useState(end?.time ?? "10:00");
  const [allDay, setAllDay] = useState(event?.all_day ?? false),
    [follow, setFollow] = useState(event?.followup_enabled ?? false);
  const [category, setCategory] = useState(event?.category ?? "family"),
    [visibility, setVisibility] = useState(event?.visibility ?? "private");
  const repeat = event?.recurrence as Repeat | null | undefined;
  const [freq, setFreq] = useState(repeat?.freq ?? "none"),
    [interval, setInterval] = useState(repeat?.interval ?? 1),
    [until, setUntil] = useState(repeat?.until ?? ""),
    [weekdays, setWeekdays] = useState<number[]>(repeat?.by_weekday ?? [0]);
  const [participants, setParticipants] = useState<string[]>(
    event?.event_participants.map((p) => p.member_id) ?? [],
  );
  const [timeError, setTimeError] = useState(false);
  const youth = account.membership?.role === "teen" || account.membership?.role === "child";
  const creator = !event || event.created_by === account.profile?.id;
  const members = account.members.filter((m) => m.status === "active");
  const titleText = t(event ? "m2.edit" : "m2.newEvent");
  return (
    <BottomSheet open onClose={onClose} label={titleText}>
      <h2 className="mb-5 text-2xl font-extrabold text-ink">{titleText}</h2>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setTimeError(false);
          let starts_at: string, ends_at: string;
          try {
            starts_at = allDay ? `${date}T00:00:00Z` : localToUTC(date, startTime, zone);
            ends_at = allDay
              ? `${addDate(endDate, 1)}T00:00:00Z`
              : localToUTC(endDate, endTime, zone);
          } catch {
            setTimeError(true);
            return;
          }
          if (Date.parse(ends_at) < Date.parse(starts_at) || endDate < date) {
            op.setError("invalid");
            return;
          }
          if (!id.current) id.current = crypto.randomUUID();
          const recurrence =
            freq === "none"
              ? null
              : {
                  freq,
                  interval,
                  ...(freq === "weekly" ? { by_weekday: weekdays } : {}),
                  ...(until ? { until } : {}),
                };
          void op.run(
            event ? "event_edit" : "event_create",
            id.current,
            {
              title,
              description,
              location_text: location,
              category,
              starts_at,
              ends_at,
              all_day: allDay,
              timezone: zone,
              visibility,
              recurrence,
              followup_enabled: follow,
              ...(creator ? { participants: visibility === "private" ? [] : participants } : {}),
            },
            onClose,
          );
        }}
      >
        <AccountField
          label={t("cal.title")}
          required
          maxLength={120}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <AccountField
          label={t("m2.description")}
          maxLength={4000}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <div className="flex min-h-11 items-center justify-between gap-3">
          <span>{t("cal.allDay")}</span>
          <Toggle checked={allDay} onChange={setAllDay} label={t("cal.allDay")} />
        </div>
        <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
          <AccountField
            label={t("m2.startDate")}
            type="date"
            required
            value={date}
            onChange={(e) => {
              setDate(e.target.value);
              if (endDate < e.target.value) setEndDate(e.target.value);
            }}
          />
          <AccountField
            label={t("m2.endDate")}
            type="date"
            required
            min={date}
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
          {!allDay && (
            <>
              <AccountField
                label={t("m2.startTime")}
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
              <AccountField
                label={t("m2.endTime")}
                type="time"
                required
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{zone}</p>
        <AccountField
          label={t("cal.location")}
          value={location}
          maxLength={240}
          onChange={(e) => setLocation(e.target.value)}
        />
        <SelectField
          label={t("cal.category")}
          value={category}
          onChange={(v) => setCategory(v as typeof category)}
        >
          {categories.map((c) => (
            <option value={c} key={c}>
              {t(c === "work" ? "m2.work" : `cal.${c}`)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label={t("m2.repeat")}
          value={freq}
          onChange={(v) => setFreq(v as typeof freq)}
        >
          {(["none", "daily", "weekly", "monthly", "yearly"] as const).map((f) => (
            <option key={f} value={f}>
              {t(`m2.repeat.${f}`)}
            </option>
          ))}
        </SelectField>
        {freq !== "none" && (
          <>
            <AccountField
              label={t("m2.interval")}
              type="number"
              min={1}
              max={365}
              required
              value={interval}
              onChange={(e) => setInterval(Number(e.target.value))}
            />
            {freq === "weekly" && (
              <div className="flex flex-wrap gap-1">
                {[0, 1, 2, 3, 4, 5, 6].map((n) => (
                  <Button
                    key={n}
                    variant="soft"
                    aria-pressed={weekdays.includes(n)}
                    className={
                      weekdays.includes(n)
                        ? "bg-forest text-primary-foreground"
                        : "bg-surface text-ink"
                    }
                    onClick={() =>
                      setWeekdays((old) =>
                        old.includes(n) ? old.filter((x) => x !== n) : [...old, n],
                      )
                    }
                  >
                    {t(`cal.weekdayShort.${(n + 1) % 7}` as "cal.weekdayShort.0")}
                  </Button>
                ))}
              </div>
            )}
            <AccountField
              label={t("m2.until")}
              type="date"
              min={date}
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          </>
        )}
        <SelectField
          label={t("m2.visibility")}
          value={visibility}
          disabled={!creator}
          onChange={(v) => setVisibility(v as typeof visibility)}
        >
          <option value="private">{t("m2.private")}</option>
          {!youth && (
            <>
              <option value="family">{t("m2.family")}</option>
              <option value="selected">{t("m2.selected")}</option>
            </>
          )}
        </SelectField>
        <p className="text-xs text-muted-foreground">
          {t(
            visibility === "private"
              ? "m2.privateHelp"
              : visibility === "family"
                ? "m2.familyHelp"
                : "m2.selectedHelp",
          )}
        </p>
        {creator && visibility !== "private" && (
          <fieldset className="flex flex-col gap-1">
            <legend className="mb-2 text-sm font-semibold">{t("cal.participants")}</legend>
            {members.map((m) => (
              <RecordCheckbox
                key={m.id}
                label={m.display_name}
                checked={participants.includes(m.id)}
                onChange={(v) =>
                  setParticipants((old) => (v ? [...old, m.id] : old.filter((id) => id !== m.id)))
                }
              />
            ))}
          </fieldset>
        )}
        <div className="flex min-h-11 items-center justify-between gap-3">
          <span className="text-sm">{t("m2.followup")}</span>
          <Toggle label={t("m2.followup")} checked={follow} onChange={setFollow} />
        </div>
        <p className="text-xs text-muted-foreground">{t("m2.followupHelp")}</p>
        {timeError && (
          <p role="alert" className="text-sm text-ink">
            {t("m2.error.time")}
          </p>
        )}
        <ErrorNotice error={op.error} />
        <Button type="submit" disabled={op.pending}>
          {t(op.pending ? "m2.saving" : "m2.save")}
        </Button>
      </form>
    </BottomSheet>
  );
}
