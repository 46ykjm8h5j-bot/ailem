import { createFileRoute, redirect } from "@tanstack/react-router";
import { AccountApp } from "@/features/account/AccountApp";
import { shellQuery, organizerQuery } from "@/features/organizer/data";
import { todayInZone, addDate, instantRange } from "@/features/organizer/time";
export const Route = createFileRoute("/_authenticated/app")({
  ssr: false,
  loader: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(shellQuery);
    if (!account.family || !account.profile) throw redirect({ to: "/family" });
    const today = todayInZone(account.profile.timezone);
    const range = instantRange(today, addDate(today, 1), account.profile.timezone);
    await Promise.all([
      context.queryClient.ensureInfiniteQueryData(
        organizerQuery(
          { familyId: account.family.id, section: "tasks", mode: "mine", openOnly: true, take: 5 },
          account.profile.id,
        ),
      ),
      context.queryClient.ensureInfiniteQueryData(
        organizerQuery(
          {
            familyId: account.family.id,
            section: "calendar",
            mode: "mine",
            from: new Date(
              Math.min(Date.parse(range.from), Date.parse(`${today}T00:00:00Z`)),
            ).toISOString(),
            to: new Date(
              Math.max(Date.parse(range.to), Date.parse(`${addDate(today, 1)}T00:00:00Z`)),
            ).toISOString(),
          },
          account.profile.id,
        ),
      ),
    ]);
  },
  head: () => ({
    meta: [
      { title: "AILEM — Your family" },
      { name: "description", content: "Your private AILEM family space." },
      { property: "og:title", content: "AILEM — Your family" },
      { property: "og:description", content: "Your private AILEM family space." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AccountApp,
});
