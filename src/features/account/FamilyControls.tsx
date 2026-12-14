import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Copy, Share2, X } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, IconButton, SegmentedControl } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import { actOnFamily, type AccountData, type FamilyAction } from "./functions";
import { guardianCandidates, invitationStatus } from "./rules";
import { AccountField, Feedback, PendingButton, useAccountOperation } from "./UI";

export function useFamilyAction() {
  const qc = useQueryClient();
  const op = useAccountOperation();
  const submit = (data: FamilyAction, message?: keyof Dict) =>
    op.run(
      () => actOnFamily(data),
      async () => {
        await qc.invalidateQueries({ queryKey: ["account"] });
        if (message) op.setMessage(message);
      },
    );
  return { ...op, submit };
}

export function InviteForm({ account }: { account: AccountData }) {
  const { t } = useT();
  const [name, setName] = useState("");
  const [role, setRole] = useState<"adult" | "teen" | "child">("adult");
  const [relationship, setRelationship] = useState("");
  const request = useRef<string | null>(null);
  const op = useFamilyAction();
  if (!account.family || account.membership?.role !== "owner") return null;
  const familyId = account.family.id;
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        request.current ??= crypto.randomUUID();
        void op
          .submit(
            { action: "invite", familyId, name, role, relationship, requestId: request.current },
            "acct.inviteCreated",
          )
          .then((ok) => {
            if (ok) {
              setName("");
              setRelationship("");
              request.current = null;
            }
          });
      }}
    >
      <AccountField
        label={t("acct.displayName")}
        value={name}
        required
        maxLength={80}
        onChange={(e) => {
          setName(e.target.value);
          request.current = null;
        }}
      />
      <fieldset>
        <legend className="mb-2 text-sm font-semibold">{t("ob.s.role")}</legend>
        <SegmentedControl
          value={role}
          options={(["adult", "teen", "child"] as const).map((value) => ({
            value,
            label: t(`acct.role.${value}`),
          }))}
          onChange={(value) => {
            setRole(value);
            request.current = null;
          }}
        />
      </fieldset>
      <AccountField
        label={t("ob.s.relationship")}
        value={relationship}
        maxLength={80}
        onChange={(e) => {
          setRelationship(e.target.value);
          request.current = null;
        }}
      />
      <PendingButton pending={op.pending} type="submit">
        {t("acct.invite")}
      </PendingButton>
      <Feedback error={op.error} message={op.message} />
    </form>
  );
}

export function InvitationList({ account }: { account: AccountData }) {
  const { t, lang } = useT();
  const op = useFamilyAction();
  const [confirm, setConfirm] = useState<string | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  if (account.membership?.role !== "owner") return null;
  const copy = async (code: string) => {
    try {
      if (!navigator.clipboard) {
        setFallback(code);
        return;
      }
      await navigator.clipboard.writeText(code);
      op.setMessage("acct.copied");
    } catch {
      setFallback(code);
    }
  };
  const share = async (code: string) => {
    if (!navigator.share) {
      setFallback(code);
      return;
    }
    try {
      await navigator.share({ title: t("acct.shareTitle"), text: code });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setFallback(code);
    }
  };
  return (
    <div className="mt-5">
      {account.invitations.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("acct.noInvites")}</p>
      ) : (
        account.invitations.map((invite) => {
          const status = invitationStatus(invite);
          const member = account.members.find((m) => m.id === invite.member_id);
          return (
            <div key={invite.id} className="border-b border-hairline py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h4 className="break-words font-bold text-ink">{member?.display_name}</h4>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t(`acct.invitation.${status}`)}
                  </p>
                </div>
                {status === "pending" && (
                  <div className="flex shrink-0 gap-1">
                    <IconButton
                      icon={Copy}
                      label={t("acct.copy")}
                      title={t("acct.copy")}
                      onClick={() => void copy(invite.code)}
                    />
                    <IconButton
                      icon={Share2}
                      label={t("acct.share")}
                      title={t("acct.share")}
                      onClick={() => void share(invite.code)}
                    />
                  </div>
                )}
              </div>
              {status === "pending" && (
                <>
                  <code className="mt-3 block select-all break-all rounded-2xl bg-surface p-3 text-sm text-forest">
                    {invite.code}
                  </code>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {t("acct.expires")}:{" "}
                    {new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(
                      new Date(invite.expires_at),
                    )}
                  </p>
                  <Button variant="soft" className="mt-2" onClick={() => setConfirm(invite.id)}>
                    {t("acct.revoke")}
                  </Button>
                </>
              )}
            </div>
          );
        })
      )}
      <Feedback error={op.error} message={op.message} />
      <BottomSheet
        open={confirm !== null}
        onClose={() => setConfirm(null)}
        label={t("acct.confirmRevoke")}
        initial="peek"
      >
        <h2 className="text-xl font-bold">{t("acct.confirmRevoke")}</h2>
        <div className="mt-5 flex gap-3">
          <Button variant="soft" onClick={() => setConfirm(null)}>
            {t("acct.cancel")}
          </Button>
          <PendingButton
            pending={op.pending}
            onClick={() => {
              if (confirm)
                void op.submit({ action: "revoke", id: confirm }, "acct.saved").then((ok) => {
                  if (ok) setConfirm(null);
                });
            }}
          >
            {t("acct.confirm")}
          </PendingButton>
        </div>
        <Feedback error={op.error} />
      </BottomSheet>
      <BottomSheet
        open={fallback !== null}
        onClose={() => setFallback(null)}
        label={t("acct.copy")}
        initial="peek"
      >
        <p>{t("acct.copyFallback")}</p>
        <input
          aria-label={t("ob.inviteCode")}
          readOnly
          value={fallback ?? ""}
          onFocus={(e) => e.target.select()}
          className="mt-4 w-full rounded-full bg-surface px-4 py-4 text-sm text-forest"
        />
        <Button variant="soft" className="mt-4 w-full" onClick={() => setFallback(null)}>
          {t("sheet.close")}
        </Button>
      </BottomSheet>
    </div>
  );
}

