import { useRef, useState } from "react";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { signOut as firebaseSignOut } from "firebase/auth";
import { auth } from "@/integrations/firebase/firebase";
import { Button } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import { accountQuery } from "@/features/account/query";
import { useFamilyAction, GuardianControls } from "@/features/account/FamilyControls";
import { ProfileForm, PreferencesForm } from "@/features/account/ProfileForms";
import { guardianCandidates } from "@/features/account/rules";
import { actOnFamily } from "@/features/account/functions";
import {
  AccountFrame,
  AccountField,
  AccountTitle,
  Feedback,
  PendingButton,
  useSavedLanguage,
} from "@/features/account/UI";
import { ChoosePathView } from "@/features/onboarding/ui/ChoosePathView";
import { JoinView } from "@/features/onboarding/ui/JoinView";
import { InviteView } from "@/features/onboarding/ui/InviteView";

type Step = "profile" | "family" | "createFamily" | "joinFamily" | "invite" | "guardians" | "preferences" | "privacy";

export function FamilySetup() {
  const { data: account } = useSuspenseQuery(accountQuery);
  const { t } = useT();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const op = useFamilyAction();
  const [step, setStep] = useState<Step>(account.family ? "invite" : "family");
  const [name, setName] = useState("");
  const [joined, setJoined] = useState<string | null>(null);
  const request = useRef<string | null>(null);
  const candidates = guardianCandidates(account.members);
  const hasGuardians = candidates.adults.length > 0 && candidates.children.length > 0;
  useSavedLanguage(account.profile?.language);

  const signOut = async () => {
    await qc.cancelQueries();
    qc.clear();
    try {
      await firebaseSignOut(auth);
      await navigate({ to: "/auth", replace: true });
    } catch {
      op.setError("generic");
    }
  };

  const createFamily = () => {
    request.current ??= crypto.randomUUID();
    void op.submit({ action: "create", name, requestId: request.current }).then((ok) => {
      if (ok) {
        request.current = null;
        setStep("invite");
      }
    });
  };

  const joinFamily = async (inputCode: string) => {
    request.current ??= crypto.randomUUID();
    const result = await actOnFamily({
      action: "accept",
      code: inputCode,
      requestId: request.current ?? crypto.randomUUID(),
    });
    if (result.ok) {
      await qc.invalidateQueries({ queryKey: ["account"] });
      setJoined(result.familyName ?? "");
    }
    return result;
  };

  return (
    <AccountFrame
      title={t("acct.setup")}
      {...(account.family ? { onBack: () => navigate({ to: "/app" }) } : {})}
    >
      <AccountTitle>
        {t(
          step === "profile"
            ? "acct.profile"
            : step === "family" || step === "createFamily" || step === "joinFamily"
              ? "acct.familyChoice"
              : step === "invite"
                ? "ob.s.invite"
                : step === "guardians"
                  ? "acct.guardians"
                  : step === "preferences"
                    ? "acct.preferences"
                    : "acct.privacy",
        )}
      </AccountTitle>
      {joined !== null ? (
        <>
          <p role="status" className="text-lg font-semibold text-forest">
            {t("acct.joined").replace("{family}", joined)}
          </p>
          <Button className="mt-6 w-full" onClick={() => navigate({ to: "/app", replace: true })}>
            {t("acct.done")}
          </Button>
        </>
      ) : (
        <>
          {step === "profile" && (
            <ProfileForm
              account={account}
              onSaved={() => setStep(account.family ? "preferences" : "family")}
            />
          )}
          {step === "family" && (
            <ChoosePathView
              onCreateFamily={() => setStep("createFamily")}
              onJoinFamily={() => setStep("joinFamily")}
              userEmail={auth.currentUser?.email ?? undefined}
              onSignOut={() => void signOut()}
            />
          )}
          {step === "createFamily" && (
            <form
              className="mt-4 flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                createFamily();
              }}
            >
              <div className="mb-2">
                <button
                  type="button"
                  onClick={() => setStep("family")}
                  className="pressable text-sm font-semibold text-forest hover:underline"
                >
                  ← {t("ob.back")}
                </button>
              </div>
              <AccountField
                label={t("acct.familyName")}
                value={name}
                required
                maxLength={80}
                onChange={(e) => {
                  setName(e.target.value);
                  request.current = null;
                }}
              />
              <PendingButton pending={op.pending} type="submit">
                {t("acct.createFamily")}
              </PendingButton>
              <Feedback error={op.error} />
            </form>
          )}
          {step === "joinFamily" && (
            <JoinView
              onBack={() => setStep("family")}
              onJoinSuccess={(familyName) => {
                setJoined(familyName);
              }}
              onSimulateLookup={async (c) => {
                const res = await joinFamily(c);
                if (res.ok) {
                  return { familyName: res.familyName || "Ailə" };
                }
                throw new Error("Invalid or expired code");
              }}
            />
          )}
          {step === "invite" && (
            <InviteView
              invites={account.invitations.map((inv) => ({
                id: inv.code,
                name: inv.name,
                role: inv.role,
                relationship: inv.relationship,
                code: inv.code,
                status: inv.status,
                expiresAt: inv.expiresAt,
              }))}
              onCreateInvite={(data) => {
                void op.submit({
                  action: "invite",
                  name: data.name,
                  role: data.role,
                  relationship: data.relationship,
                });
              }}
              onRevokeInvite={(codeToRevoke) => {
                void op.submit({
                  action: "revoke",
                  code: codeToRevoke,
                });
              }}
              onNext={() => setStep(hasGuardians ? "guardians" : "preferences")}
              onSkip={() => setStep(hasGuardians ? "guardians" : "preferences")}
            />
          )}
          {step === "guardians" && (
            <>
              <GuardianControls account={account} />
              <Button className="mt-6 w-full" onClick={() => setStep("preferences")}>
                {t("ob.next")}
              </Button>
            </>
          )}
          {step === "preferences" && (
            <PreferencesForm account={account} onSaved={() => setStep("privacy")} />
          )}
          {step === "privacy" && (
            <>
              <p className="text-[15px] leading-relaxed text-muted-foreground">
                {t("acct.privacyBody")}
              </p>
              <Button
                className="mt-8 w-full"
                onClick={() => navigate({ to: "/app", replace: true })}
              >
                {t("acct.done")}
              </Button>
            </>
          )}
        </>
      )}
      {!account.family && joined === null && step !== "family" && step !== "createFamily" && step !== "joinFamily" && (
        <Button
          variant="soft"
          className="mt-8 w-full bg-transparent"
          disabled={op.pending}
          onClick={() => void signOut()}
        >
          {t("acct.signOut")}
        </Button>
      )}
    </AccountFrame>
  );
}
