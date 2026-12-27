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
  exportRecords(): Promise<string>;
  erase(): Promise<void>;
  connected: boolean;
  signInRequired: boolean;
  connect(key: string, upload: boolean): Promise<void>;
  hasLocalRecords(): Promise<boolean>;
  disconnect(deleteLocal?: boolean): Promise<Message | null>;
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
        const records = await current.load();
        if (active) {
          setService(current);
          setState(records);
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
      const records = await service.load();
      if (latest.current !== service) return;
      setState(records);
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
  const erase = async (target = service) => {
    if (!target) return;
    setBusy(true);
    try {
      const records = await target.erase();
      if (latest.current === target) {
        setState(records);
        setProblem(syncProblem(target));
      }
      channel?.postMessage('changed');
    } finally {
      setBusy(false);
    }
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
        erase,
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
        hasLocalRecords: async () => {
          const local = await openStore(name);
          try {
            const records = await local.read();
            // Every local save adds an audit entry, including theme changes.
            return !!records?.audit.some(
              (entry) => entry.action !== 'preferences.save',
            );
          } finally {
            local.close();
          }
        },
        disconnect: async (deleteLocal = false) => {
          await signOutConnection(() => service?.close());
          let failure: Message | null = null;
          if (deleteLocal && mode === 'personal') {
            try {
              const local = new MedkitService(await openStore(name), () =>
                emptyState(uuid()),
              );
              await erase(local).finally(() => local.close());
            } catch {
              failure = message('connections.localDeleteAfterSignOut');
            }
          }
          setState(emptyState(uuid()));
          setService(null);
          setAttempt((value) => value + 1);
          return failure;
        },
        exportRecords: async () => {
          if (!service) throw userError('error.loading');
          return service.export();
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
