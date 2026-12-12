import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { MessagesScreen } from "@/components/ailem/MessagesScreen";
import { Skeleton } from "@/components/ailem/primitives";
import { useAccountSession } from "@/features/account/Session";
import type { ChatPreviewRole } from "@/lib/messagesPreview";

function parsePreviewRole(raw: unknown): ChatPreviewRole {
  if (raw === "child" || raw === "teen") return raw;
  return "adult";
}

export const Route = createFileRoute("/demo_/messages")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    role: parsePreviewRole(search.role),
  }),
  head: () => ({
    meta: [
      { title: "AILEM — Messages (design preview)" },
      {
        name: "description",
        content: "Design preview of family messaging, groups, voice notes, and safety rules.",
      },
      { property: "og:title", content: "AILEM — Messages (design preview)" },
      {
        property: "og:description",
        content: "Design preview of family messaging, groups, voice notes, and safety rules.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DemoMessagesRoute,
});

function DemoMessagesRoute() {
  const session = useAccountSession();
  const navigate = useNavigate();
  const { role } = Route.useSearch();

  if (session.loading) return <Skeleton className="h-screen" />;
  if (session.user) return <Navigate to="/app" replace />;

  return (
    <div className="app-shell atmosphere">
      <MessagesScreen initialRole={role} onBack={() => navigate({ to: "/demo" })} />
    </div>
  );
}
