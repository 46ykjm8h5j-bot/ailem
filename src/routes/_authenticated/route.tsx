import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { auth } from "@/integrations/firebase/firebase";
import { AccountErrorPage } from "@/features/account/AccountErrorPage";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    await auth.authStateReady();
    if (!auth.currentUser) throw redirect({ to: "/auth" });
  },
  component: () => <Outlet />,
  errorComponent: AccountErrorPage,
});
