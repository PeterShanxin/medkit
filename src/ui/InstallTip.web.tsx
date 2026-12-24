import { useEffect, useState } from 'react';
import { Share } from 'lucide-react-native';
import { View } from 'react-native';
import { Button, Copy, Panel } from './components';
import { useI18n } from './language';
import { useRecords } from './store';
import { useTheme } from './theme';

/** Only browsers on iPhone and iPad have this value. It is true on the Home Screen. */
const inBrowserOnIos = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === false;

const readKey = 'medkit-storage-tip-read';
function wasRead(): boolean {
  try {
    return localStorage.getItem(readKey) !== null;
  } catch {
    return false;
  }
}

/** Safari deletes the storage of a site after seven days of browser use without a visit. */
export function InstallTip() {
  const t = useTheme();
  const { tr } = useI18n();
  const { state, mode, connected } = useRecords();
  const [read, setRead] = useState(wasRead);
  const [kept, setKept] = useState(false);
  useEffect(() => {
    void navigator.storage
      ?.persisted?.()
      .then(setKept)
      .catch(() => {});
  }, [state]);
  if (!state || connected || mode === 'demo' || !inBrowserOnIos()) return null;
  const empty = !state.medicines.length && !state.episodes.length;
  // Before the first record, the Home Screen is the better place to begin.
  if (!empty && (read || kept)) return null;
  return (
    <Panel style={{ marginBottom: 24, gap: 10 }}>
      {empty && (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Share size={20} color={t.accent} />
          <Copy size={17} weight="medium" style={{ flex: 1 }}>
            {tr('today.installTitle')}
          </Copy>
        </View>
      )}
      <Copy size={14}>
        {empty ? tr('today.installNew') : tr('today.installRecords')}
      </Copy>
      {!empty && (
        <Button
          label={tr('today.installRead')}
          kind="secondary"
          small
          onPress={() => {
            setRead(true);
            try {
              localStorage.setItem(readKey, '1');
            } catch {
              // The tip returns on the next visit.
            }
          }}
        />
      )}
    </Panel>
  );
}