export function GuardianControls({ account }: { account: AccountData }) {
  const { t } = useT();
  const candidates = guardianCandidates(
    account.members.filter((m) => m.id !== account.membership?.id),
  );
  const [guardian, setGuardian] = useState("");
  const [child, setChild] = useState("");
  const op = useFamilyAction();
  if (account.membership?.role !== "owner") return null;
  if (!candidates.adults.length || !candidates.children.length) return null;
  return (
    <div className="mt-6">
      <h3 className="mb-3 text-lg font-bold">{t("acct.guardians")}</h3>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void op.submit(
            {
              action: "assign",
              guardianId: guardian || candidates.adults[0]?.id || "",
              childId: child || candidates.children[0]?.id || "",
            },
            "acct.saved",
          );
        }}
      >
        <label className="text-sm font-semibold">
          {t("acct.guardians")}
          <select
            aria-label={t("acct.guardians")}
            className="mt-2 min-h-12 w-full rounded-full bg-surface px-4 text-base"
            value={guardian || candidates.adults[0]?.id}
            onChange={(e) => setGuardian(e.target.value)}
          >
            {candidates.adults.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm font-semibold">
          {t("acct.role.child")}
          <select
            aria-label={t("acct.role.child")}
            className="mt-2 min-h-12 w-full rounded-full bg-surface px-4 text-base"
            value={child || candidates.children[0]?.id}
            onChange={(e) => setChild(e.target.value)}
          >
            {candidates.children.map((m) => (
              <option key={m.id} value={m.id}>
                {m.display_name}
              </option>
            ))}
          </select>
        </label>
        <PendingButton type="submit" pending={op.pending}>
          {t("acct.assignGuardian")}
        </PendingButton>
      </form>
      {account.guardians.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">{t("acct.noGuardians")}</p>
      ) : (
        account.guardians.map((a) => (
          <div
            key={a.id}
            className="mt-4 flex items-center justify-between gap-3 border-b border-hairline py-3"
          >
            <p className="min-w-0 break-words text-sm">
              {account.members.find((m) => m.id === a.guardian_member_id)?.display_name} →{" "}
              {account.members.find((m) => m.id === a.child_member_id)?.display_name}
            </p>
            <IconButton
              icon={X}
              label={t("acct.removeGuardian")}
              title={t("acct.removeGuardian")}
              disabled={op.pending}
              onClick={() =>
                void op.submit(
                  {
                    action: "unassign",
                    guardianId: a.guardian_member_id,
                    childId: a.child_member_id,
                  },
                  "acct.saved",
                )
              }
            />
          </div>
        ))
      )}
      <Feedback error={op.error} message={op.message} />
    </div>
  );
}
