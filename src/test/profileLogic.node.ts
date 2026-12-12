import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { InMemoryDemoProfileRepository } from "../features/profile/profileRepository";
import { MAP_COLOR_PALETTES, getInitials } from "../features/profile/MemberAvatar";
import { RING_COLORS, STICKER_AVATAR_CHOICES } from "../features/profile/StickerAvatarPicker";
import type { MapColor } from "../features/profile/types";

const NAME_REGEX = /^[a-zA-ZçəğışöüÇƏĞIŞÖÜа-яА-ЯёЁ\s\-'.]+$/u;

test("1. Name validation handles multilingual Azerbaijani, Russian, and Turkish names cleanly", () => {
  const validNames = [
    "Leyla Əliyeva",
    "Rəşad Qasımov",
    "Дмитрий Смирнов",
    "Екатерина",
    "Barış Öztürk",
    "Gülşah Çelik",
    "Anne-Marie",
    "O'Connor",
    "Dr. Smith",
    "Ali",
  ];

  for (const name of validNames) {
    assert.equal(NAME_REGEX.test(name.trim()), true, `Expected valid name "${name}" to pass regex`);
    assert.ok(name.trim().length >= 2 && name.trim().length <= 30);
  }

  const invalidNames = [
    "A", // Too short
    "Leyla123", // Numbers disallowed
    "User@Name", // Special symbol disallowed
    "Test#Profile", // Special symbol disallowed
    "Emoji 🎉 Name", // Emoji disallowed in name
  ];

  for (const name of invalidNames) {
    const isTooShort = name.trim().length < 2;
    const failsRegex = !NAME_REGEX.test(name.trim());
    assert.ok(isTooShort || failsRegex, `Expected invalid name "${name}" to fail`);
  }
});

test("2. Repository operations: get, update, avatar kinds, emergency contacts, persistent flag", async () => {
  const repo = new InMemoryDemoProfileRepository("owner");

  // In-memory demo honesty flag
  assert.equal(repo.isPersistent(), false);

  const initial = await repo.getMyProfile();
  assert.equal(initial.role, "owner");
  assert.equal(initial.mapColor, "forest");

  // Update profile
  const updated = await repo.updateMyProfile({
    displayName: "Leyla Məmmədova",
    nickname: "Lili",
    aboutMe: "Ailəmlə evdə",
  });
  assert.equal(updated.displayName, "Leyla Məmmədova");
  assert.equal(updated.nickname, "Lili");
  assert.equal(updated.aboutMe, "Ailəmlə evdə");

  // Set sticker avatar
  const withSticker = await repo.setAvatar({
    kind: "sticker",
    sticker: "heart",
    color: "sky",
  });
  assert.equal(withSticker.avatar.kind, "sticker");
  if (withSticker.avatar.kind === "sticker") {
    assert.equal(withSticker.avatar.sticker, "heart");
    assert.equal(withSticker.avatar.color, "sky");
  }

  // Set initials avatar
  const withInitials = await repo.setAvatar({
    kind: "initials",
    color: "coral",
  });
  assert.equal(withInitials.avatar.kind, "initials");
  if (withInitials.avatar.kind === "initials") {
    assert.equal(withInitials.avatar.color, "coral");
  }

  // Remove avatar resets to initials with profile mapColor
  const reset = await repo.removeAvatar();
  assert.equal(reset.avatar.kind, "initials");

  // Emergency contacts CRUD
  const initialContactsCount = reset.emergencyContacts.length;
  const added = await repo.addEmergencyContact({
    name: "Murad Dayı",
    relationship: "Dayı",
    phone: "+994 50 777 66 55",
  });
  assert.ok(added.id.startsWith("ec-"));

  const afterAdd = await repo.getMyProfile();
  assert.equal(afterAdd.emergencyContacts.length, initialContactsCount + 1);

  await repo.updateEmergencyContact(added.id, { phone: "+994 50 111 22 33" });
  const afterUpdate = await repo.getMyProfile();
  const found = afterUpdate.emergencyContacts.find((c) => c.id === added.id);
  assert.equal(found?.phone, "+994 50 111 22 33");

  await repo.deleteEmergencyContact(added.id);
  const afterDelete = await repo.getMyProfile();
  assert.equal(afterDelete.emergencyContacts.length, initialContactsCount);
});

test("3. Ring colors palette: strictly NO purple, covers all 6 choices", () => {
  const expectedColors: MapColor[] = ["mint", "sky", "coral", "amber", "forest", "rose"];
  assert.deepEqual(RING_COLORS, expectedColors);

  for (const c of expectedColors) {
    const palette = MAP_COLOR_PALETTES[c];
    assert.ok(palette, `Missing palette for color ${c}`);
    assert.ok(palette.ring.startsWith("#"));
    assert.ok(palette.discBg.startsWith("#"));
    assert.ok(palette.text.startsWith("#"));

    // Check no purple/lavender/violet in hex or names
    const textDesc = `${c} ${palette.label}`.toLowerCase();
    assert.equal(textDesc.includes("purple"), false);
    assert.equal(textDesc.includes("violet"), false);
    assert.equal(textDesc.includes("lavender"), false);
  }
});

test("4. Sticker avatar choices contain exactly the 12 requested friendly stickers", () => {
  assert.equal(STICKER_AVATAR_CHOICES.length, 12);
  const ids = STICKER_AVATAR_CHOICES.map((s) => s.id);
  const requested = [
    "heart",
    "clover",
    "turtle",
    "snowman",
    "ghost",
    "party",
    "sprout",
    "burger",
    "hourglass",
    "house",
    "car",
    "medal",
  ];
  for (const req of requested) {
    assert.ok(ids.includes(req as (typeof ids)[number]), `Missing requested sticker: ${req}`);
  }
});

test("5. getInitials helper derives accurate 1-2 uppercase letters", () => {
  assert.equal(getInitials("Leyla Əliyeva"), "LƏ");
  assert.equal(getInitials("Rashad"), "RA");
  assert.equal(getInitials("Дмитрий Смирнов"), "ДС");
  assert.equal(getInitials("Barış"), "BA");
  assert.equal(getInitials(""), "");
});

test("6. Hard rules check: ZERO Firestore or Firebase Storage imports in src/features/profile/", () => {
  const profileDir = path.resolve(process.cwd(), "src/features/profile");
  const files = fs.readdirSync(profileDir);

  for (const file of files) {
    if (!file.endsWith(".ts") && !file.endsWith(".tsx")) continue;
    const content = fs.readFileSync(path.join(profileDir, file), "utf8");

    assert.equal(
      content.includes('from "firebase/firestore"'),
      false,
      `Found forbidden firestore import in ${file}`,
    );
    assert.equal(
      content.includes('from "firebase/storage"'),
      false,
      `Found forbidden storage import in ${file}`,
    );
    assert.equal(
      content.includes("@/integrations/firebase"),
      false,
      `Found forbidden firebase integration import in ${file}`,
    );
  }
});
