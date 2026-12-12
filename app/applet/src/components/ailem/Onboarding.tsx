import { useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { LanguagePicker } from "@/components/ailem/LanguagePicker";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { BrandLogo } from "@/components/ailem/BrandLogo";
import { cn } from "@/lib/utils";
import { WelcomeView } from "@/features/onboarding/ui/WelcomeView";
import { SignInView } from "@/features/onboarding/ui/SignInView";
import { ChoosePathView } from "@/features/onboarding/ui/ChoosePathView";
import { JoinView } from "@/features/onboarding/ui/JoinView";
import { InviteView } from "@/features/onboarding/ui/InviteView";

type Screen = "welcome" | "signin" | "create" | "join" | "invite" | "joinConfirm";

export function Onboarding({
  onClose,
  onFinish,
  className,
}: {
  onClose: () => void;
  onFinish: () => void;
  className?: string;
}) {
  const [screen, setScreen] = useState<Screen>("welcome");

  return (
    <BottomSheet open onClose={onClose} presentation="fullscreen" label="Onboarding">
      <div className={cn("atmosphere flex flex-col", className)} data-testid="onboarding">
        <div className="mx-auto flex min-h-0 w-full max-w-lg flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between gap-2 px-4 pt-[max(0.75rem,env(safe-area-inset-top))]">
            {screen === "welcome" ? (
              <BrandLogo size={34} className="ml-1" />
            ) : (
              <button
                type="button"
                aria-label="Geri"
                onClick={() => setScreen("welcome")}
                className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-ink shadow-soft"
              >
                <ArrowLeft className="size-5" strokeWidth={1.75} />
              </button>
            )}
            <div className="flex shrink-0 items-center gap-2">
              {screen === "welcome" && <LanguagePicker />}
              <button
                type="button"
                aria-label="Bağla"
                onClick={onClose}
                className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-white text-ink shadow-soft"
              >
                <X className="size-5" strokeWidth={1.75} />
              </button>
            </div>
          </div>
          <div className="flex justify-center pt-2">
            <span className="rounded-full bg-pastel-peach px-3 py-1 text-[11px] font-semibold text-ink">
              Sample · Design Preview
            </span>
          </div>
          <div
            key={screen}
            className="msg-in flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5"
          >
            {screen === "welcome" && (
              <WelcomeView
                onStart={() => setScreen("create")}
                onSignIn={() => setScreen("signin")}
                onJoin={() => setScreen("join")}
                onDemo={onFinish}
              />
            )}
            {screen === "signin" && (
              <SignInView
                onBack={() => setScreen("welcome")}
                onForgot={() => setScreen("welcome")}
                isDemo={true}
              />
            )}
            {screen === "create" && (
              <ChoosePathView
                onCreateFamily={() => setScreen("invite")}
                onJoinFamily={() => setScreen("join")}
              />
            )}
            {screen === "join" && (
              <JoinView
                onBack={() => setScreen("welcome")}
                onJoinSuccess={() => setScreen("welcome")}
              />
            )}
            {screen === "invite" && (
              <InviteView
                invites={[]}
                onCreateInvite={() => {}}
                onRevokeInvite={() => {}}
                onNext={onFinish}
              />
            )}
          </div>
        </div>
      </div>
    </BottomSheet>
  );
}
