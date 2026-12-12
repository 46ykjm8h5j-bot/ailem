import { createFileRoute } from "@tanstack/react-router";
import { AuthScreen } from "@/features/account/AuthScreen";
export const Route = createFileRoute("/auth")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "AILEM — Sign in" },
      { name: "description", content: "Sign in securely to your private family." },
      { property: "og:title", content: "AILEM — Sign in" },
      { property: "og:description", content: "Sign in securely to your private family." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthScreen,
});
