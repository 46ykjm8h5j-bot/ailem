import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, LANGUAGE_STORAGE_KEY, type Lang } from "@/i18n";
import { az } from "@/i18n/az";
import { en, type Dict } from "@/i18n/en";
import { ru } from "@/i18n/ru";
import { tr } from "@/i18n/tr";
import {
  MAX_PLACE_ACCURACY_M,
  PLACE_TRANSITION_COOLDOWN_MS,
  SOS_HOLD_DURATION_MS,
  SOS_MAX_PER_HOUR,
  canCancelSos,
  canResolveSos,
  canViewEmergencyInfo,
  evaluatePlaceCrossing,
  evaluateSosRateLimit,
  haversineMeters,
  placeExitRadiusMeters,
  resolveSosRecipients,
} from "@/features/safety/logic";
import {
  ActiveSosSheet,
  SosConfirmSheet,
  SosHoldButton,
  SosRecipientBanner,
} from "@/features/safety/SafetyMapControls";
import { FamilySafetySettings } from "@/features/safety/FamilySafetySettings";
import type { AccountData } from "@/features/account/functions";
import type { SavedPlaceGeo, SosEvent, SosReceipt } from "@/features/safety/types";

const mockedAuthAndRest = vi.hoisted(() => ({
  verifyFirebaseBearerToken: vi.fn(),
  firestoreGetDoc: vi.fn(),
  firestoreRunQuery: vi.fn(),
  beginFirestoreTransaction: vi.fn(),
  getDocInTransaction: vi.fn(),
  commitFirestoreTransaction: vi.fn(),
  rollbackFirestoreTransaction: vi.fn(),
}));

vi.mock("@/features/ayla/firestoreRest.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/ayla/firestoreRest.server")>();
  return {
    ...actual,
    verifyFirebaseBearerToken: mockedAuthAndRest.verifyFirebaseBearerToken,
    firestoreGetDoc: mockedAuthAndRest.firestoreGetDoc,
    firestoreRunQuery: mockedAuthAndRest.firestoreRunQuery,
  };
});

vi.mock("@/features/money/firestoreTx.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/features/money/firestoreTx.server")>();
  return {
    ...actual,
    beginFirestoreTransaction: mockedAuthAndRest.beginFirestoreTransaction,
    getDocInTransaction: mockedAuthAndRest.getDocInTransaction,
    commitFirestoreTransaction: mockedAuthAndRest.commitFirestoreTransaction,
    rollbackFirestoreTransaction: mockedAuthAndRest.rollbackFirestoreTransaction,
  };
});

import * as safetyApi from "@/features/safety/api";
import { handleSafetyRequest } from "@/features/safety/safetyHandler.server";

const SAMPLE_MEMBERS = [
  { id: "m-owner", role: "owner" as const, status: "active" },
  { id: "m-guardian", role: "adult" as const, status: "active" },
  { id: "m-other-adult", role: "adult" as const, status: "active" },
  { id: "m-child", role: "child" as const, status: "active" },
  { id: "m-sibling", role: "teen" as const, status: "active" },
];

const SAMPLE_GUARDIANS = [
  { assigned_by: "uid-owner", guardian_member_id: "m-guardian", child_member_id: "m-child" },
];

const SCHOOL_PLACE: SavedPlaceGeo = {
  id: "place-school",
  name: "School",
  lat: 40.3915,
  lng: 49.8692,
  radius_m: 150,
};

function renderWithI18n(ui: React.ReactElement, lang: Lang = "en") {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  return render(<I18nProvider>{ui}</I18nProvider>);
}

