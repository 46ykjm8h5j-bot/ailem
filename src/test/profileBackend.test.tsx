import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AVATAR_MAX_DATA_URL_CHARS,
  AVATAR_OUTPUT_SIZE,
  PhotoPipelineError,
  computeNextAvatarVersion,
  computeSquareCoverCrop,
  encodeAvatarToJpegDataUrl,
} from "@/features/profile/photoPipeline";
import {
  buildMemberAvatarCacheKey,
  clearAllMemberAvatarCaches,
  getCachedMemberAvatar,
  setCachedMemberAvatar,
} from "@/features/profile/avatarCache";

// ---- Mock Firestore & Safety API for isolated unit tests ----

const mockDocs = new Map<string, Record<string, unknown>>();
const getDocCalls: string[] = [];
const getDocsCalls: string[] = [];
const committedBatches: Array<
  Array<{ op: "set" | "update" | "delete"; path: string; data?: Record<string, unknown> }>
> = [];
const setDocCalls: Array<{ path: string; data: Record<string, unknown> }> = [];

vi.mock("firebase/firestore", () => {
  const doc = (_db: unknown, ...segments: string[]) => ({ path: segments.join("/") });
  const collection = (_db: unknown, ...segments: string[]) => ({ path: segments.join("/") });
  const query = (target: { path: string }) => target;
  const limit = () => ({});
  const where = () => ({});
  const serverTimestamp = () => ({ __serverTimestamp: true });

  const getDoc = async (ref: { path: string }) => {
    getDocCalls.push(ref.path);
    const data = mockDocs.get(ref.path);
    return {
      id: ref.path.split("/").pop() ?? "",
      exists: () => data !== undefined,
      data: () => (data ? { ...data } : undefined),
    };
  };

  const getDocs = async (ref: { path: string }) => {
    getDocsCalls.push(ref.path);
    const prefix = `${ref.path}/`;
    const matched: Array<{ id: string; data: () => Record<string, unknown> }> = [];
    for (const [k, v] of mockDocs.entries()) {
      if (k.startsWith(prefix) && !k.slice(prefix.length).includes("/")) {
        matched.push({
          id: k.slice(prefix.length),
          data: () => ({ ...v }),
        });
      }
    }
    return { docs: matched };
  };

  const setDoc = async (ref: { path: string }, data: Record<string, unknown>) => {
    setDocCalls.push({ path: ref.path, data });
    mockDocs.set(ref.path, { ...data });
  };

  const writeBatch = () => {
    const ops: Array<{
      op: "set" | "update" | "delete";
      path: string;
      data?: Record<string, unknown>;
    }> = [];
    return {
      set: (ref: { path: string }, data: Record<string, unknown>) => {
        ops.push({ op: "set", path: ref.path, data });
      },
      update: (ref: { path: string }, data: Record<string, unknown>) => {
        ops.push({ op: "update", path: ref.path, data });
      },
      delete: (ref: { path: string }) => {
        ops.push({ op: "delete", path: ref.path });
      },
      commit: async () => {
        committedBatches.push(ops);
        for (const item of ops) {
          if (item.op === "set" && item.data) {
            mockDocs.set(item.path, { ...item.data });
          } else if (item.op === "update" && item.data) {
            const prev = mockDocs.get(item.path) ?? {};
            mockDocs.set(item.path, { ...prev, ...item.data });
          } else if (item.op === "delete") {
            mockDocs.delete(item.path);
          }
        }
      },
    };
  };

  const onSnapshot = () => () => {};

  return {
    collection,
    doc,
    getDoc,
    getDocs,
    limit,
    onSnapshot,
    query,
    serverTimestamp,
    setDoc,
    where,
    writeBatch,
  };
});

vi.mock("@/integrations/firebase/firebase", () => ({
  db: {},
  auth: { currentUser: { uid: "uid-adult", email: "tural@example.com" } },
  OperationType: {
    CREATE: "create",
    UPDATE: "update",
    DELETE: "delete",
    LIST: "list",
    GET: "get",
    WRITE: "write",
  },
  handleFirestoreError: vi.fn(),
}));

