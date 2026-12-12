import {
  Bell,
  CheckCircle2,
  LogOut as LeaveIcon,
  MapPin,
  Settings,
  ShieldAlert,
  ShieldCheck,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, IconButton } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import type { SafetyAlert, SavedPlaceGeo } from "./types";
import type { SafetyMemberDisplay } from "./SafetyMapControls";

export function AlertsNotificationSheet({
  open,
  onClose,
  alerts,
  members,
  places,
  onMarkRead,
  onOpenSafetySettings,
}: {
  open: boolean;
  onClose: () => void;
  alerts: readonly SafetyAlert[];
  members: readonly SafetyMemberDisplay[];
  places: readonly SavedPlaceGeo[];
  onMarkRead: (alertId: string) => Promise<void>;
  onOpenSafetySettings?: () => void;
}) {
  const { t, lang } = useT();

  const iconForKind = (kind: SafetyAlert["kind"]) => {
    switch (kind) {
      case "sos":
        return {
          Icon: ShieldAlert,
          tone: "bg-amber-100 text-amber-900",
          labelKey: "m6.alert.kind.sos" as const,
        };
      case "arrived":
        return {
          Icon: MapPin,
          tone: "bg-mint text-forest",
          labelKey: "m6.alert.kind.arrived" as const,
        };
      case "left":
        return {
          Icon: LeaveIcon,
          tone: "bg-surface-strong text-ink",
          labelKey: "m6.alert.kind.left" as const,
        };
      case "checked_in":
        return {
          Icon: ShieldCheck,
          tone: "bg-mint text-forest",
          labelKey: "m6.alert.kind.checked_in" as const,
        };
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} label={t("m6.alerts.title")} initial="full">
      <div className="space-y-4 pb-6">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-mint text-forest">
              <Bell className="size-5" aria-hidden />
            </span>
            <div>
              <h2 className="text-xl font-extrabold text-ink">{t("m6.alerts.title")}</h2>
              <p className="text-xs text-muted-foreground">{t("m6.honesty.inApp")}</p>
            </div>
          </div>
          <IconButton icon={X} label={t("sheet.close")} onClick={onClose} />
        </div>

        {onOpenSafetySettings && (
          <Button
            variant="soft"
            icon={Settings}
            onClick={() => {
              onClose();
              onOpenSafetySettings();
            }}
            className="min-h-11 w-full justify-between"
          >
            {t("m6.alerts.managePrefs")}
          </Button>
        )}

        {alerts.length === 0 ? (
          <div className="rounded-3xl border border-hairline bg-surface p-6 text-center">
            <Bell className="mx-auto size-7 text-muted-foreground" aria-hidden />
            <p className="mt-2 text-sm font-bold text-ink">{t("m6.alerts.emptyTitle")}</p>
            <p className="mt-1 text-xs text-muted-foreground">{t("m6.alerts.emptyBody")}</p>
          </div>
        ) : (
          <ul className="divide-y divide-hairline" data-testid="safety-alerts-list">
            {alerts.map((alert) => {
              const { Icon, tone, labelKey } = iconForKind(alert.kind);
              const member = members.find((m) => m.id === alert.subjectMemberId);
              const place = alert.placeId ? places.find((p) => p.id === alert.placeId) : null;
              const unread = !alert.readAt;
              const timeStr = alert.createdAt
                ? new Intl.DateTimeFormat(lang, {
                    dateStyle: "short",
                    timeStyle: "short",
                  }).format(new Date(alert.createdAt))
                : "";

              return (
                <li
                  key={alert.id}
                  className={cn(
                    "flex items-start gap-3 py-3.5",
                    unread && "rounded-2xl bg-mint/30 px-2.5",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-10 shrink-0 items-center justify-center rounded-2xl",
                      tone,
                    )}
                  >
                    <Icon className="size-5" aria-hidden />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-extrabold text-ink">
                        {member?.display_name ?? t("m6.sos.familyMember")}
                      </span>
                      <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[11px] font-bold text-ink">
                        {t(labelKey)}
                      </span>
                    </div>
                    {place && (
                      <p className="mt-0.5 text-xs font-semibold text-forest">{place.name}</p>
                    )}
                    {alert.note && alert.note !== place?.name && (
                      <p className="mt-0.5 break-words text-xs text-muted-foreground">
                        {alert.note}
                      </p>
                    )}
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-muted-foreground">{timeStr}</span>
                      {unread ? (
                        <button
                          type="button"
                          onClick={() => void onMarkRead(alert.id)}
                          className="pressable inline-flex min-h-9 items-center gap-1 rounded-full bg-card px-3 text-[11px] font-bold text-forest ring-1 ring-hairline"
                        >
                          <CheckCircle2 className="size-3.5" aria-hidden />
                          {t("m6.alerts.markRead")}
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          <CheckCircle2 className="size-3" aria-hidden />
                          {t("m6.alerts.read")}
                        </span>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </BottomSheet>
  );
}
