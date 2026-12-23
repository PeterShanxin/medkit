import type { LanguageSetting } from './language';

const prefix = 'medkit-';
/** Keeps a choice that could not be stored, until the app closes. */
const unsaved = new Map<LanguageSetting, string | null>();
const year = 365 * 24 * 60 * 60;

export function deviceLanguages(): readonly string[] {
  return navigator.languages.length
    ? navigator.languages
    : [navigator.language];
}

export function readLanguageSetting(name: LanguageSetting): string | null {
  if (unsaved.has(name)) return unsaved.get(name)!;
  try {
    return localStorage.getItem(prefix + name);
  } catch {
    return null;
  }
}

export function saveLanguageSetting(
  name: LanguageSetting,
  value: string | null,
): void {
  try {
    if (value) localStorage.setItem(prefix + name, value);
    else localStorage.removeItem(prefix + name);
    unsaved.delete(name);
  } catch {
    unsaved.set(name, value);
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
