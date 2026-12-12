import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { I18nProvider, LANGUAGE_STORAGE_KEY, useT } from "@/i18n";

function LanguageProbe() {
  const { lang, setLang } = useT();
  return (
    <>
      <output data-testid="language">{lang}</output>
      <button onClick={() => setLang("ru")}>Choose Russian</button>
    </>
  );
}

describe("Language preference", () => {
  beforeEach(() => window.localStorage.clear());

  it("defaults to Azerbaijani", () => {
    render(
      <I18nProvider>
        <LanguageProbe />
      </I18nProvider>,
    );
    expect(screen.getByTestId("language")).toHaveTextContent("az");
  });

  it("saves the selected language and restores it on a new visit", async () => {
    const firstVisit = render(
      <I18nProvider>
        <LanguageProbe />
      </I18nProvider>,
    );
    fireEvent.click(screen.getByRole("button"));
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("ru");
    firstVisit.unmount();

    render(
      <I18nProvider>
        <LanguageProbe />
      </I18nProvider>,
    );
    await waitFor(() => expect(screen.getByTestId("language")).toHaveTextContent("ru"));
  });
});
