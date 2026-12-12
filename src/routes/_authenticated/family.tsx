import { createFileRoute } from "@tanstack/react-router";
import { FamilySetup } from "@/features/account/FamilySetup";
import { accountQuery } from "@/features/account/query";
export const Route = createFileRoute("/_authenticated/family")({
  ssr: false,
  loader: ({ context }) => context.queryClient.ensureQueryData(accountQuery),
  head: () => ({
    meta: [
      { title: "AILEM — Create or join your family" },
      { name: "description", content: "Set up your private family, invitations and guardians." },
      { property: "og:title", content: "AILEM — Create or join your family" },
      {
        property: "og:description",
        content: "Set up your private family, invitations and guardians.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: FamilySetup,
});
