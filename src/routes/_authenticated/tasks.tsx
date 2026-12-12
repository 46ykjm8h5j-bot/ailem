import { createFileRoute, redirect } from "@tanstack/react-router";
import { OrganizerPage } from "@/features/organizer/Pages";
import { shellQuery, organizerQuery } from "@/features/organizer/data";
export const Route = createFileRoute("/_authenticated/tasks")({
  ssr: false,
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(shellQuery);
    if (!account.family || !account.profile) throw redirect({ to: "/family" });
    await context.queryClient.ensureInfiniteQueryData(
      organizerQuery(
        { familyId: account.family.id, section: "tasks", mode: "mine" },
        account.profile.id,
      ),
    );
  },
  head: () => ({
    meta: [
      { title: "AILEM — Tasks" },
      { name: "description", content: "Your private and shared family tasks in AILEM." },
      { property: "og:title", content: "AILEM — Tasks" },
      { property: "og:description", content: "Your private and shared family tasks in AILEM." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <OrganizerPage kind="tasks" />,
});
