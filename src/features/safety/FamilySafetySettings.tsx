import { useMemo, useState } from "react";
import {
  Bell,
  HeartPulse,
  Lock,
  Phone,
  Plus,
  ShieldAlert,
  Trash2,
  UserCheck,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, IconButton, SegmentedControl, Toggle } from "@/components/ailem/primitives";
import type { AccountData } from "@/features/account/functions";
import { useT } from "@/i18n";
import { canViewEmergencyInfo, isValidPhoneNumber, sanitizeTelHref } from "./logic";
import {
  deleteEmergencyContactClient,
  saveAlertPreferencesClient,
  saveEmergencyContactClient,
  saveEmergencyInfoClient,
  useEmergencySafetyData,
} from "./api";
import {
  BLOOD_TYPES,
  type BloodType,
  type EmergencyContact,
  type EmergencyContactVisibility,
  type EmergencyInfo,
  type SavedPlaceGeo,
} from "./types";

export function FamilySafetySettings({
  account,
  places,
}: {
  account: AccountData;
  places: readonly SavedPlaceGeo[];
}) {
  const { t } = useT();
  const familyId = account.family?.id ?? "";
  const me = account.membership;
  const myMemberId = me?.id ?? "";
  const myRole = me?.role ?? "child";
  const isAdult = myRole === "owner" || myRole === "adult";

  const allowedInfoMembers = useMemo(() => {
    const guardianLinks = account.guardians ?? [];
    return account.members.filter((m) => {
      if (m.status !== "active") return false;
      const isGuardian = guardianLinks.some(
        (g) => g.guardian_member_id === myMemberId && g.child_member_id === m.id,
      );
      return canViewEmergencyInfo(m.id, myMemberId, myRole, isGuardian);
    });
  }, [account.members, account.guardians, myMemberId, myRole]);

  const data = useEmergencySafetyData({
    familyId,
    myMemberId,
    myRole,
    memberIdsToCheck: allowedInfoMembers.map((m) => m.id),
    enabled: Boolean(familyId && myMemberId),
  });

  const [contactSheet, setContactSheet] = useState<EmergencyContact | "new" | null>(null);
  const [infoSheetMemberId, setInfoSheetMemberId] = useState<string | null>(null);
  const [prefsBusy, setPrefsBusy] = useState(false);

  const updatePrefs = async (
    next: Pick<
      typeof data.alertPrefs,
      "sosEnabled" | "checkInsEnabled" | "placeAlertsEnabled" | "perPlace"
    >,
  ) => {
    if (!familyId || !myMemberId || prefsBusy) return;
    setPrefsBusy(true);
    await saveAlertPreferencesClient(familyId, myMemberId, next);
    setPrefsBusy(false);
    data.refresh();
  };

  return (
    <div className="space-y-6 pb-6" data-testid="family-safety-settings">
      {/* Honesty notice */}
      <div className="rounded-3xl border border-amber-700/35 bg-amber-50/90 p-4">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-amber-800" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-extrabold text-amber-950">{t("m6.honesty.call112")}</p>
            <p className="mt-1 text-xs text-amber-950/80">{t("m6.honesty.inApp")}</p>
            <a
              href="tel:112"
              className="pressable mt-3 inline-flex min-h-11 items-center gap-2 rounded-full bg-amber-800 px-4 text-xs font-bold text-white"
            >
              <Phone className="size-3.5" aria-hidden />
              {t("m6.sos.call112")}
            </a>
          </div>
        </div>
      </div>

      {/* Alert preferences */}
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-ink">
          <Bell className="size-4 text-forest" aria-hidden />
          {t("m6.prefs.title")}
        </h3>
        <div className="space-y-2 rounded-3xl border border-hairline bg-surface p-3.5">
          <div className="flex min-h-11 items-center justify-between gap-3">
            <span className="text-sm font-semibold text-ink">{t("m6.prefs.checkIns")}</span>
            <Toggle
              checked={data.alertPrefs.checkInsEnabled}
              onChange={(checked) =>
                void updatePrefs({ ...data.alertPrefs, checkInsEnabled: checked })
              }
              label={t("m6.prefs.checkIns")}
            />
          </div>
          <div className="flex min-h-11 items-center justify-between gap-3 border-t border-hairline pt-2">
            <span className="text-sm font-semibold text-ink">{t("m6.prefs.placeAlerts")}</span>
            <Toggle
              checked={data.alertPrefs.placeAlertsEnabled}
              onChange={(checked) =>
                void updatePrefs({ ...data.alertPrefs, placeAlertsEnabled: checked })
              }
              label={t("m6.prefs.placeAlerts")}
            />
          </div>

          {data.alertPrefs.placeAlertsEnabled && places.length > 0 && (
            <div className="space-y-2 border-t border-hairline pt-2.5">
              <p className="text-xs font-bold text-muted-foreground">{t("m6.prefs.perPlace")}</p>
              {places.map((p) => {
                const current = data.alertPrefs.perPlace[p.id] ?? { arrived: true, left: true };
                return (
                  <div
                    key={p.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-card px-3 py-2"
                  >
                    <span className="min-w-0 truncate text-xs font-bold text-ink">{p.name}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        aria-pressed={current.arrived}
                        onClick={() =>
                          void updatePrefs({
                            ...data.alertPrefs,
                            perPlace: {
                              ...data.alertPrefs.perPlace,
                              [p.id]: { ...current, arrived: !current.arrived },
                            },
                          })
                        }
                        className={`min-h-10 rounded-full border px-3 text-[11px] font-bold ${
                          current.arrived
                            ? "border-forest bg-mint text-forest"
                            : "border-hairline bg-surface text-muted-foreground"
                        }`}
                      >
                        {t("m6.alert.kind.arrived")}
                      </button>
                      <button
                        type="button"
                        aria-pressed={current.left}
                        onClick={() =>
                          void updatePrefs({
                            ...data.alertPrefs,
                            perPlace: {
                              ...data.alertPrefs.perPlace,
                              [p.id]: { ...current, left: !current.left },
                            },
                          })
                        }
                        className={`min-h-10 rounded-full border px-3 text-[11px] font-bold ${
                          current.left
                            ? "border-forest bg-mint text-forest"
                            : "border-hairline bg-surface text-muted-foreground"
                        }`}
                      >
                        {t("m6.alert.kind.left")}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Emergency Contacts */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-base font-extrabold text-ink">
            <Phone className="size-4 text-forest" aria-hidden />
            {t("m6.contacts.title")}
          </h3>
          {isAdult && (
            <Button
              variant="soft"
              icon={Plus}
              onClick={() => setContactSheet("new")}
              className="min-h-11 px-3.5 text-xs"
            >
              {t("m6.contacts.add")}
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">{t("m6.contacts.hint")}</p>

        {data.contacts.length === 0 ? (
          <div className="rounded-3xl border border-hairline bg-surface p-4 text-xs text-muted-foreground">
            {t("m6.contacts.empty")}
          </div>
        ) : (
          <div className="space-y-2.5">
            {data.contacts.map((c) => {
              const tel = sanitizeTelHref(c.phone);
              return (
                <div
                  key={c.id}
                  className="flex items-center justify-between gap-3 rounded-3xl border border-hairline bg-card p-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-extrabold text-ink">{c.name}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {c.relation ? `${c.relation} · ` : ""}
                      {c.phone}
                    </p>
                    <span className="mt-1 inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                      <UserCheck className="size-3" aria-hidden />
                      {c.memberVisibility === "adults_only"
                        ? t("m6.contacts.visAdults")
                        : t("m6.contacts.visFamily")}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {tel && (
                      <a
                        href={tel}
                        aria-label={`${t("m6.sos.callPerson")}: ${c.name}`}
                        className="pressable inline-flex size-11 items-center justify-center rounded-full bg-mint text-forest"
                      >
                        <Phone className="size-4" aria-hidden />
                      </a>
                    )}
                    {isAdult && (
                      <>
                        <Button
                          variant="soft"
                          onClick={() => setContactSheet(c)}
                          className="min-h-11 px-3 text-xs"
                        >
                          {t("m6.edit")}
                        </Button>
                        <IconButton
                          icon={Trash2}
                          label={`${t("m6.delete")}: ${c.name}`}
                          onClick={() => void deleteEmergencyContactClient(familyId, c.id)}
                        />
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Emergency Info (Medical / ICE) */}
      <section className="space-y-3">
        <h3 className="flex items-center gap-2 text-base font-extrabold text-ink">
          <HeartPulse className="size-4 text-forest" aria-hidden />
          {t("m6.info.title")}
        </h3>
        <div className="flex items-start gap-2 rounded-2xl bg-surface p-3 text-xs text-muted-foreground">
          <Lock className="mt-0.5 size-4 shrink-0 text-forest" aria-hidden />
          <div>
            <p className="font-semibold text-ink">{t("m6.info.optionalNote")}</p>
            <p className="mt-0.5">{t("m6.info.privacyHint")}</p>
          </div>
        </div>

        <div className="space-y-2.5">
          {allowedInfoMembers.map((member) => {
            const info = data.infoByMember[member.id] ?? null;
            const hasAny = Boolean(
              info &&
              (info.bloodType ||
                info.allergies ||
                info.medications ||
                info.doctor ||
                info.notes ||
                info.phone),
            );
            return (
              <div
                key={member.id}
                data-testid={`emergency-info-card-${member.id}`}
                className="rounded-3xl border border-hairline bg-card p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-extrabold text-ink">
                      {member.display_name}
                      {member.id === myMemberId ? ` (${t("map.you")})` : ""}
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {t(`acct.role.${member.role}`)}
                    </p>
                  </div>
                  <Button
                    variant="soft"
                    onClick={() => setInfoSheetMemberId(member.id)}
                    className="min-h-11 px-3.5 text-xs"
                  >
                    {hasAny ? t("m6.edit") : t("m6.info.addBtn")}
                  </Button>
                </div>
                {hasAny && info ? (
                  <dl className="mt-3 grid grid-cols-1 gap-1.5 text-xs">
                    {info.bloodType && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">{t("m6.info.bloodType")}</dt>
                        <dd className="font-bold text-ink">{info.bloodType}</dd>
                      </div>
                    )}
                    {info.phone && (
                      <div className="flex justify-between gap-2">
                        <dt className="text-muted-foreground">{t("m6.info.phone")}</dt>
                        <dd className="font-bold text-forest">
                          <a href={sanitizeTelHref(info.phone) ?? undefined} className="underline">
                            {info.phone}
                          </a>
                        </dd>
                      </div>
                    )}
                    {info.allergies && (
                      <div>
                        <dt className="text-muted-foreground">{t("m6.info.allergies")}</dt>
                        <dd className="break-words font-semibold text-ink">{info.allergies}</dd>
                      </div>
                    )}
                    {info.medications && (
                      <div>
                        <dt className="text-muted-foreground">{t("m6.info.medications")}</dt>
                        <dd className="break-words font-semibold text-ink">{info.medications}</dd>
                      </div>
                    )}
                    {info.doctor && (
                      <div>
                        <dt className="text-muted-foreground">{t("m6.info.doctor")}</dt>
                        <dd className="break-words font-semibold text-ink">{info.doctor}</dd>
                      </div>
                    )}
                    {info.notes && (
                      <div>
                        <dt className="text-muted-foreground">{t("m6.info.notes")}</dt>
                        <dd className="break-words font-semibold text-ink">{info.notes}</dd>
                      </div>
                    )}
                  </dl>
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">{t("m6.info.emptyCard")}</p>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {contactSheet !== null && (
        <EmergencyContactFormSheet
          open
          onClose={() => setContactSheet(null)}
          familyId={familyId}
          createdBy={myMemberId}
          existing={contactSheet === "new" ? null : contactSheet}
        />
      )}

      {infoSheetMemberId !== null && (
        <EmergencyInfoFormSheet
          open
          onClose={() => setInfoSheetMemberId(null)}
          familyId={familyId}
          targetMemberId={infoSheetMemberId}
          targetName={
            allowedInfoMembers.find((m) => m.id === infoSheetMemberId)?.display_name ?? ""
          }
          updatedBy={myMemberId}
          existing={data.infoByMember[infoSheetMemberId] ?? null}
          onSaved={() => data.refresh()}
        />
      )}
    </div>
  );
}

function EmergencyContactFormSheet({
  open,
  onClose,
  familyId,
  createdBy,
  existing,
}: {
  open: boolean;
  onClose: () => void;
  familyId: string;
  createdBy: string;
  existing: EmergencyContact | null;
}) {
  const { t } = useT();
  const [name, setName] = useState(existing?.name ?? "");
  const [relation, setRelation] = useState(existing?.relation ?? "");
  const [phone, setPhone] = useState(existing?.phone ?? "");
  const [visibility, setVisibility] = useState<EmergencyContactVisibility>(
    existing?.memberVisibility ?? "family",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!name.trim()) {
      setError(t("m6.contacts.nameRequired"));
      return;
    }
    if (!isValidPhoneNumber(phone)) {
      setError(t("m6.contacts.phoneInvalid"));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await saveEmergencyContactClient(familyId, createdBy, {
      ...(existing ? { id: existing.id } : {}),
      name,
      relation,
      phone,
      memberVisibility: visibility,
    });
    setBusy(false);
    if (!res.ok) {
      setError(t("m6.genericError"));
      return;
    }
    onClose();
  };

  return (
    <BottomSheet open={open} onClose={onClose} label={t("m6.contacts.add")} initial="half">
      <div className="space-y-4 pb-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-ink">
            {existing ? t("m6.contacts.editTitle") : t("m6.contacts.add")}
          </h2>
          <IconButton icon={X} label={t("sheet.close")} onClick={onClose} />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">{t("m6.contacts.name")}</label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 80))}
            maxLength={80}
            className="min-h-11 w-full rounded-2xl border border-hairline bg-surface px-3.5 text-sm text-ink"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">
            {t("m6.contacts.relation")}
          </label>
          <input
            type="text"
            value={relation}
            onChange={(e) => setRelation(e.target.value.slice(0, 60))}
            maxLength={60}
            className="min-h-11 w-full rounded-2xl border border-hairline bg-surface px-3.5 text-sm text-ink"
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-bold text-ink">{t("m6.contacts.phone")}</label>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value.slice(0, 30))}
            maxLength={30}
            placeholder="+994 50 123 45 67"
            className="min-h-11 w-full rounded-2xl border border-hairline bg-surface px-3.5 text-sm text-ink"
          />
        </div>
        <div>
          <p className="mb-1.5 text-xs font-bold text-ink">{t("m6.contacts.visibility")}</p>
          <SegmentedControl
            value={visibility}
            onChange={setVisibility}
            options={[
              { value: "family", label: t("m6.contacts.visFamily") },
              { value: "adults_only", label: t("m6.contacts.visAdults") },
            ]}
          />
        </div>
        {error && (
          <p role="alert" className="text-xs font-semibold text-amber-900">
            {error}
          </p>
        )}
        <Button
          variant="primary"
          disabled={busy}
          onClick={() => void submit()}
          className="min-h-12 w-full"
        >
          {t("acct.save")}
        </Button>
      </div>
    </BottomSheet>
  );
}

function EmergencyInfoFormSheet({
  open,
  onClose,
  familyId,
  targetMemberId,
  targetName,
  updatedBy,
  existing,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  familyId: string;
  targetMemberId: string;
  targetName: string;
  updatedBy: string;
  existing: EmergencyInfo | null;
  onSaved: () => void;
}) {
  const { t } = useT();
  const [bloodType, setBloodType] = useState<BloodType | "">(existing?.bloodType ?? "");
  const [phone, setPhone] = useState(existing?.phone ?? "");
  const [allergies, setAllergies] = useState(existing?.allergies ?? "");
  const [medications, setMedications] = useState(existing?.medications ?? "");
  const [doctor, setDoctor] = useState(existing?.doctor ?? "");
  const [notes, setNotes] = useState(existing?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (phone.trim() && !isValidPhoneNumber(phone)) {
      setError(t("m6.contacts.phoneInvalid"));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await saveEmergencyInfoClient(familyId, targetMemberId, updatedBy, {
      bloodType: bloodType || null,
      allergies,
      medications,
      doctor,
      notes,
      phone: phone.trim() || null,
    });
    setBusy(false);
    if (!res.ok) {
      setError(t("m6.genericError"));
      return;
    }
    onSaved();
    onClose();
  };

  return (
    <BottomSheet open={open} onClose={onClose} label={t("m6.info.title")} initial="full">
      <div className="space-y-4 pb-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-extrabold text-ink">{targetName}</h2>
            <p className="text-xs text-muted-foreground">{t("m6.info.optionalNote")}</p>
          </div>
          <IconButton icon={X} label={t("sheet.close")} onClick={onClose} />
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">{t("m6.info.bloodType")}</label>
          <select
            value={bloodType}
            onChange={(e) => setBloodType(e.target.value as BloodType | "")}
            className="min-h-11 w-full rounded-2xl border border-hairline bg-surface px-3.5 text-sm text-ink"
          >
            <option value="">{t("m6.info.unspecified")}</option>
            {BLOOD_TYPES.map((bt) => (
              <option key={bt} value={bt}>
                {bt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">{t("m6.info.phone")}</label>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value.slice(0, 30))}
            maxLength={30}
            placeholder="+994 50 123 45 67"
            className="min-h-11 w-full rounded-2xl border border-hairline bg-surface px-3.5 text-sm text-ink"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">{t("m6.info.allergies")}</label>
          <textarea
            value={allergies}
            onChange={(e) => setAllergies(e.target.value.slice(0, 300))}
            maxLength={300}
            rows={2}
            className="w-full rounded-2xl border border-hairline bg-surface px-3.5 py-2.5 text-sm text-ink"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">
            {t("m6.info.medications")}
          </label>
          <textarea
            value={medications}
            onChange={(e) => setMedications(e.target.value.slice(0, 300))}
            maxLength={300}
            rows={2}
            className="w-full rounded-2xl border border-hairline bg-surface px-3.5 py-2.5 text-sm text-ink"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">{t("m6.info.doctor")}</label>
          <input
            type="text"
            value={doctor}
            onChange={(e) => setDoctor(e.target.value.slice(0, 160))}
            maxLength={160}
            className="min-h-11 w-full rounded-2xl border border-hairline bg-surface px-3.5 text-sm text-ink"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">{t("m6.info.notes")}</label>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value.slice(0, 400))}
            maxLength={400}
            rows={2}
            className="w-full rounded-2xl border border-hairline bg-surface px-3.5 py-2.5 text-sm text-ink"
          />
        </div>

        {error && (
          <p role="alert" className="text-xs font-semibold text-amber-900">
            {error}
          </p>
        )}

        <Button
          variant="primary"
          disabled={busy}
          onClick={() => void submit()}
          className="min-h-12 w-full"
        >
          {t("acct.save")}
        </Button>
      </div>
    </BottomSheet>
  );
}
