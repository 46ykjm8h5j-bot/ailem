import { describe, expect, it } from "vitest";
import { dayPart } from "@/lib/greeting";

describe("time-aware greeting", () => {
  it("is morning from 05:00 to 11:59", () => {
    expect(dayPart(5)).toBe("morning");
    expect(dayPart(11)).toBe("morning");
  });
  it("is afternoon from 12:00 to 16:59", () => {
    expect(dayPart(12)).toBe("afternoon");
    expect(dayPart(16)).toBe("afternoon");
  });
  it("is evening from 17:00 to 21:59", () => {
    expect(dayPart(17)).toBe("evening");
    expect(dayPart(21)).toBe("evening");
  });
  it("is night from 22:00 to 04:59", () => {
    expect(dayPart(22)).toBe("night");
    expect(dayPart(4)).toBe("night");
  });
});
