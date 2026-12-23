import { useRef, useState } from 'react';
import { View } from 'react-native';
import { Download, Upload } from 'lucide-react-native';
import {
  changedSinceRestore,
  compareRecords,
  hasRecords,
  maxBackupBytes,
  parseBackup,
  undoDays,
  undoUntil,
  type Backup,
  type Replaced,
} from '../../application/backup';
import { localDate, type State } from '../../domain/model';
import {
  errorMessage,
  message,
  userError,
  UserError,
  type Message,
  type MessageKey,
} from '../../i18n';
import { pickTextFile } from '../../storage/backup-file';
import { saveExport } from '../../storage/export-file';
import { Button, Copy, Notice, Panel, SectionTitle } from '../components';
import { ReplaceRecordsForm } from '../forms/ReplaceRecordsForm';
import { useI18n } from '../language';
import { useRecords } from '../store';
import { useTheme } from '../theme';

export function BackupPanel() {
  const {
    state,
    mode,
    busy,
    connected,
    backupLog,
    restoreProblem,
    exportRecords,
    restore,
    undoRestore,
  } = useRecords();
  const t = useTheme();
  const { tr, say, date, dateTime } = useI18n();
  const [backup, setBackup] = useState<Backup | null>(null);
  const [undoing, setUndoing] = useState<Replaced | null>(null);
  const [notice, setNotice] = useState<Message | null>(null);
  const [error, setError] = useState<Message | null>(null);
  // Records can change while the person looks for the file.
  const latest = useRef(state);
  latest.current = state;
  if (!state) return null;
  const { replaced, exportedAt } = backupLog;
  // Another tab may end the undo while the form is open. The form then stays to say so.
  const undo = undoing && (replaced ?? undoing);

  const saveFile = (name: string) =>
    exportRecords((content) =>
      saveExport(
        `medkit-${name}-${localDate()}.json`,
        content,
        'application/json',
        tr('common.exportTitle'),
      ),
    );
  /** The file is a second way back, next to the undo. */
  const saveCurrent = async () => {
    try {
      await saveFile('records-replaced');
    } catch {
      throw userError('error.copyNotSaved');
    }
  };
  const attempt = async (action: () => Promise<void>, fallback: MessageKey) => {
    setNotice(null);
    setError(null);
    try {
      await action();
    } catch (cause) {
      setError(errorMessage(cause, fallback));
    }
  };
  const exportAll = () =>
    attempt(async () => {
      await saveFile('records');
      setNotice(message('settings.exported'));
    }, 'error.exportFailed');
  const chooseBackup = () =>
    attempt(async () => {
      if (restoreProblem) throw new UserError(restoreProblem);
      const text = await pickTextFile(maxBackupBytes);
      if (text === null) return;
      const chosen = parseBackup(text);
      if (compareRecords(latest.current ?? state, chosen.state).same)
        setNotice(message('backup.matches'));
      else setBackup(chosen);
    }, 'error.backupNotRead');

  const restoreDetails = (shown: State): string[] => {
    if (connected) return [tr('backup.spaceDetail')];
    if (!hasRecords(shown))
      return [tr('backup.fillDetail', { days: undoDays })];
    return [
      tr('backup.replaceDetail', { days: undoDays }),
      ...(replaced && changedSinceRestore(shown, replaced)
        ? [tr('backup.undoEnds')]
        : []),
    ];
  };

  return (
    <Panel>
      <SectionTitle title={tr('backup.title')} />
      <View style={{ gap: 18 }}>
        {error && <Notice danger>{say(error)}</Notice>}
        {notice && <Notice>{say(notice)}</Notice>}
        {mode === 'personal' && (
          <View style={{ gap: 12 }}>
            <Copy muted size={14}>
              {tr(connected ? 'backup.detailConnected' : 'backup.detail')}
            </Copy>
            <Copy muted size={14}>
              {tr('backup.notEncrypted')}
            </Copy>
            <Copy size={14}>
              {exportedAt
                ? tr('backup.lastExport', { date: date(exportedAt) })
                : tr('backup.neverExported')}
            </Copy>
          </View>
        )}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
          <Button
            label={tr('backup.exportAll')}
            icon={Download}
            kind="secondary"
            disabled={busy}
            onPress={() => void exportAll()}
          />
          {mode === 'personal' && (
            <Button
              label={tr('backup.restore')}
              icon={Upload}
              kind="secondary"
              disabled={busy}
              onPress={() => void chooseBackup()}
            />
          )}
        </View>
        {replaced && (
          <View
            style={{
              borderTopWidth: 1,
              borderColor: t.line,
              paddingTop: 18,
              gap: 12,
            }}
          >
            <Copy muted size={14}>
              {tr('backup.undoDetail', {
                date: date(replaced.restoredAt),
                until: date(undoUntil(replaced)),
              })}
            </Copy>
            <Button
              label={tr('backup.undo')}
              kind="secondary"
              disabled={busy}
              onPress={() => setUndoing(replaced)}
            />
          </View>
        )}
      </View>
      {backup && (
        <ReplaceRecordsForm
          title={tr('backup.restore')}
          submitLabel={tr(hasRecords(state) ? 'backup.replace' : 'backup.fill')}
          next={backup.state}
          intro={tr('backup.from', {
            time: dateTime(backup.exportedAt, {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          })}
          removedNotice={tr('backup.removedNotice')}
          details={restoreDetails}
          replace={async (shown) => {
            if (hasRecords(shown)) await saveCurrent();
            await restore(backup, shown);
            setNotice(
              message('backup.restored', { date: date(backup.exportedAt) }),
            );
          }}
          onClose={() => setBackup(null)}
        />
      )}
      {undo && (
        <ReplaceRecordsForm
          title={tr('backup.undoQuestion')}
          submitLabel={tr('backup.undo')}
          next={undo.state}
          intro={tr('backup.undoReplaces', { date: date(undo.restoredAt) })}
          removedNotice={tr('backup.undoRemovedNotice')}
          details={(shown) =>
            changedSinceRestore(shown, undo) ? [tr('backup.undoChanged')] : []
          }
          replace={async (shown) => {
            if (changedSinceRestore(shown, undo)) await saveCurrent();
            await undoRestore(shown);
            setNotice(message('backup.undone'));
          }}
          onClose={() => setUndoing(null)}
        />
      )}
    </Panel>
  );
}
