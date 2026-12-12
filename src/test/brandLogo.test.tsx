import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AILEM_LOGO_SRC, BrandLogo } from "@/components/ailem/BrandLogo";
import { FirebaseErrorBoundary } from "@/components/ailem/FirebaseErrorBoundary";
import { Onboarding } from "@/components/ailem/Onboarding";
import { AccountFrame } from "@/features/account/UI";
import { I18nProvider } from "@/i18n";

describe("BrandLogo", () => {
  it("renders the supplied logo asset with no visible text", () => {
    const { container } = render(
      <I18nProvider>
        <BrandLogo size={36} />
      </I18nProvider>,
    );
    const img = screen.getByRole("img", { name: "AILEM" });
    expect(img).toHaveAttribute("src", AILEM_LOGO_SRC);
    expect(img).toHaveAttribute("width", "36");
    expect(img).toHaveAttribute("height", "36");
    expect(container.textContent).toBe("");
  });

  it("renders only the logo without adjacent AILEM text in AccountFrame header", () => {
    const { container } = render(
      <I18nProvider>
        <AccountFrame>
          <p>Body</p>
        </AccountFrame>
      </I18nProvider>,
    );
    const header = container.querySelector("header");
    expect(header).not.toBeNull();
    expect(header?.textContent?.trim()).toBe("");
    const img = header?.querySelector("img");
    expect(img).toHaveAttribute("src", AILEM_LOGO_SRC);
  });

  it("renders only the logo without adjacent AILEM text in Onboarding welcome header", () => {
    render(
      <I18nProvider>
        <Onboarding onClose={() => {}} onFinish={() => {}} />
      </I18nProvider>,
    );
    const onboarding = screen.getByTestId("onboarding");
    const headerRow = onboarding.firstElementChild?.firstElementChild;
    expect(headerRow).not.toBeNull();
    const img = headerRow?.querySelector("img");
    expect(img).toHaveAttribute("src", AILEM_LOGO_SRC);
    expect(headerRow?.textContent).not.toContain("AILEM");
  });

  it("renders the logo instead of brand text in FirebaseErrorBoundary fallback", () => {
    function Boom(): never {
      throw new Error("boom");
    }
    const { container } = render(
      <I18nProvider>
        <FirebaseErrorBoundary>
          <Boom />
        </FirebaseErrorBoundary>
      </I18nProvider>,
    );
    const img = container.querySelector("img");
    expect(img).toHaveAttribute("src", AILEM_LOGO_SRC);
    expect(container.textContent).not.toContain("AILEM");
  });

  it("replaces placeholder logo rings and adjacent AILEM text across all app shells", () => {
    const files = [
      "src/components/ailem/AppShell.tsx",
      "src/features/account/AccountApp.tsx",
      "src/features/account/UI.tsx",
      "src/components/ailem/Onboarding.tsx",
      "src/components/ailem/FirebaseErrorBoundary.tsx",
      "src/routes/design.tsx",
    ];
    for (const rel of files) {
      const content = readFileSync(resolve(process.cwd(), rel), "utf8");
      expect(content).toContain("BrandLogo");
      expect(content).not.toContain("border-r-transparent");
      expect(content).not.toContain(">AILEM<");
      expect(content).not.toContain('{t("acct.brand")}');
    }
  });
});
