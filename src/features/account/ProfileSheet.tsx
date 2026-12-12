import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { signOut as firebaseSignOut } from "firebase/auth";
import { LogOut, X } from "lucide-react";
import { auth } from "@/integrations/firebase/firebase";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Avatar, Button, IconButton, SegmentedControl } from "@/components/ailem/primitives";
import { FamilySafetySettings } from "@/features/safety/FamilySafetySettings";
import type { SavedPlaceGeo } from "@/features/safety/types";
import { useT } from "@/i18n";
import type { AccountData } from "./functions";
import { ProfileForm, PreferencesForm } from "./ProfileForms";
import { InviteForm, InvitationList, GuardianControls, useFamilyAction } from "./FamilyControls";
import { initials } from "./rules";
import { AccountField, Feedback, PendingButton } from "./UI";

export type ProfileSheetView = "profile" | "family" | "safety" | "preferences";

export function ProfileSheet({
  open,
  onClose,
  account,
  initialView = "profile",
  places = [],
}: {
  open: boolean;
  onClose: () => void;
  account: AccountData;
  initialView?: ProfileSheetView;
  places?: readonly SavedPlaceGeo[];
}) {
  const { t } = useT();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [view, setView] = useState<ProfileSheetView>(initialView);
  const [confirm, setConfirm] = useState<{ kind: "remove"; id: string } | { kind: "leave" } | null>(
    null,
  );
  const [familyName, setFamilyName] = useState(account.family?.name ?? "");
  const op = useFamilyAction();
  const owner = account.membership?.role === "owner";

  useEffect(() => {
    if (open) setView(initialView);
  }, [open, initialView]);

  const signOut = () =>
    op.run(
      async () => {
        await qc.cancelQueries();
        qc.clear();
        try {
          await firebaseSignOut(auth);
          return { ok: true };
        } catch {
          return { ok: false, error: "generic" };
        }
      },
      async () => {
        onClose();
        await navigate({ to: "/auth", replace: true });
      },
    );

  return (
    <BottomSheet open={open} onClose={onClose} label={t("acct.profile")} initial="full">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-2xl font-extrabold">{t("acct.profile")}</h2>
        <IconButton icon={X} label={t("sheet.close")} onClick={onClose} />
      </div>
      <div className="mt-5">
        <SegmentedControl
          value={view}
          onChange={setView}
          options={[
            { value: "profile", label: t("acct.profile") },
            { value: "family", label: t("acct.familyChoice") },
            { value: "safety", label: t("m6.safetyTab") },
            { value: "preferences", label: t("acct.preferences") },
          ]}
        />
      </div>
      <div className="mt-5">
        {view === "profile" && <ProfileForm key={account.profile?.id} account={account} />}
        {view === "safety" && <FamilySafetySettings account={account} places={places} />}
        {view === "preferences" && <PreferencesForm account={account} />}
        {view === "family" && (
          <>
            {owner && account.family && (
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (account.family)
                    void op.submit(
                      { action: "rename", familyId: account.family.id, name: familyName },
                      "acct.saved",
                    );
                }}
              >
                <AccountField
                  label={t("acct.familyName")}
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                  required
                  maxLength={80}
                />
                <PendingButton pending={op.pending} type="submit">
                  {t("acct.save")}
                </PendingButton>
              </form>
            )}
            <h3 className="mt-6 text-lg font-bold">{t("acct.familyMembers")}</h3>
            {account.members.map((m) => (
              <div
                key={m.id}
                className="flex min-h-[76px] items-center gap-3 border-b border-hairline py-3"
              >
                <Avatar initials={initials(m.display_name)} size={44} />
                <div className="min-w-0 flex-1">
                  <p className="break-words font-semibold">{m.display_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {t(`acct.role.${m.role}`)} · {t(`acct.status.${m.status}`)}
                  </p>
                </div>
                {owner && m.role !== "owner" && m.status !== "removed" && (
                  <div className="flex shrink-0 items-center gap-2">
                    <select
                      aria-label={`${t("ob.s.role")}: ${m.display_name}`}
                      className="min-h-10 rounded-full bg-surface px-3 text-xs font-semibold text-ink"
                      value={m.role}
                      disabled={op.pending}
                      onChange={(e) => {
                        const nextRole = e.target.value as "adult" | "teen" | "child";
                        if (nextRole !== m.role) {
                          void op.submit(
                            { action: "role", id: m.id, role: nextRole },
                            "acct.saved",
                          );
                        }
                      }}
                    >
                      {(["adult", "teen", "child"] as const).map((r) => (
                        <option key={r} value={r}>
                          {t(`acct.role.${r}`)}
                        </option>
                      ))}
                    </select>
                    <IconButton
                      icon={X}
                      label={`${t("acct.remove")}: ${m.display_name}`}
                      title={t("acct.remove")}
                      onClick={() => setConfirm({ kind: "remove", id: m.id })}
                    />
                  </div>
                )}
              </div>
            ))}
            {owner && (
              <>
                <h3 className="mb-4 mt-7 text-lg font-bold">{t("acct.invitations")}</h3>
                <InviteForm account={account} />
                <InvitationList account={account} />
                <GuardianControls account={account} />
                <Button
                  variant="soft"
                  className="mt-6 w-full"
                  onClick={() => {
                    onClose();
                    void navigate({ to: "/family" });
                  }}
                >
                  {t("acct.setup")}
                </Button>
              </>
            )}
            {!owner && (
              <Button
                variant="soft"
                className="mt-6 w-full"
                onClick={() => setConfirm({ kind: "leave" })}
              >
                {t("acct.leave")}
              </Button>
            )}
          </>
        )}
      </div>
      <Feedback error={op.error} message={op.message} />
      <Button
        variant="soft"
        icon={LogOut}
        className="mt-8 w-full"
        disabled={op.pending}
        onClick={() => void signOut()}
      >
        {t("acct.signOut")}
      </Button>
      <BottomSheet
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        label={t(confirm?.kind === "leave" ? "acct.confirmLeave" : "acct.confirmRemove")}
        initial="peek"
      >
        <h2 className="text-xl font-bold">
          {t(confirm?.kind === "leave" ? "acct.confirmLeave" : "acct.confirmRemove")}
        </h2>
        <div className="mt-5 flex gap-3">
          <Button variant="soft" onClick={() => setConfirm(null)}>
            {t("acct.cancel")}
          </Button>
          <PendingButton
            pending={op.pending}
            onClick={() => {
              const target = confirm;
              if (!target) return;
              void op
                .submit(
                  target.kind === "leave"
                    ? { action: "leave" }
                    : { action: "remove", id: target.id },
                )
                .then((ok) => {
                  if (ok) {
                    setConfirm(null);
                    if (target.kind === "leave") {
                      onClose();
                      void navigate({ to: "/family", replace: true });
                    }
                  }
                });
            }}
          >
            {t("acct.confirm")}
          </PendingButton>
        </div>
        <Feedback error={op.error} />
      </BottomSheet>
    </BottomSheet>
  );
}
