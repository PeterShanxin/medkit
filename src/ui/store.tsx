import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { AppState, Platform } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { message, userError, type Message } from '../i18n';
import { useI18n } from './language';
import { MedkitService, type RecordEdit } from '../application/service';
import { emptyLog, type Backup, type BackupLog } from '../application/backup';
import { createDemo } from '../application/demo';
import { type Command } from '../domain/commands';
import { emptyState, type State } from '../domain/model';
import { openStore } from '../storage/open';
import {
  restoreConnection,
  signInConnection,
  signOutConnection,
  watchConnection,
} from '../storage/connection';
import { ConnectedService } from '../storage/connected-client';
type RecordsService = MedkitService | ConnectedService;

export const uuid = randomUUID;
const syncProblem = (service: RecordsService) =>
  service instanceof ConnectedService ? service.syncProblem : [];
interface StoreContext {
  state: State | null;
  /** Why the records cannot be opened or may be out of date. */
  problem: Message[];
  busy: boolean;
  mode: State['dataset'];
  setMode(mode: State['dataset']): void;
  refresh(): Promise<void>;
  beginEdit(operationId: string): RecordEdit;
  run(commands: Command[], edit?: RecordEdit): Promise<void>;
  /** Hands the exported text to `save`, and notes the date when that succeeds. */
  exportRecords(save: (content: string) => Promise<void>): Promise<void>;
  /** When these records were last exported, and what a restore replaced. */
  backupLog: BackupLog;
  /** Why a backup cannot be restored here now. */
  restoreProblem: Message | null;
  /** Replaces all records, unless they are no longer the ones that the person saw. */
  restore(backup: Backup, seen: State): Promise<void>;
  undoRestore(seen: State): Promise<void>;
  erase(): Promise<void>;
  connected: boolean;
  signInRequired: boolean;
  connect(key: string, upload: boolean): Promise<void>;
  disconnect(): Promise<void>;
}
const Context = createContext<StoreContext | null>(null);

export function StoreProvider({ children }: React.PropsWithChildren) {
  const [mode, setMode] = useState<State['dataset']>('personal');
  const { language } = useI18n();
  // The sample cabinet is written in one language, so each language has its own.
  const name =
    mode === 'demo' && language !== 'en'
      ? `medkit-demo-${language}`
      : `medkit-${mode}`;
  return (
    <SessionProvider key={mode} name={name} mode={mode} setMode={setMode}>
      {children}
    </SessionProvider>
  );
}

