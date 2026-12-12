import { describe, expect, it } from "vitest";
import { asMinor, formatMinor, parseMinorInput, requiresAmountConfirmation } from "@/lib/finance";
import { financeLargeMinor, financeSnapshots } from "@/lib/sampleData";
describe("Finance exact-amount safety", () => {
  it("keeps the large preview sample in integer qəpik", () => {
    expect(financeLargeMinor).toBe(1_000_000_000_000);
    expect(formatMinor(financeLargeMinor, "en")).toBe("10,000,000,000.00 ₼");
  });
  it("does not round away a qəpik from a large amount", () => {
    expect(formatMinor(1_000_000_000_001n, "en")).toBe("10,000,000,000.01 ₼");
  });
  it("does not require confirmation at exactly 1,000,000", () => {
    expect(requiresAmountConfirmation(100_000_000n)).toBe(false);
  });
  it("requires confirmation above 1,000,000", () => {
    expect(requiresAmountConfirmation(100_000_001n)).toBe(true);
  });
  it("accepts valid values beyond the safe Number range without rounding", () => {
    expect(parseMinorInput("100000000000000000.01", "en")).toBe(10_000_000_000_000_000_001n);
  });
  it("rejects a third decimal rather than rounding", () => {
    expect(parseMinorInput("1.001", "en")).toBeNull();
  });
  it("parses the exact localized large amount in all four languages", () => {
    for (const lang of ["az", "en", "ru", "tr"] as const)
      expect(parseMinorInput(formatMinor(financeLargeMinor, lang).replace(" ₼", ""), lang)).toBe(
        1_000_000_000_000n,
      );
  });
  it("uses Azerbaijani decimal and grouping separators", () => {
    expect(formatMinor(financeLargeMinor, "az")).toBe("10.000.000.000,00 ₼");
  });
  it("uses Russian decimal and grouping separators", () => {
    expect(formatMinor(financeLargeMinor, "ru")).toBe("10\u00a0000\u00a0000\u00a0000,00 ₼");
  });
  it("uses Turkish decimal and grouping separators", () => {
    expect(formatMinor(financeLargeMinor, "tr")).toBe("10.000.000.000,00 ₼");
  });
  it("stores every sample amount as an integer minor-unit value", () => {
    for (const scopes of Object.values(financeSnapshots))
      for (const data of Object.values(scopes)) {
        const amounts = [
          data.balance,
          data.income,
          data.expenses,
          ...data.budgets.flatMap((b) => [b.spent, b.limit]),
          ...data.bills.map((b) => b.amount),
          ...data.goals.flatMap((g) => [g.saved, g.target]),
          ...data.breakdown.map((b) => b.amount),
          ...data.transactions.map((tr) => tr.amount),
          ...data.trend,
        ];
        for (const amount of amounts) expect(Number.isSafeInteger(amount)).toBe(true);
      }
  });
  it("rejects unsafe float inputs", () => {
    expect(() => asMinor(1.01)).toThrow();
  });
});
