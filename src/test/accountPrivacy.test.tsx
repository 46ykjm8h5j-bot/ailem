import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { I18nProvider, LANGUAGE_STORAGE_KEY } from "@/i18n";
import { en } from "@/i18n/en";
import { az } from "@/i18n/az";
import { ru } from "@/i18n/ru";
import { tr } from "@/i18n/tr";
import { PrivacyActions, ClosureStatus } from "@/features/account/PrivacyActions";
const reauth = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/firebase/firebase", () => ({
  auth: { currentUser: { uid: "synthetic", getIdToken: async () => "mock" } },
}));
vi.mock("firebase/auth", () => ({
  GoogleAuthProvider: class {
    setCustomParameters() {}
  },
  reauthenticateWithPopup: reauth,
  signOut: vi.fn(),
}));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function open(lang = "en") {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  render(
    <I18nProvider>
      <PrivacyActions />
    </I18nProvider>,
  );
}
for (const [lang, dict] of Object.entries({ en, az, ru, tr })) {
  it("requires affirmative confirmation in " + lang, () => {
    open(lang);
    fireEvent.click(screen.getByRole("button", { name: dict["profile.row.deleteAccount"] }));
    expect(screen.getByText(dict["data.verify"]).closest("button")).toBeDisabled();
    expect(screen.getByText(dict["data.family"])).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox"));
    expect(screen.getByText(dict["data.verify"]).closest("button")).toBeEnabled();
  });
}
it("never submits a deletion after a failed reauthentication", async () => {
  const api = vi.fn();
  vi.stubGlobal("fetch", api);
  reauth.mockRejectedValueOnce(new Error("cancel"));
  open();
  fireEvent.click(screen.getByRole("button", { name: en["profile.row.deleteAccount"] }));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: en["data.verify"] }));
  await screen.findByText(en["data.failed"]);
  expect(api).not.toHaveBeenCalled();
});
it("creates a JSON download from the response without sending target IDs", async () => {
  const api = vi.fn(async () => Response.json({ sections: {} }));
  vi.stubGlobal("fetch", api);
  const create = vi.fn(() => "blob:synthetic");
  vi.stubGlobal(
    "URL",
    class extends URL {
      static override createObjectURL = create;
      static override revokeObjectURL = vi.fn();
    },
  );
  let filename = "";
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    filename = this.download;
  });
  open();
  fireEvent.click(screen.getByText(en["profile.row.downloadData"]));
  const buttons = screen.getAllByRole("button", { name: en["profile.row.downloadData"] });
  fireEvent.click(buttons.at(-1)!);
  await waitFor(() => expect(filename).toMatch(/^AILEM-.*\.json$/));
  expect(api).toHaveBeenCalledWith(
    "/api/account/lifecycle",
    expect.objectContaining({ body: '{"action":"export"}' }),
  );
  expect(create).toHaveBeenCalledOnce();
});
it("never displays completion on interrupted cleanup", async () => {
  localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
  localStorage.setItem(
    "ailem.closure",
    JSON.stringify({ uid: "synthetic", receipt: crypto.randomUUID() }),
  );
  vi.stubGlobal("fetch", async () => Response.json({}, { status: 503 }));
  render(
    <I18nProvider>
      <ClosureStatus />
    </I18nProvider>,
  );
  fireEvent.click(screen.getByText(en["acct.retry"]));
  await screen.findByText(en["data.failed"]);
  expect(screen.queryByText(en["data.done"])).toBeNull();
  expect(localStorage.getItem("ailem.closure")).toBeTruthy();
});
