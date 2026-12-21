"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { requestMessages } from "@/lib/i18n/request-messages";
import type { Locale } from "@/types/app";

const LOCALE_STORAGE_KEY = "bu-blood-bank-locale";
const LOCALE_CHANGE_EVENT = "bu-blood-bank-locale-change";

type LocaleContextValue = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
};

const LocaleContext = createContext<LocaleContextValue>({
  locale: "en",
  setLocale: () => undefined,
});

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>("en");

  const setLocale = useCallback((nextLocale: Locale) => {
    setLocaleState(nextLocale);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
      window.dispatchEvent(new CustomEvent<Locale>(LOCALE_CHANGE_EVENT, { detail: nextLocale }));
    } catch {
      // The in-memory preference remains available when browser storage is disabled.
    }
  }, []);

  useEffect(() => {
    const preferenceTimer = window.setTimeout(() => {
      try {
        const savedLocale = window.localStorage.getItem(LOCALE_STORAGE_KEY);
        if (savedLocale === "en" || savedLocale === "bn") setLocaleState(savedLocale);
      } catch {
        // Keep the default locale when browser storage is disabled.
      }
    }, 0);
    const handleLocaleChange = (event: Event) => {
      const nextLocale = (event as CustomEvent<Locale>).detail;
      if (nextLocale === "en" || nextLocale === "bn") setLocaleState(nextLocale);
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === LOCALE_STORAGE_KEY && (event.newValue === "en" || event.newValue === "bn")) {
        setLocaleState(event.newValue);
      }
    };
    window.addEventListener(LOCALE_CHANGE_EVENT, handleLocaleChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.clearTimeout(preferenceTimer);
      window.removeEventListener(LOCALE_CHANGE_EVENT, handleLocaleChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo(() => ({ locale, setLocale }), [locale, setLocale]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocalePreference() {
  return useContext(LocaleContext);
}

export function RequestLanguageToggle() {
  const { locale, setLocale } = useLocalePreference();
  const copy = requestMessages[locale];
  return (
    <button
      className="button button--outline request-language-button"
      type="button"
      aria-label={copy.switchLanguage}
      onClick={() => setLocale(locale === "en" ? "bn" : "en")}
    >
      {copy.language}
    </button>
  );
}
