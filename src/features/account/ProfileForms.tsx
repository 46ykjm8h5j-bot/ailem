import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useT, languageNames, type Lang } from "@/i18n";
import { Toggle } from "@/components/ailem/primitives";
import { saveProfile, savePreferences, type AccountData } from "./functions";
import { AccountField, Feedback, PendingButton, useAccountOperation } from "./UI";

export function ProfileForm({ account, onSaved }: { account: AccountData; onSaved?: () => void }) {
  const profile = account.profile;
  const { t, setLang } = useT();
  const qc = useQueryClient();
  const op = useAccountOperation();
  const [name, setName] = useState(profile?.display_name ?? "");
  const [language, setLanguage] = useState<Lang>((profile?.language as Lang) || "az");
  const [birthday, setBirthday] = useState(profile?.birthday ?? "");
  const [timezone, setTimezone] = useState(profile?.timezone ?? "Asia/Baku");

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void op.run(
          () => saveProfile({ display_name: name, language, birthday: birthday || null, timezone }),
          async () => {
            await qc.invalidateQueries({ queryKey: ["account"] });
            setLang(language);
            op.setMessage("acct.saved");
            onSaved?.();
          },
        );
      }}
    >
      <AccountField
        label={t("acct.displayName")}
        value={name}
        required
        maxLength={80}
        autoComplete="name"
        onChange={(e) => setName(e.target.value)}
      />
      <label className="text-sm font-semibold text-ink">
        {t("design.language")}
        <select
          aria-label={t("design.language")}
          className="mt-2 min-h-14 w-full rounded-full bg-surface px-5 text-base text-ink"
          value={language}
          onChange={(e) => setLanguage(e.target.value as Lang)}
        >
          {(["az", "en", "ru", "tr"] as const).map((l) => (
            <option value={l} key={l}>
              {languageNames[l]}
            </option>
          ))}
        </select>
      </label>
      <AccountField
        label={t("acct.birthday")}
        type="date"
        value={birthday}
        onChange={(e) => setBirthday(e.target.value)}
      />
      <AccountField
        label={t("acct.timezone")}
        value={timezone}
        required
        maxLength={100}
        onChange={(e) => setTimezone(e.target.value)}
      />
      <PendingButton pending={op.pending} type="submit">
        {t(onSaved ? "ob.next" : "acct.save")}
      </PendingButton>
      <Feedback error={op.error} message={op.message} />
    </form>
  );
}

export function PreferencesForm({
  account,
  onSaved,
}: {
  account: AccountData;
  onSaved?: () => void;
}) {
  const { t } = useT();
  const qc = useQueryClient();
  const op = useAccountOperation();
  const p = account.preferences;
  const settings = p?.notification_settings;
  const flags: Record<string, unknown> =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? (settings as Record<string, unknown>)
      : {};
  const [family, setFamily] = useState(flags["family"] !== false);
  const [reminders, setReminders] = useState(flags["reminders"] !== false);
  const [quiet, setQuiet] = useState(!!p?.quiet_hours_start);
  const [start, setStart] = useState(p?.quiet_hours_start?.slice(0, 5) ?? "22:00");
  const [end, setEnd] = useState(p?.quiet_hours_end?.slice(0, 5) ?? "08:00");

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void op.run(
          () =>
            savePreferences({
              family,
              reminders,
              start: quiet ? start : null,
              end: quiet ? end : null,
            }),
          async () => {
            await qc.invalidateQueries({ queryKey: ["account"] });
            op.setMessage("acct.saved");
            onSaved?.();
          },
        );
      }}
    >
      {[
        { label: t("acct.familyUpdates"), value: family, set: setFamily },
        { label: t("acct.reminders"), value: reminders, set: setReminders },
        { label: t("acct.quietEnabled"), value: quiet, set: setQuiet },
      ].map((s) => (
        <div className="flex min-h-14 items-center justify-between gap-4" key={s.label}>
          <span className="text-sm font-semibold">{s.label}</span>
          <Toggle label={s.label} checked={s.value} onChange={s.set} />
        </div>
      ))}
      {quiet && (
        <div className="grid grid-cols-2 gap-3">
          <AccountField
            label={t("ob.s.from")}
            type="time"
            value={start}
            required
            onChange={(e) => setStart(e.target.value)}
          />
          <AccountField
            label={t("ob.s.to")}
            type="time"
            value={end}
            required
            onChange={(e) => setEnd(e.target.value)}
          />
        </div>
      )}
      <PendingButton pending={op.pending} type="submit">
        {t(onSaved ? "ob.next" : "acct.save")}
      </PendingButton>
      <Feedback error={op.error} message={op.message} />
    </form>
  );
}
