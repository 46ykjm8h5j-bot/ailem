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
  collection,
  query,
  where,
  getDocs,
  deleteDoc,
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
          assigned_by: ownerUid,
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
      const childDb = testEnv.authenticatedContext(childUid, { email_verified: true }).firestore();
      const nowTs = serverTimestamp();

      // Attempt with coordinates while sharing is OFF -> MUST FAIL
      const badBatch = writeBatch(childDb);
      badBatch.set(doc(childDb, `families/${familyId}/sosRateLimits/${childId}`), {
        memberId: childId,
        windowStart: nowTs,
        lastSosId: "sos-bad",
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
        windowStart: nowTs,
        lastSosId: "sos-ok",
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
      });
      okBatch.set(
        doc(childDb, `families/${familyId}/alerts/alert-ok/alertRecipients/${guardianId}`),
        {
          memberId: guardianId,
          readAt: null,
        },
      );
      okBatch.set(doc(childDb, "families/fam1/auditLog/soslog"), {
        id: "soslog",
        family_id: familyId,
        actor_user_id: childUid,
        actor_member_id: childId,
        action: "sos_triggered",
        source: "safety",
        target_type: "sos_event",
        target_id: "sos-ok",
        detail: "sos_no_location",
        created_at: nowTs,
      });
      await assertSucceeds(okBatch.commit());
      await assertSucceeds(
        getDocs(
          query(
            collection(client(guardianUid), base + "alerts"),
            where("recipientMemberIds", "array-contains", guardianId),
            where("kind", "==", "sos"),
            where("subjectMemberId", "==", childId),
          ),
        ),
      );
      await assertSucceeds(
        getDocs(
          query(
            collection(client(teenUid), base + "alerts"),
            where("recipientMemberIds", "array-contains", teenId),
            where("kind", "in", ["arrived", "left", "checked_in"]),
          ),
        ),
      );

      // Guardian & owner can read; non-guardian adult, sibling, and outsider CANNOT
      await assertSucceeds(
        getDoc(
          doc(
            testEnv.authenticatedContext(ownerUid, { email_verified: true }).firestore(),
            `families/${familyId}/sosEvents/sos-ok`,
          ),
        ),
      );
      await assertSucceeds(
        getDoc(
          doc(
            testEnv.authenticatedContext(guardianUid, { email_verified: true }).firestore(),
            `families/${familyId}/sosEvents/sos-ok`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(otherAdultUid, { email_verified: true }).firestore(),
            `families/${familyId}/sosEvents/sos-ok`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(teenUid, { email_verified: true }).firestore(),
            `families/${familyId}/sosEvents/sos-ok`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(outsiderUid, { email_verified: true }).firestore(),
            `families/${familyId}/sosEvents/sos-ok`,
          ),
        ),
      );
    });

    const client = (uid: string) =>
      testEnv.authenticatedContext(uid, { email_verified: true }).firestore();
    const base = "families/fam1/";
    async function seedEvent(ids = [ownerId, guardianId]) {
      await testEnv.withSecurityRulesDisabled((ctx) =>
        setDoc(doc(ctx.firestore(), base + "sosEvents/live"), {
          memberId: childId,
          senderRole: "child",
          audienceScope: "guardians",
          state: "active",
          lat: null,
          lng: null,
          accuracyM: null,
          note: "",
          recipientMemberIds: ids,
          createdAt: Timestamp.now(),
          resolvedAt: null,
          resolvedBy: null,
        }),
      );
    }
    function ack(uid: string, id: string) {
      return setDoc(doc(client(uid), base + "sosReceipts/live_" + id), {
        sosId: "live",
        memberId: id,
        sosMemberId: childId,
        seenAt: serverTimestamp(),
      });
    }
    it("allows only a listed current recipient to acknowledge once, sender can read and cancel", async () => {
      await seedEvent([guardianId, otherAdultId]);
      const db = client(guardianUid);
      await assertSucceeds(
        getDocs(
          query(
            collection(db, base + "sosEvents"),
            where("recipientMemberIds", "array-contains", guardianId),
            where("memberId", "==", childId),
            where("lat", "==", null),
            where("state", "==", "active"),
          ),
        ),
      );
      await assertFails(getDoc(doc(client(ownerUid), base + "sosEvents/live")));
      await assertFails(ack(ownerUid, ownerId));
      await assertFails(ack(otherAdultUid, otherAdultId));
      await assertFails(ack(teenUid, guardianId));
      await assertFails(ack(childUid, childId));
      await assertSucceeds(ack(guardianUid, guardianId));
      await assertSucceeds(
        getDocs(
          query(
            collection(client(childUid), base + "sosReceipts"),
            where("sosMemberId", "==", childId),
            where("sosId", "==", "live"),
          ),
        ),
      );
      await assertSucceeds(
        getDocs(
          query(
            collection(client(guardianUid), base + "sosReceipts"),
            where("memberId", "==", guardianId),
            where("sosId", "==", "live"),
          ),
        ),
      );
      await assertFails(ack(guardianUid, guardianId));
      const receipts = base + "sosReceipts/live_" + guardianId;
      await assertSucceeds(getDoc(doc(client(childUid), receipts)));
      await assertFails(getDoc(doc(client(otherAdultUid), receipts)));
      await assertSucceeds(
        updateDoc(doc(client(childUid), base + "sosEvents/live"), {
          state: "cancelled",
          resolvedAt: serverTimestamp(),
          resolvedBy: childId,
        }),
      );
      await assertFails(
        updateDoc(doc(db, base + "sosEvents/live"), {
          state: "resolved",
          resolvedAt: serverTimestamp(),
          resolvedBy: guardianId,
        }),
      );
    });
    it("sender can resolve and closed SOS cannot be acknowledged", async () => {
      await seedEvent();
      await assertSucceeds(
        updateDoc(doc(client(childUid), base + "sosEvents/live"), {
          state: "resolved",
          resolvedAt: serverTimestamp(),
          resolvedBy: childId,
        }),
      );
      await assertFails(ack(ownerUid, ownerId));
    });
    it("revoked guardian loses access to SOS, alerts and health records", async () => {
      await seedEvent();
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        await setDoc(doc(db, base + "alerts/live"), {
          kind: "sos",
          subjectMemberId: childId,
          recipientMemberIds: [guardianId],
        });
        await setDoc(doc(db, base + "emergencyInfo/" + childId), { memberId: childId });
        await deleteDoc(doc(db, base + "guardians/" + guardianId + "_" + childId));
      });
      for (const path of ["sosEvents/live", "alerts/live", "emergencyInfo/" + childId])
        await assertFails(getDoc(doc(client(guardianUid), base + path)));
      await assertFails(ack(guardianUid, guardianId));
    });
    it("denies owner self-assignment, including the guardian index and legacy finance links", async () => {
      const db = client(ownerUid);
      const id = ownerId + "_" + childId;
      const pair = {
        id,
        family_id: familyId,
        guardian_member_id: ownerId,
        child_member_id: childId,
        assigned_by: ownerUid,
        created_at: serverTimestamp(),
      };
      await assertFails(setDoc(doc(db, base + "guardians/" + id), pair));
      await assertFails(
        setDoc(doc(db, base + "guardianByMember/" + ownerId), {
          family_id: familyId,
          member_id: ownerId,
          updated_at: serverTimestamp(),
        }),
      );
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        const admin = ctx.firestore();
        await setDoc(doc(admin, base + "guardians/" + id), pair);
        await setDoc(doc(admin, base + "moneyAccounts/" + childId), { spendMinor: 1 });
      });
      await assertFails(getDoc(doc(db, base + "moneyAccounts/" + childId)));
      await assertSucceeds(
        setDoc(doc(db, base + "guardians/" + otherAdultId + "_" + teenId), {
          ...pair,
          id: otherAdultId + "_" + teenId,
          guardian_member_id: otherAdultId,
          child_member_id: teenId,
        }),
      );
    });
    it("accepts a fresh audience-matched adult fix only, rejects substitution, staleness and unverified users", async () => {
      const now = Timestamp.now();
      async function seed(age: number) {
        await testEnv.withSecurityRulesDisabled(async (ctx) => {
          const db = ctx.firestore();
          await setDoc(doc(db, base + "locationSettings/" + guardianId), {
            state: "sharing",
            user_id: guardianUid,
            audience: "adults",
            updated_at: Timestamp.fromMillis(now.toMillis() - 600000),
          });
          await setDoc(doc(db, base + "memberLocations/" + guardianId), {
            lat: 40,
            lng: 49,
            accuracy_m: 10,
            user_id: guardianUid,
            audience: "adults",
            updated_at: Timestamp.fromMillis(now.toMillis() - age),
          });
        });
      }
      function send(db: ReturnType<typeof client>, lat: number) {
        const batch = writeBatch(db);
        batch.set(doc(db, base + "sosEvents/adult"), {
          memberId: guardianId,
          senderRole: "adult",
          audienceScope: "adults",
          state: "active",
          lat,
          lng: 49,
          accuracyM: 10,
          note: "",
          recipientMemberIds: [ownerId],
          createdAt: serverTimestamp(),
          resolvedAt: null,
          resolvedBy: null,
        });
        batch.set(doc(db, base + "sosRateLimits/" + guardianId), {
          memberId: guardianId,
          windowStart: serverTimestamp(),
          updatedAt: serverTimestamp(),
          count: 1,
          lastSosId: "adult",
        });
        batch.set(doc(db, base + "alerts/alt"), {
          kind: "sos",
          subjectMemberId: guardianId,
          placeId: null,
          sosId: "adult",
          checkInId: null,
          placeEventId: null,
          note: "",
          recipientMemberIds: [ownerId],
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, base + "alerts/alt/alertRecipients/" + ownerId), {
          memberId: ownerId,
          readAt: null,
        });
        batch.set(doc(db, base + "auditLog/soslog"), {
          id: "soslog",
          family_id: familyId,
          actor_user_id: guardianUid,
          actor_member_id: guardianId,
          action: "sos_triggered",
          source: "safety",
          target_type: "sos_event",
          target_id: "adult",
          detail: "sos_with_location",
          created_at: serverTimestamp(),
        });
        return batch.commit();
      }
      await seed(360000);
      await assertFails(send(client(guardianUid), 40));
      await seed(0);
      await assertFails(send(client(guardianUid), 42));
      await assertFails(
        send(testEnv.authenticatedContext(guardianUid, { email_verified: false }).firestore(), 40),
      );
      await assertSucceeds(send(client(guardianUid), 40));
    });
    it("rejects 4th SOS within the same hour at the rules layer", async () => {
      await testEnv.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `families/${familyId}/sosRateLimits/${childId}`), {
          memberId: childId,
          windowStart: Timestamp.now(),
          lastSosId: "sos-3",
          count: 3,
          updatedAt: Timestamp.now(),
        });
      });

      const childDb = testEnv.authenticatedContext(childUid, { email_verified: true }).firestore();
      const batch = writeBatch(childDb);
      batch.update(doc(childDb, `families/${familyId}/sosRateLimits/${childId}`), {
        count: 4,
        lastSosId: "sos-4th",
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
            testEnv.authenticatedContext(guardianUid, { email_verified: true }).firestore(),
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
            testEnv.authenticatedContext(otherAdultUid, { email_verified: true }).firestore(),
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
            testEnv.authenticatedContext(guardianUid, { email_verified: true }).firestore(),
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
      const childDb = testEnv.authenticatedContext(childUid, { email_verified: true }).firestore();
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
            testEnv.authenticatedContext(childUid, { email_verified: true }).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
      await assertSucceeds(
        getDoc(
          doc(
            testEnv.authenticatedContext(ownerUid, { email_verified: true }).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
      await assertSucceeds(
        getDoc(
          doc(
            testEnv.authenticatedContext(guardianUid, { email_verified: true }).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(otherAdultUid, { email_verified: true }).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(teenUid, { email_verified: true }).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
      await assertFails(
        getDoc(
          doc(
            testEnv.authenticatedContext(outsiderUid, { email_verified: true }).firestore(),
            `families/${familyId}/emergencyInfo/${childId}`,
          ),
        ),
      );
    });
  },
);
