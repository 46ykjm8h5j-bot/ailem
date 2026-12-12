import { describe, expect, it } from "vitest";
import { accountError, invitationRules, invitationStatus } from "@/features/account/rules";
describe("Real family rules", () => {
  it("uses random 32-character codes exceeding the required minimum of ten", () => {
    expect(invitationRules.codeLength).toBe(32);
    expect(invitationRules.codeLength).toBeGreaterThanOrEqual(10);
  });
  it("expires invitations after seven days", () => {
    expect(invitationRules.expiresDays).toBe(7);
  });
  it("limits attempts to five per fifteen minutes", () => {
    expect(invitationRules.attempts).toBe(5);
    expect(invitationRules.windowMinutes).toBe(15);
  });
  it("maps Firebase and account errors cleanly", () => {
    expect(accountError("auth/network-request-failed")).toBe("offline");
    expect(accountError("permission-denied")).toBe("forbidden");
    expect(accountError("invitation_invalid")).toBe("invitationInvalid");
  });
  it("does not pass raw unknown backend errors to the screen", () => {
    expect(accountError("private Firestore details")).toBe("generic");
  });
  it("marks used and revoked invitations as unusable regardless of expiry", () => {
    expect(
      invitationStatus({ used_at: "2026-11-28", revoked_at: null, expires_at: "2026-12-05" }, 0),
    ).toBe("used");
    expect(
      invitationStatus({ used_at: null, revoked_at: "2026-11-28", expires_at: "2026-12-05" }, 0),
    ).toBe("revoked");
  });
  it("treats the exact expiration instant as expired", () => {
    expect(
      invitationStatus(
        { used_at: null, revoked_at: null, expires_at: "2026-12-05T00:00:00Z" },
        Date.parse("2026-12-05T00:00:00Z"),
      ),
    ).toBe("expired");
  });
});
