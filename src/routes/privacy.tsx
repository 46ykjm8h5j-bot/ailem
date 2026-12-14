import { createFileRoute } from "@tanstack/react-router";
import { LanguagePicker } from "@/components/ailem/LanguagePicker";
import { AccountFrame } from "@/features/account/UI";
import { ClosureStatus } from "@/features/account/PrivacyActions";
import { useT } from "@/i18n";

export const Route = createFileRoute("/privacy")({
  ssr: false,
  head: () => ({ meta: [{ name: "robots", content: "noindex,nofollow" }] }),
  component: Privacy,
});
function Privacy() {
  const { t } = useT();
  return (
    <AccountFrame
      onBack={() => {
        if (document.referrer.startsWith(location.origin + "/")) history.back();
        else location.assign("/");
      }}
      headerAction={<LanguagePicker />}
    >
      <article className="space-y-5 py-6 text-sm leading-relaxed text-ink">
        <h1 className="text-2xl font-bold">{t("profile.row.privacyPolicy")}</h1>
        <p className="rounded-2xl bg-pastel-peach p-4 font-semibold">{t("data.draft")}</p>
        <ClosureStatus />
        <h2 className="text-lg font-bold">{t("profile.section.privacy")}</h2>
        <p>{t("data.collection")}</p>
        <p>{t("data.providers")}</p>
        <p>{t("data.sharing")}</p>
        <h2 className="text-lg font-bold">{t("profile.row.downloadData")}</h2>
        <p>{t("data.export")}</p>
        <h2 className="text-lg font-bold">{t("profile.row.deleteAccount")}</h2>
        <p>{t("data.erase")}</p>
        <p>{t("data.family")}</p>
        <p>{t("data.shared")}</p>
        <p>{t("data.finance")}</p>
        <p>{t("data.retention")}</p>
      </article>
    </AccountFrame>
  );
}
