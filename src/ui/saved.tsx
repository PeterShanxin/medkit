import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from 'react';
import { Platform } from 'react-native';
import { usePathname } from 'expo-router';
import type { Message } from '../i18n';
import { useRecords } from './store';

type Saved = { doseId: string } | { message: Message };
interface SavedContext {
  saved: Saved | null;
  showDose(id: string): void;
  showMessage(message: Message): void;
  clear(): void;
  /** Keeps the message while the person works with it. */
  hold(held: boolean): void;
}
const Context = createContext<SavedContext>({
  saved: null,
  showDose: () => {},
  showMessage: () => {},
  clear: () => {},
  hold: () => {},
});
export const useSaved = () => useContext(Context);

const visibleFor = 30_000;

/** Browsers may delete the records of a site that they do not know as important. */
function keepRecords() {
  if (Platform.OS === 'web')
    void navigator.storage?.persist?.().catch(() => false);
}

export function SavedProvider({ children }: PropsWithChildren) {
  const { connected, mode } = useRecords();
  const pathname = usePathname();
  const [saved, setSaved] = useState<Saved | null>(null);
  const [held, hold] = useState(false);
  const local = !connected && mode === 'personal';
  const show = useCallback(
    (next: Saved) => {
      setSaved(next);
      if (local) keepRecords();
    },
    [local],
  );
  useEffect(() => {
    if (!saved || held) return;
    const timer = setTimeout(() => setSaved(null), visibleFor);
    return () => clearTimeout(timer);
  }, [saved, held]);
  // Another page shows the records themselves.
  useEffect(() => setSaved(null), [mode, pathname]);
  const value = useMemo(
    () => ({
      saved,
      showDose: (doseId: string) => show({ doseId }),
      showMessage: (message: Message) => show({ message }),
      clear: () => setSaved(null),
      hold,
    }),
    [saved, show],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
