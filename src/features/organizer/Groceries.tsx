import { useEffect, useRef, useState } from "react";
import { useInfiniteQuery, useSuspenseInfiniteQuery } from "@tanstack/react-query";
import { ArrowUp, ArrowDown, Pencil, Trash2, Archive, ArchiveRestore, Plus } from "lucide-react";
import { Button, IconButton, Toggle } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { AccountData } from "@/features/account/functions";
import { organizerQuery, type ListRow, type ItemRow } from "./data";
import { RecordEditor } from "./RecordEditor";
import {
  RecordCheckbox,
  DeleteConfirmation,
  ErrorNotice,
  LoadingRows,
  SectionHeader,
  useOrganizerAction,
} from "./Common";
export function Groceries({ account }: { account: AccountData }) {
  const { t } = useT();
  const familyId = account.family?.id ?? "",
    userId = account.profile?.id ?? "";
  const [selected, setSelected] = useState<string | null>(null),
    [archived, setArchived] = useState(false),
    [editor, setEditor] = useState<ListRow | "new" | null>(null),
    [remove, setRemove] = useState<ListRow | null>(null);
  const listsQuery = useSuspenseInfiniteQuery(
    organizerQuery({ familyId, section: "lists", mode: archived ? "family" : "mine" }, userId),
  );
  const op = useOrganizerAction(familyId);
  const lists = listsQuery.data.pages
    .flatMap((p) => p.lists)
    .filter((l) => (archived ? Boolean(l.archived_at) : !l.archived_at));
  const chosen = lists.find((l) => l.id === selected) ?? lists[0];
  const adult = account.membership?.role === "owner" || account.membership?.role === "adult";
  return (
    <section>
      <SectionHeader
        title={t("m2.groceries")}
        {...(adult ? { onAdd: () => setEditor("new") } : {})}
        onRefresh={() => void listsQuery.refetch()}
      />
      <div className="mb-4 flex min-h-11 items-center justify-between gap-3">
        <span className="text-sm">{t("m2.showArchived")}</span>
        <Toggle
          label={t("m2.showArchived")}
          checked={archived}
          onChange={(v) => {
            setArchived(v);
            setSelected(null);
          }}
        />
      </div>
      <ErrorNotice error={op.error} />
      {lists.length === 0 && (
        <p className="py-8 text-sm text-muted-foreground">{t("m2.emptyLists")}</p>
      )}
      <div className="flex flex-col gap-1">
        {lists.map((list) => (
          <div key={list.id} className="flex items-center gap-1 border-b border-hairline py-2">
            <Button
              variant="soft"
              className={`min-w-0 flex-1 justify-start break-words rounded-2xl px-3 text-left ${chosen?.id === list.id ? "bg-mint text-forest" : "bg-transparent text-ink"}`}
              aria-pressed={chosen?.id === list.id}
              onClick={() => setSelected(list.id)}
            >
              <span className="min-w-0">
                <span className="block break-words">{list.name}</span>
                <span className="block text-xs font-medium">
                  {t(`m2.kind.${list.kind}` as "m2.kind.weekly")}
                </span>
              </span>
            </Button>
            {adult && (
              <>
                <IconButton icon={Pencil} label={t("m2.edit")} onClick={() => setEditor(list)} />
                <IconButton
                  icon={archived ? ArchiveRestore : Archive}
                  label={t(archived ? "m2.restore" : "m2.archive")}
                  disabled={op.pending}
                  onClick={() => void op.run("list_archive", list.id, { value: !archived })}
                />
                <IconButton icon={Trash2} label={t("m2.delete")} onClick={() => setRemove(list)} />
              </>
            )}
          </div>
        ))}
      </div>
      {listsQuery.hasNextPage && (
        <Button
          className="my-4"
          variant="soft"
          onClick={() => void listsQuery.fetchNextPage()}
          disabled={listsQuery.isFetchingNextPage}
        >
          {t("m2.more")}
        </Button>
      )}
      {chosen && <GroceryItems key={chosen.id} account={account} list={chosen} />}
      {editor && (
        <RecordEditor
          kind="list"
          account={account}
          {...(editor === "new" ? {} : { list: editor })}
          onClose={() => setEditor(null)}
        />
      )}
      <DeleteConfirmation
        open={Boolean(remove)}
        onClose={() => setRemove(null)}
        pending={op.pending}
        onDelete={() => {
          if (remove) void op.run("list_delete", remove.id, {}, () => setRemove(null));
        }}
      >
        <ErrorNotice error={op.error} />
      </DeleteConfirmation>
    </section>
  );
}
export function GroceryItems({ account, list }: { account: AccountData; list: ListRow }) {
  const { t } = useT();
  const familyId = account.family?.id ?? "",
    userId = account.profile?.id ?? "",
    adult = account.membership?.role === "owner" || account.membership?.role === "adult";
  const query = useInfiniteQuery(
    organizerQuery({ familyId, section: "items", listId: list.id, mode: "all" }, userId),
  );
  const [editor, setEditor] = useState<ItemRow | "new" | null>(null),
    [remove, setRemove] = useState<ItemRow | null>(null),
    [optimistic, setOptimistic] = useState<Record<string, boolean>>({});
  const op = useOrganizerAction(familyId);
  const rows = useRef<HTMLDivElement | null>(null),
    positions = useRef(new Map<string, number>());
  const checked = (item: ItemRow) => optimistic[item.id] ?? item.is_checked;
  const items = (query.data?.pages.flatMap((p) => p.items) ?? []).sort(
    (a, b) =>
      Number(checked(a)) - Number(checked(b)) ||
      a.sort_order - b.sort_order ||
      a.id.localeCompare(b.id),
  );
  useEffect(() => {
    const next = new Map<string, number>();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration =
      parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--dur-regular")) ||
      300;
    for (const node of rows.current?.querySelectorAll<HTMLElement>("[data-item]") ?? []) {
      const id = node.dataset["item"];
      if (!id) continue;
      const y = node.getBoundingClientRect().top - (rows.current?.getBoundingClientRect().top ?? 0);
      next.set(id, y);
      const old = positions.current.get(id);
      if (!reduced && old !== undefined && Math.abs(old - y) > 1)
        node.animate([{ transform: `translateY(${old - y}px)` }, { transform: "translateY(0)" }], {
          duration: duration < 10 ? duration * 1000 : duration,
          easing: "ease-out",
        });
    }
    positions.current = next;
  }, [items.map((i) => `${i.id}:${checked(i)}`).join("|")]);
  const toggle = async (item: ItemRow, value: boolean) => {
    setOptimistic((old) => ({ ...old, [item.id]: value }));
    await op.run("item_check", item.id, { value });
    setOptimistic((old) => {
      const next = { ...old };
      delete next[item.id];
      return next;
    });
  };
  const move = (index: number, delta: number) => {
    const item = items[index],
      other = items[index + delta];
    if (!item || !other || checked(item) !== checked(other)) return;
    const desired = delta < 0 ? [item.id, other.id] : [other.id, item.id];
    void op.run("item_reorder", list.id, { order: desired });
  };
  return (
    <div className="mt-7">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="min-w-0 break-words text-xl font-bold text-ink">{list.name}</h2>
        {!list.archived_at && (
          <IconButton icon={Plus} label={t("m2.newItem")} onClick={() => setEditor("new")} />
        )}
      </div>
      <ErrorNotice error={op.error} />
      {query.isPending ? (
        <LoadingRows />
      ) : query.isError ? (
        <ErrorNotice error="load" onRetry={() => void query.refetch()} />
      ) : (
        <>
          <div ref={rows}>
            {items.map((item, index) => (
              <div key={item.id} data-item={item.id} className="border-b border-hairline py-3">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <RecordCheckbox
                      drawStrike
                      label={item.name}
                      checked={checked(item)}
                      disabled={Boolean(list.archived_at) || op.pending}
                      onChange={(v) => void toggle(item, v)}
                    />
                    <p className="ml-9 break-words text-xs text-muted-foreground">
                      {[
                        item.quantity,
                        item.category,
                        item.note,
                        account.members.find((m) => m.id === item.assigned_member_id)?.display_name,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </div>
                  {!list.archived_at && (adult || item.created_by === userId) && (
                    <div className="flex shrink-0">
                      <IconButton
                        icon={Pencil}
                        label={t("m2.edit")}
                        onClick={() => setEditor(item)}
                      />
                      <IconButton
                        icon={Trash2}
                        label={t("m2.delete")}
                        onClick={() => setRemove(item)}
                      />
                    </div>
                  )}
                </div>
                {!list.archived_at && adult && (
                  <div className="ml-8 mt-1 flex gap-1">
                    <IconButton
                      icon={ArrowUp}
                      label={t("m2.up")}
                      disabled={
                        op.pending ||
                        index === 0 ||
                        checked(item) !== checked(items[index - 1] ?? item)
                      }
                      onClick={() => move(index, -1)}
                    />
                    <IconButton
                      icon={ArrowDown}
                      label={t("m2.down")}
                      disabled={
                        op.pending ||
                        index === items.length - 1 ||
                        checked(item) !== checked(items[index + 1] ?? item)
                      }
                      onClick={() => move(index, 1)}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
          {items.length === 0 && (
            <p className="py-5 text-sm text-muted-foreground">{t("m2.emptyItems")}</p>
          )}
          {query.hasNextPage && (
            <Button
              className="my-4"
              variant="soft"
              disabled={query.isFetchingNextPage}
              onClick={() => void query.fetchNextPage()}
            >
              {t("m2.more")}
            </Button>
          )}
        </>
      )}
      {editor && (
        <RecordEditor
          kind="item"
          account={account}
          listId={list.id}
          {...(editor === "new" ? {} : { item: editor })}
          onClose={() => setEditor(null)}
        />
      )}
      <DeleteConfirmation
        open={Boolean(remove)}
        onClose={() => setRemove(null)}
        pending={op.pending}
        onDelete={() => {
          if (remove) void op.run("item_delete", remove.id, {}, () => setRemove(null));
        }}
      >
        <ErrorNotice error={op.error} />
      </DeleteConfirmation>
    </div>
  );
}
