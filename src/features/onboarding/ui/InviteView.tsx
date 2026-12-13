import { useState } from "react";
import { Copy, Share2, User } from "lucide-react";
import { Button } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

export interface InviteItem {
  id: string;
  name: string;
  role: "adult" | "teen" | "child";
  relationship: string;
  code: string;
  status: "pending" | "used" | "expired" | "revoked";
  expiresAt: string;
}

interface InviteViewProps {
  invites: InviteItem[];
  onCreateInvite: (data: { name: string; role: "adult" | "teen" | "child"; relationship: string }) => void;
  onRevokeInvite: (id: string) => void;
  onNext: () => void;
  canSkip?: boolean;
  onSkip?: () => void;
}

export function InviteView({
  invites,
  onCreateInvite,
  onRevokeInvite,
  onNext,
  canSkip = true,
  onSkip,
}: InviteViewProps) {
  const { t } = useT();
  const [name, setName] = useState("");
  const [role, setRole] = useState<"adult" | "teen" | "child">("adult");
  const [relationship, setRelationship] = useState("");
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const roleDescriptions = {
    adult: t("ob.role.adult.desc"),
    teen: t("ob.role.teen.desc"),
    child: t("ob.role.child.desc"),
  };

  const formatCodeGroups = (code: string) => {
    const cleaned = code.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
    const groups = cleaned.match(/.{1,4}/g) || [cleaned];
    return groups.join(" ");
  };

  const handleCopy = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setToastMessage(t("acct.copied"));
      setTimeout(() => setToastMessage(null), 2500);
    } catch {
      setToastMessage(code);
    }
  };

  const handleShare = async (code: string, memberName: string) => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: t("acct.shareTitle"),
          text: `AILEM invite code for ${memberName}: ${code}`,
        });
      } catch (err: unknown) {
        if (err instanceof Error && err.name !== "AbortError") handleCopy(code);
      }
    } else {
      handleCopy(code);
    }
  };

  return (
    <div className="flex min-h-full flex-1 flex-col pb-10">
      <div className="mb-6 flex items-center gap-3">
        <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-mint text-forest shadow-soft">
          <Sticker name="heart" size={32} />
        </div>
        <div className="min-w-0 flex-1">
          <h1 className="text-[24px] font-extrabold tracking-tight text-ink truncate">
            {t("ob.s.invite")}
          </h1>
          <p className="text-sm text-muted-foreground truncate">{t("ob.s.inviteHint")}</p>
        </div>
      </div>

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="mb-4 rounded-2xl bg-forest p-3 text-center text-sm font-bold text-white shadow-soft animate-bounce"
        >
          {toastMessage}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim()) return;
          onCreateInvite({ name: name.trim(), role, relationship: relationship.trim() });
          setName("");
          setRelationship("");
        }}
        className="flex flex-col gap-4 rounded-[28px] bg-surface p-5 shadow-soft"
      >
        <h2 className="text-sm font-extrabold uppercase tracking-wider text-muted-foreground">
          {t("acct.invite")}
        </h2>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">{t("acct.displayName")}</label>
          <div className="relative flex items-center">
            <User className="absolute left-4 size-5 text-muted-foreground" />
            <input
              type="text"
              required
              value={name}
              placeholder={t("ob.invite.namePlaceholder")}
              onChange={(e) => setName(e.target.value)}
              className="h-14 w-full rounded-2xl bg-white pl-12 pr-4 text-[15px] font-medium text-ink outline-none focus:ring-2 focus:ring-accent"
            />
          </div>
        </div>

        <div>
          <label className="mb-2 block text-xs font-bold text-ink">{t("ob.s.role")}</label>
          <div className="grid grid-cols-3 gap-2">
            {(["adult", "teen", "child"] as const).map((r) => {
              const selected = role === r;
              return (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRole(r)}
                  className={cn(
                    "pressable flex flex-col items-start rounded-2xl p-3 text-left transition-all",
                    selected ? "bg-forest text-white shadow-soft" : "bg-white text-ink hover:bg-surface-strong",
                  )}
                >
                  <span className="text-sm font-bold">{t(`acct.role.${r}`)}</span>
                  <span
                    className={cn(
                      "mt-1 text-[10px] leading-tight line-clamp-2",
                      selected ? "text-white/80" : "text-muted-foreground",
                    )}
                  >
                    {roleDescriptions[r]}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-bold text-ink">{t("ob.s.relationship")}</label>
          <input
            type="text"
            value={relationship}
            placeholder={t("ob.invite.relPlaceholder")}
            onChange={(e) => setRelationship(e.target.value)}
            className="h-12 w-full rounded-2xl bg-white px-4 text-[15px] font-medium text-ink outline-none focus:ring-2 focus:ring-accent"
          />
        </div>

        <Button
          type="submit"
          className="pressable mt-2 min-h-12 w-full rounded-2xl bg-forest font-bold text-white shadow-soft hover:bg-forest/90 active:scale-[0.97]"
        >
          {t("acct.invite")}
        </Button>
      </form>

      <div className="mt-6">
        <h3 className="mb-3 text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
          {t("acct.invitations")} ({invites.length})
        </h3>
        {invites.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[28px] bg-surface p-8 text-center">
            <Sticker name="hug" size={48} className="mb-3 opacity-60" />
            <p className="text-sm text-muted-foreground">{t("acct.noInvites")}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {invites.map((inv) => (
              <div key={inv.id} className="rounded-[28px] bg-surface p-5 shadow-soft">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-ink text-base">{inv.name}</h4>
                      <span className="rounded-full bg-mint px-2.5 py-0.5 text-[11px] font-bold text-forest">
                        {t(`acct.role.${inv.role}`)}
                      </span>
                    </div>
                    {inv.relationship && (
                      <p className="text-xs text-muted-foreground">{inv.relationship}</p>
                    )}
                  </div>
                  <span className="rounded-full bg-surface-strong px-2.5 py-1 text-xs font-bold text-ink">
                    {t(`acct.invitation.${inv.status}`)}
                  </span>
                </div>

                {inv.status === "pending" && (
                  <div className="mt-4 flex flex-col gap-3">
                    <div className="flex items-center justify-between rounded-2xl bg-white p-3 font-mono text-base font-bold text-forest tracking-widest shadow-soft">
                      <span>{formatCodeGroups(inv.code)}</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => handleCopy(inv.code)}
                          aria-label={t("acct.copy")}
                          className="pressable flex size-9 items-center justify-center rounded-xl bg-surface hover:bg-surface-strong"
                        >
                          <Copy className="size-4 text-ink" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleShare(inv.code, inv.name)}
                          aria-label={t("acct.share")}
                          className="pressable flex size-9 items-center justify-center rounded-xl bg-surface hover:bg-surface-strong"
                        >
                          <Share2 className="size-4 text-ink" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {t("ob.invite.codeNotice").replace("{name}", inv.name)} · {t("acct.expires")}: {inv.expiresAt}
                    </p>
                    <Button
                      variant="soft"
                      onClick={() => setConfirmRevokeId(inv.id)}
                      className="rounded-xl text-xs font-bold text-destructive hover:bg-destructive/10"
                    >
                      {t("acct.revoke")}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="mt-8 flex flex-col gap-2">
        <Button
          onClick={onNext}
          className="pressable min-h-14 w-full rounded-2xl bg-forest font-bold text-white shadow-soft hover:bg-forest/90 active:scale-[0.97]"
        >
          {t("ob.next")}
        </Button>
        {canSkip && onSkip && (
          <button
            type="button"
            onClick={onSkip}
            className="pressable min-h-11 text-center text-sm font-semibold text-forest hover:underline"
          >
            {t("ob.skip")}
          </button>
        )}
      </div>

      <BottomSheet
        open={confirmRevokeId !== null}
        onClose={() => setConfirmRevokeId(null)}
        label={t("acct.confirmRevoke")}
        initial="peek"
      >
        <div className="flex flex-col gap-4 pb-4">
          <h3 className="text-lg font-bold text-ink">{t("acct.confirmRevoke")}</h3>
          <p className="text-sm text-muted-foreground">{t("ob.stepDone")}</p>
          <div className="flex gap-3">
            <Button
              variant="soft"
              onClick={() => setConfirmRevokeId(null)}
              className="flex-1 rounded-2xl min-h-12"
            >
              {t("acct.cancel")}
            </Button>
            <Button
              onClick={() => {
                if (confirmRevokeId) {
                  onRevokeInvite(confirmRevokeId);
                  setConfirmRevokeId(null);
                }
              }}
              className="flex-1 rounded-2xl bg-destructive text-white min-h-12 font-bold"
            >
              {t("acct.confirm")}
            </Button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
