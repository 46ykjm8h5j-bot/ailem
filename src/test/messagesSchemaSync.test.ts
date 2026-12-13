import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { STICKER_SVG } from "@/features/stickers/ailemStickers";

const EXPECTED_REACTIONS = ["heart", "hug", "thank_you", "well_done", "celebrate", "boo"];

describe("Messaging Firestore schema sync (rules, blueprint, types, stickers)", () => {
  const rulesText = readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8");
  const typesText = readFileSync(
    resolve(process.cwd(), "src/integrations/firebase/types.ts"),
    "utf8",
  );
  const blueprint = JSON.parse(
    readFileSync(resolve(process.cwd(), "firebase-blueprint.json"), "utf8"),
  ) as {
    entities: Record<string, { properties?: Record<string, unknown>; required?: string[] }>;
    firestore: Record<string, { schema: { $ref: string } }>;
  };

  it("keeps all 25 sticker keys in sync across ailemStickers.ts, firestore.rules, and ThreadMessage blueprint", () => {
    const stickerKeys = Object.keys(STICKER_SVG).sort();
    expect(stickerKeys).toHaveLength(25);

    const rulesMatch = rulesText.match(
      /function isValidStickerKey\(val\)\s*\{\s*return val in \[([\s\S]*?)\];/,
    );
    expect(rulesMatch?.[1]).toBeDefined();
    const rulesStickerKeys = Array.from((rulesMatch?.[1] ?? "").matchAll(/'([a-z_]+)'/g))
      .map((m) => m[1] ?? "")
      .sort();
    expect(rulesStickerKeys).toEqual(stickerKeys);

    const stickerProp = blueprint.entities["ThreadMessage"]?.properties?.["sticker"] as
      { enum?: string[] } | undefined;
    const blueprintStickerKeys = [...(stickerProp?.enum ?? [])].sort();
    expect(blueprintStickerKeys).toEqual(stickerKeys);
  });

  it("keeps all 6 reaction keys in sync across firestore.rules and types.ts", () => {
    const rulesMatch = rulesText.match(
      /function isValidReactionKey\(val\)\s*\{\s*return val in \[([\s\S]*?)\];/,
    );
    expect(rulesMatch?.[1]).toBeDefined();
    const rulesReactions = Array.from((rulesMatch?.[1] ?? "").matchAll(/'([a-z_]+)'/g)).map(
      (m) => m[1] ?? "",
    );
    expect(rulesReactions).toEqual(EXPECTED_REACTIONS);

    const typeMatch = typesText.match(/export type MessageReactionKey\s*=([\s\S]*?);/);
    expect(typeMatch?.[1]).toBeDefined();
    const typeReactions = Array.from((typeMatch?.[1] ?? "").matchAll(/"([a-z_]+)"/g)).map(
      (m) => m[1] ?? "",
    );
    expect(typeReactions).toEqual(EXPECTED_REACTIONS);
  });

  it("registers all 5 messaging entities and collection paths in firebase-blueprint.json and firestore.rules", () => {
    const expectedEntities = [
      "FamilyThread",
      "ThreadMessage",
      "ThreadRead",
      "MessageRateLimit",
      "ThreadPref",
    ] as const;

    for (const entity of expectedEntities) {
      expect(blueprint.entities[entity]).toBeDefined();
    }

    expect(blueprint.firestore["/families/{familyId}/threads/{threadId}"]?.schema.$ref).toBe(
      "#/entities/FamilyThread",
    );
    expect(
      blueprint.firestore["/families/{familyId}/threads/{threadId}/messages/{messageId}"]?.schema
        .$ref,
    ).toBe("#/entities/ThreadMessage");
    expect(
      blueprint.firestore["/families/{familyId}/threads/{threadId}/reads/{memberId}"]?.schema.$ref,
    ).toBe("#/entities/ThreadRead");
    expect(
      blueprint.firestore["/families/{familyId}/messageRateLimits/{memberId}"]?.schema.$ref,
    ).toBe("#/entities/MessageRateLimit");
    expect(blueprint.firestore["/families/{familyId}/threadPrefs/{prefId}"]?.schema.$ref).toBe(
      "#/entities/ThreadPref",
    );

    expect(rulesText).toContain("match /threads/{threadId}");
    expect(rulesText).toContain("match /messages/{messageId}");
    expect(rulesText).toContain("match /reads/{memberId}");
    expect(rulesText).toContain("match /messageRateLimits/{memberId}");
    expect(rulesText).toContain("match /threadPrefs/{prefId}");
  });

  it("enforces core messaging security invariants in firestore.rules", () => {
    expect(rulesText).toContain("function canDirectMessage(familyId, fromMemberId, toMemberId)");
    expect(rulesText).toContain("fromRole == 'child' && (toRole in ['owner', 'adult'])");
    expect(rulesText).toContain("duration.value(700, 'ms')");
    expect(rulesText).toContain("duration.value(24, 'h')");
    expect(rulesText).toContain("request.resource.data.count <= 500");
    expect(rulesText).toContain("isReqString(data.text, 1, 2000)");
    expect(rulesText).toContain("isMessageCoupledWithThread(");
    expect(rulesText).toContain("isMessageCoupledWithRateLimit(");
    expect(rulesText).toContain("isThreadCoupledWithNewMessage(");
    expect(rulesText).toContain("canModerateFamilyChildMessage(");
  });

  it("keeps MessageRateLimit fields exact (no extra keys) in blueprint, rules, and types", () => {
    const rateLimitFields = [
      "memberId",
      "windowStart",
      "count",
      "lastMessageId",
      "lastSentAt",
      "updatedAt",
    ];
    expect(blueprint.entities["MessageRateLimit"]?.required).toEqual(rateLimitFields);
    expect(Object.keys(blueprint.entities["MessageRateLimit"]?.properties ?? {})).toEqual(
      rateLimitFields,
    );
    expect(rulesText).toContain(
      "data.keys().hasOnly(['memberId', 'windowStart', 'count', 'lastMessageId', 'lastSentAt', 'updatedAt'])",
    );
    expect(typesText).toContain("export interface MessageRateLimitRow");
  });
});
