/** Presentation modes only: these values never grant permissions or sign anyone in. */
export type PreviewRole = "adult" | "teen" | "child";
export type PreviewTab = "home" | "map" | "ai" | "calendar" | "finance" | "school";
export const previewRoles: PreviewRole[] = ["adult", "teen", "child"];
export const previewTabs = (role: PreviewRole): PreviewTab[] => [
  "home",
  "map",
  "ai",
  "calendar",
  role === "adult" ? "finance" : "school",
];
export const tabForRole = (tab: PreviewTab, role: PreviewRole): PreviewTab =>
  previewTabs(role).includes(tab) ? tab : role === "adult" ? "finance" : "school";
export const showGuardianPreview = (role: PreviewRole, scope: string) =>
  role === "adult" && scope === "family";