vi.mock("@/features/safety/api", () => ({
  saveEmergencyContactClient: vi.fn(async () => ({ ok: true, id: "ec_new_1" })),
  deleteEmergencyContactClient: vi.fn(async () => ({ ok: true })),
}));

import {
  canReadMemberPhone,
  canWriteMemberPhone,
  createFirebaseProfileRepository,
  normalizeStickerKey,
} from "@/features/profile/firebaseRepository";
import { MemberAvatar } from "@/features/profile/MemberAvatar";

const VALID_JPEG = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAg=";
const VALID_JPEG_V2 = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/UPDATED=";

describe("Stage 2: Photo pipeline, avatar cache, useMemberAvatar, and FirebaseProfileRepository", () => {
  beforeEach(() => {
    mockDocs.clear();
    getDocCalls.length = 0;
    getDocsCalls.length = 0;
    committedBatches.length = 0;
    setDocCalls.length = 0;
    clearAllMemberAvatarCaches();
  });

  afterEach(() => {
    cleanup();
    clearAllMemberAvatarCaches();
  });

  // ---- 1. Photo pipeline ----

  it("computes centered square crops for landscape, portrait, and square images", () => {
    expect(computeSquareCoverCrop(1200, 800)).toEqual({ sx: 200, sy: 0, sSize: 800 });
    expect(computeSquareCoverCrop(600, 1000)).toEqual({ sx: 0, sy: 200, sSize: 600 });
    expect(computeSquareCoverCrop(512, 512)).toEqual({ sx: 0, sy: 0, sSize: 512 });
    expect(() => computeSquareCoverCrop(0, 500)).toThrow(PhotoPipelineError);
  });

  it("encodes a 256x256 JPEG, strips EXIF via canvas redraw, and steps down quality to <= 100k chars", async () => {
    const drawImage = vi.fn();
    const fillRect = vi.fn();
    const attemptedQualities: number[] = [];

    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        fillStyle: "",
        imageSmoothingEnabled: false,
        imageSmoothingQuality: "low",
        fillRect,
        drawImage,
      }),
      toDataURL: (_mime: string, quality: number) => {
        attemptedQualities.push(quality);
        // Simulate large output at high quality, compact output once quality <= 0.70
        if (quality > 0.7) {
          return "data:image/jpeg;base64," + "A".repeat(AVATAR_MAX_DATA_URL_CHARS + 500);
        }
        return VALID_JPEG;
      },
    } as unknown as HTMLCanvasElement;

    const blob = new Blob(["raw-image"], { type: "image/png" });
    const result = await encodeAvatarToJpegDataUrl(blob, {
      createCanvas: () => fakeCanvas,
      decodeImage: async () => ({
        source: {} as CanvasImageSource,
        width: 1000,
        height: 600,
      }),
    });

    expect(result.width).toBe(AVATAR_OUTPUT_SIZE);
    expect(result.dataUrl).toBe(VALID_JPEG);
    expect(result.quality).toBe(0.7);
    expect(attemptedQualities).toEqual([0.85, 0.78, 0.7]);
    expect(fillRect).toHaveBeenCalledWith(0, 0, 256, 256);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 200, 0, 600, 600, 0, 0, 256, 256);
  });

  it("rejects non-image blobs and photos that remain over the 100k char limit at minimum quality", async () => {
    const textBlob = new Blob(["hello"], { type: "text/plain" });
    await expect(encodeAvatarToJpegDataUrl(textBlob)).rejects.toMatchObject({
      code: "invalid_image_type",
    });

    const alwaysTooBigCanvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        fillStyle: "",
        imageSmoothingEnabled: false,
        fillRect: vi.fn(),
        drawImage: vi.fn(),
      }),
      toDataURL: () => "data:image/jpeg;base64," + "X".repeat(AVATAR_MAX_DATA_URL_CHARS + 10),
    } as unknown as HTMLCanvasElement;

    const imgBlob = new Blob(["huge"], { type: "image/jpeg" });
    await expect(
      encodeAvatarToJpegDataUrl(imgBlob, {
        createCanvas: () => alwaysTooBigCanvas,
        decodeImage: async () => ({ source: {} as CanvasImageSource, width: 400, height: 400 }),
      }),
    ).rejects.toMatchObject({ code: "too_large" });
  });

  it("computes stale-cache-safe avatar versions (timestamp on create, +1 on update, strictly larger on recreate)", () => {
    const t1 = 1_765_600_000_000;
    // First upload (create): Math.floor(Date.now() / 1000)
    expect(computeNextAvatarVersion(null, t1)).toBe(1_765_600_000);
    // Update (doc exists): exact +1
    expect(computeNextAvatarVersion(1_765_600_000, t1 + 60_000)).toBe(1_765_600_001);
    // Delete then re-create in same second: strictly > lastKnownVersion
    expect(computeNextAvatarVersion(null, t1, 1_765_600_001)).toBe(1_765_600_002);
    // Delete then re-create later: uses fresh timestamp
    expect(computeNextAvatarVersion(null, t1 + 120_000, 1_765_600_001)).toBe(1_765_600_120);
  });

  // ---- 2. useMemberAvatar + cache + MemberAvatar ----

  it("lazily fetches memberAvatars via getDoc, deduplicates concurrent mounts, caches, and evicts stale versions", async () => {
    const familyId = "fam-1";
    const memberId = "m-1";
    const v1 = 1_765_600_000;
    const v2 = 1_765_600_001;

    mockDocs.set(`families/${familyId}/memberAvatars/${memberId}`, {
      memberId,
      dataUrl: VALID_JPEG,
      width: 256,
      version: v1,
    });

    // Render TWO MemberAvatar instances concurrently for the same member + version
    const { rerender } = render(
      <div>
        <MemberAvatar
          name="Leyla"
          familyId={familyId}
          memberId={memberId}
          avatar={{ kind: "photo", photoVersion: v1 }}
        />
        <MemberAvatar
          name="Leyla"
          familyId={familyId}
          memberId={memberId}
          avatar={{ kind: "photo", photoVersion: v1 }}
        />
      </div>,
    );

    await waitFor(() => {
      const imgs = screen.getAllByAltText("Leyla");
      expect(imgs).toHaveLength(2);
      expect(imgs[0]?.getAttribute("src")).toBe(VALID_JPEG);
    });

    // Only ONE getDoc call and ZERO list (getDocs) calls
    expect(getDocCalls).toEqual([`families/${familyId}/memberAvatars/${memberId}`]);
    expect(getDocsCalls).toHaveLength(0);
    expect(getCachedMemberAvatar(familyId, memberId, v1)).toBe(VALID_JPEG);

    // Update Firestore doc to v2 and bump photoVersion -> fetches v2 and evicts v1 from localStorage
    mockDocs.set(`families/${familyId}/memberAvatars/${memberId}`, {
      memberId,
      dataUrl: VALID_JPEG_V2,
      width: 256,
      version: v2,
    });

    rerender(
      <MemberAvatar
        name="Leyla"
        familyId={familyId}
        memberId={memberId}
        avatar={{ kind: "photo", photoVersion: v2 }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByAltText("Leyla").getAttribute("src")).toBe(VALID_JPEG_V2);
    });
    expect(getCachedMemberAvatar(familyId, memberId, v2)).toBe(VALID_JPEG_V2);
    expect(
      window.localStorage.getItem(buildMemberAvatarCacheKey(familyId, memberId, v1)),
    ).toBeNull();
  });

  it("does zero Firestore reads for initials/sticker avatars and falls back cleanly on QuotaExceededError", () => {
    render(
      <MemberAvatar
        name="Tural"
        familyId="fam-1"
        memberId="m-2"
        avatar={{ kind: "initials", color: "sky" }}
      />,
    );
    expect(getDocCalls).toHaveLength(0);
    expect(getDocsCalls).toHaveLength(0);

    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Quota exceeded", "QuotaExceededError");
    });
    expect(() => setCachedMemberAvatar("fam-1", "m-2", 1_765_600_000, VALID_JPEG)).not.toThrow();
    // Still available from memory cache even when localStorage is full
    expect(getCachedMemberAvatar("fam-1", "m-2", 1_765_600_000)).toBe(VALID_JPEG);
    setItemSpy.mockRestore();
  });

  // ---- 3. FirebaseProfileRepository atomic writes & privacy ----

  it("uploads photo atomically (timestamp on create, +1 on update) and deletes atomically on removeAvatar", async () => {
    const familyId = "fam-1";
    const memberId = "m-adult";
    const userId = "uid-adult";
    const fixedNow = 1_765_600_500_000;

    mockDocs.set(`profiles/${userId}`, {
      id: userId,
      display_name: "Tural",
      language: "az",
      birthday: "1990-01-01",
    });
    mockDocs.set(`families/${familyId}`, { id: familyId, name: "Mammadov" });
    mockDocs.set(`families/${familyId}/members/${memberId}`, {
      id: memberId,
      family_id: familyId,
      user_id: userId,
      display_name: "Tural",
      role: "adult",
      status: "active",
      map_color: "sky",
    });

    const repo = createFirebaseProfileRepository({
      userId,
      familyId,
      memberId,
      now: () => fixedNow,
      encodePhoto: async () => ({ dataUrl: VALID_JPEG, width: 256, byteEstimate: 42 }),
    });

    expect(repo.isPersistent()).toBe(true);
    await repo.getMyProfile();

    // 1. First photo upload -> create with timestamp version
    const blob = new Blob(["jpg"], { type: "image/jpeg" });
    const afterCreate = await repo.setAvatar({ kind: "photo", blob });
    const expectedV1 = Math.floor(fixedNow / 1000);

    expect(afterCreate.avatar).toMatchObject({
      kind: "photo",
      photoVersion: expectedV1,
      blobUrl: VALID_JPEG,
    });
    expect(committedBatches[0]).toEqual([
      {
        op: "set",
        path: `families/${familyId}/memberAvatars/${memberId}`,
        data: {
          memberId,
          dataUrl: VALID_JPEG,
          width: 256,
          version: expectedV1,
          updatedAt: { __serverTimestamp: true },
        },
      },
      {
        op: "update",
        path: `families/${familyId}/members/${memberId}`,
        data: {
          avatar: { kind: "photo", color: "sky", photo_version: expectedV1 },
          updated_at: { __serverTimestamp: true },
        },
      },
    ]);

    // 2. Second photo upload -> update with exact v1 + 1
    const afterUpdate = await repo.setAvatar({ kind: "photo", blob });
    expect(afterUpdate.avatar).toMatchObject({
      kind: "photo",
      photoVersion: expectedV1 + 1,
    });
    expect(committedBatches[1]?.[0]?.data?.["version"]).toBe(expectedV1 + 1);
    expect(committedBatches[1]?.[1]?.data?.["avatar"]).toEqual({
      kind: "photo",
      color: "sky",
      photo_version: expectedV1 + 1,
    });

    // 3. Remove avatar -> atomically switches member.avatar to initials AND deletes memberAvatars doc
    const afterRemove = await repo.removeAvatar();
    expect(afterRemove.avatar).toEqual({ kind: "initials", color: "sky" });
    expect(committedBatches[2]).toEqual([
      {
        op: "update",
        path: `families/${familyId}/members/${memberId}`,
        data: {
          avatar: { kind: "initials", color: "sky" },
          updated_at: { __serverTimestamp: true },
        },
      },
      {
        op: "delete",
        path: `families/${familyId}/memberAvatars/${memberId}`,
      },
    ]);
    expect(getCachedMemberAvatar(familyId, memberId, expectedV1 + 1)).toBeNull();
  });

  it("switching to sticker with a stale cache still deletes the avatar document", async () => {
    const familyId = "fam-stale";
    const memberId = "m-stale";
    const userId = "uid-adult";
    const existingPhotoVersion = 1_765_600_777;

    // Seed Firestore with an active photo avatar AND populate the local cache,
    // then construct a brand-new repo (simulating stale in-memory lastKnownAvatarKind === "initials")
    mockDocs.set(`profiles/${userId}`, { id: userId, display_name: "Tural", language: "az" });
    mockDocs.set(`families/${familyId}/members/${memberId}`, {
      id: memberId,
      family_id: familyId,
      user_id: userId,
      display_name: "Tural",
      role: "adult",
      status: "active",
      avatar: { kind: "photo", color: "forest", photo_version: existingPhotoVersion },
    });
    mockDocs.set(`families/${familyId}/memberAvatars/${memberId}`, {
      memberId,
      dataUrl: VALID_JPEG,
      width: 256,
      version: existingPhotoVersion,
    });
    setCachedMemberAvatar(familyId, memberId, existingPhotoVersion, VALID_JPEG);

    // Do NOT call getMyProfile() first so lastKnownAvatarKind remains stale ("initials")
    const freshRepo = createFirebaseProfileRepository({ userId, familyId, memberId });
    const updated = await freshRepo.setAvatar({
      kind: "sticker",
      sticker: "heart",
      color: "mint",
    });

    expect(updated.avatar).toEqual({ kind: "sticker", sticker: "heart", color: "mint" });
    expect(committedBatches[0]).toEqual([
      {
        op: "update",
        path: `families/${familyId}/members/${memberId}`,
        data: {
          avatar: { kind: "sticker", sticker: "heart", color: "mint" },
          updated_at: { __serverTimestamp: true },
        },
      },
      {
        op: "delete",
        path: `families/${familyId}/memberAvatars/${memberId}`,
      },
    ]);
    expect(mockDocs.has(`families/${familyId}/memberAvatars/${memberId}`)).toBe(false);
    expect(getCachedMemberAvatar(familyId, memberId, existingPhotoVersion)).toBeNull();
  });

  it("normalizes legacy sticker key 'medal' to 'well_done' and writes only allowed profile fields", async () => {
    expect(normalizeStickerKey("medal")).toBe("well_done");
    expect(normalizeStickerKey("unknown_key")).toBe("heart");

    const familyId = "fam-1";
    const memberId = "m-adult";
    const userId = "uid-adult";

    mockDocs.set(`profiles/${userId}`, { id: userId, display_name: "Tural", language: "az" });
    mockDocs.set(`families/${familyId}/members/${memberId}`, {
      id: memberId,
      family_id: familyId,
      user_id: userId,
      display_name: "Tural",
      role: "adult",
      status: "active",
    });

    const repo = createFirebaseProfileRepository({ userId, familyId, memberId });
    await repo.setAvatar({ kind: "sticker", sticker: "medal", color: "mint" });
    expect(committedBatches[0]?.[0]?.data?.["avatar"]).toEqual({
      kind: "sticker",
      sticker: "well_done",
      color: "mint",
    });
    expect(committedBatches[0]?.[1]).toEqual({
      op: "delete",
      path: `families/${familyId}/memberAvatars/${memberId}`,
    });

    await repo.updateMyProfile({
      nickname: "A".repeat(30),
      aboutMe: "B".repeat(100),
      mapColor: "coral",
      phone: "+994 50 111 22 33",
      role: "owner", // Must NEVER be written to members doc
    });

    const updateBatch = committedBatches[1]!;
    const memberPatch = updateBatch.find(
      (op) => op.path === `families/${familyId}/members/${memberId}`,
    )?.data;
    expect(memberPatch).toEqual({
      nickname: "A".repeat(20),
      about: "B".repeat(80),
      map_color: "coral",
      updated_at: { __serverTimestamp: true },
    });
    expect(memberPatch).not.toHaveProperty("role");
    expect(memberPatch).not.toHaveProperty("status");
    expect(memberPatch).not.toHaveProperty("user_id");

    const contactPatch = updateBatch.find(
      (op) => op.path === `families/${familyId}/memberContacts/${memberId}`,
    )?.data;
    expect(contactPatch).toEqual({
      memberId,
      phone: "+994 50 111 22 33",
      updatedAt: { __serverTimestamp: true },
    });
  });

  it("enforces child/teen memberContacts privacy in listFamilyMembers (never lists contacts or reads peer child/teen phones)", async () => {
    const familyId = "fam-1";
    mockDocs.set(`families/${familyId}/members/m-owner`, {
      id: "m-owner",
      display_name: "Farid",
      role: "owner",
      status: "active",
    });
    mockDocs.set(`families/${familyId}/members/m-child1`, {
      id: "m-child1",
      display_name: "Ayan",
      role: "child",
      status: "active",
    });
    mockDocs.set(`families/${familyId}/members/m-child2`, {
      id: "m-child2",
      display_name: "Murad",
      role: "child",
      status: "active",
    });
    mockDocs.set(`families/${familyId}/memberContacts/m-owner`, {
      memberId: "m-owner",
      phone: "+994 50 111 22 33",
    });
    mockDocs.set(`families/${familyId}/memberContacts/m-child1`, {
      memberId: "m-child1",
      phone: "+994 50 333 44 55",
    });
    mockDocs.set(`families/${familyId}/memberContacts/m-child2`, {
      memberId: "m-child2",
      phone: "+994 50 444 55 66",
    });

    const childRepo = createFirebaseProfileRepository({
      userId: "uid-child1",
      familyId,
      memberId: "m-child1",
    });

    const members = await childRepo.listFamilyMembers();

    // Child NEVER calls getDocs on memberContacts or memberAvatars
    expect(getDocsCalls).toEqual([`families/${familyId}/members`]);
    // Child NEVER even requests m-child2's memberContacts doc
    expect(getDocCalls).toContain(`families/${familyId}/memberContacts/m-owner`);
    expect(getDocCalls).toContain(`families/${familyId}/memberContacts/m-child1`);
    expect(getDocCalls).not.toContain(`families/${familyId}/memberContacts/m-child2`);

    const byId = new Map(members.map((m) => [m.id, m]));
    expect(byId.get("m-owner")?.phone).toBe("+994 50 111 22 33");
    expect(byId.get("m-child1")?.phone).toBe("+994 50 333 44 55");
    expect(byId.get("m-child2")?.phone).toBeUndefined();

    // Verify helper mirrors Firestore rules accurately
    expect(
      canReadMemberPhone({
        viewerRole: "child",
        viewerMemberId: "m-child1",
        targetRole: "child",
        targetMemberId: "m-child2",
      }),
    ).toBe(false);
    expect(
      canWriteMemberPhone({
        viewerRole: "adult",
        viewerMemberId: "m-adult",
        targetMemberId: "m-child1",
        guardianChildIds: [],
      }),
    ).toBe(false);
    expect(
      canWriteMemberPhone({
        viewerRole: "adult",
        viewerMemberId: "m-guardian",
        targetMemberId: "m-child1",
        guardianChildIds: ["m-child1"],
      }),
    ).toBe(true);
  });

  it("ensures Stage 2 real profile backend files never import sampleData", () => {
    for (const rel of [
      "src/features/profile/firebaseRepository.ts",
      "src/features/profile/photoPipeline.ts",
      "src/features/profile/avatarCache.ts",
      "src/features/profile/useMemberAvatar.ts",
    ]) {
      const content = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(content).not.toContain("sampleData");
    }
  });
});
