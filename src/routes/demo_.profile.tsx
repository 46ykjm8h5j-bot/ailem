import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { ProfileHome } from "@/features/profile/ProfileHome";
import { Skeleton } from "@/components/ailem/primitives";
import { useAccountSession } from "@/features/account/Session";
import type { RoleType } from "@/features/profile/types";

function parsePreviewRole(raw: unknown): RoleType {
  if (raw === "child" || raw === "teen" || raw === "owner") return raw;
  return "adult";
}

export const Route = createFileRoute("/demo_/profile")({
  ssr: false,
  validateSearch: (search: Record<string, unknown>) => ({
    role: parsePreviewRole(search.role),
  }),
  head: () => ({
    meta: [
      { title: "AILEM — Profile (design preview)" },
      {
        name: "description",
        content: "Modern design preview of AILEM family profile and settings.",
      },
      { property: "og:title", content: "AILEM — Profile (design preview)" },
      {
        property: "og:description",
        content: "Modern design preview of AILEM family profile and settings.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DemoProfileRoute,
});

function DemoProfileRoute() {
  const session = useAccountSession();
  const navigate = useNavigate();
  const { role } = Route.useSearch();

  if (session.loading) return <Skeleton className="h-screen" />;
  if (session.user) return <Navigate to="/app" replace />;

  return (
    <div className="app-shell atmosphere overflow-y-auto">
      <div className="mx-auto w-full max-w-lg min-h-screen bg-card/60 backdrop-blur-md">
        <ProfileHome
          initialRole={role}
          onBack={() => navigate({ to: "/demo" })}
          onLogout={() => navigate({ to: "/" })}
          onOpenMessage={(_memberId) =>
            navigate({ to: "/demo/messages", search: { role: role === "owner" ? "adult" : role } })
          }
          onShowOnMap={(_memberId) => navigate({ to: "/demo" })}
        />
      </div>
    </div>
  );
}
