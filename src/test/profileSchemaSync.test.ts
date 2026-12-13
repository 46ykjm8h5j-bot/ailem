import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { STICKER_SVG } from "@/features/stickers/ailemStickers";

const EXPECTED_COLORS = ["mint", "sky", "coral", "amber", "forest", "rose"];

describe("Profile Firestore schema sync (rules, blueprint, stickers)", () => {
  const rulesText = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
  const blueprint = JSON.parse(
    readFileSync(resolve(process.cwd(), "firebase-blueprint.json"), "utf8"),
  ) as {
    entities: Record<string, { properties?: Record<string, unknown>; required?: string[] }>;
    firestore: Record<string, { schema: { $ref: string } }>;
  };

  it("keeps all 25 sticker keys in sync across ailemStickers.ts, firestore.rules, and firebase-blueprint.json", () => {
    const stickerKeys = Object.keys(STICKER_SVG).sort();
    expect(stickerKeys).toHaveLength(25);

    const rulesMatch = rulesText.match(
      /function isValidStickerKey\(val\)\s*\{\s*return val in \[([\s\S]*?)\];/,
    );
    expect(rulesMatch).not.toBeNull();
    const rulesStickerKeys = Array.from(rulesMatch![1].matchAll(/'([a-z_]+)'/g))
      .map((m) => m[1])
      .sort();
    expect(rulesStickerKeys).toEqual(stickerKeys);

    const avatarProp = blueprint.entities.FamilyMember?.properties?.avatar as
      { properties?: { sticker?: { enum?: string[] } } } | undefined;
    const blueprintStickerKeys = [...(avatarProp?.properties?.sticker?.enum ?? [])].sort();
    expect(blueprintStickerKeys).toEqual(stickerKeys);
  });

  it("keeps the 6 map/avatar colors in sync across firestore.rules and firebase-blueprint.json", () => {
    const rulesMatch = rulesText.match(
      /function isValidMapColor\(val\)\s*\{\s*return val in \[([\s\S]*?)\];/,
    );
    expect(rulesMatch).not.toBeNull();
    const rulesColors = Array.from(rulesMatch![1].matchAll(/'([a-z]+)'/g)).map((m) => m[1]);
    expect(rulesColors).toEqual(EXPECTED_COLORS);

    const mapColorProp = blueprint.entities.FamilyMember?.properties?.map_color as
      { enum?: string[] } | undefined;
    expect(mapColorProp?.enum).toEqual(EXPECTED_COLORS);

    const avatarProp = blueprint.entities.FamilyMember?.properties?.avatar as
      { properties?: { color?: { enum?: string[] } } } | undefined;
    expect(avatarProp?.properties?.color?.enum).toEqual(EXPECTED_COLORS);
  });

  it("keeps optional FamilyMember fields optional and registers memberAvatars and memberContacts collections", () => {
    const required = blueprint.entities.FamilyMember?.required ?? [];
    for (const optField of ["nickname", "about", "map_color", "avatar"]) {
      expect(required).not.toContain(optField);
      expect(blueprint.entities.FamilyMember?.properties).toHaveProperty(optField);
    }

    expect(blueprint.entities.MemberAvatar).toBeDefined();
    expect(blueprint.entities.MemberContact).toBeDefined();
    expect(blueprint.firestore["/families/{familyId}/memberAvatars/{memberId}"]?.schema.$ref).toBe(
      "#/entities/MemberAvatar",
    );
    expect(blueprint.firestore["/families/{familyId}/memberContacts/{memberId}"]?.schema.$ref).toBe(
      "#/entities/MemberContact",
    );
    expect(rulesText).toContain("match /memberAvatars/{memberId}");
    expect(rulesText).toContain("match /memberContacts/{memberId}");
    expect(rulesText).toContain("avatar.photo_version <= 4000000000");
    expect(rulesText).toContain("data.version <= 4000000000");
    expect(rulesText).toContain("exists(memberDocPath(familyId, memberId))");

    const avatarProp = blueprint.entities.FamilyMember?.properties?.avatar as
      { properties?: { photo_version?: { maximum?: number } } } | undefined;
    expect(avatarProp?.properties?.photo_version?.maximum).toBe(4_000_000_000);

    const memberAvatarVersion = blueprint.entities.MemberAvatar?.properties?.version as
      { maximum?: number } | undefined;
    expect(memberAvatarVersion?.maximum).toBe(4_000_000_000);
  });
});
