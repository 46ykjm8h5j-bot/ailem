import { ClosureStatus } from "./PrivacyActions";
import { useRouter, type ErrorComponentProps } from "@tanstack/react-router";
import { Button } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import { AccountFrame, AccountTitle } from "./UI";
export function AccountErrorPage({ reset }: ErrorComponentProps) {
  const { t } = useT();
  const router = useRouter();
  return (
    <AccountFrame>
      <ClosureStatus />
      <AccountTitle>{t("acct.error.generic")}</AccountTitle>
      <Button
        className="w-full"
        onClick={() => {
          void router.invalidate();
          reset();
        }}
      >
        {t("acct.retry")}
      </Button>
    </AccountFrame>
  );
}
