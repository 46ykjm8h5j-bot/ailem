import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

type StoredDoc = Record<string, unknown>;

const mockState = vi.hoisted(() => ({
  uid: "child-uid",
  docs: new Map<string, StoredDoc>(),
  batches: [] as Array<{
    sets: Array<{ path: string; data: StoredDoc }>;
    updates: Array<{ path: string; data: StoredDoc }>;
    deletes: string[];
  }>,
  setCalls: [] as Array<{ path: string; data: StoredDoc }>,
  updateCalls: [] as Array<{ path: string; data: StoredDoc }>,
  deleteCalls: [] as string[],
}));

function makeSnap(docPath: string) {
  const data = mockState.docs.get(docPath);
  const parts = docPath.split("/");
  const id = parts[parts.length - 1] ?? "";
  return {
    id,
    exists: () => data !== undefined,
    data: () => (data ? { ...data } : undefined),
    ref: { path: docPath, id },
  };
}

vi.mock("firebase/firestore", () => {
  return {
    collection: (_db: unknown, ...segments: string[]) => ({
      path: segments.join("/"),
    }),
    doc: (_db: unknown, ...segments: string[]) => {
      if (segments.length === 0) {
        return { path: `auto/${Math.random().toString(36).slice(2, 10)}`, id: "auto-id" };
      }
      const p = segments.join("/");
      const id = segments[segments.length - 1] ?? "doc-id";
      return { path: p, id };
    },
    getDoc: vi.fn(async (ref: { path: string }) => makeSnap(ref.path)),
    getDocFromServer: vi.fn(async (ref: { path: string }) => makeSnap(ref.path)),
    getDocs: vi.fn(
      async (q: {
        path?: string;
        col?: { path: string };
        filters?: Array<{ field: string; op: string; val: unknown }>;
      }) => {
        const colPath = q.col?.path ?? q.path ?? "";
        const prefix = colPath + "/";
        const docs: Array<{
          id: string;
          exists: () => boolean;
          data: () => StoredDoc;
          ref: { path: string; id: string };
        }> = [];
        for (const [docPath, val] of mockState.docs.entries()) {
          if (!docPath.startsWith(prefix)) continue;
          const rest = docPath.slice(prefix.length);
          if (rest.includes("/")) continue;
          const filters = q.filters ?? [];
          const matches = filters.every((f) => {
            if (f.op === "==") return val[f.field] === f.val;
            if (f.op === "in" && Array.isArray(f.val)) return f.val.includes(val[f.field]);
            if (f.op === "array-contains" && Array.isArray(val[f.field])) {
              return (val[f.field] as unknown[]).includes(f.val);
            }
            return true;
          });
          if (matches) {
            docs.push({
              id: rest,
              exists: () => true,
              data: () => ({ ...val }),
              ref: { path: docPath, id: rest },
            });
          }
        }
        return { docs, empty: docs.length === 0, size: docs.length };
      },
    ),
    setDoc: vi.fn(async (ref: { path: string }, data: StoredDoc) => {
      mockState.setCalls.push({ path: ref.path, data });
      mockState.docs.set(ref.path, { ...data });
    }),
    updateDoc: vi.fn(async (ref: { path: string }, data: StoredDoc) => {
      mockState.updateCalls.push({ path: ref.path, data });
      const prev = mockState.docs.get(ref.path) ?? {};
      mockState.docs.set(ref.path, { ...prev, ...data });
    }),
    deleteDoc: vi.fn(async (ref: { path: string }) => {
      mockState.deleteCalls.push(ref.path);
      mockState.docs.delete(ref.path);
    }),
    query: (
      col: { path: string },
      ...constraints: Array<{ type: string; field?: string; op?: string; val?: unknown }>
    ) => ({
      col,
      filters: constraints.filter((c) => c.type === "where"),
    }),
    where: (field: string, op: string, val: unknown) => ({ type: "where", field, op, val }),
    orderBy: () => ({ type: "orderBy" }),
    limit: () => ({ type: "limit" }),
    deleteField: () => "__DELETE__",
    serverTimestamp: () => ({ seconds: 101, nanoseconds: 0 }),
    Timestamp: class FakeTimestamp {
      private ms: number;
      constructor(ms: number) {
        this.ms = ms;
      }
      toDate() {
        return new Date(this.ms);
      }
      toMillis() {
        return this.ms;
      }
      static fromDate(d: Date) {
        return new FakeTimestamp(d.getTime());
      }
      static fromMillis(ms: number) {
        return new FakeTimestamp(ms);
      }
    },
    writeBatch: () => {
      const batchRecord = {
        sets: [] as Array<{ path: string; data: StoredDoc }>,
        updates: [] as Array<{ path: string; data: StoredDoc }>,
        deletes: [] as string[],
      };
      return {
        set: (ref: { path: string }, data: StoredDoc) => {
          batchRecord.sets.push({ path: ref.path, data });
        },
        update: (ref: { path: string }, data: StoredDoc) => {
          batchRecord.updates.push({ path: ref.path, data });
        },
        delete: (ref: { path: string }) => {
          batchRecord.deletes.push(ref.path);
        },
        commit: async () => {
          mockState.batches.push(batchRecord);
          for (const s of batchRecord.sets) {
            mockState.docs.set(s.path, { ...s.data });
          }
          for (const u of batchRecord.updates) {
            const prev = mockState.docs.get(u.path) ?? {};
            mockState.docs.set(u.path, { ...prev, ...u.data });
          }
          for (const d of batchRecord.deletes) {
            mockState.docs.delete(d);
          }
        },
      };
    },
  };
});

