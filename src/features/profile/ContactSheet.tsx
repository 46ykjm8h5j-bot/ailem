import { Phone, Mail, ShieldCheck } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { useT } from "@/i18n";
import type { UserProfile } from "./types";

export interface ContactSheetProps {
  open: boolean;
  onClose: () => void;
  profile: UserProfile;
  onEdit?: () => void;
}

export function ContactSheet({ open, onClose, profile, onEdit }: ContactSheetProps) {
  const { t } = useT();

  return (
    <BottomSheet open={open} onClose={onClose} label={t("profile.contact.title")} initial="half">
      <div className="flex flex-col gap-5 pb-2">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-ink">
            {t("profile.contact.title")}
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">{t("profile.field.phoneHint")}</p>
        </div>

        <div className="flex flex-col gap-3">
          {/* Phone */}
          <div className="flex flex-col gap-1.5 rounded-2xl bg-surface p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Phone className="size-3.5 text-forest" />
              <span>{t("profile.field.phone")}</span>
            </div>
            <p className="text-[15px] font-semibold text-ink">{profile.phone || "—"}</p>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 text-accent" />
              <span>{t("profile.contact.phoneVisibility")}</span>
            </div>
          </div>

          {/* Email */}
          <div className="flex flex-col gap-1.5 rounded-2xl bg-surface p-4">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              <Mail className="size-3.5 text-forest" />
              <span>{t("profile.contact.email")}</span>
            </div>
            <p className="text-[15px] font-semibold text-ink">{profile.email || "—"}</p>
            <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
              <ShieldCheck className="size-3.5 text-accent" />
              <span>{t("profile.contact.emailVisibility")}</span>
            </div>
          </div>
        </div>

        <div className="mt-2 flex flex-col gap-2">
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="pressable flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-forest text-sm font-bold text-white shadow-soft"
            >
              {t("profile.edit")}
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className={
              onEdit
                ? "pressable flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-surface-strong text-sm font-semibold text-ink"
                : "pressable flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-forest text-sm font-bold text-white shadow-soft"
            }
          >
            {t("m2.back")}
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}
