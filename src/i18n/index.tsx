import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { az } from "./az";
import { en, type Dict } from "./en";
import { ru } from "./ru";
import { tr } from "./tr";

export const languages = { az, en, ru, tr } as const;
export type Lang = keyof typeof languages;
export const languageNames: Record<Lang, string> = {
  az: "Azərbaycanca",
  en: "English",
  ru: "Русский",
  tr: "Türkçe",
};
export const LANGUAGE_STORAGE_KEY = "ailem.language";

type Ctx = { lang: Lang; setLang: (l: Lang) => void; t: (k: keyof Dict) => string };
const I18nContext = createContext<Ctx | null>(null);

function isLang(value: string | null): value is Lang {
  return value !== null && value in languages;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLanguage] = useState<Lang>("az");

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
      if (isLang(stored)) setLanguage(stored);
    } catch {
      // Storage can be unavailable in a native wrapper; the in-memory choice still works.
    }
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const setLang = useCallback((next: Lang) => {
    setLanguage(next);
    // Short crossfade so every visible string swaps softly (disabled by reduced motion in CSS).
    const body = document.body;
    body.classList.remove("lang-fade");
    void body.offsetWidth;
    body.classList.add("lang-fade");
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    } catch {
      // Keep language switching usable even when persistent storage is unavailable.
    }
  }, []);

  const t = (k: keyof Dict) => languages[lang][k];
  return <I18nContext.Provider value={{ lang, setLang, t }}>{children}</I18nContext.Provider>;
}

export function useT() {
  const c = useContext(I18nContext);
  if (!c) throw new Error("useT must be used inside I18nProvider");
  return c;
}
