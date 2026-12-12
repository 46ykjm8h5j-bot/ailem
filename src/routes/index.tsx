import { createFileRoute } from "@tanstack/react-router";
import { AuthScreen } from "@/features/account/AuthScreen";

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "AILEM — Your family, together" },
      {
        name: "description",
        content: "AILEM is a private family space with Ayla, your family assistant.",
      },
      { property: "og:title", content: "AILEM — Your family, together" },
      {
        property: "og:description",
        content: "AILEM is a private family space with Ayla, your family assistant.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthScreen,
});
