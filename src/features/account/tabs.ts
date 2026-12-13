import type { MemberRole } from "@/integrations/firebase/types";

export type AccountTabId = "home" | "map" | "ai" | "calendar" | "finance" | "school";

export function resolveAccountTabIds(
  role: MemberRole | undefined,
  aylaYouthEnabled: boolean,
): AccountTabId[] {
  const youth = role === "child" || role === "teen";
  const showAi = !youth || aylaYouthEnabled;
  return [
    "home",
    "map",
    ...(showAi ? (["ai"] as const) : []),
    "calendar",
    youth ? "school" : "finance",
  ];
}