vi.mock("@/integrations/firebase/firebase", () => ({
  db: {},
  auth: {
    get currentUser() {
      return mockState.uid
        ? { uid: mockState.uid, displayName: "User", email: "user@example.com" }
        : null;
    },
    authStateReady: async () => undefined,
  },
  OperationType: {
    GET: "get",
    LIST: "list",
    CREATE: "create",
    UPDATE: "update",
    DELETE: "delete",
    WRITE: "write",
  },
  handleFirestoreError: (err: unknown) => {
    throw err;
  },
  tsToIso: (v: unknown) =>
    typeof v === "string" ? v : v === "SERVER_TIME" ? "2026-12-12T10:00:00.000Z" : null,
  tsToIsoRequired: (v: unknown) => (typeof v === "string" ? v : "2026-12-12T10:00:00.000Z"),
}));

import {
  deleteSavedPlace,
  readMap,
  saveSavedPlace,
  savedPlaceSchema,
  sendLocation,
  setSharing,
} from "@/features/location/location.functions";
import { actOnFamily } from "@/features/account/functions";
import { organizerAction } from "@/features/organizer/functions";

function seedFamilyMembers() {
  mockState.docs.clear();
  mockState.batches = [];
  mockState.setCalls = [];
  mockState.updateCalls = [];
  mockState.deleteCalls = [];

  mockState.docs.set("families/fam-1", { id: "fam-1", name: "Test Family" });
  mockState.docs.set("profiles/owner-uid", {
    id: "owner-uid",
    display_name: "Owner",
    family_id: "fam-1",
  });
  mockState.docs.set("profiles/adult-uid", {
    id: "adult-uid",
    display_name: "Adult",
    family_id: "fam-1",
  });
  mockState.docs.set("profiles/child-uid", {
    id: "child-uid",
    display_name: "Child",
    family_id: "fam-1",
  });

  mockState.docs.set("families/fam-1/memberByUid/owner-uid", {
    user_id: "owner-uid",
    family_id: "fam-1",
    member_id: "owner-m",
    role: "owner",
    status: "active",
  });
  mockState.docs.set("families/fam-1/memberByUid/adult-uid", {
    user_id: "adult-uid",
    family_id: "fam-1",
    member_id: "adult-m",
    role: "adult",
    status: "active",
  });
  mockState.docs.set("families/fam-1/memberByUid/child-uid", {
    user_id: "child-uid",
    family_id: "fam-1",
    member_id: "child-m",
    role: "child",
    status: "active",
  });

  mockState.docs.set("families/fam-1/members/owner-m", {
    id: "owner-m",
    family_id: "fam-1",
    user_id: "owner-uid",
    display_name: "Owner",
    role: "owner",
    status: "active",
  });
  mockState.docs.set("families/fam-1/members/adult-m", {
    id: "adult-m",
    family_id: "fam-1",
    user_id: "adult-uid",
    display_name: "Adult",
    role: "adult",
    status: "active",
  });
  mockState.docs.set("families/fam-1/members/child-m", {
    id: "child-m",
    family_id: "fam-1",
    user_id: "child-uid",
    display_name: "Child",
    role: "child",
    status: "active",
  });
}

