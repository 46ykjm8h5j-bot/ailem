import { createFileRoute, redirect } from "@tanstack/react-router";
import { OrganizerPage } from "@/features/organizer/Pages";
import { shellQuery, organizerQuery } from "@/features/organizer/data";
export const Route = createFileRoute("/_authenticated/groceries")({
  ssr: false,
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(shellQuery);
    if (!account.family || !account.profile) throw redirect({ to: "/family" });
    await context.queryClient.ensureInfiniteQueryData(
      organizerQuery(
        { familyId: account.family.id, section: "lists", mode: "mine" },
        account.profile.id,
      ),
    );
  },
  head: () => ({
    meta: [
      { title: "AILEM — Groceries" },
      { name: "description", content: "Shared grocery lists for your AILEM family." },
      { property: "og:title", content: "AILEM — Groceries" },
      { property: "og:description", content: "Shared grocery lists for your AILEM family." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: () => <OrganizerPage kind="groceries" />,
});
