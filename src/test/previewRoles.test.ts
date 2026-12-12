import { describe, expect, it } from "vitest";
import { previewTabs, showGuardianPreview, tabForRole } from "@/lib/previewRoles";
import { homeworkStatus } from "@/components/ailem/SchoolScreen";
import {
  purchaseRequests,
  schoolHomework,
  youthMoney,
  youthSchedule,
  youthTasks,
} from "@/lib/sampleData";
import { formatMinor } from "@/lib/finance";

describe("Step 8 presentation rules", () => {
  it("adults get Finance, not School", () =>
    expect(previewTabs("adult")).toEqual(["home", "map", "ai", "calendar", "finance"]));
  it("teens get School, not Finance", () =>
    expect(previewTabs("teen")).toEqual(["home", "map", "ai", "calendar", "school"]));
  it("children get School, not Finance", () =>
    expect(previewTabs("child")).toEqual(["home", "map", "ai", "calendar", "school"]));
  it("remaps the unavailable fifth tab on role switches", () => {
    expect(tabForRole("finance", "child")).toBe("school");
    expect(tabForRole("school", "adult")).toBe("finance");
    expect(tabForRole("ai", "teen")).toBe("ai");
  });
  it("guardian controls are adult Family only", () => {
    expect(showGuardianPreview("adult", "family")).toBe(true);
    expect(showGuardianPreview("adult", "personal")).toBe(false);
    expect(showGuardianPreview("teen", "family")).toBe(false);
    expect(showGuardianPreview("child", "family")).toBe(false);
  });
  it("Approved and Bought remain distinct sample states", () => {
    expect(purchaseRequests.map((request) => request.status)).toEqual([
      "waiting",
      "question",
      "alternative",
      "approved",
      "declined",
      "bought",
    ]);
    expect(purchaseRequests.find((request) => request.id === "sketchbook")?.status).toBe(
      "approved",
    );
    expect(purchaseRequests.find((request) => request.id === "book")?.status).toBe("bought");
  });
  it("Home samples have two schedule events, two due items, and at most three tasks", () => {
    expect(youthSchedule).toHaveLength(2);
    expect(schoolHomework.filter((item) => item.due === "2026-11-28")).toHaveLength(2);
    expect(youthTasks.length).toBeLessThanOrEqual(3);
  });
  it("homework completion returns to overdue when unchecked", () => {
    const item = schoolHomework.find((entry) => entry.id === "plant");
    if (!item) throw new Error("Missing homework sample");
    expect(homeworkStatus(item, { plant: true })).toBe("done");
    expect(homeworkStatus(item, { plant: false })).toBe("overdue");
  });
  it("youth balances and transaction amounts are exact minor units", () => {
    expect(formatMinor(youthMoney.balance, "en")).toBe("85.00 ₼");
    expect(youthMoney.transactions.map((row) => row.amount)).toEqual([5000, 800, 1000]);
  });
});
