import { describe, expect, it } from "vitest";
import {
  effectiveSharing,
  isAdultLocationViewer,
  mayEnableLocation,
  usableFix,
} from "@/features/location/rules";

describe("location service safeguards", () => {
  it("keeps sharing off by default", () => expect(effectiveSharing("off", null, 1000)).toBe(false));
  it("resumes after a 15-minute pause expires", () => {
    expect(effectiveSharing("paused", new Date(15 * 60000).toISOString(), 15 * 60000 - 1)).toBe(
      false,
    );
    expect(effectiveSharing("paused", new Date(15 * 60000).toISOString(), 15 * 60000)).toBe(true);
  });
  it("does not resume an indefinite pause", () =>
    expect(effectiveSharing("paused", null, 1e12)).toBe(false));
  it("allows active members to share their own location while restricting cross-member map viewing to adults", () => {
    expect(mayEnableLocation("child")).toBe(true);
    expect(mayEnableLocation("teen")).toBe(true);
    expect(mayEnableLocation("adult")).toBe(true);
    expect(mayEnableLocation("owner")).toBe(true);
    expect(isAdultLocationViewer("child")).toBe(false);
    expect(isAdultLocationViewer("teen")).toBe(false);
    expect(isAdultLocationViewer("adult")).toBe(true);
    expect(isAdultLocationViewer("owner")).toBe(true);
  });
  it("rejects a position more than 30 seconds old", () => {
    expect(usableFix({ lat: 40, lng: 49, accuracy: 15, at: 1000 }, 31000)).toBe(true);
    expect(usableFix({ lat: 40, lng: 49, accuracy: 15, at: 1000 }, 31001)).toBe(false);
  });
  it("rejects accuracy worse than 5000m instead of claiming better accuracy", () => {
    expect(usableFix({ lat: 40, lng: 49, accuracy: 5001, at: 1000 }, 1000)).toBe(false);
  });
});
