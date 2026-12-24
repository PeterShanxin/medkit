import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import {
  english,
  languages,
  localizer,
  matchLanguage,
  type Language,
  type Localizer,
} from '../i18n';
import { useDeviceDay } from './clock';
import {
  applyLanguage,
  deviceLanguages,
  readLanguageSetting,
  saveLanguageSetting,
  watchLanguageSettings,
  type LanguageSetting,
} from '../storage/language';

interface LanguageContext {
  i18n: Localizer;
  /** Null follows the device. */
  chosen: Language | null;
  choose(language: Language | null): void;
  /** The medication card and the summary. Null follows the app. */
  documentChosen: Language | null;
  chooseForDocuments(language: Language | null): void;
  /** The device's date and time zone. A change shows everything with text again. */
  day: string;
}
const Context = createContext<LanguageContext>({
  i18n: english,
  chosen: null,
  choose: () => {},
  documentChosen: null,
  chooseForDocuments: () => {},
  day: '',
});

const readSettings = () => {
  const read = (name: LanguageSetting) => {
    const stored = readLanguageSetting(name);
    return languages.find((language) => language === stored) ?? null;
  };
  return {
    chosen: read('language'),
    documentChosen: read('document-language'),
    device: matchLanguage(deviceLanguages()) ?? 'en',
  };
};

export function LanguageProvider({ children }: PropsWithChildren) {
  const [settings, setSettings] = useState(readSettings);
  const { chosen, documentChosen, device } = settings;
  const language = chosen ?? device;
  const day = useDeviceDay();
  useEffect(() => watchLanguageSettings(() => setSettings(readSettings())), []);
  useEffect(() => applyLanguage(language, chosen), [language, chosen]);
  const value = useMemo(
    () => ({
      i18n: localizer(language),
      chosen,
      choose: (next: Language | null) => {
        saveLanguageSetting('language', next);
        setSettings((current) => ({ ...current, chosen: next }));
      },
      documentChosen,
      chooseForDocuments: (next: Language | null) => {
        saveLanguageSetting('document-language', next);
        setSettings((current) => ({ ...current, documentChosen: next }));
      },
      day,
    }),
    [language, chosen, documentChosen, day],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

/** Text and formats in the chosen language. Components get all visible text here. */
export function useI18n(): Localizer {
  return useContext(Context).i18n;
}

export function useLanguageSettings() {
  return useContext(Context);
}

/** Text and formats for a document that may use another language than the app. */
export function useDocumentI18n(): Localizer {
  const { i18n, documentChosen } = useContext(Context);
  return documentChosen ? localizer(documentChosen) : i18n;
}
