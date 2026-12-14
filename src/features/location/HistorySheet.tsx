import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, IconButton, SegmentedControl } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import { readHistory } from "./history.functions";
import type { TripSummary } from "./history";

export function HistorySheet({
  open,
  close,
  memberId,
  userId,
}: {
  open: boolean;
  close: () => void;
  memberId: string;
  userId: string;
}) {
  const { t, lang } = useT();
  const [days, setDays] = useState<7 | 30>(7),
    [offset, setOffset] = useState(0),
    [selected, setSelected] = useState<TripSummary | null>(null);
  const q = useQuery({
    queryKey: ["location", userId, "history", memberId, days, offset],
    queryFn: () => readHistory({ memberId, days, offset }),
    enabled: open,
    staleTime: 0,
    gcTime: 0,
    retry: false,
  });
  const r = q.data?.ok ? q.data : null;
  const date = (v: string) =>
    new Intl.DateTimeFormat(lang, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(v));
  const km = (n: number) =>
    `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n / 1000)} ${t("loc.km")}`;
  const mins = (n: number | null) =>
    n === null ? t("loc.unknown") : `${Math.round(n / 60)} ${t("loc.minutes")}`;
  const speed = (n: number | null) =>
    n === null
      ? t("loc.unknown")
      : `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(n * 3.6)} ${t("loc.kmh")}`;
  return (
    <BottomSheet open={open} onClose={close} label={t("loc.history")} initial="full">
      <div className="space-y-4 px-5 pb-8">
        <h2 className="text-xl font-bold text-ink">{t("loc.history")}</h2>
        <SegmentedControl
          options={[
            { value: "7", label: t("loc.days7") },
            { value: "30", label: t("loc.days30") },
          ]}
          value={String(days)}
          onChange={(v) => {
            setDays(v === "7" ? 7 : 30);
            setOffset(0);
            setSelected(null);
          }}
        />
        <p className="text-xs text-muted-foreground">{t("loc.tripApprox")}</p>
        {q.isPending && <p>{t("loc.loading")}</p>}
        {(q.isError || q.data?.ok === false) && (
          <p role="alert" className="text-destructive">
            {t("loc.error")}
          </p>
        )}
        {r && (
          <>
            <section className="border-b border-border pb-4">
              <h3 className="font-bold text-ink">{t("loc.week")}</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {r.week.count} {t("loc.trips")} · {km(r.week.distance)} · {mins(r.week.duration)}
              </p>
              {r.week.partial && (
                <p className="text-xs text-muted-foreground">{t("loc.partial")}</p>
              )}
            </section>
            {r.trips.length === 0 && (
              <p className="text-sm text-muted-foreground">{t("loc.noTrips")}</p>
            )}
            <ul className="divide-y divide-border">
              {r.trips.map((trip) => (
                <li key={trip.id} className="py-3">
                  <Button
                    variant="soft"
                    className="h-auto w-full justify-between text-left"
                    onClick={() => setSelected(trip)}
                  >
                    <span className="min-w-0 break-words">
                      <span className="block font-semibold">
                        {trip.startPlace ?? t("loc.unsavedPlace")} →{" "}
                        {trip.endPlace ?? t("loc.unsavedPlace")}
                      </span>
                      <span className="block text-xs">
                        {date(trip.startedAt)} · {km(trip.distance)}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0" aria-hidden />
                  </Button>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {trip.status === "active"
                      ? t("loc.tripActive")
                      : trip.reason === "stopped"
                        ? t("loc.tripStopped")
                        : t("loc.tripSaved")}
                  </p>
                </li>
              ))}
            </ul>
            <div className="flex justify-between">
              <IconButton
                icon={ChevronLeft}
                label={t("loc.previous")}
                disabled={offset === 0}
                onClick={() => setOffset(Math.max(0, offset - 50))}
              />
              <IconButton
                icon={ChevronRight}
                label={t("loc.next")}
                disabled={!r.more}
                onClick={() => setOffset(offset + 50)}
              />
            </div>
          </>
        )}
        {selected && (
          <section className="border-t border-border pt-4" aria-live="polite">
            <h3 className="font-bold">{t("loc.tripDetail")}</h3>
            <dl className="mt-3 grid grid-cols-[1fr_auto] gap-2 text-sm">
              <dt>{t("loc.start")}</dt>
              <dd>{date(selected.startedAt)}</dd>
              <dt>{t("loc.end")}</dt>
              <dd>{selected.endedAt ? date(selected.endedAt) : t("loc.tripActive")}</dd>
              <dt>{t("loc.duration")}</dt>
              <dd>{mins(selected.duration)}</dd>
              <dt>{t("loc.distance")}</dt>
              <dd>{km(selected.distance)}</dd>
              <dt>{t("loc.average")}</dt>
              <dd>{speed(selected.averageSpeed)}</dd>
              <dt>{t("loc.maximum")}</dt>
              <dd>{speed(selected.maxSpeed)}</dd>
            </dl>
          </section>
        )}
      </div>
    </BottomSheet>
  );
}
