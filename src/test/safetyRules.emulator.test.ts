import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";

const hasEmulator = Boolean(process.env["FIRESTORE_EMULATOR_HOST"]);

describe.skipIf(!hasEmulator)(
  "Milestone 6 Family Safety Firestore Rules (Firebase Emulator)",
  () => {
    let testEnv: RulesTestEnvironment;
    const familyId = "fam1";

    const ownerUid = "uid-owner";
    const guardianUid = "uid-guardian";
    const otherAdultUid = "uid-other-adult";
    const childUid = "uid-child";
    const teenUid = "uid-teen";
    const outsiderUid = "uid-outsider";

    const ownerId = "m-owner";
    const guardianId = "m-guardian";
    const otherAdultId = "m-other-adult";
    const childId = "m-child";
    const teenId = "m-teen";

    beforeAll(async () => {
      const rules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
      const [host, portStr] = (process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080").split(
        ":",
      );
      testEnv = await initializeTestEnvironment({
        projectId: "ailem-m6-rules-test",
        firestore: {
          rules,
          host: host || "127.0.0.1",
          port: Number(portStr || 8080),
        },
      });
    });

    afterAll(async () => {
      if (testEnv) await testEnv.cleanup();
    });

    beforeEach(async () => {
      await testEnv.clearFirestore();
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        const now = Timestamp.fromDate(new Date("2026-12-12T10:00:00Z"));
        const seedMember = async (uid: string, memberId: string, role: string) => {
          await setDoc(doc(db, `families/${familyId}/memberByUid/${uid}`), {
            user_id: uid,
            family_id: familyId,
            member_id: memberId,
            role,
            status: "active",
            updated_at: now,
          });
          await setDoc(doc(db, `families/${familyId}/members/${memberId}`), {
            id: memberId,
            family_id: familyId,
            user_id: uid,
            display_name: memberId,
            role,
            status: "active",
            created_at: now,
            updated_at: now,
          });
        };

        await seedMember(ownerUid, ownerId, "owner");
        await seedMember(guardianUid, guardianId, "adult");
        await seedMember(otherAdultUid, otherAdultId, "adult");
        await seedMember(childUid, childId, "child");
        await seedMember(teenUid, teenId, "teen");

        await setDoc(doc(db, `families/${familyId}/guardians/${guardianId}_${childId}`), {
          family_id: familyId,
          guardian_member_id: guardianId,
          child_member_id: childId,
          created_at: now,
        });

        await setDoc(doc(db, `families/${familyId}/savedPlaces/place-school`), {
          id: "place-school",
          family_id: familyId,
          created_by: ownerUid,
          name: "School",
          kind: "school",
          lat: 40.3915,
          lng: 49.8692,
          radius_m: 150,
          address_text: "Baku",
          created_at: now,
          updated_at: now,
        });

        await setDoc(doc(db, `families/${familyId}/locationSettings/${childId}`), {
          member_id: childId,
          family_id: familyId,
          user_id: childUid,
          state: "off",
          audience: "guardians",
          paused_until: null,
          history_enabled: true,
          created_at: now,
          updated_at: now,
        });
      });
    });

    it("blocks SOS with coordinates when member locationSettings.state != 'sharing' and allows null coordinates", async () => {
      const childDb = testEnv.authenticatedContext(childUid).firestore();
      const nowTs = serverTimestamp();

      // Attempt with coordinates while sharing is OFF -> MUST FAIL
      const badBatch = writeBatch(childDb);
      badBatch.set(doc(childDb, `families/${familyId}/sosRateLimits/${childId}`), {
        memberId: childId,
        windowStartMs: Date.now(),
        count: 1,
        updatedAt: nowTs,
      });
      badBatch.set(doc(childDb, `families/${familyId}/sosEvents/sos-bad`), {
        memberId: childId,
        senderRole: "child",
        audienceScope: "guardians",
        state: "active",
        lat: 40.3915,
        lng: 49.8692,
        accuracyM: 20,
        note: "Help",
        recipientMemberIds: [ownerId, guardianId],
        createdAt: nowTs,
        resolvedAt: null,
        resolvedBy: null,
      });
      await assertFails(badBatch.commit());

      // Valid batch with null coords -> MUST SUCCEED
      const okBatch = writeBatch(childDb);
      okBatch.set(doc(childDb, `families/${familyId}/sosRateLimits/${childId}`), {
        memberId: childId,
        windowStartMs: Date.now(),
        count: 1,
        updatedAt: nowTs,
      });
      okBatch.set(doc(childDb, `families/${familyId}/sosEvents/sos-ok`), {
        memberId: childId,
        senderRole: "child",
        audienceScope: "guardians",
        state: "active",
        lat: null,
        lng: null,
        accuracyM: null,
        note: "Help",
        recipientMemberIds: [ownerId, guardianId],
        createdAt: nowTs,
        resolvedAt: null,
        resolvedBy: null,
      });
      okBatch.set(doc(childDb, `families/${familyId}/alerts/alert-ok`), {
        kind: "sos",
        subjectMemberId: childId,
        placeId: null,
        sosId: "sos-ok",
        checkInId: null,
        placeEventId: null,
        note: "Help",
        recipientMemberIds: [ownerId, guardianId],
        createdAt: nowTs,
      });
      okBatch.set(doc(childDb, `families/${familyId}/alerts/alert-ok/alertRecipients/${ownerId}`), {
        memberId: ownerId,
        readAt: null,
        createdAt: nowTs,
      });
      okBatch.set(
        doc(childDb, `families/${familyId}/alerts/alert-ok/alertRecipients/${guardianId}`),
        {
          memberId: guardianId,
          readAt: null,
          createdAt: nowTs,
        },
      );
      await assertSucceeds(okBatch.commit());

      // Guardian & owner can read; non-guardian adult, sibling, and outsider CANNOT
      await assertSucceeds(
        getDoc(
          doc(
            testEnv.authenticatedContext(ownerUid).firestore(),
            `families/${familyId}/sosEvents/sos-ok`,
          ),
        ),
      );
      await assertSucceeds(
        getDoc(
          doc(
            testEnv.authenticatedContext(guardianUid).firestore(),
            `families/${familyId}/sosEvents/sos-ok`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(otherAdultUid).firestore(),
            `families/${familyId}/sosEvents/sos-ok`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(teenUid).firestore(),
            `families/${familyId}/sosEvents/sos-ok`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(outsiderUid).firestore(),
            `families/${familyId}/sosEvents/sos-ok`,
          ),
        ),
      );
    });

    it("rejects 4th SOS within the same hour at the rules layer", async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `families/${familyId}/sosRateLimits/${childId}`), {
          memberId: childId,
          windowStartMs: Date.now(),
          count: 3,
          updatedAt: Timestamp.now(),
        });
      });

      const childDb = testEnv.authenticatedContext(childUid).firestore();
      const batch = writeBatch(childDb);
      batch.update(doc(childDb, `families/${familyId}/sosRateLimits/${childId}`), {
        count: 4,
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(childDb, `families/${familyId}/sosEvents/sos-4th`), {
        memberId: childId,
        senderRole: "child",
        audienceScope: "guardians",
        state: "active",
        lat: null,
        lng: null,
        accuracyM: null,
        note: "",
        recipientMemberIds: [ownerId, guardianId],
        createdAt: serverTimestamp(),
        resolvedAt: null,
        resolvedBy: null,
      });
      await assertFails(batch.commit());
    });

    it("enforces cancel (sender only) and resolve (sender/owner/guardian) rules", async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `families/${familyId}/sosEvents/sos-live`), {
          memberId: childId,
          senderRole: "child",
          audienceScope: "guardians",
          state: "active",
          lat: null,
          lng: null,
          accuracyM: null,
          note: "",
          recipientMemberIds: [ownerId, guardianId],
          createdAt: Timestamp.now(),
          resolvedAt: null,
          resolvedBy: null,
        });
      });

      // Guardian cannot cancel
      await assertFails(
        updateDoc(
          doc(
            testEnv.authenticatedContext(guardianUid).firestore(),
            `families/${familyId}/sosEvents/sos-live`,
          ),
          {
            state: "cancelled",
            resolvedAt: serverTimestamp(),
            resolvedBy: guardianId,
          },
        ),
      );

      // Non-guardian adult cannot resolve
      await assertFails(
        updateDoc(
          doc(
            testEnv.authenticatedContext(otherAdultUid).firestore(),
            `families/${familyId}/sosEvents/sos-live`,
          ),
          {
            state: "resolved",
            resolvedAt: serverTimestamp(),
            resolvedBy: otherAdultId,
          },
        ),
      );

      // Guardian CAN resolve
      await assertSucceeds(
        updateDoc(
          doc(
            testEnv.authenticatedContext(guardianUid).firestore(),
            `families/${familyId}/sosEvents/sos-live`,
          ),
          {
            state: "resolved",
            resolvedAt: serverTimestamp(),
            resolvedBy: guardianId,
          },
        ),
      );
    });

    it("blocks standalone client writes to placeEvents and alerts", async () => {
      const childDb = testEnv.authenticatedContext(childUid).firestore();
      await assertFails(
        setDoc(doc(childDb, `families/${familyId}/placeEvents/pe-direct`), {
          memberId: childId,
          placeId: "place-school",
          kind: "arrived",
          occurredAt: serverTimestamp(),
        }),
      );
      await assertFails(
        setDoc(doc(childDb, `families/${familyId}/alerts/al-direct`), {
          kind: "arrived",
          subjectMemberId: childId,
          placeId: "place-school",
          sosId: null,
          checkInId: null,
          placeEventId: "pe-direct",
          note: "School",
          recipientMemberIds: [ownerId],
          createdAt: serverTimestamp(),
        }),
      );
    });

    it("enforces emergencyInfo privacy (self, owner, and assigned guardian only)", async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `families/${familyId}/emergencyInfo/${childId}`), {
          memberId: childId,
          bloodType: "O+",
          allergies: "Peanuts",
          medications: "",
          doctor: "Dr. Ali",
          notes: "",
          phone: "+994501112233",
          updatedBy: ownerId,
          updatedAt: Timestamp.now(),
        });
      });

      await assertSucceeds(
        getDoc(
          doc(
            testEnv.authenticatedContext(childUid).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
      await assertSucceeds(
        getDoc(
          doc(
            testEnv.authenticatedContext(ownerUid).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
      await assertSucceeds(
        getDoc(
          doc(
            testEnv.authenticatedContext(guardianUid).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(otherAdultUid).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(teenUid).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(outsiderUid).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
    });
  },
);
