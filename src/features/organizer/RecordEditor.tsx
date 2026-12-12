import { useRef, useState } from "react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button } from "@/components/ailem/primitives";
import { AccountField } from "@/features/account/UI";
import type { AccountData } from "@/features/account/functions";
import { useT } from "@/i18n";
import { localFields, localToUTC, todayInZone } from "./time";
import { kinds } from "./schemas";
import { ErrorNotice, SelectField, useOrganizerAction } from "./Common";
import type { TaskRow, ListRow, ItemRow } from "./data";
type Props = {
  kind: "task" | "list" | "item";
  account: AccountData;
  onClose: () => void;
  task?: TaskRow;
  list?: ListRow;
  item?: ItemRow;
  listId?: string;
};
export function RecordEditor({ kind, account, onClose, task, list, item, listId }: Props) {
  const { t } = useT();
  const id = useRef<string | null>(task?.id ?? list?.id ?? item?.id ?? null);
  const familyId = account.family?.id ?? "";
  const op = useOrganizerAction(familyId);
  const zone = account.profile?.timezone ?? "Asia/Baku";
  const role = account.membership?.role;
  const [name, setName] = useState(task?.title ?? list?.name ?? item?.name ?? "");
  const [notes, setNotes] = useState(task?.notes ?? item?.note ?? "");
  const [quantity, setQuantity] = useState(item?.quantity ?? "");
  const [category, setCategory] = useState(item?.category ?? "");
  const [listKind, setListKind] = useState(list?.kind ?? "weekly");
  const [assigned, setAssigned] = useState(
    task?.assigned_member_id ??
      item?.assigned_member_id ??
      (kind === "task" ? (account.membership?.id ?? "") : ""),
  );
  const [visibility, setVisibility] = useState(task?.visibility ?? "private");
  const due = task?.due_at ? localFields(task.due_at, zone) : null;
  const [date, setDate] = useState(due?.date ?? ""),
    [time, setTime] = useState(due?.time ?? "18:00");
  const [timeError, setTimeError] = useState(false);
  const edit = Boolean(task || list || item);
  const title = t(
    edit
      ? "m2.edit"
      : kind === "task"
        ? "m2.newTask"
        : kind === "list"
          ? "m2.newList"
          : "m2.newItem",
  );
  const members = account.members.filter(
    (m) =>
      m.status === "active" &&
      (kind === "item" ||
        ((role === "owner" || role === "adult") && visibility === "family") ||
        m.id === account.membership?.id),
  );
  return (
    <BottomSheet open onClose={onClose} label={title}>
      <h2 className="mb-5 text-2xl font-extrabold text-ink">{title}</h2>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setTimeError(false);
          let dueAt: string | null = null;
          try {
            if (date) dueAt = localToUTC(date, time, zone);
          } catch {
            setTimeError(true);
            return;
          }
          if (!id.current) id.current = crypto.randomUUID();
          const payload =
            kind === "task"
              ? {
                  title: name,
                  notes,
                  assigned_member_id: assigned || null,
                  due_at: dueAt,
                  visibility,
                  linked_event_id: task?.linked_event_id ?? null,
                }
              : kind === "list"
                ? { name, kind: listKind }
                : {
                    ...(listId ? { list_id: listId } : {}),
                    name,
                    quantity,
                    note: notes,
                    category,
                    assigned_member_id: assigned || null,
                  };
          void op.run(`${kind}_${edit ? "edit" : "create"}`, id.current, payload, onClose);
        }}
      >
        <AccountField
          label={t(kind === "task" ? "cal.title" : kind === "list" ? "m2.listName" : "m2.itemName")}
          value={name}
          required
          maxLength={120}
          onChange={(e) => setName(e.target.value)}
        />
        {kind === "list" ? (
          <SelectField
            label={t("m2.kind")}
            value={listKind}
            onChange={(v) => setListKind(v as ListRow["kind"])}
          >
            {kinds.map((k) => (
              <option key={k} value={k}>
                {t(`m2.kind.${k}`)}
              </option>
            ))}
          </SelectField>
        ) : (
          <>
            {kind === "item" && (
              <>
                <AccountField
                  label={t("m2.quantity")}
                  value={quantity}
                  maxLength={120}
                  onChange={(e) => setQuantity(e.target.value)}
                />
                <AccountField
                  label={t("m2.category")}
                  value={category}
                  maxLength={80}
                  onChange={(e) => setCategory(e.target.value)}
                />
              </>
            )}
            <AccountField
              label={t("m2.notes")}
              value={notes}
              maxLength={kind === "task" ? 4000 : 1000}
              onChange={(e) => setNotes(e.target.value)}
            />
            {kind === "task" && (
              <>
                <SelectField
                  label={t("m2.visibility")}
                  value={visibility}
                  onChange={(v) => {
                    setVisibility(v as "private" | "family");
                    if (v === "private") setAssigned(account.membership?.id ?? "");
                  }}
                >
                  <option value="private">{t("m2.private")}</option>
                  <option value="family">{t("m2.family")}</option>
                </SelectField>
                <p className="text-xs text-muted-foreground">
                  {t(visibility === "private" ? "m2.privateHelp" : "m2.familyHelp")}
                </p>
                <div className="grid grid-cols-1 gap-3 min-[380px]:grid-cols-2">
                  <AccountField
                    label={t("m2.due")}
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                  />
                  {date && (
                    <AccountField
                      label={t("m2.endTime")}
                      type="time"
                      required
                      value={time}
                      onChange={(e) => setTime(e.target.value)}
                    />
                  )}
                </div>
              </>
            )}
            <SelectField label={t("m2.assigned")} value={assigned} onChange={setAssigned}>
              <option value="">{t("m2.unassigned")}</option>
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}
                </option>
              ))}
            </SelectField>
          </>
        )}
        {timeError && (
          <p role="alert" className="text-sm text-ink">
            {t("m2.error.time")}
          </p>
        )}
        <ErrorNotice error={op.error} />
        <Button disabled={op.pending} type="submit">
          {t(op.pending ? "m2.saving" : "m2.save")}
        </Button>
      </form>
    </BottomSheet>
  );
}
