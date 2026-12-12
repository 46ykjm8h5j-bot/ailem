import { describe, expect, it } from "vitest";
import { validCode, validEmail, validPassword } from "@/lib/validation";

describe("sign-in preview validation", () => {
  it("accepts a normal email and rejects one without a domain", () => {
    expect(validEmail("leyla@example.com")).toBe(true);
    expect(validEmail("leyla@")).toBe(false);
  });
  it("needs a password of at least 8 characters", () => {
    expect(validPassword("1234567")).toBe(false);
    expect(validPassword("12345678")).toBe(true);
  });
  it("needs an invite code of exactly 6 letters or digits", () => {
    expect(validCode("AB12CD")).toBe(true);
    expect(validCode("AB12C")).toBe(false);
  });
});