describe("Milestone 6: Family Safety (SOS, Check-ins, Place Events, Alerts)", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    window.localStorage.clear();
    Object.defineProperty(window.navigator, "onLine", {
      value: true,
      configurable: true,
    });
  });

  afterEach(() => {
    cleanup();
    if (vi.isFakeTimers()) {
      vi.runOnlyPendingTimers();
      vi.useRealTimers();
    }
  });

  // 1. Child SOS reaches every guardian; outsider receives nothing
  it("Test 1: child SOS reaches owner and every assigned guardian, never non-guardians, siblings, or outsiders", async () => {
    const childMember = SAMPLE_MEMBERS[3]!;
    const recipients = resolveSosRecipients(SAMPLE_MEMBERS, SAMPLE_GUARDIANS, childMember);
    expect(recipients.sort()).toEqual(["m-guardian", "m-owner"]);
    expect(recipients).not.toContain("m-other-adult");
    expect(recipients).not.toContain("m-sibling");
    expect(recipients).not.toContain("m-outsider");

    // Server handler verification: outsider blocked (403)
    mockedAuthAndRest.verifyFirebaseBearerToken.mockResolvedValueOnce({
      uid: "uid-outsider",
      idToken: "tok-out",
    });
    mockedAuthAndRest.firestoreGetDoc.mockResolvedValueOnce(null);
    const outsiderRes = await handleSafetyRequest(
      new Request("http://localhost:3000/api/safety/sos/trigger", {
        method: "POST",
        headers: { Authorization: "Bearer tok-out", "Content-Type": "application/json" },
        body: JSON.stringify({ familyId: "fam1", note: "help" }),
      }),
      "/api/safety/sos/trigger",
    );
    expect(outsiderRes.status).toBe(403);

    // Server handler verification: child SOS writes alertRecipients ONLY for m-owner and m-guardian
    mockedAuthAndRest.verifyFirebaseBearerToken.mockResolvedValueOnce({
      uid: "uid-child",
      idToken: "tok-child",
    });
    mockedAuthAndRest.firestoreGetDoc.mockResolvedValueOnce({
      id: "uid-child",
      data: { member_id: "m-child", role: "child", status: "active" },
    });
    mockedAuthAndRest.firestoreRunQuery
      .mockResolvedValueOnce(
        SAMPLE_MEMBERS.map((m) => ({
          id: m.id,
          data: { role: m.role, status: m.status },
        })),
      )
      .mockResolvedValueOnce(
        SAMPLE_GUARDIANS.map((g, i) => ({
          id: `g${i}`,
          data: g,
        })),
      );
    mockedAuthAndRest.beginFirestoreTransaction.mockResolvedValueOnce("tx-1");
    mockedAuthAndRest.getDocInTransaction
      .mockResolvedValueOnce(null) // sosRateLimits
      .mockResolvedValueOnce({ id: "m-child", data: { state: "off" } }) // locationSettings
      .mockResolvedValueOnce(null); // memberLocations
    mockedAuthAndRest.commitFirestoreTransaction.mockResolvedValueOnce(undefined);

    const childRes = await handleSafetyRequest(
      new Request("http://localhost:3000/api/safety/sos/trigger", {
        method: "POST",
        headers: { Authorization: "Bearer tok-child", "Content-Type": "application/json" },
        body: JSON.stringify({ familyId: "fam1", note: "Need pickup" }),
      }),
      "/api/safety/sos/trigger",
    );
    expect(childRes.status).toBe(200);
    const body = (await childRes.json()) as { recipientCount: number; sharedLocation: boolean };
    expect(body.recipientCount).toBe(2);
    expect(body.sharedLocation).toBe(false);

    const committedWrites = mockedAuthAndRest.commitFirestoreTransaction.mock
      .calls[0]?.[1] as Array<{
      update?: { name: string; fields: Record<string, unknown> };
    }>;
    const recipientPaths = committedWrites
      .map((w) => w.update?.name ?? "")
      .filter((n) => n.includes("/alertRecipients/"));
    expect(recipientPaths).toHaveLength(2);
    expect(recipientPaths.some((p) => p.endsWith("/alertRecipients/m-owner"))).toBe(true);
    expect(recipientPaths.some((p) => p.endsWith("/alertRecipients/m-guardian"))).toBe(true);
    expect(recipientPaths.some((p) => p.endsWith("/alertRecipients/m-other-adult"))).toBe(false);
    expect(recipientPaths.some((p) => p.endsWith("/alertRecipients/m-sibling"))).toBe(false);
  });

  // 2. SOS includes location ONLY when sharing is on
  it("Test 2: SOS attaches coordinates only when locationSettings.state === 'sharing' and nulls them when off/paused", async () => {
    const runTriggerWithSharing = async (
      state: "sharing" | "off" | "paused",
      role: "adult" | "child" = "adult",
      age = 1000,
    ) => {
      vi.resetAllMocks();
      mockedAuthAndRest.verifyFirebaseBearerToken.mockResolvedValueOnce({
        uid: "uid-" + role,
        idToken: "tok-child",
      });
      mockedAuthAndRest.firestoreGetDoc.mockResolvedValueOnce({
        id: "uid-" + role,
        data: { member_id: role === "child" ? "m-child" : "m-guardian", role, status: "active" },
      });
      mockedAuthAndRest.firestoreRunQuery
        .mockResolvedValueOnce(
          SAMPLE_MEMBERS.map((m) => ({ id: m.id, data: { role: m.role, status: m.status } })),
        )
        .mockResolvedValueOnce(SAMPLE_GUARDIANS.map((g, i) => ({ id: `g${i}`, data: g })));
      mockedAuthAndRest.beginFirestoreTransaction.mockResolvedValueOnce("tx-loc");
      mockedAuthAndRest.getDocInTransaction
        .mockResolvedValueOnce(null) // sosRateLimits
        .mockResolvedValueOnce({
          id: role === "child" ? "m-child" : "m-guardian",
          data: {
            state,
            user_id: "uid-adult",
            audience: "family",
            updated_at: new Date(Date.now() - 600000).toISOString(),
          },
        })
        .mockResolvedValueOnce({
          id: role === "child" ? "m-child" : "m-guardian",
          data: {
            lat: 40.3915,
            lng: 49.8692,
            accuracy_m: 18,
            user_id: "uid-adult",
            audience: "family",
            updated_at: new Date(Date.now() - age).toISOString(),
          },
        });
      mockedAuthAndRest.commitFirestoreTransaction.mockResolvedValueOnce(undefined);

      const res = await handleSafetyRequest(
        new Request("http://localhost:3000/api/safety/sos/trigger", {
          method: "POST",
          headers: { Authorization: "Bearer tok-child", "Content-Type": "application/json" },
          body: JSON.stringify({ familyId: "fam1", note: "" }),
        }),
        "/api/safety/sos/trigger",
      );
      expect(res.status).toBe(200);
      const writes = mockedAuthAndRest.commitFirestoreTransaction.mock.calls[0]?.[1] as Array<{
        update?: { name: string; fields: Record<string, unknown> };
      }>;
      const sosWrite = writes.find((w) => w.update?.name.includes("/sosEvents/"));
      return {
        body: (await res.json()) as { sharedLocation: boolean },
        fields: sosWrite?.update?.fields ?? {},
      };
    };

    const youth = await runTriggerWithSharing("sharing", "child");
    expect(youth.body.sharedLocation).toBe(false);
    for (const k of ["lat", "lng", "accuracyM"])
      expect(youth.fields[k]).toEqual({ nullValue: null });
    const sharingRes = await runTriggerWithSharing("sharing");
    expect(sharingRes.body.sharedLocation).toBe(true);
    expect(sharingRes.fields["lat"]).toEqual({ doubleValue: 40.3915 });
    expect(sharingRes.fields["lng"]).toEqual({ doubleValue: 49.8692 });
    expect(sharingRes.fields["accuracyM"]).toEqual({ doubleValue: 18 });

    expect((await runTriggerWithSharing("sharing", "adult", 360000)).body.sharedLocation).toBe(
      false,
    );
    const offRes = await runTriggerWithSharing("off");
    expect(offRes.body.sharedLocation).toBe(false);
    expect(offRes.fields["lat"]).toEqual({ nullValue: null });
    expect(offRes.fields["lng"]).toEqual({ nullValue: null });

    const pausedRes = await runTriggerWithSharing("paused");
    expect(pausedRes.body.sharedLocation).toBe(false);
    expect(pausedRes.fields["lat"]).toEqual({ nullValue: null });
    expect(pausedRes.fields["lng"]).toEqual({ nullValue: null });
  });

  // 3. Cancel and resolve permissions; receipts show who saw it
  it("Test 3: enforces cancel/resolve permissions and displays who saw the SOS in receipts", () => {
    const childSos: SosEvent = {
      id: "sos-1",
      memberId: "m-child",
      senderRole: "child",
      audienceScope: "guardians",
      state: "active",
      lat: 40.3915,
      lng: 49.8692,
      accuracyM: 20,
      note: "By the school gate",
      recipientMemberIds: ["m-owner", "m-guardian"],
      createdAt: "2026-12-12T10:00:00Z",
      resolvedAt: null,
      resolvedBy: null,
    };

    // Only sender can cancel
    expect(canCancelSos(childSos, "m-child")).toBe(true);
    expect(canCancelSos(childSos, "m-owner")).toBe(false);
    expect(canCancelSos(childSos, "m-guardian")).toBe(false);

    // Sender, owner, and assigned guardian can resolve; non-guardian adult and sibling cannot
    expect(canResolveSos(childSos, "m-child", "child", false)).toBe(true);
    expect(canResolveSos(childSos, "m-owner", "owner", false)).toBe(true);
    expect(canResolveSos(childSos, "m-guardian", "adult", true)).toBe(true);
    expect(canResolveSos(childSos, "m-other-adult", "adult", false)).toBe(false);
    expect(canResolveSos(childSos, "m-sibling", "teen", false)).toBe(false);

    // Receipts UI shows who has seen it
    const receipts: SosReceipt[] = [
      {
        id: "sos-1_m-guardian",
        sosId: "sos-1",
        memberId: "m-guardian",
        sosMemberId: "m-child",
        seenAt: "2026-12-12T10:01:00Z",
      },
    ];
    vi.useFakeTimers();
    renderWithI18n(
      <ActiveSosSheet
        open
        onClose={vi.fn()}
        familyId="fam1"
        sos={childSos}
        receipts={receipts}
        members={[
          { id: "m-guardian", display_name: "Leyla", role: "adult" },
          { id: "m-child", display_name: "Murad", role: "child" },
        ]}
      />,
    );
    expect(screen.getByTestId("sos-receipts-list")).toHaveTextContent("Leyla");
    expect(screen.getByText(en["m6.honesty.call112"])).toBeInTheDocument();
    cleanup();
    vi.runOnlyPendingTimers();
    vi.useRealTimers();

    // Recipient banner shows Resolve button for assigned guardian, NOT for non-guardian adult
    renderWithI18n(
      <SosRecipientBanner
        familyId="fam1"
        sos={childSos}
        sender={{ id: "m-child", display_name: "Murad", role: "child" }}
        myMemberId="m-guardian"
        myRole="adult"
        isGuardianOfSender={true}
        alreadySeen={false}
        onViewOnMap={vi.fn()}
      />,
    );
    expect(screen.getByTestId("sos-guardian-resolve-btn")).toBeInTheDocument();
    expect(screen.getByTestId("sos-on-it-btn")).toBeInTheDocument();
    cleanup();

    renderWithI18n(
      <SosRecipientBanner
        familyId="fam1"
        sos={childSos}
        sender={{ id: "m-child", display_name: "Murad", role: "child" }}
        myMemberId="m-other-adult"
        myRole="adult"
        isGuardianOfSender={false}
        alreadySeen={false}
      />,
    );
    expect(screen.queryByTestId("sos-guardian-resolve-btn")).not.toBeInTheDocument();
  });

  // 4. 4th SOS within an hour rejected cleanly
  it("Test 4: rejects the 4th SOS within an hour cleanly (429 sos_rate_limited) and resets after 1 hour", async () => {
    const start = Date.parse("2026-12-12T10:00:00Z");
    const first = evaluateSosRateLimit(null, start);
    expect(first.allowed).toBe(true);
    expect(first.nextCount).toBe(1);
    expect(first.resetWindow).toBe(true);

    const second = evaluateSosRateLimit(
      { windowStartMs: start, count: first.nextCount },
      start + 5 * 60_000,
    );
    expect(second.allowed).toBe(true);
    expect(second.nextCount).toBe(2);

    const third = evaluateSosRateLimit(
      { windowStartMs: start, count: second.nextCount },
      start + 10 * 60_000,
    );
    expect(third.allowed).toBe(true);
    expect(third.nextCount).toBe(SOS_MAX_PER_HOUR);

    const fourth = evaluateSosRateLimit(
      { windowStartMs: start, count: third.nextCount },
      start + 15 * 60_000,
    );
    expect(fourth.allowed).toBe(false);
    expect(fourth.retryAfterSec).toBeGreaterThan(0);

    // After 1 hour window passes, allowed again
    const afterHour = evaluateSosRateLimit(
      { windowStartMs: start, count: third.nextCount },
      start + 3_600_001,
    );
    expect(afterHour.allowed).toBe(true);
    expect(afterHour.nextCount).toBe(1);
    expect(afterHour.resetWindow).toBe(true);

    // Server handler returns 429 cleanly and rolls back tx
    mockedAuthAndRest.verifyFirebaseBearerToken.mockResolvedValueOnce({
      uid: "uid-child",
      idToken: "tok-child",
    });
    mockedAuthAndRest.firestoreGetDoc.mockResolvedValueOnce({
      id: "uid-child",
      data: { member_id: "m-child", role: "child", status: "active" },
    });
    mockedAuthAndRest.firestoreRunQuery
      .mockResolvedValueOnce(
        SAMPLE_MEMBERS.map((m) => ({ id: m.id, data: { role: m.role, status: m.status } })),
      )
      .mockResolvedValueOnce(SAMPLE_GUARDIANS.map((g, i) => ({ id: `g${i}`, data: g })));
    mockedAuthAndRest.beginFirestoreTransaction.mockResolvedValueOnce("tx-rl");
    mockedAuthAndRest.getDocInTransaction
      .mockResolvedValueOnce({
        id: "m-child",
        data: { windowStart: new Date(Date.now() - 10_000).toISOString(), count: 3 },
      })
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null);
    mockedAuthAndRest.rollbackFirestoreTransaction.mockResolvedValueOnce(undefined);

    const res = await handleSafetyRequest(
      new Request("http://localhost:3000/api/safety/sos/trigger", {
        method: "POST",
        headers: { Authorization: "Bearer tok-child", "Content-Type": "application/json" },
        body: JSON.stringify({ familyId: "fam1", note: "4th" }),
      }),
      "/api/safety/sos/trigger",
    );
    expect(res.status).toBe(429);
    const json = (await res.json()) as { code: string; retryAfterSec: number };
    expect(json.code).toBe("sos_rate_limited");
    expect(json.retryAfterSec).toBeGreaterThan(0);
    expect(mockedAuthAndRest.rollbackFirestoreTransaction).toHaveBeenCalledWith(
      "tx-rl",
      "tok-child",
    );
  });

  // 5. Arrived/left created once per real crossing, not per GPS jitter; clients cannot write placeEvents or alerts directly
  it("Test 5: detects arrived/left once per real crossing (ignoring >200m accuracy, jitter & cooldown) and locks direct client writes", () => {
    const t0 = Date.parse("2026-12-12T08:00:00Z");

    // Inaccurate fix (>200m) is ignored completely
    const noisy = evaluatePlaceCrossing({
      place: SCHOOL_PLACE,
      lat: SCHOOL_PLACE.lat,
      lng: SCHOOL_PLACE.lng,
      accuracyM: MAX_PLACE_ACCURACY_M + 10,
      prevStatus: "outside",
      lastTransitionAtMs: 0,
      nowMs: t0,
    });
    expect(noisy.action).toBe("ignore");
    expect(noisy.eventKind).toBeNull();
    expect(noisy.nextStatus).toBe("outside");

    // Initial seed when first fix already inside -> sets baseline without false arrival alert
    const seed = evaluatePlaceCrossing({
      place: SCHOOL_PLACE,
      lat: SCHOOL_PLACE.lat,
      lng: SCHOOL_PLACE.lng,
      accuracyM: 15,
      prevStatus: null,
      lastTransitionAtMs: null,
      nowMs: t0,
    });
    expect(seed.action).toBe("baseline");
    expect(seed.eventKind).toBeNull();
    expect(seed.nextStatus).toBe("inside");

    // Real crossing from outside -> inside => single "arrived"
    const arrived = evaluatePlaceCrossing({
      place: SCHOOL_PLACE,
      lat: SCHOOL_PLACE.lat,
      lng: SCHOOL_PLACE.lng,
      accuracyM: 15,
      prevStatus: "outside",
      lastTransitionAtMs: t0 - PLACE_TRANSITION_COOLDOWN_MS - 10_000,
      nowMs: t0,
    });
    expect(arrived.action).toBe("transition");
    expect(arrived.eventKind).toBe("arrived");
    expect(arrived.nextStatus).toBe("inside");

    // Second fix still inside => NO duplicate arrival
    const stillInside = evaluatePlaceCrossing({
      place: SCHOOL_PLACE,
      lat: SCHOOL_PLACE.lat + 0.0001,
      lng: SCHOOL_PLACE.lng,
      accuracyM: 15,
      prevStatus: "inside",
      lastTransitionAtMs: t0,
      nowMs: t0 + 300_000,
    });
    expect(stillInside.eventKind).toBeNull();
    expect(stillInside.nextStatus).toBe("inside");

    // GPS jitter right outside radius (within hysteresis exit buffer) => NO false departure
    const exitR = placeExitRadiusMeters(SCHOOL_PLACE.radius_m);
    expect(exitR).toBeGreaterThan(SCHOOL_PLACE.radius_m);
    // ~170m north of center: >150m radius, <200m exit buffer
    const jitterLat = SCHOOL_PLACE.lat + 0.00153;
    const jitterDist = haversineMeters(
      SCHOOL_PLACE.lat,
      SCHOOL_PLACE.lng,
      jitterLat,
      SCHOOL_PLACE.lng,
    );
    expect(jitterDist).toBeGreaterThan(SCHOOL_PLACE.radius_m);
    expect(jitterDist).toBeLessThan(exitR);
    const jitterFix = evaluatePlaceCrossing({
      place: SCHOOL_PLACE,
      lat: jitterLat,
      lng: SCHOOL_PLACE.lng,
      accuracyM: 20,
      prevStatus: "inside",
      lastTransitionAtMs: t0,
      nowMs: t0 + 300_000,
    });
    expect(jitterFix.eventKind).toBeNull();
    expect(jitterFix.nextStatus).toBe("inside");

    // Real departure beyond exit buffer within cooldown => suppressed by cooldown
    const farLat = SCHOOL_PLACE.lat + 0.005; // ~555m away
    const tooSoon = evaluatePlaceCrossing({
      place: SCHOOL_PLACE,
      lat: farLat,
      lng: SCHOOL_PLACE.lng,
      accuracyM: 20,
      prevStatus: "inside",
      lastTransitionAtMs: t0,
      nowMs: t0 + 30_000,
    });
    expect(tooSoon.eventKind).toBeNull();

    // Real departure beyond exit buffer after cooldown => single "left"
    const left = evaluatePlaceCrossing({
      place: SCHOOL_PLACE,
      lat: farLat,
      lng: SCHOOL_PLACE.lng,
      accuracyM: 20,
      prevStatus: "inside",
      lastTransitionAtMs: t0,
      nowMs: t0 + PLACE_TRANSITION_COOLDOWN_MS + 5_000,
    });
    expect(left.action).toBe("transition");
    expect(left.eventKind).toBe("left");
    expect(left.nextStatus).toBe("outside");

    // Verify client API code never writes directly to placeEvents or alerts collections
    const clientApiSrc = readFileSync(resolve(process.cwd(), "src/features/safety/api.ts"), "utf8");
    expect(clientApiSrc).not.toMatch(/setDoc\(\s*doc\([^)]*["']placeEvents["']/);
    expect(clientApiSrc).not.toMatch(/setDoc\(\s*doc\([^)]*["']alerts["']/);

    // Verify Firestore rules block update/delete on placeEvents & alerts and enforce coupling on create
    const rulesSrc = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
    expect(rulesSrc).toContain("match /placeEvents/{eventId}");
    expect(rulesSrc).toContain("allow update, delete: if false;");
    expect(rulesSrc).toContain(
      "existsAfter(/databases/$(database)/documents/families/$(familyId)/placeEvents/",
    );
  });

  // 6. Emergency info visible only to allowed people
  it("Test 6: restricts emergency info visibility to self, owner, and assigned guardian only", () => {
    expect(canViewEmergencyInfo("m-child", "m-child", "child", false)).toBe(true);
    expect(canViewEmergencyInfo("m-child", "m-owner", "owner", false)).toBe(true);
    expect(canViewEmergencyInfo("m-child", "m-guardian", "adult", true)).toBe(true);
    expect(canViewEmergencyInfo("m-child", "m-other-adult", "adult", false)).toBe(false);
    expect(canViewEmergencyInfo("m-child", "m-sibling", "teen", false)).toBe(false);
    expect(canViewEmergencyInfo("m-owner", "m-child", "child", false)).toBe(false);
    expect(canViewEmergencyInfo("m-owner", "m-guardian", "adult", false)).toBe(false);

    // UI check: child viewing FamilySafetySettings only sees their own emergency info card
    const makeAccount = (role: "child" | "adult" | "owner", id: string): AccountData => ({
      profile: {
        id: `u-${id}`,
        email: `${id}@example.com`,
        display_name: id,
        avatar_url: null,
        language: "en",
        theme: "system",
        timezone: "Asia/Baku",
        timezone_initialized: true,
        family_id: "fam1",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      preferences: null,
      family: {
        id: "fam1",
        name: "Aliyevs",
        created_by: "u-m-owner",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      membership: {
        id,
        family_id: "fam1",
        user_id: `u-${id}`,
        display_name: id,
        role,
        status: "active",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      members: SAMPLE_MEMBERS.map((m) => ({
        id: m.id,
        family_id: "fam1",
        user_id: `u-${m.id}`,
        display_name: m.id,
        role: m.role,
        status: "active",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      })),
      invitations: [],
      guardians: SAMPLE_GUARDIANS.map((g) => ({
        id: `${g.guardian_member_id}_${g.child_member_id}`,
        family_id: "fam1",
        guardian_member_id: g.guardian_member_id,
        child_member_id: g.child_member_id,
        created_at: "2026-01-01T00:00:00Z",
      })),
    });

    renderWithI18n(
      <FamilySafetySettings account={makeAccount("child", "m-child")} places={[SCHOOL_PLACE]} />,
    );
    expect(screen.getByTestId("emergency-info-card-m-child")).toBeInTheDocument();
    expect(screen.queryByTestId("emergency-info-card-m-owner")).not.toBeInTheDocument();
    expect(screen.queryByTestId("emergency-info-card-m-sibling")).not.toBeInTheDocument();
    cleanup();

    // Assigned guardian sees self + assigned child, NOT other adults or unassigned teens
    renderWithI18n(
      <FamilySafetySettings account={makeAccount("adult", "m-guardian")} places={[SCHOOL_PLACE]} />,
    );
    expect(screen.getByTestId("emergency-info-card-m-guardian")).toBeInTheDocument();
    expect(screen.getByTestId("emergency-info-card-m-child")).toBeInTheDocument();
    expect(screen.queryByTestId("emergency-info-card-m-sibling")).not.toBeInTheDocument();
    expect(screen.queryByTestId("emergency-info-card-m-owner")).not.toBeInTheDocument();
  });

  // 7. Hold-to-confirm cannot be triggered by an accidental tap
  it("Test 7: SosHoldButton ignores an accidental short tap and only triggers after a full 3-second hold", () => {
    vi.useFakeTimers();
    const onHoldComplete = vi.fn();
    renderWithI18n(
      <SosHoldButton activeSos={null} onHoldComplete={onHoldComplete} onOpenActive={vi.fn()} />,
    );

    const btn = screen.getByTestId("sos-hold-button");

    // Accidental short tap (250ms)
    fireEvent.pointerDown(btn, { button: 0, pointerType: "touch" });
    act(() => {
      vi.advanceTimersByTime(250);
    });
    fireEvent.pointerUp(btn);
    expect(onHoldComplete).not.toHaveBeenCalled();
    expect(screen.getByTestId("sos-tap-hint")).toHaveTextContent(en["m6.sos.holdHint"]);

    // Full 3-second intentional hold
    fireEvent.pointerDown(btn, { button: 0, pointerType: "touch" });
    act(() => {
      expect(SOS_HOLD_DURATION_MS).toBe(3000);
      vi.advanceTimersByTime(2999);
    });
    expect(onHoldComplete).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onHoldComplete).toHaveBeenCalledTimes(1);
  });

  it("cancels SOS when a captured touch slides off or loses capture", () => {
    vi.useFakeTimers();
    const complete = vi.fn();
    renderWithI18n(
      <SosHoldButton activeSos={null} onHoldComplete={complete} onOpenActive={vi.fn()} />,
    );
    const button = screen.getByTestId("sos-hold-button");
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue({
      ...button.getBoundingClientRect(),
      left: 0,
      top: 0,
      right: 100,
      bottom: 44,
    });
    for (const event of [
      new MouseEvent("pointermove", { clientX: 110, clientY: 20, bubbles: true }),
      new Event("lostpointercapture", { bubbles: true }),
    ]) {
      fireEvent.pointerDown(button, { pointerType: "touch", button: 0 });
      act(() => vi.advanceTimersByTime(2900));
      fireEvent(button, event);
      act(() => vi.advanceTimersByTime(200));
      expect(complete).not.toHaveBeenCalled();
    }
  });

  it("practice allows a keyboard rehearsal without sending, calling or writing", () => {
    vi.useFakeTimers();
    const onSent = vi.fn();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no network"));
    try {
      renderWithI18n(
        <SosConfirmSheet
          open
          familyId="fam1"
          onSent={onSent}
          isSharingLocation={false}
          onClose={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByTestId("sos-practice-btn"));
      expect(screen.queryByTestId("sos-send-family-btn")).toBeNull();
      expect(screen.queryByTestId("sos-call-112-link")).toBeNull();
      const button = screen.getByTestId("sos-hold-button");
      fireEvent.keyDown(button, { key: "Enter" });
      fireEvent.keyDown(button, { key: "Escape" });
      act(() => vi.advanceTimersByTime(3100));
      expect(screen.getByTestId("practice-sos")).toHaveTextContent(en["m6.sos.practiceHint"]);
      fireEvent.keyDown(button, { key: " " });
      act(() => vi.advanceTimersByTime(3000));
      expect(screen.getByTestId("practice-sos")).toHaveTextContent(en["m6.sos.rehearsed"]);
      expect(fetchSpy).not.toHaveBeenCalled();
      expect(onSent).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
  it.each([0, 2])(
    "discreet send omits the note and distinguishes acceptance from delivery for %i recipients",
    async (recipientCount) => {
      const send = vi.spyOn(safetyApi, "triggerSosApi").mockResolvedValue({
        ok: true,
        sosId: "sos1",
        alertId: "a1",
        sharedLocation: false,
        recipientCount,
      });
      try {
        const onSent = vi.fn();
        renderWithI18n(
          <SosConfirmSheet
            open
            familyId="fam1"
            onSent={onSent}
            isSharingLocation={false}
            onClose={vi.fn()}
          />,
        );
        fireEvent.change(screen.getByRole("textbox"), { target: { value: "Private" } });
        fireEvent.click(screen.getByRole("checkbox"));
        fireEvent.click(screen.getByTestId("sos-send-family-btn"));
        expect(
          await screen.findByText(
            recipientCount ? en["m6.sos.activeSubtitle"] : en["m6.sos.empty"],
          ),
        ).toBeInTheDocument();
        expect(send).toHaveBeenCalledWith("fam1", "");
        expect(send).toHaveBeenCalledTimes(1);
        expect(onSent).not.toHaveBeenCalled();
      } finally {
        send.mockRestore();
      }
    },
  );
  // 8. Offline: clear "Could not send — call 112" message; no silent failure
  it("Test 8: shows clear offline error with Call 112 link when SOS cannot be sent", async () => {
    Object.defineProperty(window.navigator, "onLine", {
      value: false,
      configurable: true,
    });
    const onSent = vi.fn();
    renderWithI18n(
      <SosConfirmSheet
        open
        onClose={vi.fn()}
        familyId="fam1"
        isSharingLocation={false}
        onSent={onSent}
      />,
    );

    expect(screen.getByTestId("sos-112-notice")).toHaveTextContent(en["m6.honesty.call112"]);
    expect(screen.getByTestId("sos-call-112-link")).toHaveAttribute("href", "tel:112");

    fireEvent.click(screen.getByTestId("sos-send-family-btn"));

    await waitFor(() => {
      expect(screen.getByTestId("sos-error-banner")).toHaveTextContent(en["m6.sos.offlineError"]);
    });
    expect(onSent).not.toHaveBeenCalled();
    // Allow any BottomSheet unmount animation timer to settle cleanly
    cleanup();
    await new Promise((r) => setTimeout(r, 350));
  });

  // 9. All 4 languages, no purple, and Call 112 honesty everywhere SOS appears
  it("Test 9: provides complete Milestone 6 translations in az/en/ru/tr and uses zero purple classes", () => {
    const dicts: Record<Lang, Dict> = { az, en, ru, tr };
    const m6Keys = (Object.keys(en) as Array<keyof Dict>).filter((k) => k.startsWith("m6."));
    expect(m6Keys.length).toBeGreaterThanOrEqual(80);

    for (const [lang, dict] of Object.entries(dicts)) {
      for (const k of m6Keys) {
        expect(dict[k], `Missing ${lang}.${k}`).toBeTruthy();
        expect(dict[k].trim().length, `Empty ${lang}.${k}`).toBeGreaterThan(0);
      }
      expect(dict["m6.honesty.call112"]).toContain("112");
      expect(dict["m6.sos.offlineError"]).toContain("112");
    }

    // Zero purple styling anywhere in Milestone 6 UI
    const uiFiles = [
      "src/features/safety/SafetyMapControls.tsx",
      "src/features/safety/AlertsSheet.tsx",
      "src/features/safety/FamilySafetySettings.tsx",
    ];
    for (const rel of uiFiles) {
      const src = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(src).not.toMatch(/\b(purple|violet|fuchsia|indigo)-/);
    }
  });
});
