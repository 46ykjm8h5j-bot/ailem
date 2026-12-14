import { ClosureStatus } from "./PrivacyActions";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { auth } from "@/integrations/firebase/firebase";
import { Button, Skeleton } from "@/components/ailem/primitives";
import { Orb } from "@/components/ailem/Orb";
import { LanguagePicker } from "@/components/ailem/LanguagePicker";
import { useT } from "@/i18n";
import { ensureUserBootstrap } from "./functions";
import { accountQuery } from "./query";
import { accountError } from "./rules";
import { AccountFrame, Feedback, PendingButton, useAccountOperation } from "./UI";
import { useAccountSession } from "./Session";

export function AuthScreen() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useAccountSession();
  const op = useAccountOperation();

  if (session.loading) {
    return (
      <AccountFrame>
        <Skeleton className="mt-20 h-60" />
      </AccountFrame>
    );
  }
  if (!op.pending && session.user) return <Navigate to="/app" replace />;

  const signInWithGoogle = () =>
    op.run(async () => {
      try {
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        const result = await signInWithPopup(auth, provider);
        sessionStorage.removeItem("ailem.closure.done");
        await ensureUserBootstrap(result.user, lang);
        const account = await queryClient.fetchQuery(accountQuery);
        await navigate({ to: account.family ? "/app" : "/family", replace: true });
        return { ok: true };
      } catch (error) {
        const code =
          error && typeof error === "object" && "code" in error
            ? String((error as { code: unknown }).code)
            : undefined;
        if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") {
          return { ok: true };
        }
        return { ok: false, error: accountError(code) };
      }
    });

  return (
    <AccountFrame headerAction={<LanguagePicker />}>
      <div className="flex min-h-full flex-col">
        <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
          <div className="mt-7">
            <Orb state="idle" size={176} />
          </div>
          <h1 className="mt-8 text-[32px] font-extrabold leading-tight text-ink">
            {t("ob.headline")}
          </h1>
          <p className="mt-3 max-w-[300px] text-[15px] text-muted-foreground">{t("ob.subline")}</p>
        </div>
        <div className="flex flex-col gap-3">
          <PendingButton
            type="button"
            pending={op.pending}
            className="min-h-14 w-full"
            onClick={() => void signInWithGoogle()}
          >
            {t("ob.google")}
          </PendingButton>
          <Button
            variant="soft"
            className="bg-transparent"
            onClick={() => navigate({ to: "/demo" })}
          >
            {t("ob.demo")}
          </Button>
          <a
            className="flex min-h-11 items-center justify-center text-sm font-medium text-forest underline"
            href="/privacy"
          >
            {t("profile.row.privacyPolicy")}
          </a>
          <ClosureStatus />
          <Feedback error={op.error} message={op.message} />
        </div>
      </div>
    </AccountFrame>
  );
}
