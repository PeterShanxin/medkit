import Storage from 'expo-sqlite/kv-store';
import { AppState } from 'react-native';

/** Choices for this device. They are not health records, so they stay out of exports and accounts. */
export type LanguageSetting = 'language' | 'document-language';

const prefix = 'medkit-';
/** Keeps a choice that could not be stored, until the app closes. */
const unsaved = new Map<LanguageSetting, string | null>();

export function deviceLanguages(): readonly string[] {
  return [Intl.DateTimeFormat().resolvedOptions().locale];
}

export function readLanguageSetting(name: LanguageSetting): string | null {
  if (unsaved.has(name)) return unsaved.get(name)!;
  try {
    return Storage.getItemSync(prefix + name);
  } catch {
    return null;
  }
}

export function saveLanguageSetting(
  name: LanguageSetting,
  value: string | null,
): void {
  try {
    if (value) Storage.setItemSync(prefix + name, value);
    else Storage.removeItemSync(prefix + name);
    unsaved.delete(name);
  } catch {
    unsaved.set(name, value);
  }
}

export function watchLanguageSettings(changed: () => void): () => void {
  const subscription = AppState.addEventListener('change', (status) => {
    if (status === 'active') changed();
  });
  return () => subscription.remove();
}

export function applyLanguage(
  _language: string,
  _chosen: string | null,
): void {}
