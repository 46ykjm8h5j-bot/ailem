import { beforeEach, describe, expect, it, vi } from "vitest";

const firestoreMocks = vi.hoisted(() => ({
  getDoc: vi.fn(),
  setDoc: vi.fn(),
  doc: vi.fn((_db: unknown, ...segments: string[]) => segments.join("/")),
  serverTimestamp: vi.fn(() => "SERVER_TS"),
  authStateReady: vi.fn(async () => undefined),
  currentUser: { uid: "uid-1" } as { uid: string } | null,
}));

vi.mock("firebase/firestore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase/firestore")>();
  return {
    ...actual,
    doc: firestoreMocks.doc,
    getDoc: firestoreMocks.getDoc,
    setDoc: firestoreMocks.setDoc,
    serverTimestamp: firestoreMocks.serverTimestamp,
  };
});

vi.mock("@/integrations/firebase/firebase", () => ({
  auth: {
    authStateReady: firestoreMocks.authStateReady,
    get currentUser() {
      return firestoreMocks.currentUser;
    },
  },
  db: {},
  OperationType: {
    CREATE: "create",
    UPDATE: "update",
    DELETE: "delete",
    LIST: "list",
    GET: "get",
    WRITE: "write",
  },
  handleFirestoreError: (err: unknown) => {
    throw err;
  },
  tsToIso: () => null,
  tsToIsoRequired: () => "2026-01-01T00:00:00Z",
}));

const { organizerAction } = await import("@/features/organizer/functions");

const id = "11111111-1111-4111-8111-111111111111";
const valid = {
  familyId: id,
  id,
  action: "list_create" as const,
  payload: { name: "Private retry test", kind: "weekly" as const },
};

describe("organizer failures do not expose validation or identifier details", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    firestoreMocks.currentUser = { uid: "uid-1" };
    firestoreMocks.getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({ status: "active", member_id: id }),
    });
    firestoreMocks.setDoc.mockResolvedValue(undefined);
  });

  it.each([
    null,
    {},
    { ...valid, id: "invalid" },
    { ...valid, action: "invalid" },
    { ...valid, payload: { name: "" } },
  ])(
    "malformed organizer input returns generic invalid without touching Firestore",
    async (input) => {
      expect(await organizerAction(input as never)).toEqual({ ok: false, error: "invalid" });
      expect(firestoreMocks.setDoc).not.toHaveBeenCalled();
    },
  );

  it("denies non-members without writing", async () => {
    firestoreMocks.getDoc.mockResolvedValue({
      exists: () => false,
      data: () => ({}),
    });
    expect(await organizerAction(valid)).toEqual({ ok: false, error: "forbidden" });
    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();
  });

  it("confirmed saves retain the existing success envelope", async () => {
    expect(await organizerAction(valid)).toEqual({ ok: true, error: null });
    expect(firestoreMocks.setDoc).toHaveBeenCalledTimes(1);
  });
});
