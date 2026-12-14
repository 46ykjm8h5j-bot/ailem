import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { render, fireEvent, screen, waitFor, cleanup, act } from "@testing-library/react";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import { I18nProvider, languages, LANGUAGE_STORAGE_KEY } from "@/i18n";
import { RealMap } from "@/features/location/RealMap";
import type { ReactNode } from "react";

const fake = vi.hoisted(() => ({
  read: vi.fn(),
  change: vi.fn(),
  permit: vi.fn(),
  watch: vi.fn(),
  clear: vi.fn(),
  updates: new Map<string, () => void>(),
}));
vi.mock("@/integrations/firebase/firebase", () => ({ db: {} }));
vi.mock("firebase/firestore", () => ({
  doc: (_: unknown, path: string) => path,
  onSnapshot: (path: string, _: unknown, next: (data: unknown) => void) => {
    const update = () => next({ metadata: { fromCache: false, hasPendingWrites: false } });
    fake.updates.set(path, update);
    update();
    return () => fake.updates.delete(path);
  },
}));
vi.mock("@/features/location/location.functions", () => ({
  readMap: fake.read,
  setSharing: fake.change,
  clearLocationMemory: vi.fn(),
  sendLocation: vi.fn(),
}));
vi.mock("@/features/location/FullScreenMapView", () => ({
  FullScreenMapView: ({ onOpenSettings }: { onOpenSettings: () => void }) => (
    <button onClick={onOpenSettings}>settings</button>
  ),
}));
vi.mock("@/components/ailem/BottomSheet", () => ({
  BottomSheet: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? children : null,
}));
vi.mock("@/features/location/PlacesSheet", () => ({ PlacesSheet: () => null }));
vi.mock("@/features/location/HistorySheet", () => ({ HistorySheet: () => null }));
vi.mock("@/features/location/PingUI", () => ({ PingMuteSection: () => null }));
vi.mock("@/features/location/useFamilyPings", () => ({ useFamilyPings: () => ({}) }));
vi.mock("@/features/location/geocoding.functions", () => ({}));
vi.mock("@/features/location/history.functions", () => ({}));
vi.mock("@/features/profile/firebaseRepository", () => ({}));
const initial = {
  ok: true,
  meId: "kid",
  familyId: "f",
  serverNow: new Date().toISOString(),
  guardians: ["guard"],
  viewers: ["guard"],
  members: [
    { id: "kid", role: "child", name: "Kid", lat: null, lng: null },
    { id: "guard", role: "adult", name: "Guardian", lat: null, lng: null },
  ],
  settings: { state: "off", audience: "guardians" },
  wards: [],
  consent: { guardian: "guard", grantedAt: { seconds: 123, nanoseconds: 0 } },
  session: "",
};
const en = languages.en;
function mount(lang = "en") {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <I18nProvider>
        <RealMap active userId="kid" familyId="f" />
      </I18nProvider>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByText("settings"));
}
const original = Object.getOwnPropertyDescriptor(navigator, "geolocation");
beforeEach(() => {
  vi.clearAllMocks();
  fake.read.mockResolvedValue(initial);
  fake.watch.mockReturnValue(81);
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition: fake.permit, watchPosition: fake.watch, clearWatch: fake.clear },
  });
});
afterEach(() => {
  cleanup();
  localStorage.removeItem(LANGUAGE_STORAGE_KEY);
  if (original) Object.defineProperty(navigator, "geolocation", original);
  else Reflect.deleteProperty(navigator, "geolocation");
});
describe("Youth consent controls", () => {
  for (const lang of ["en", "az", "ru", "tr"] as const)
    it("requires guardian permission in " + lang, async () => {
      fake.read.mockResolvedValue({ ...initial, consent: undefined, viewers: [] });
      mount(lang);
      expect(await screen.findByText(languages[lang]["loc.needGrant"])).toBeTruthy();
      expect(screen.getByText(languages[lang]["loc.turnOn"]).closest("button")?.disabled).toBe(
        true,
      );
      expect(fake.watch).not.toHaveBeenCalled();
    });
  it("shows viewers before asking the device and respects denial", async () => {
    fake.permit.mockImplementation((_: unknown, deny: () => void) => deny());
    mount();
    fireEvent.click(await screen.findByText(en["loc.turnOn"]));
    expect(screen.getAllByText("Guardian").length).toBeGreaterThan(0);
    expect(screen.getByText(en["loc.youthNotice"])).toBeTruthy();
    expect(fake.permit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText(en["loc.confirm"]));
    expect(await screen.findByText(en["loc.noDevice"])).toBeTruthy();
    expect(fake.change).not.toHaveBeenCalled();
    expect(fake.watch).not.toHaveBeenCalled();
  });
  it("does not begin collecting from a second device", async () => {
    fake.read.mockResolvedValue({ ...initial, settings: { state: "sharing" }, session: "other" });
    mount();
    expect(await screen.findByText(en["loc.activateHere"])).toBeTruthy();
    expect(fake.watch).not.toHaveBeenCalled();
  });
  it("stops the local watch on remote grant revocation", async () => {
    fake.permit.mockImplementation((yes: () => void) => yes());
    fake.change.mockImplementation(async () => {
      fake.read.mockResolvedValue({ ...initial, settings: { state: "sharing" }, session: "here" });
      return { ok: true, session: "here" };
    });
    mount();
    fireEvent.click(await screen.findByText(en["loc.turnOn"]));
    fireEvent.click(screen.getByText(en["loc.confirm"]));
    await waitFor(() => expect(fake.watch).toHaveBeenCalled());
    expect(fake.change).toHaveBeenCalledWith({
      state: "sharing",
      grantKey: "123.0",
      expectedUid: "kid",
      expectedFamily: "f",
    });
    fake.read.mockResolvedValue({ ...initial, consent: undefined, revoked: true, viewers: [] });
    act(() => fake.updates.get("families/f/locationGrants/kid")!());
    expect(await screen.findByText(en["loc.revoked"])).toBeTruthy();
    expect(fake.clear).toHaveBeenCalledWith(81);
  });
});