function SessionProvider({
  children,
  name,
  mode,
  setMode,
}: React.PropsWithChildren<{
  name: string;
  mode: State['dataset'];
  setMode(mode: State['dataset']): void;
}>) {
  const i18n = useI18n();
  const [state, setState] = useState<State | null>(null);
  const [service, setService] = useState<RecordsService | null>(null);
  const [problem, setProblem] = useState<Message[]>([]);
  const [backupLog, setBackupLog] = useState<BackupLog>(emptyLog);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const channel = useMemo(
    () =>
      Platform.OS === 'web' && typeof BroadcastChannel !== 'undefined'
        ? new BroadcastChannel(name)
        : null,
    [name],
  );

  useEffect(() => {
    let active = true;
    let current: RecordsService | undefined;
    setService(null);
    setProblem([]);
    void (async () => {
      const connected = mode === 'personal' ? await restoreConnection() : null;
      if (connected) return connected;
      return new MedkitService(await openStore(name), () =>
        mode === 'demo' ? createDemo(uuid, i18n) : emptyState(uuid()),
      );
    })()
      .then(async (opened) => {
        current = opened;
        const log = await current.backupLog();
        const records = await current.load();
        if (active) {
          setService(current);
          setState(records);
          setBackupLog(log);
          setProblem(syncProblem(current));
        } else current.close();
      })
      .catch(() => {
        if (active) setProblem([message('error.openRecords')]);
      });
    return () => {
      active = false;
      current?.close();
    };
  }, [name, attempt]);

  // A sample opened in another language replaces the service while a call may still run.
  const latest = useRef(service);
  latest.current = service;

  const refresh = useCallback(async () => {
    if (!service) {
      setAttempt((value) => value + 1);
      return;
    }
    try {
      // Records come last: a save during another wait would be hidden by an older copy.
      const log = await service.backupLog();
      const records = await service.load();
      if (latest.current !== service) return;
      setState(records);
      setBackupLog(log);
      setProblem(syncProblem(service));
    } catch {
      if (latest.current === service)
        setProblem([message('error.refreshRecords')]);
    }
  }, [service]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') void refresh();
    });
    if (channel) channel.onmessage = () => void refresh();
    return () => {
      subscription.remove();
      if (channel) channel.onmessage = null;
    };
  }, [refresh, channel]);
  useEffect(() => () => channel?.close(), [channel]);

  useEffect(
    () =>
      watchConnection(() => {
        setState(emptyState(uuid()));
        setService(null);
        setAttempt((value) => value + 1);
      }),
    [],
  );
  useEffect(() => {
    if (!(service instanceof ConnectedService)) return;
    const timer = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(timer);
  }, [service, refresh]);

  const beginEdit = (operationId: string): RecordEdit => {
    if (!service)
      return {
        execute: async () => {
          throw userError('error.loadingForm');
        },
      };
    const edit = service.beginEdit(operationId, state ?? undefined);
    return {
      execute: async (commands) => {
        if (latest.current !== service) throw userError('error.loadingForm');
        return edit.execute(commands);
      },
    };
  };
  const run = async (commands: Command[], edit = beginEdit(uuid())) => {
    if (!service) throw userError('error.loadingRetry');
    setBusy(true);
    try {
      const records = await edit.execute(commands);
      if (latest.current !== service) return;
      setState(records);
      setProblem(syncProblem(service));
      channel?.postMessage('changed');
    } finally {
      setBusy(false);
    }
  };
  const replaceAll = async (
    replace: (service: RecordsService) => Promise<State>,
  ) => {
    if (!service) throw userError('error.loadingRetry');
    setBusy(true);
    try {
      const records = await replace(service);
      channel?.postMessage('changed');
      if (latest.current !== service) return;
      setState(records);
      setProblem(syncProblem(service));
      const log = await service.backupLog();
      if (latest.current === service) setBackupLog(log);
    } finally {
      setBusy(false);
    }
  };
  const exportRecords = async (save: (content: string) => Promise<void>) => {
    if (!service) throw userError('error.loading');
    await save(await service.export());
    // The file is already saved, so a missing note is no reason to report a failure.
    await service.noteExport().catch(() => {});
    const log = await service.backupLog();
    channel?.postMessage('changed');
    if (latest.current === service) setBackupLog(log);
  };
  return (
    <Context.Provider
      value={{
        state,
        problem,
        busy,
        mode,
        setMode,
        refresh,
        run,
        beginEdit,
        backupLog,
        restoreProblem:
          service instanceof ConnectedService ? service.restoreProblem : null,
        restore: (backup, seen) =>
          replaceAll((current) => current.restore(backup, seen)),
        undoRestore: (seen) =>
          replaceAll((current) => {
            // A connected space takes a backup only while it is empty, so nothing was replaced.
            if (current instanceof ConnectedService)
              throw userError('error.undoUnavailable');
            return current.undoRestore(seen);
          }),
        erase: () => replaceAll((current) => current.erase()),
        exportRecords,
        connected: service instanceof ConnectedService,
        signInRequired:
          service instanceof ConnectedService && service.signInRequired,
        connect: async (key, upload) => {
          if (!service || mode !== 'personal')
            throw userError('error.leaveSampleFirst');
          const snapshot = upload ? await service.export() : undefined;
          await signInConnection(key, snapshot);
          setState(emptyState(uuid()));
          setService(null);
          setAttempt((value) => value + 1);
        },
        disconnect: async () => {
          await signOutConnection(() => service?.close());
          setState(emptyState(uuid()));
          setService(null);
          setAttempt((value) => value + 1);
        },
      }}
    >
      {children}
    </Context.Provider>
  );
}

export function useRecords() {
  const value = useContext(Context);
  // i18n-exempt: a programming error
  if (!value) throw new Error('StoreProvider is missing.');
  return value;
}
