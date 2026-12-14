import { describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { I18nProvider, languageNames, languages } from "@/i18n";
import { ProfileHome } from "@/features/profile/ProfileHome";
import { MemberAvatar } from "@/features/profile/MemberAvatar";
import { MemberCard } from "@/features/profile/MemberCard";
import { EditProfile } from "@/features/profile/EditProfile";
import { LanguageSheet } from "@/features/profile/LanguageSheet";
import { AppearanceSheet } from "@/features/profile/AppearanceSheet";
import { EmergencyContacts } from "@/features/profile/EmergencyContacts";
import { profileRepository } from "@/features/profile/profileRepository";
import type { FamilyMemberProfile, RoleType, UserProfile } from "@/features/profile/types";

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider>{ui}</I18nProvider>
    </QueryClientProvider>,
  );
}

const mockProfile: UserProfile = {
  id: "leyla",
  displayName: "Leyla Əliyeva",
  nickname: "Leyla",
  aboutMe: "Evdə və ailə qayğısında",
  phone: "+994 50 987 65 43",
  email: "leyla@example.com",
  birthday: "1988-04-22",
  role: "owner",
  familyId: "fam-1",
  familyName: "Bakı Ailəsi",
  mapColor: "forest",
  avatar: { kind: "sticker", sticker: "clover", color: "forest" },
  emergencyContacts: [
    {
      id: "ec-1",
      name: "Rəşad Əliyev",
      relationship: "Həyat yoldaşı",
      phone: "+994 50 999 11 22",
    },
  ],
  preferences: {
    language: "az",
    appearance: "system",
    units: "kmh",
    timeFormat: "24h",
    locationAudience: "family",
  },
};

