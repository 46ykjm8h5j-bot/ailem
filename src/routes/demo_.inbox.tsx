import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { InboxScreen } from "@/components/ailem/InboxScreen";
import { Skeleton } from "@/components/ailem/primitives";
import { useAccountSession } from "@/features/account/Session";

export const Route = createFileRoute("/demo_/inbox")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "AILEM — Inbox (design preview)" },
      {
        name: "description",
        content: "Design preview of the family inbox and notification settings.",
      },
      { property: "og:title", content: "AILEM — Inbox (design preview)" },
      {
        property: "og:description",
        content: "Design preview of the family inbox and notification settings.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DemoInboxRoute,
});

function DemoInboxRoute() {
  const session = useAccountSession();
  const navigate = useNavigate();

  if (session.loading) return <Skeleton className="h-screen" />;
  if (session.user) return <Navigate to="/app" replace />;

  return (
    <div className="app-shell atmosphere">
      <InboxScreen onBack={() => navigate({ to: "/demo" })} />
    </div>
  );
}