describe("Migration fixes verification", () => {
  beforeEach(() => {
    seedFamilyMembers();
  });

  describe("1. No Supabase references remain", () => {
    it("deleted supabase directories and removed dependencies and env vars", () => {
      const root = process.cwd();
      expect(fs.existsSync(path.join(root, "supabase"))).toBe(false);
      expect(fs.existsSync(path.join(root, "src/integrations/supabase"))).toBe(false);

      const pkg = fs.readFileSync(path.join(root, "package.json"), "utf8");
      expect(pkg.toLowerCase()).not.toContain("supabase");

      const envExample = fs.readFileSync(path.join(root, ".env.example"), "utf8");
      expect(envExample.toLowerCase()).not.toContain("supabase");
    });
  });

  describe("2. Child location sharing, own-write enforcement, and cleanup", () => {
    const grant = { seconds: 100, nanoseconds: 0 };
    const session = { seconds: 101, nanoseconds: 0 };
    beforeEach(() => {
      mockState.docs.set("families/fam-1/locationVerifications/child-m", {
        guardian_id: "adult-m",
        verified_at: grant,
      });
      mockState.docs.set("families/fam-1/locationGrants/child-m", {
        guardian_id: "adult-m",
        verified_at: grant,
        granted_at: grant,
      });
    });
    it("refuses activation without a current guardian grant", async () => {
      mockState.uid = "child-uid";
      mockState.docs.delete("families/fam-1/locationGrants/child-m");
      expect(await setSharing({ state: "sharing", grantKey: "100.0" })).toEqual({ ok: false });
    });

    it("lets a child enable sharing (defaulting audience to guardians) and write own memberLocations while sharing", async () => {
      mockState.uid = "child-uid";
      const res = await setSharing({ state: "sharing", grantKey: "100.0" });
      expect(res.ok).toBe(true);

      const setting = mockState.docs.get("families/fam-1/locationSettings/child-m");
      expect(setting).toMatchObject({
        member_id: "child-m",
        user_id: "child-uid",
        state: "sharing",
        audience: "guardians",
      });

      const sendRes = await sendLocation({
        session: "101.0",
        lat: 40.4093,
        lng: 49.8671,
        accuracy: 18,
      });
      expect(sendRes.ok).toBe(true);
      expect(mockState.docs.get("families/fam-1/memberLocations/child-m")).toMatchObject({
        member_id: "child-m",
        user_id: "child-uid",
        lat: 40.4093,
        lng: 49.8671,
        accuracy_m: 18,
      });

      const lastBatch = mockState.batches[0];
      expect(
        lastBatch?.sets.some(
          (s) =>
            s.path.startsWith("families/fam-1/auditLog/") && s.data["action"] === "sharing_changed",
        ),
      ).toBe(true);
    });

    it("rejects coordinates when sharing is off or paused, and deletes memberLocations immediately on off/paused", async () => {
      mockState.uid = "child-uid";
      await setSharing({ state: "sharing", grantKey: "100.0" });
      await sendLocation({ session: "101.0", lat: 40.4093, lng: 49.8671, accuracy: 25 });
      expect(mockState.docs.has("families/fam-1/memberLocations/child-m")).toBe(true);

      await setSharing({ state: "paused" });
      expect(mockState.docs.has("families/fam-1/memberLocations/child-m")).toBe(false);

      const whilePaused = await sendLocation({
        session: "101.0",
        lat: 40.41,
        lng: 49.87,
        accuracy: 20,
      });
      expect(whilePaused).toEqual({ ok: false });

      await setSharing({ state: "sharing", grantKey: "100.0" });
      await sendLocation({ session: "101.0", lat: 40.4093, lng: 49.8671, accuracy: 25 });
      await setSharing({ state: "off" });
      expect(mockState.docs.has("families/fam-1/memberLocations/child-m")).toBe(false);
    });

    it("rejects invalid lat, lng, and accuracy coordinates", async () => {
      mockState.uid = "child-uid";
      await setSharing({ state: "sharing", grantKey: "100.0" });
      expect(await sendLocation({ session: "101.0", lat: 95, lng: 49.8, accuracy: 15 })).toEqual({
        ok: false,
      });
      expect(await sendLocation({ session: "101.0", lat: 40.4, lng: -181, accuracy: 15 })).toEqual({
        ok: false,
      });
      expect(await sendLocation({ session: "101.0", lat: 40.4, lng: 49.8, accuracy: 0 })).toEqual({
        ok: false,
      });
      expect(
        await sendLocation({ session: "101.0", lat: 40.4, lng: 49.8, accuracy: 5001 }),
      ).toEqual({ ok: false });
    });

    it("never returns other members' locations or statuses to a child caller in readMap", async () => {
      mockState.docs.set("families/fam-1/locationSettings/owner-m", {
        member_id: "owner-m",
        family_id: "fam-1",
        user_id: "owner-uid",
        state: "sharing",
        audience: "family",
        history_enabled: false,
      });
      mockState.docs.set("families/fam-1/memberLocations/owner-m", {
        member_id: "owner-m",
        family_id: "fam-1",
        user_id: "owner-uid",
        lat: 40.4,
        lng: 49.85,
        accuracy_m: 12,
        audience: "family",
        updated_at: "SERVER_TIME",
      });
      mockState.docs.set("families/fam-1/locationSettings/child-m", {
        grant_at: grant,
        updated_at: session,
        member_id: "child-m",
        family_id: "fam-1",
        user_id: "child-uid",
        state: "sharing",
        audience: "guardians",
        history_enabled: false,
      });
      mockState.docs.set("families/fam-1/memberLocations/child-m", {
        sharing_at: session,
        member_id: "child-m",
        family_id: "fam-1",
        user_id: "child-uid",
        lat: 40.41,
        lng: 49.86,
        accuracy_m: 15,
        audience: "guardians",
        updated_at: "SERVER_TIME",
      });

      mockState.uid = "child-uid";
      const childView = await readMap();
      expect(childView.ok).toBe(true);
      if (childView.ok) {
        const ownerEntry = childView.members.find((m) => m.id === "owner-m");
        const childEntry = childView.members.find((m) => m.id === "child-m");
        expect(ownerEntry?.lat).toBeNull();
        expect(ownerEntry?.status).toBe("not_shared");
        expect(childEntry?.lat).toBe(40.41);
      }

      mockState.uid = "owner-uid";
      const ownerView = await readMap();
      expect(ownerView.ok).toBe(true);
      if (ownerView.ok) {
        expect(ownerView.members.some((m) => m.id === "owner-m" && m.lat === 40.4)).toBe(true);
      }
    });
  });

  describe("3. Child permissions on shared items & organizer actions", () => {
    const ORG_FAM_ID = "11111111-1111-4111-8111-111111111111";
    const EV_ID = "22222222-2222-4222-8222-222222222222";
    const TASK_ID = "33333333-3333-4333-8333-333333333333";
    const LIST_ID = "44444444-4444-4444-8444-444444444444";
    const ITEM_ID = "55555555-5555-4555-8555-555555555555";
    const ITEM_ID_2 = "66666666-6666-4666-8666-666666666666";

    beforeEach(() => {
      mockState.docs.set(`families/${ORG_FAM_ID}/memberByUid/child-uid`, {
        user_id: "child-uid",
        family_id: ORG_FAM_ID,
        member_id: "child-m",
        role: "child",
        status: "active",
      });
    });

    it("blocks children from editing/deleting events, skipping events, or modifying grocery lists/order", async () => {
      mockState.uid = "child-uid";

      expect(
        await organizerAction({
          familyId: ORG_FAM_ID,
          action: "event_edit",
          id: EV_ID,
          payload: {
            title: "Hack",
            description: "",
            location_text: "",
            category: "family",
            starts_at: "2026-12-12T10:00:00Z",
            ends_at: "2026-12-12T11:00:00Z",
            all_day: false,
            timezone: "Asia/Baku",
            visibility: "family",
            recurrence: null,
            followup_enabled: false,
          },
        }),
      ).toEqual({ ok: false, error: "forbidden" });

      expect(
        await organizerAction({
          familyId: ORG_FAM_ID,
          action: "event_delete",
          id: EV_ID,
          payload: {},
        }),
      ).toEqual({
        ok: false,
        error: "forbidden",
      });

      expect(
        await organizerAction({
          familyId: ORG_FAM_ID,
          action: "event_skip",
          id: EV_ID,
          payload: { date: "2026-12-12", value: true },
        }),
      ).toEqual({ ok: false, error: "forbidden" });

      expect(
        await organizerAction({
          familyId: ORG_FAM_ID,
          action: "list_create",
          id: LIST_ID,
          payload: { name: "Snacks", kind: "weekly" },
        }),
      ).toEqual({ ok: false, error: "forbidden" });

      expect(
        await organizerAction({
          familyId: ORG_FAM_ID,
          action: "list_delete",
          id: LIST_ID,
          payload: {},
        }),
      ).toEqual({ ok: false, error: "forbidden" });

      expect(
        await organizerAction({
          familyId: ORG_FAM_ID,
          action: "item_reorder",
          id: LIST_ID,
          payload: { order: [ITEM_ID, ITEM_ID_2] },
        }),
      ).toEqual({ ok: false, error: "forbidden" });
    });

    it("allows children to mark tasks done, add grocery items, and tick grocery items", async () => {
      mockState.uid = "child-uid";
      mockState.docs.set(`families/${ORG_FAM_ID}/tasks/${TASK_ID}`, {
        id: TASK_ID,
        family_id: ORG_FAM_ID,
        created_by: "owner-uid",
        title: "Clean desk",
        assigned_member_id: "child-m",
        visibility: "family",
        status: "open",
      });

      const taskRes = await organizerAction({
        familyId: ORG_FAM_ID,
        action: "task_status",
        id: TASK_ID,
        payload: { value: true },
      });
      expect(taskRes).toEqual({ ok: true, error: null });

      const addItemRes = await organizerAction({
        familyId: ORG_FAM_ID,
        action: "item_create",
        id: ITEM_ID,
        payload: {
          list_id: LIST_ID,
          name: "Apples",
          quantity: "1kg",
          note: "",
          category: "produce",
          assigned_member_id: null,
        },
      });
      expect(addItemRes).toEqual({ ok: true, error: null });

      const tickItemRes = await organizerAction({
        familyId: ORG_FAM_ID,
        action: "item_check",
        id: ITEM_ID,
        payload: { value: true },
      });
      expect(tickItemRes).toEqual({ ok: true, error: null });
    });
  });

  describe("4. Saved places validation and permissions", () => {
    it("enforces name 1-60 chars and radius 50-500 m", () => {
      expect(
        savedPlaceSchema.safeParse({
          name: "",
          kind: "home",
          lat: 40.4,
          lng: 49.8,
          radius_m: 150,
          address_text: "Baku",
        }).success,
      ).toBe(false);

      expect(
        savedPlaceSchema.safeParse({
          name: "x".repeat(61),
          kind: "home",
          lat: 40.4,
          lng: 49.8,
          radius_m: 150,
          address_text: "Baku",
        }).success,
      ).toBe(false);

      expect(
        savedPlaceSchema.safeParse({
          name: "School",
          kind: "school",
          lat: 40.4,
          lng: 49.8,
          radius_m: 49,
          address_text: "Baku",
        }).success,
      ).toBe(false);

      expect(
        savedPlaceSchema.safeParse({
          name: "School",
          kind: "school",
          lat: 40.4,
          lng: 49.8,
          radius_m: 501,
          address_text: "Baku",
        }).success,
      ).toBe(false);
    });

    it("denies saved place create/edit/delete for child and allows for adult/owner", async () => {
      mockState.uid = "child-uid";
      expect(
        await saveSavedPlace({
          name: "School",
          kind: "school",
          lat: 40.4,
          lng: 49.85,
          radius_m: 150,
          address_text: "Baku",
        }),
      ).toEqual({ ok: false, error: "forbidden" });
      expect(await deleteSavedPlace("p-1")).toEqual({ ok: false, error: "forbidden" });

      mockState.uid = "adult-uid";
      const created = await saveSavedPlace({
        name: "School",
        kind: "school",
        lat: 40.4,
        lng: 49.85,
        radius_m: 200,
        address_text: "Nizami St, Baku",
      });
      expect(created.ok).toBe(true);
      if (created.ok) {
        const deleted = await deleteSavedPlace(created.id);
        expect(deleted.ok).toBe(true);
      }
    });
  });

  describe("5. Account audit log entries", () => {
    it("logs invite_created, invite_used, role_changed (updating guardianByMember), and member_removed", async () => {
      mockState.uid = "owner-uid";
      const inv = await actOnFamily({
        action: "invite",
        familyId: "fam-1",
        name: "Grandma",
        role: "adult",
        relationship: "grandmother",
        requestId: "req-inv-1",
      });
      expect(inv.code).toBeTruthy();
      expect(
        mockState.batches.some((b) =>
          b.sets.some(
            (s) =>
              s.path.startsWith("families/fam-1/auditLog/") &&
              s.data["action"] === "invite_created",
          ),
        ),
      ).toBe(true);

      mockState.uid = "new-uid";
      mockState.docs.set("profiles/new-uid", {
        id: "new-uid",
        display_name: "Grandma",
        family_id: null,
      });
      const acc = await actOnFamily({ action: "accept", code: inv.code!, requestId: "req-acc-1" });
      expect(acc.ok).toBe(true);
      expect(
        mockState.batches.some((b) =>
          b.sets.some(
            (s) =>
              s.path.startsWith("families/fam-1/auditLog/") && s.data["action"] === "invite_used",
          ),
        ),
      ).toBe(true);

      mockState.uid = "owner-uid";
      await actOnFamily({ action: "assign", guardianId: "adult-m", childId: "child-m" });
      expect(mockState.docs.has("families/fam-1/guardianByMember/adult-m")).toBe(true);

      await actOnFamily({ action: "role", id: "child-m", role: "adult" });
      expect(mockState.docs.get("families/fam-1/members/child-m")?.["role"]).toBe("adult");
      expect(mockState.docs.has("families/fam-1/guardianByMember/adult-m")).toBe(false);
      expect(
        mockState.batches.some((b) =>
          b.sets.some(
            (s) =>
              s.path.startsWith("families/fam-1/auditLog/") && s.data["action"] === "role_changed",
          ),
        ),
      ).toBe(true);

      await actOnFamily({ action: "remove", id: "adult-m" });
      expect(
        mockState.batches.some((b) =>
          b.sets.some(
            (s) =>
              s.path.startsWith("families/fam-1/auditLog/") &&
              s.data["action"] === "member_removed",
          ),
        ),
      ).toBe(true);
    });
  });

  describe("6. Production Firestore security rules policy verification", () => {
    const rulesText = fs.readFileSync(path.join(process.cwd(), "firestore.rules"), "utf8");

    it("removes stale DRAFT_firestore.rules and maintains global deny-all baseline and verified family membership gate", () => {
      expect(fs.existsSync(path.join(process.cwd(), "DRAFT_firestore.rules"))).toBe(false);
      expect(rulesText).toMatch(/match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
      expect(rulesText).toContain("function isVerifiedUser()");
      expect(rulesText).toContain("request.auth.token.email_verified == true");
    });

    it("enforces child location read/write isolation, state == sharing, cleanup on off/paused, and coordinate bounds", () => {
      const audienceBlock = rulesText.match(/function canViewAudience[\s\S]*?\n {4}\}/)?.[0] ?? "";
      expect(audienceBlock).toContain("myMemberId(familyId) == targetMemberId");
      expect(audienceBlock).toContain("isFamilyAdult(familyId)");
      expect(audienceBlock).not.toMatch(/\|\|\s*audience\s*==\s*'family'/);

      const locSettingsBlock =
        rulesText.match(/match \/locationSettings\/\{memberId\}[\s\S]*?\n {6}\}/)?.[0] ?? "";
      expect(locSettingsBlock).toContain("resource.data.user_id == request.auth.uid");
      expect(locSettingsBlock).toContain("request.resource.data.state == 'sharing'");
      expect(locSettingsBlock).toContain(
        "!existsAfter(/databases/$(database)/documents/families/$(familyId)/memberLocations/$(memberId))",
      );

      const memberLocBlock =
        rulesText.match(/match \/memberLocations\/\{memberId\}[\s\S]*?\n {6}\}/)?.[0] ?? "";
      expect(memberLocBlock).toContain("allow create, update: if isFamilyMember(familyId)");
      expect(memberLocBlock).toContain("memberId == myMemberId(familyId)");
      expect(memberLocBlock).toContain(".data.state == 'sharing'");
      expect(memberLocBlock).toContain("resource.data.user_id == request.auth.uid");
      expect(rulesText).toContain("data.lat is number && data.lat >= -90 && data.lat <= 90");
      expect(rulesText).toContain("data.lng is number && data.lng >= -180 && data.lng <= 180");
      expect(rulesText).toContain(
        "data.accuracy_m is number && data.accuracy_m > 0 && data.accuracy_m <= 5000",
      );

      const tripsBlock = rulesText.match(/match \/trips\/\{tripId\}[\s\S]*?\n {6}\}/)?.[0] ?? "";
      expect(tripsBlock).toContain("allow create: if isFamilyMember(familyId)");
      expect(tripsBlock).toContain("request.resource.data.member_id == myMemberId(familyId)");
      expect(tripsBlock).toContain("resource.data.user_id == request.auth.uid");
    });

    it("restricts child mutations on tasks, events, and groceryLists/groceryItems", () => {
      const eventsBlock = rulesText.match(/match \/events\/\{eventId\}[\s\S]*?\n {6}\}/)?.[0] ?? "";
      expect(eventsBlock).toContain("allow delete: if isFamilyAdult(familyId)");
      expect(eventsBlock).toContain("onlyChangedFields(['skipped_dates', 'updated_at'])");
      expect(eventsBlock).toContain("onlyChangedFields(['completions', 'updated_at'])");

      const tasksBlock = rulesText.match(/match \/tasks\/\{taskId\}[\s\S]*?\n {6}\}/)?.[0] ?? "";
      expect(tasksBlock).toContain(
        "isFamilyOwner(familyId) && resource.data.visibility == 'family'",
      );
      expect(tasksBlock).toContain(
        "resource.data.get('assigned_member_id', null) == myMemberId(familyId)",
      );
      expect(tasksBlock).not.toContain("|| resource.data.visibility == 'family'");

      const listsBlock =
        rulesText.match(/match \/groceryLists\/\{listId\}[\s\S]*?\n {6}\}/)?.[0] ?? "";
      expect(listsBlock).toContain("allow create: if isFamilyAdult(familyId)");
      expect(listsBlock).toContain("allow update: if isFamilyAdult(familyId)");
      expect(listsBlock).toContain("allow delete: if isFamilyAdult(familyId)");

      const itemsBlock =
        rulesText.match(/match \/groceryItems\/\{itemId\}[\s\S]*?\n {6}\}/)?.[0] ?? "";
      expect(itemsBlock).toContain("allow create: if isFamilyMember(familyId)");
      expect(itemsBlock).toContain(
        "onlyChangedFields(['is_checked', 'checked_at', 'checked_by_member_id', 'updated_at'])",
      );
      expect(itemsBlock).toContain("allow delete: if isFamilyAdult(familyId)");
    });

    it("enforces append-only auditLog readable only by owner/guardians (preserving Ayla + Family Pings) and adult-only savedPlaces (1-60 chars, 50-500m)", () => {
      const auditBlock = rulesText.match(/match \/auditLog\/\{logId\}[\s\S]*?\n {6}\}/)?.[0] ?? "";
      expect(auditBlock).toContain(
        "allow get, list: if (isFamilyOwner(familyId) || isAssignedGuardian(familyId))\n          && resource.data.source != 'money';",
      );
      expect(auditBlock).toContain("request.resource.data.source == 'created via Ayla'");
      expect(auditBlock).toContain("request.resource.data.action == 'invite_created'");
      expect(auditBlock).toContain("request.resource.data.action == 'invite_used'");
      expect(auditBlock).toContain("request.resource.data.action == 'role_changed'");
      expect(auditBlock).toContain("request.resource.data.action == 'member_removed'");
      expect(auditBlock).toContain("request.resource.data.action == 'sharing_changed'");
      expect(auditBlock).toContain("request.resource.data.action == 'ping_sent'");
      expect(auditBlock).toContain("allow update, delete: if false;");

      const pingsBlock = rulesText.match(/match \/pings\/\{pingId\}[\s\S]*?\n {6}\}/)?.[0] ?? "";
      expect(pingsBlock).toContain("canSendPing(");

      const placesBlock =
        rulesText.match(/match \/savedPlaces\/\{placeId\}[\s\S]*?\n {6}\}/)?.[0] ?? "";
      expect(placesBlock).toContain("allow create: if isFamilyAdult(familyId)");
      expect(placesBlock).toContain("allow update: if isFamilyAdult(familyId)");
      expect(placesBlock).toContain("allow delete: if isFamilyAdult(familyId)");
      expect(rulesText).toContain("isReqString(data.name, 1, 60)");
      expect(rulesText).toContain(
        "data.radius_m is number && data.radius_m >= 50 && data.radius_m <= 500",
      );
    });

    it("contains no collection rules for unbuilt location_history", () => {
      expect(rulesText).not.toMatch(/match \/location_history/i);
    });
  });
});
