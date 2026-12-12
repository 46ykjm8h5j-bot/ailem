import { createFileRoute } from "@tanstack/react-router";
import { PasswordReset } from "@/features/account/PasswordReset";
export const Route = createFileRoute("/reset-password")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "AILEM — Reset your password" },
      { name: "description", content: "Choose a new password using your secure recovery link." },
      { property: "og:title", content: "AILEM — Reset your password" },
      {
        property: "og:description",
        content: "Choose a new password using your secure recovery link.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PasswordReset,
});
