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
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from "firebase/firestore";

const hasEmulator = Boolean(process.env["FIRESTORE_EMULATOR_HOST"]);

const SAMPLE_JPEG_DATA_URL = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQg=";

describe.skipIf(!hasEmulator)("Profile Firestore Rules (Firebase Emulator)", () => {
  let testEnv: RulesTestEnvironment;

  const familyId = "fam-profile";
  const ownerUid = "uid-owner";
  const guardianUid = "uid-guardian";
  const adultUid = "uid-adult";
  const child1Uid = "uid-child1";
  const child2Uid = "uid-child2";
  const teenUid = "uid-teen";
  const outsiderUid = "uid-outsider";

  const ownerMemberId = "m-owner";
  const guardianMemberId = "m-guardian";
  const adultMemberId = "m-adult";
  const child1MemberId = "m-child1";
  const child2MemberId = "m-child2";
  const teenMemberId = "m-teen";

  beforeAll(async () => {
    const rules = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
    const [host, portStr] = (process.env["FIRESTORE_EMULATOR_HOST"] ?? "127.0.0.1:8080").split(":");
    testEnv = await initializeTestEnvironment({
      projectId: "ailem-profile-rules-test",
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

      const roster: Array<[string, string, "owner" | "adult" | "teen" | "child", string]> = [
        [ownerUid, ownerMemberId, "owner", "Farid"],
        [guardianUid, guardianMemberId, "adult", "Leyla"],
        [adultUid, adultMemberId, "adult", "Tural"],
        [child1Uid, child1MemberId, "child", "Ayan"],
        [child2Uid, child2MemberId, "child", "Murad"],
        [teenUid, teenMemberId, "teen", "Nigar"],
      ];

      for (const [uid, memberId, role, displayName] of roster) {
        await setDoc(doc(db, `families/${familyId}/memberByUid/${uid}`), {
          user_id: uid,
          family_id: familyId,
          member_id: memberId,
          role,
          status: "active",
          updated_at: now,
        });

        // Legacy member document shape without nickname, about, map_color, or avatar
        await setDoc(doc(db, `families/${familyId}/members/${memberId}`), {
          id: memberId,
          family_id: familyId,
          user_id: uid,
          display_name: displayName,
          role,
          status: "active",
          relationship: null,
          joined_at: now,
          created_at: now,
          updated_at: now,
        });
      }

      // Guardian assignment: guardianMemberId is guardian of child1MemberId only
      await setDoc(
        doc(db, `families/${familyId}/guardians/${guardianMemberId}_${child1MemberId}`),
        {
          id: `${guardianMemberId}_${child1MemberId}`,
          family_id: familyId,
          guardian_member_id: guardianMemberId,
          child_member_id: child1MemberId,
          assigned_by: ownerUid,
          created_at: now,
        },
      );

      // Seed existing contacts
      await setDoc(doc(db, `families/${familyId}/memberContacts/${ownerMemberId}`), {
        memberId: ownerMemberId,
        phone: "+994 50 111 22 33",
        updatedAt: now,
      });
      await setDoc(doc(db, `families/${familyId}/memberContacts/${adultMemberId}`), {
        memberId: adultMemberId,
        phone: "+994 55 222 33 44",
        updatedAt: now,
      });
      await setDoc(doc(db, `families/${familyId}/memberContacts/${child1MemberId}`), {
        memberId: child1MemberId,
        phone: "+994 50 333 44 55",
        updatedAt: now,
      });
      await setDoc(doc(db, `families/${familyId}/memberContacts/${child2MemberId}`), {
        memberId: child2MemberId,
        phone: "+994 50 444 55 66",
        updatedAt: now,
      });
      await setDoc(doc(db, `families/${familyId}/memberContacts/${teenMemberId}`), {
        memberId: teenMemberId,
        phone: "+994 50 555 66 77",
        updatedAt: now,
      });
    });
  });

  const authed = (uid: string) =>
    testEnv.authenticatedContext(uid, { email_verified: true }).firestore();

  // ---- 1. Member profile field rules ----

  it("1. allows a member to update own nickname, about, map_color, and sticker avatar", async () => {
    const db = authed(child1Uid);
    await assertSucceeds(
      updateDoc(doc(db, `families/${familyId}/members/${child1MemberId}`), {
        nickname: "Ayka",
        about: "At school until 15:00",
        map_color: "sky",
        avatar: {
          kind: "sticker",
          sticker: "heart",
          color: "mint",
        },
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("2. keeps old member documents without the new fields valid on update", async () => {
    const db = authed(adultUid);
    await assertSucceeds(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        display_name: "Tural M.",
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("3. denies another member (including owner) from updating someone else's profile fields", async () => {
    const ownerDb = authed(ownerUid);
    await assertFails(
      updateDoc(doc(ownerDb, `families/${familyId}/members/${adultMemberId}`), {
        nickname: "Hijacked",
        updated_at: serverTimestamp(),
      }),
    );

    const adultDb = authed(adultUid);
    await assertFails(
      updateDoc(doc(adultDb, `families/${familyId}/members/${child1MemberId}`), {
        about: "Not yours",
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("4. denies self-update attempting to change role, status, user_id, or relationship", async () => {
    const db = authed(child1Uid);

    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${child1MemberId}`), {
        nickname: "Boss",
        role: "owner",
        updated_at: serverTimestamp(),
      }),
    );

    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${child1MemberId}`), {
        nickname: "Gone",
        status: "invited",
        updated_at: serverTimestamp(),
      }),
    );

    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${child1MemberId}`), {
        nickname: "Spoof",
        user_id: ownerUid,
        updated_at: serverTimestamp(),
      }),
    );

    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${child1MemberId}`), {
        nickname: "Rel",
        relationship: "Owner",
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("5. denies unknown avatar kind", async () => {
    const db = authed(adultUid);
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        avatar: { kind: "emoji", color: "mint" },
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("6. denies unknown sticker key", async () => {
    const db = authed(adultUid);
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        avatar: { kind: "sticker", sticker: "medal", color: "mint" },
        updated_at: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        avatar: { kind: "sticker", sticker: "unicorn", color: "mint" },
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("7. denies bad colour on map_color and avatar.color", async () => {
    const db = authed(adultUid);
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        map_color: "purple",
        updated_at: serverTimestamp(),
      }),
    );
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        avatar: { kind: "initials", color: "purple" },
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("8. denies too-long nickname (> 20 chars)", async () => {
    const db = authed(adultUid);
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        nickname: "A".repeat(21),
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("9. denies too-long about (> 80 chars)", async () => {
    const db = authed(adultUid);
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        about: "B".repeat(81),
        updated_at: serverTimestamp(),
      }),
    );
  });

  // ---- 2. memberAvatars + atomic batch coupling + stale-cache versioning ----

  it("10. denies setting avatar.kind == photo without matching memberAvatars write in the same batch", async () => {
    const db = authed(adultUid);
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        avatar: { kind: "photo", photo_version: Math.floor(Date.now() / 1000) },
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("11. allows creating memberAvatars with a timestamp version coupled with members.avatar and later editing nickname", async () => {
    const db = authed(adultUid);
    const v1 = Math.floor(Date.now() / 1000);

    const batch = writeBatch(db);
    batch.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: v1,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: v1 },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(batch.commit());

    // Subsequent unrelated nickname edit succeeds without touching memberAvatars
    await assertSucceeds(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        nickname: "Turik",
        updated_at: serverTimestamp(),
      }),
    );

    // Another family member can get the avatar document directly
    const childDb = authed(child1Uid);
    await assertSucceeds(
      getDoc(doc(childDb, `families/${familyId}/memberAvatars/${adultMemberId}`)),
    );
  });

  it("12. allows updating memberAvatars with previous version + 1 coupled with members.avatar", async () => {
    const db = authed(adultUid);
    const v1 = Math.floor(Date.now() / 1000);

    const createBatch = writeBatch(db);
    createBatch.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: v1,
      updatedAt: serverTimestamp(),
    });
    createBatch.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: v1 },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(createBatch.commit());

    const updateBatch = writeBatch(db);
    updateBatch.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: v1 + 1,
      updatedAt: serverTimestamp(),
    });
    updateBatch.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: v1 + 1 },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(updateBatch.commit());
  });

  it("13. denies updating memberAvatars with version + 2", async () => {
    const db = authed(adultUid);
    const v1 = Math.floor(Date.now() / 1000);

    const createBatch = writeBatch(db);
    createBatch.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: v1,
      updatedAt: serverTimestamp(),
    });
    createBatch.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: v1 },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(createBatch.commit());

    const skipBatch = writeBatch(db);
    skipBatch.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: v1 + 2,
      updatedAt: serverTimestamp(),
    });
    skipBatch.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: v1 + 2 },
      updated_at: serverTimestamp(),
    });
    await assertFails(skipBatch.commit());
  });

  it("14. denies deleting memberAvatars while keeping avatar.kind == photo", async () => {
    const db = authed(adultUid);
    const v1 = Math.floor(Date.now() / 1000);

    const createBatch = writeBatch(db);
    createBatch.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: v1,
      updatedAt: serverTimestamp(),
    });
    createBatch.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: v1 },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(createBatch.commit());

    await assertFails(deleteDoc(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`)));
  });

  it("15. allows deleting memberAvatars with avatar switch and then re-creating with a larger timestamp version", async () => {
    const db = authed(adultUid);
    const v1 = Math.floor(Date.now() / 1000);

    const createBatch = writeBatch(db);
    createBatch.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: v1,
      updatedAt: serverTimestamp(),
    });
    createBatch.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: v1 },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(createBatch.commit());

    // Delete avatar + switch member away from photo atomically
    const deleteBatch = writeBatch(db);
    deleteBatch.delete(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`));
    deleteBatch.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "initials", color: "forest" },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(deleteBatch.commit());

    // Re-create with a larger version (e.g. later timestamp so stale cache cannot collide)
    const vLater = v1 + 60;
    const recreateBatch = writeBatch(db);
    recreateBatch.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: vLater,
      updatedAt: serverTimestamp(),
    });
    recreateBatch.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: vLater },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(recreateBatch.commit());
  });

  it("16. denies another member from writing my memberAvatars document", async () => {
    const ownerDb = authed(ownerUid);
    await assertFails(
      setDoc(doc(ownerDb, `families/${familyId}/memberAvatars/${adultMemberId}`), {
        memberId: adultMemberId,
        dataUrl: SAMPLE_JPEG_DATA_URL,
        width: 256,
        version: Math.floor(Date.now() / 1000),
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("17. denies wrong dataUrl prefix on memberAvatars (PNG / SVG / HTTPS)", async () => {
    const adultDb = authed(adultUid);
    const v1 = Math.floor(Date.now() / 1000);

    for (const badUrl of [
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      "https://example.com/avatar.jpg",
    ]) {
      const batch = writeBatch(adultDb);
      batch.set(doc(adultDb, `families/${familyId}/memberAvatars/${adultMemberId}`), {
        memberId: adultMemberId,
        dataUrl: badUrl,
        width: 256,
        version: v1,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(adultDb, `families/${familyId}/members/${adultMemberId}`), {
        avatar: { kind: "photo", photo_version: v1 },
        updated_at: serverTimestamp(),
      });
      await assertFails(batch.commit());
    }
  });

  it("18. denies oversize dataUrl (> 120000 chars) on memberAvatars", async () => {
    const adultDb = authed(adultUid);
    const v1 = Math.floor(Date.now() / 1000);
    const oversized = "data:image/jpeg;base64," + "A".repeat(120000);

    const batch = writeBatch(adultDb);
    batch.set(doc(adultDb, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: oversized,
      width: 256,
      version: v1,
      updatedAt: serverTimestamp(),
    });
    batch.update(doc(adultDb, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: v1 },
      updated_at: serverTimestamp(),
    });
    await assertFails(batch.commit());
  });

  it("19. denies list on memberAvatars for every member role", async () => {
    const ownerDb = authed(ownerUid);
    const childDb = authed(child1Uid);
    await assertFails(getDocs(collection(ownerDb, `families/${familyId}/memberAvatars`)));
    await assertFails(getDocs(collection(childDb, `families/${familyId}/memberAvatars`)));
  });

  // ---- 3. memberContacts privacy, existence & write rules ----

  it("20. allows child to read own and adult/owner phones, but denies reading another child's or teen's phone", async () => {
    const child1Db = authed(child1Uid);

    await assertSucceeds(
      getDoc(doc(child1Db, `families/${familyId}/memberContacts/${child1MemberId}`)),
    );
    await assertSucceeds(
      getDoc(doc(child1Db, `families/${familyId}/memberContacts/${ownerMemberId}`)),
    );
    await assertSucceeds(
      getDoc(doc(child1Db, `families/${familyId}/memberContacts/${adultMemberId}`)),
    );

    await assertFails(
      getDoc(doc(child1Db, `families/${familyId}/memberContacts/${child2MemberId}`)),
    );
    await assertFails(getDoc(doc(child1Db, `families/${familyId}/memberContacts/${teenMemberId}`)));
  });

  it("21. denies non-adult list on memberContacts, and allows adult/owner get and list", async () => {
    const child1Db = authed(child1Uid);
    const teenDb = authed(teenUid);
    await assertFails(getDocs(collection(child1Db, `families/${familyId}/memberContacts`)));
    await assertFails(getDocs(collection(teenDb, `families/${familyId}/memberContacts`)));

    const adultDb = authed(adultUid);
    await assertSucceeds(
      getDoc(doc(adultDb, `families/${familyId}/memberContacts/${child1MemberId}`)),
    );
    await assertSucceeds(getDocs(collection(adultDb, `families/${familyId}/memberContacts`)));
  });

  it("22. allows self, family owner, and assigned guardian to write memberContacts (and rejects bad phone format)", async () => {
    const guardianDb = authed(guardianUid);
    await assertSucceeds(
      setDoc(doc(guardianDb, `families/${familyId}/memberContacts/${child1MemberId}`), {
        memberId: child1MemberId,
        phone: "+994 50 999 88 77",
        updatedAt: serverTimestamp(),
      }),
    );

    const ownerDb = authed(ownerUid);
    await assertSucceeds(
      setDoc(doc(ownerDb, `families/${familyId}/memberContacts/${child2MemberId}`), {
        memberId: child2MemberId,
        phone: null,
        updatedAt: serverTimestamp(),
      }),
    );

    const child1Db = authed(child1Uid);
    await assertSucceeds(
      setDoc(doc(child1Db, `families/${familyId}/memberContacts/${child1MemberId}`), {
        memberId: child1MemberId,
        phone: "+994 51 123 45 67",
        updatedAt: serverTimestamp(),
      }),
    );
    await assertFails(
      setDoc(doc(child1Db, `families/${familyId}/memberContacts/${child1MemberId}`), {
        memberId: child1MemberId,
        phone: "not-a-phone!!!",
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("23. denies non-guardian adult (and unassigned guardian) from writing a child's phone", async () => {
    const adultDb = authed(adultUid);
    await assertFails(
      setDoc(doc(adultDb, `families/${familyId}/memberContacts/${child1MemberId}`), {
        memberId: child1MemberId,
        phone: "+994 50 777 66 55",
        updatedAt: serverTimestamp(),
      }),
    );

    const guardianDb = authed(guardianUid);
    await assertFails(
      setDoc(doc(guardianDb, `families/${familyId}/memberContacts/${child2MemberId}`), {
        memberId: child2MemberId,
        phone: "+994 50 777 66 55",
        updatedAt: serverTimestamp(),
      }),
    );
  });

  it("24. denies memberContacts create/update when target member document does not exist in the same family", async () => {
    const ownerDb = authed(ownerUid);
    await assertFails(
      setDoc(doc(ownerDb, `families/${familyId}/memberContacts/nonexistent-member`), {
        memberId: "nonexistent-member",
        phone: "+994 50 111 22 33",
        updatedAt: serverTimestamp(),
      }),
    );
  });

  // ---- 4. Outsider isolation ----

  it("25. denies outsider reads, writes, and lists across members, memberAvatars, and memberContacts", async () => {
    const outsiderDb = authed(outsiderUid);

    await assertFails(getDoc(doc(outsiderDb, `families/${familyId}/members/${ownerMemberId}`)));
    await assertFails(
      updateDoc(doc(outsiderDb, `families/${familyId}/members/${ownerMemberId}`), {
        nickname: "Intruder",
        updated_at: serverTimestamp(),
      }),
    );
    await assertFails(
      getDoc(doc(outsiderDb, `families/${familyId}/memberAvatars/${ownerMemberId}`)),
    );
    await assertFails(getDocs(collection(outsiderDb, `families/${familyId}/memberAvatars`)));
    await assertFails(
      getDoc(doc(outsiderDb, `families/${familyId}/memberContacts/${ownerMemberId}`)),
    );
    await assertFails(getDocs(collection(outsiderDb, `families/${familyId}/memberContacts`)));
    await assertFails(
      setDoc(doc(outsiderDb, `families/${familyId}/memberContacts/${ownerMemberId}`), {
        memberId: ownerMemberId,
        phone: "+994 50 000 00 00",
        updatedAt: serverTimestamp(),
      }),
    );
  });
});
