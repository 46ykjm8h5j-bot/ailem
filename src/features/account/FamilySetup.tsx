import { PrivacyActions } from "./PrivacyActions";
import { useRef, useState } from "react";
import { useSuspenseQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { signOut as firebaseSignOut } from "firebase/auth";
import { auth } from "@/integrations/firebase/firebase";
import { Button, SegmentedControl } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import { accountQuery } from "./query";
import { useFamilyAction, InviteForm, InvitationList, GuardianControls } from "./FamilyControls";
import { ProfileForm, PreferencesForm } from "./ProfileForms";
import { guardianCandidates } from "./rules";
import { actOnFamily } from "./functions";
import {
  AccountFrame,
  AccountField,
  AccountTitle,
  Feedback,
  PendingButton,
  useSavedLanguage,
} from "./UI";

type Step = "profile" | "family" | "invite" | "guardians" | "preferences" | "privacy";

export function FamilySetup() {
  const { data: account } = useSuspenseQuery(accountQuery);
  const { t } = useT();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const op = useFamilyAction();
  const [step, setStep] = useState<Step>(account.family ? "invite" : "family");
  const [mode, setMode] = useState<"create" | "join">("create");
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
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

  const createOrJoin = () => {
    request.current ??= crypto.randomUUID();
    if (mode === "create") {
      void op.submit({ action: "create", name, requestId: request.current }).then((ok) => {
        if (ok) {
          request.current = null;
          setStep("invite");
        }
      });
    } else {
      void op.run(async () => {
        const result = await actOnFamily({
          action: "accept",
          code,
          requestId: request.current ?? crypto.randomUUID(),
        });
        if (result.ok) {
          await qc.invalidateQueries({ queryKey: ["account"] });
          setJoined(result.familyName ?? "");
        }
        return result;
      });
    }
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
            : step === "family"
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
            <>
              <SegmentedControl
                value={mode}
                options={[
                  { value: "create", label: t("acct.createFamily") },
                  { value: "join", label: t("acct.joinFamily") },
                ]}
                onChange={(v) => {
                  setMode(v);
                  request.current = null;
                }}
              />
              <form
                className="mt-6 flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  createOrJoin();
                }}
              >
                {mode === "create" ? (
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
                ) : (
                  <>
                    <p className="text-sm text-muted-foreground">{t("acct.joinBody")}</p>
                    <AccountField
                      label={t("ob.inviteCode")}
                      value={code}
                      required
                      maxLength={128}
                      autoCapitalize="none"
                      autoComplete="off"
                      onChange={(e) => {
                        setCode(e.target.value);
                        request.current = null;
                      }}
                    />
                  </>
                )}
                <PendingButton pending={op.pending} type="submit">
                  {t(mode === "create" ? "acct.createFamily" : "ob.join")}
                </PendingButton>
              </form>
              {mode === "create" && (
                <Button variant="soft" className="mt-4 w-full" onClick={() => setStep("profile")}>
                  {t("acct.profile")}
                </Button>
              )}
              <Feedback error={op.error} />
            </>
          )}
          {step === "invite" && (
            <>
              <InviteForm account={account} />
              <InvitationList account={account} />
              <Button
                className="mt-6 w-full"
                onClick={() => setStep(hasGuardians ? "guardians" : "preferences")}
              >
                {t("ob.next")}
              </Button>
              {!hasGuardians && (
                <p className="mt-3 text-sm text-muted-foreground">{t("acct.guardianLater")}</p>
              )}
            </>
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
      {!account.family && <PrivacyActions />}
      {!account.family && (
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
