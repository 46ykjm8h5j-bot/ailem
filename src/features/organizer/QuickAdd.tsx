import { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { CalendarPlus, ListTodo, ShoppingBasket, Sparkles } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button } from "@/components/ailem/primitives";
import type { AccountData } from "@/features/account/functions";
import { useT } from "@/i18n";
import { organizerQuery } from "./data";
import { RecordEditor } from "./RecordEditor";
import { EventEditor } from "./EventEditor";
import { ErrorNotice, LoadingRows } from "./Common";
export function QuickAdd({
  account,
  onClose,
  date,
  onAskAyla,
}: {
  account: AccountData;
  onClose: () => void;
  date?: string;
  onAskAyla?: () => void;
}) {
  const { t } = useT();
  const [kind, setKind] = useState<"event" | "task" | "item" | "list" | null>(null),
    [listId, setListId] = useState<string | null>(null);
  const query = useInfiniteQuery({
    ...organizerQuery(
      { familyId: account.family?.id ?? "", section: "lists", mode: "mine" },
      account.profile?.id ?? "",
    ),
    enabled: kind === "item",
  });
  if (kind === "event")
    return <EventEditor account={account} {...(date ? { date } : {})} onClose={onClose} />;
  if (kind === "task" || kind === "list")
    return <RecordEditor kind={kind} account={account} onClose={onClose} />;
  if (kind === "item" && listId)
    return <RecordEditor kind="item" account={account} listId={listId} onClose={onClose} />;
  const lists = query.data?.pages.flatMap((p) => p.lists).filter((l) => !l.archived_at) ?? [];
  const isAdult = account.membership?.role === "owner" || account.membership?.role === "adult";
  return (
    <BottomSheet open onClose={onClose} label={t("m2.quickAdd")}>
      <h2 className="mb-5 text-2xl font-extrabold text-ink">
        {t(kind === "item" ? "m2.groceries" : "m2.quickAdd")}
      </h2>
      <div className="flex flex-col gap-3">
        {kind === "item" ? (
          <>
            {query.isPending ? (
              <LoadingRows />
            ) : query.isError ? (
              <ErrorNotice error="load" onRetry={() => void query.refetch()} />
            ) : (
              <>
                {lists.map((l) => (
                  <Button variant="soft" key={l.id} onClick={() => setListId(l.id)}>
                    {l.name}
                  </Button>
                ))}
                {query.hasNextPage && (
                  <Button
                    variant="soft"
                    disabled={query.isFetchingNextPage}
                    onClick={() => void query.fetchNextPage()}
                  >
                    {t("m2.more")}
                  </Button>
                )}
                {isAdult && <Button onClick={() => setKind("list")}>{t("m2.newList")}</Button>}
              </>
            )}
          </>
        ) : (
          <>
            <Button variant="soft" icon={CalendarPlus} onClick={() => setKind("event")}>
              {t("m2.newEvent")}
            </Button>
            <Button variant="soft" icon={ListTodo} onClick={() => setKind("task")}>
              {t("m2.newTask")}
            </Button>
            <Button variant="soft" icon={ShoppingBasket} onClick={() => setKind("item")}>
              {t("m2.newItem")}
            </Button>
            {onAskAyla && (
              <Button
                variant="soft"
                icon={Sparkles}
                data-testid="quick-add-ask-ayla"
                onClick={() => {
                  onClose();
                  onAskAyla();
                }}
              >
                {t("real.home.askAyla")}
              </Button>
            )}
          </>
        )}
      </div>
    </BottomSheet>
  );
}
