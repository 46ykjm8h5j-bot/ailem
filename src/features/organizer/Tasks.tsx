import { useState } from "react";
import { useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { Pencil, Trash2 } from "lucide-react";
import { Button, IconButton, SegmentedControl } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { AccountData } from "@/features/account/functions";
import { calendarLocale } from "@/lib/calendar";
import { organizerQuery, type TaskRow } from "./data";
import { RecordEditor } from "./RecordEditor";
import {
  RecordCheckbox,
  DeleteConfirmation,
  ErrorNotice,
  SectionHeader,
  useOrganizerAction,
} from "./Common";
export function Tasks({ account }: { account: AccountData }) {
  const { t, lang } = useT();
  const [mode, setMode] = useState<"mine" | "family">("mine"),
    [editor, setEditor] = useState<TaskRow | "new" | null>(null),
    [remove, setRemove] = useState<TaskRow | null>(null),
    [optimistic, setOptimistic] = useState<Record<string, boolean>>({});
  const familyId = account.family?.id ?? "",
    userId = account.profile?.id ?? "",
    memberId = account.membership?.id;
  const query = useSuspenseInfiniteQuery(
    organizerQuery({ familyId, section: "tasks", mode }, userId),
  );
  const tasks = query.data.pages.flatMap((p) => p.tasks);
  const op = useOrganizerAction(familyId);
  const own = (task: TaskRow) => task.created_by === userId;
  const manager = (task: TaskRow) =>
    own(task) || (account.membership?.role === "owner" && task.visibility === "family");
  const toggle = async (task: TaskRow, value: boolean) => {
    setOptimistic((old) => ({ ...old, [task.id]: value }));
    await op.run("task_status", task.id, { value });
    setOptimistic((old) => {
      const next = { ...old };
      delete next[task.id];
      return next;
    });
  };
  return (
    <section>
      <SectionHeader
        title={t("m2.tasks")}
        onAdd={() => setEditor("new")}
        onRefresh={() => void query.refetch()}
      />
      <SegmentedControl
        value={mode}
        onChange={setMode}
        options={[
          { value: "mine", label: t("m2.mine") },
          { value: "family", label: t("m2.family") },
        ]}
      />
      <ErrorNotice
        error={op.error}
        onRetry={() => {
          op.setError(null);
          void query.refetch();
        }}
      />
      {query.isRefetchError && <ErrorNotice error="load" onRetry={() => void query.refetch()} />}
      {tasks.length === 0 && (
        <p className="py-8 text-sm text-muted-foreground">{t("m2.emptyTasks")}</p>
      )}
      {tasks.map((task) => (
        <div key={task.id} className="flex items-start gap-2 border-b border-hairline py-3">
          <div className="min-w-0 flex-1">
            <RecordCheckbox
              label={task.title}
              drawStrike
              checked={optimistic[task.id] ?? task.status === "done"}
              disabled={op.pending || !(manager(task) || task.assigned_member_id === memberId)}
              onChange={(v) => void toggle(task, v)}
            />
            {task.notes && (
              <p className="ml-9 break-words text-xs text-muted-foreground">{task.notes}</p>
            )}
            <div className="ml-9 mt-1 flex flex-wrap gap-2 text-xs text-muted-foreground">
              {task.due_at && (
                <span>
                  {new Intl.DateTimeFormat(calendarLocale[lang], {
                    timeZone: account.profile?.timezone ?? "Asia/Baku",
                    dateStyle: "short",
                    timeStyle: "short",
                  }).format(new Date(task.due_at))}
                </span>
              )}
              {task.assigned_member_id && (
                <span>
                  {account.members.find((m) => m.id === task.assigned_member_id)?.display_name}
                </span>
              )}
            </div>
          </div>
          <div className="flex shrink-0">
            {manager(task) && (
              <IconButton icon={Pencil} label={t("m2.edit")} onClick={() => setEditor(task)} />
            )}{" "}
            {(own(task) || account.membership?.role === "owner") && (
              <IconButton icon={Trash2} label={t("m2.delete")} onClick={() => setRemove(task)} />
            )}
          </div>
        </div>
      ))}
      {query.hasNextPage && (
        <Button
          className="my-5"
          variant="soft"
          disabled={query.isFetchingNextPage}
          onClick={() => void query.fetchNextPage()}
        >
          {t("m2.more")}
        </Button>
      )}
      {editor && (
        <RecordEditor
          kind="task"
          account={account}
          {...(editor === "new" ? {} : { task: editor })}
          onClose={() => setEditor(null)}
        />
      )}
      <DeleteConfirmation
        open={Boolean(remove)}
        onClose={() => setRemove(null)}
        pending={op.pending}
        onDelete={() => {
          if (remove) void op.run("task_delete", remove.id, {}, () => setRemove(null));
        }}
      >
        <ErrorNotice error={op.error} />
      </DeleteConfirmation>
    </section>
  );
}