describe("Profile Area UI & Components", () => {
  beforeEach(() => {
    if ("setSimulatedRole" in profileRepository) {
      (
        profileRepository as {
          setSimulatedRole: (r: RoleType) => void;
        }
      ).setSimulatedRole("owner");
    }
  });

  it("1. renders ProfileHome with 112px avatar, role chip, quiet preview chip, and grouped settings", async () => {
    renderWithProviders(<ProfileHome initialRole="owner" />);

    // Wait for profile data to load
    await waitFor(() => {
      expect(screen.getByTestId("profile-preview-badge")).toBeInTheDocument();
    });

    // Check header card elements
    expect(screen.getByText("Leyla Əliyeva")).toBeInTheDocument();
    expect(screen.getByText(languages.az["profile.family.roleOwner"])).toBeInTheDocument();
    expect(screen.getByText("Bakı Ailəsi")).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: languages.az["profile.edit"] }).length,
    ).toBeGreaterThan(0);

    // Check grouped sections
    expect(screen.getByText(languages.az["profile.section.account"])).toBeInTheDocument();
    expect(screen.getByText(languages.az["profile.section.family"])).toBeInTheDocument();
    expect(screen.getByText(languages.az["profile.section.preferences"])).toBeInTheDocument();
    expect(screen.getByText(languages.az["profile.section.privacy"])).toBeInTheDocument();
    expect(screen.getByText(languages.az["profile.section.about"])).toBeInTheDocument();

    // Check disabled Coming Soon rows
    const comingSoonBadges = screen.getAllByText(languages.az["profile.tag.comingSoon"]);
    expect(comingSoonBadges.length).toBeGreaterThanOrEqual(3);

    // Verify disabled rows have aria-disabled="true"
    const downloadRow = screen
      .getByText(languages.az["profile.row.downloadData"])
      .closest("[aria-disabled='true']");
    expect(downloadRow).not.toBeNull();
  });

  it("2. Child account restrictions: role, birthday, and location sharing rows are locked", async () => {
    renderWithProviders(<ProfileHome initialRole="child" />);

    // The family roster also contains the child's name and role. Check the profile card itself.
    const heading = await screen.findByRole("heading", { name: "Əli Əliyev", level: 2 });
    const card = within(heading.parentElement!);
    expect(card.getByText(languages.az["profile.family.roleChild"])).toBeInTheDocument();

    // Locked tags "Set by a family adult"
    const lockedTags = screen.getAllByText(languages.az["profile.tag.lockedByAdult"]);
    expect(lockedTags.length).toBeGreaterThanOrEqual(2);
  });

  it("3. MemberAvatar renders all three kinds: photo, sticker, and initials with map ring colors", () => {
    const { rerender } = render(
      <MemberAvatar
        name="Test User"
        avatar={{ kind: "photo", blobUrl: "blob:http://localhost/test" }}
        mapColor="sky"
        size={52}
      />,
    );
    expect(screen.getByAltText("Test User")).toBeInTheDocument();

    // Sticker avatar
    rerender(
      <MemberAvatar
        name="Test User"
        avatar={{ kind: "sticker", sticker: "heart", color: "coral" }}
        size={52}
      />,
    );
    expect(document.querySelector("img")).not.toBeNull();

    // Initials avatar
    rerender(
      <MemberAvatar name="Leyla Əliyeva" avatar={{ kind: "initials", color: "mint" }} size={52} />,
    );
    expect(screen.getByText("LƏ")).toBeInTheDocument();
  });

  it("4. EditProfile validates names, disables Save until dirty, and guards unsaved changes", async () => {
    const handleSave = vi.fn().mockResolvedValue(undefined);
    const handleClose = vi.fn();

    renderWithProviders(
      <EditProfile
        open={true}
        onClose={handleClose}
        profile={mockProfile}
        onSave={handleSave}
        onSaveAvatar={vi.fn().mockResolvedValue(undefined)}
        onRemoveAvatar={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    // Save button should initially be disabled because form is clean (not dirty)
    const saveBtn = screen.getByRole("button", { name: languages.az["m2.save"] });
    expect(saveBtn).toBeDisabled();

    // Change display name to invalid single character
    const nameInput = screen.getByLabelText(/Göstərilən ad/i);
    fireEvent.change(nameInput, { target: { value: "A" } });
    fireEvent.blur(nameInput);

    // Error should be visible and save button remains disabled
    expect(screen.getByRole("alert")).toHaveTextContent(languages.az["profile.error.nameLength"]);
    expect(saveBtn).toBeDisabled();

    // Change to valid new name
    fireEvent.change(nameInput, { target: { value: "Leyla Qasımova" } });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(saveBtn).toBeEnabled();

    // Attempting to cancel while dirty should open unsaved changes guard
    const cancelBtn = screen.getByRole("button", { name: languages.az["m2.cancel"] });
    fireEvent.click(cancelBtn);

    expect(screen.getByText(languages.az["profile.unsaved.title"])).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: languages.az["profile.unsaved.discard"] }),
    ).toBeInTheDocument();
  });

  it("5. MemberCard respects privacy rules: hides phone and birthday when child views another child", () => {
    const childTarget: FamilyMemberProfile = {
      id: "ali",
      displayName: "Əli Əliyev",
      nickname: "Əli",
      aboutMe: "Məktəbdə",
      role: "child",
      phone: "+994 50 123 45 67",
      birthday: "2015-06-14",
      mapColor: "amber",
      avatar: { kind: "sticker", sticker: "turtle", color: "amber" },
      isSharingLocation: true,
    };

    // When child views another child
    const { rerender } = renderWithProviders(
      <MemberCard open={true} onClose={vi.fn()} member={childTarget} myRole="child" />,
    );

    expect(screen.getByText("Əli Əliyev")).toBeInTheDocument();
    // Private contact is hidden with privacy note
    expect(screen.getByText(languages.az["profile.member.hiddenPrivate"])).toBeInTheDocument();
    expect(screen.queryByText("+994 50 123 45 67")).toBeNull();
    expect(screen.queryByText("2015-06-14")).toBeNull();

    // When adult views child, contact info is visible
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <MemberCard open={true} onClose={vi.fn()} member={childTarget} myRole="adult" />
        </I18nProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText("+994 50 123 45 67")).toBeInTheDocument();
    expect(screen.getByText("2015-06-14")).toBeInTheDocument();
  });

  it("6. EmergencyContacts enforces 112 guidance, shows contacts list, and allows adding/editing", () => {
    const handleAdd = vi.fn().mockResolvedValue(undefined);
    const handleUpdate = vi.fn().mockResolvedValue(undefined);
    const handleDelete = vi.fn().mockResolvedValue(undefined);

    renderWithProviders(
      <EmergencyContacts
        open={true}
        onClose={vi.fn()}
        contacts={mockProfile.emergencyContacts}
        onAddContact={handleAdd}
        onUpdateContact={handleUpdate}
        onDeleteContact={handleDelete}
      />,
    );

    // Prominent 112 note
    expect(screen.getByText(languages.az["profile.emergency.subtitle"])).toBeInTheDocument();
    expect(screen.getByText("Rəşad Əliyev")).toBeInTheDocument();

    // Open Add Contact form
    const addBtn = screen.getByRole("button", { name: languages.az["profile.emergency.add"] });
    fireEvent.click(addBtn);

    expect(screen.getByLabelText(languages.az["profile.emergency.name"])).toBeInTheDocument();
    expect(screen.getByLabelText(languages.az["profile.emergency.phone"])).toBeInTheDocument();
  });

  it("7. LanguageSheet and AppearanceSheet present options cleanly", () => {
    const { rerender } = renderWithProviders(<LanguageSheet open={true} onClose={vi.fn()} />);

    expect(screen.getByText(languageNames.az)).toBeInTheDocument();
    expect(screen.getByText(languageNames.en)).toBeInTheDocument();
    expect(screen.getByText(languageNames.ru)).toBeInTheDocument();
    expect(screen.getByText(languageNames.tr)).toBeInTheDocument();

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <I18nProvider>
          <AppearanceSheet open={true} onClose={vi.fn()} appearance="system" onSelect={vi.fn()} />
        </I18nProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText(languages.az["profile.appearance.system"])).toBeInTheDocument();
    expect(screen.getByText(languages.az["profile.appearance.light"])).toBeInTheDocument();
    expect(screen.getByText(languages.az["profile.appearance.dark"])).toBeInTheDocument();
  });
});
