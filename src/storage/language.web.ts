import type { LanguageSetting } from './language';

const prefix = 'medkit-';
const year = 365 * 24 * 60 * 60;

export function deviceLanguages(): readonly string[] {
  return navigator.languages.length
    ? navigator.languages
    : [navigator.language];
}

export function readLanguageSetting(name: LanguageSetting): string | null {
  try {
    return localStorage.getItem(prefix + name);
  } catch {
    return null;
  }
}

/** A blocked or full browser storage keeps the choice for this visit only. */
export function saveLanguageSetting(
  name: LanguageSetting,
  value: string | null,
): void {
  try {
    if (value) localStorage.setItem(prefix + name, value);
    else localStorage.removeItem(prefix + name);
  } catch {
    /* The choice still applies to this page. */
  }
}

/** Reports a changed device language, or a choice made in another tab. */
export function watchLanguageSettings(changed: () => void): () => void {
  const stored = (event: StorageEvent) => {
    if (!event.key || event.key.startsWith(prefix)) changed();
  };
  window.addEventListener('languagechange', changed);
  window.addEventListener('storage', stored);
  return () => {
    window.removeEventListener('languagechange', changed);
    window.removeEventListener('storage', stored);
  };
}

export function applyLanguage(language: string, chosen: string | null): void {
  const { documentElement: root } = document;
  root.lang = language;
  // The bundled fonts already contain their bold shapes. See fontStyle in the theme.
  root.style.setProperty('font-synthesis', 'none');
  // Avoids a last line with a single character.
  root.style.setProperty('text-wrap-style', 'pretty');
  // A connected server reads this for the pages it renders, such as authorization.
  // Browsers may expire it early, so every visit sets it again.
  document.cookie = `medkit_language=${chosen ?? ''}; path=/; max-age=${chosen ? year : 0}; samesite=lax`;
}
