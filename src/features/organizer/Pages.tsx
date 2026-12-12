import { Suspense } from "react";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Navigate, useNavigate } from "@tanstack/react-router";
import { AccountFrame } from "@/features/account/UI";
import { useT } from "@/i18n";
import { shellQuery } from "./data";
import { Tasks } from "./Tasks";
import { Groceries } from "./Groceries";
import { LoadingRows, useLiveFamily } from "./Common";
export function OrganizerPage({ kind }: { kind: "tasks" | "groceries" }) {
  const { data: account } = useSuspenseQuery(shellQuery);
  const { t } = useT();
  const navigate = useNavigate();
  useLiveFamily(account.family?.id ?? "", account.profile?.id ?? "");
  if (!account.family || !account.profile) return <Navigate to="/family" replace />;
  return (
    <AccountFrame
      title={t(kind === "tasks" ? "m2.tasks" : "m2.groceries")}
      onBack={() => navigate({ to: "/app" })}
    >
      <Suspense fallback={<LoadingRows />}>
        {kind === "tasks" ? <Tasks account={account} /> : <Groceries account={account} />}
      </Suspense>
    </AccountFrame>
  );
}
