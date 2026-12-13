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

        // Deliberately seed legacy member shape (no nickname, about, map_color, avatar)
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

  // ---- 1. Member profile field updates ----

  it("allows a member to update own nickname, about, map_color, and sticker avatar", async () => {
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

  it("keeps legacy member documents valid when updating only display_name", async () => {
    const db = authed(adultUid);
    await assertSucceeds(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        display_name: "Tural M.",
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("denies another member (even owner) from editing someone else's profile fields", async () => {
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

  it("denies self-update that attempts to change role, status, user_id, or relationship", async () => {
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

  it("denies invalid avatar kind, unknown sticker key, bad color, and oversize nickname/about", async () => {
    const db = authed(adultUid);

    // Unknown avatar kind
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        avatar: { kind: "emoji", color: "mint" },
        updated_at: serverTimestamp(),
      }),
    );

    // Unknown sticker key (e.g. legacy 'medal' or arbitrary key)
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        avatar: { kind: "sticker", sticker: "medal", color: "mint" },
        updated_at: serverTimestamp(),
      }),
    );

    // Bad color (e.g. purple)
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

    // Nickname > 20 chars
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        nickname: "A".repeat(21),
        updated_at: serverTimestamp(),
      }),
    );

    // About > 80 chars
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        about: "B".repeat(81),
        updated_at: serverTimestamp(),
      }),
    );
  });

  // ---- 2. memberAvatars + atomic batch coupling ----

  it("denies setting avatar.kind == photo without a matching memberAvatars write in the same batch", async () => {
    const db = authed(adultUid);
    await assertFails(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        avatar: { kind: "photo", photo_version: 1 },
        updated_at: serverTimestamp(),
      }),
    );
  });

  it("allows coupled batch writing memberAvatars + member.avatar (kind == photo), then incrementing version by 1", async () => {
    const db = authed(adultUid);

    // Create v1 atomically
    const batch1 = writeBatch(db);
    batch1.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: 1,
      updatedAt: serverTimestamp(),
    });
    batch1.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: 1 },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(batch1.commit());

    // Subsequent unrelated profile edit (nickname) succeeds without re-uploading photo
    await assertSucceeds(
      updateDoc(doc(db, `families/${familyId}/members/${adultMemberId}`), {
        nickname: "Turik",
        updated_at: serverTimestamp(),
      }),
    );

    // Another family member can get (not list) the avatar
    const childDb = authed(child1Uid);
    await assertSucceeds(
      getDoc(doc(childDb, `families/${familyId}/memberAvatars/${adultMemberId}`)),
    );
    await assertFails(getDocs(collection(childDb, `families/${familyId}/memberAvatars`)));

    // Update to v2 atomically (version + 1)
    const batch2 = writeBatch(db);
    batch2.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: 2,
      updatedAt: serverTimestamp(),
    });
    batch2.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: 2 },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(batch2.commit());

    // Skipping version (2 -> 4) is denied
    const batchSkip = writeBatch(db);
    batchSkip.set(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: SAMPLE_JPEG_DATA_URL,
      width: 256,
      version: 4,
      updatedAt: serverTimestamp(),
    });
    batchSkip.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: 4 },
      updated_at: serverTimestamp(),
    });
    await assertFails(batchSkip.commit());

    // Deleting memberAvatars without switching avatar.kind away from photo is denied
    await assertFails(deleteDoc(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`)));

    // Removing photo atomically (delete avatar doc + switch avatar.kind to initials) succeeds
    const batchRemove = writeBatch(db);
    batchRemove.delete(doc(db, `families/${familyId}/memberAvatars/${adultMemberId}`));
    batchRemove.update(doc(db, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "initials", color: "forest" },
      updated_at: serverTimestamp(),
    });
    await assertSucceeds(batchRemove.commit());
  });

  it("denies another member writing memberAvatars, oversize dataUrl (>120000), wrong prefix, and list", async () => {
    const ownerDb = authed(ownerUid);
    // Owner trying to write adult's avatar
    await assertFails(
      setDoc(doc(ownerDb, `families/${familyId}/memberAvatars/${adultMemberId}`), {
        memberId: adultMemberId,
        dataUrl: SAMPLE_JPEG_DATA_URL,
        width: 256,
        version: 1,
        updatedAt: serverTimestamp(),
      }),
    );

    // Owner trying to list memberAvatars -> denied for everyone
    await assertFails(getDocs(collection(ownerDb, `families/${familyId}/memberAvatars`)));

    const adultDb = authed(adultUid);
    // Oversize dataUrl (> 120000 chars)
    const oversized = "data:image/jpeg;base64," + "A".repeat(120000);
    const batchOversize = writeBatch(adultDb);
    batchOversize.set(doc(adultDb, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: oversized,
      width: 256,
      version: 1,
      updatedAt: serverTimestamp(),
    });
    batchOversize.update(doc(adultDb, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: 1 },
      updated_at: serverTimestamp(),
    });
    await assertFails(batchOversize.commit());

    // Wrong prefix (PNG instead of JPEG)
    const batchPng = writeBatch(adultDb);
    batchPng.set(doc(adultDb, `families/${familyId}/memberAvatars/${adultMemberId}`), {
      memberId: adultMemberId,
      dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==",
      width: 256,
      version: 1,
      updatedAt: serverTimestamp(),
    });
    batchPng.update(doc(adultDb, `families/${familyId}/members/${adultMemberId}`), {
      avatar: { kind: "photo", photo_version: 1 },
      updated_at: serverTimestamp(),
    });
    await assertFails(batchPng.commit());
  });

  // ---- 3. memberContacts privacy & write rules ----

  it("allows child to read own phone and adult/owner phones, but denies reading another child's or teen's phone", async () => {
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

    // Non-adult cannot list memberContacts
    await assertFails(getDocs(collection(child1Db, `families/${familyId}/memberContacts`)));
    const teenDb = authed(teenUid);
    await assertFails(getDocs(collection(teenDb, `families/${familyId}/memberContacts`)));
  });

  it("allows adults and owner to read and list all memberContacts", async () => {
    const adultDb = authed(adultUid);
    await assertSucceeds(
      getDoc(doc(adultDb, `families/${familyId}/memberContacts/${child1MemberId}`)),
    );
    await assertSucceeds(getDocs(collection(adultDb, `families/${familyId}/memberContacts`)));
  });

  it("allows self, owner, and assigned guardian to write phone, but denies non-guardian adult", async () => {
    // Guardian writes assigned child1's phone -> allowed
    const guardianDb = authed(guardianUid);
    await assertSucceeds(
      setDoc(doc(guardianDb, `families/${familyId}/memberContacts/${child1MemberId}`), {
        memberId: child1MemberId,
        phone: "+994 50 999 88 77",
        updatedAt: serverTimestamp(),
      }),
    );

    // Guardian writes unassigned child2's phone -> denied
    await assertFails(
      setDoc(doc(guardianDb, `families/${familyId}/memberContacts/${child2MemberId}`), {
        memberId: child2MemberId,
        phone: "+994 50 999 88 77",
        updatedAt: serverTimestamp(),
      }),
    );

    // Non-guardian adult writes child1's phone -> denied
    const adultDb = authed(adultUid);
    await assertFails(
      setDoc(doc(adultDb, `families/${familyId}/memberContacts/${child1MemberId}`), {
        memberId: child1MemberId,
        phone: "+994 50 777 66 55",
        updatedAt: serverTimestamp(),
      }),
    );

    // Owner writes any member's phone (including clearing to null) -> allowed
    const ownerDb = authed(ownerUid);
    await assertSucceeds(
      setDoc(doc(ownerDb, `families/${familyId}/memberContacts/${child2MemberId}`), {
        memberId: child2MemberId,
        phone: null,
        updatedAt: serverTimestamp(),
      }),
    );

    // Member writes own phone -> allowed, invalid phone format -> denied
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

  // ---- 4. Outsider denied everywhere ----

  it("denies outsider reads and writes across members, memberAvatars, and memberContacts", async () => {
    const outsiderDb = authed(outsiderUid);

    await assertFails(getDoc(doc(outsiderDb, `families/${familyId}/members/${ownerMemberId}`)));
    await assertFails(
      getDoc(doc(outsiderDb, `families/${familyId}/memberAvatars/${ownerMemberId}`)),
    );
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
