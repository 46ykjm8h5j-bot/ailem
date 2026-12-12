import { useState } from "react";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { auth } from "@/integrations/firebase/firebase";
import { Skeleton } from "@/components/ailem/primitives";
import { LanguagePicker } from "@/components/ailem/LanguagePicker";
import { useT } from "@/i18n";
import { ensureUserBootstrap } from "@/features/account/functions";
import { accountQuery } from "@/features/account/query";
import { accountError } from "@/features/account/rules";
import { AccountFrame, Feedback, useAccountOperation } from "@/features/account/UI";
import { useAccountSession } from "@/features/account/Session";
import { WelcomeView } from "@/features/onboarding/ui/WelcomeView";
import { SignInView } from "@/features/onboarding/ui/SignInView";
import { JoinView } from "@/features/onboarding/ui/JoinView";

export function AuthScreen() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const session = useAccountSession();
  const op = useAccountOperation();
  const [screen, setScreen] = useState<"welcome" | "signin" | "join">("welcome");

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
      <div className="flex min-h-full flex-1 flex-col">
        {screen === "welcome" && (
          <WelcomeView
            onStart={() => void signInWithGoogle()}
            onSignIn={() => setScreen("signin")}
            onJoin={() => setScreen("join")}
            onDemo={() => navigate({ to: "/demo" })}
          />
        )}
        {screen === "signin" && (
          <SignInView
            onBack={() => setScreen("welcome")}
            onForgot={() => navigate({ to: "/reset-password" })}
            onSubmitSignIn={async () => {
              await signInWithGoogle();
            }}
            isDemo={false}
          />
        )}
        {screen === "join" && (
          <JoinView
            onBack={() => setScreen("welcome")}
            onJoinSuccess={() => navigate({ to: "/family" })}
          />
        )}
        <Feedback error={op.error} message={op.message} />
      </div>
    </AccountFrame>
  );
}
