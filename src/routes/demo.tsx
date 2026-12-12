import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { AppShell } from "@/components/ailem/AppShell";
import { IconButton, Skeleton } from "@/components/ailem/primitives";
import { X } from "lucide-react";
import { useAccountSession } from "@/features/account/Session";
import { useT } from "@/i18n";
export const Route = createFileRoute("/demo")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "AILEM — Local demo family" },
      { name: "description", content: "Explore a separate local family demo without saving data." },
      { property: "og:title", content: "AILEM — Local demo family" },
      {
        property: "og:description",
        content: "Explore a separate local family demo without saving data.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Demo,
});
function Demo() {
  const { t } = useT();
  const session = useAccountSession();
  const navigate = useNavigate();
  if (session.loading) return <Skeleton className="h-screen" />;
  if (session.user) return <Navigate to="/app" replace />;
  return (
    <div>
      <AppShell />
      <div className="demo-exit-bar fixed left-1/2 top-[max(1rem,env(safe-area-inset-top))] z-40 flex -translate-x-1/2 items-center gap-2">
        <span className="rounded-full bg-pastel-peach px-2 py-1 text-[10px] font-semibold text-ink">
          {t("acct.demo")}
        </span>
        <IconButton
          icon={X}
          label={t("acct.exitDemo")}
          title={t("acct.exitDemo")}
          onClick={() => navigate({ to: "/" })}
        />
      </div>
    </div>
  );
}
