import { type Command, type Mutation } from '../domain/commands';
import { validateState } from '../domain/invariants';
import { exportSchema, type State } from '../domain/model';
import { transition } from '../domain/transition';
import {
  applyBackup,
  dropExpired,
  emptyLog,
  undoBackup,
  type Backup,
  type BackupLog,
  type StoredRecords,
} from './backup';

export interface RecordStore {
  read(): Promise<State | null>;
  transact(update: (current: State | null) => State): Promise<State>;
  /** Unreadable notes about backups count as none. */
  readLog(): Promise<BackupLog>;
  /** Writes the records and the backup log together, or neither of them. */
  transactWithLog(
    update: (current: State | null, log: BackupLog) => StoredRecords,
  ): Promise<State>;
  clear(): Promise<void>;
  close(): void;
}

export interface RecordEdit {
  execute(commands: Command[]): Promise<State>;
}

export function applyRecordMutation(
  current: State,
  mutation: Mutation,
  now: string,
): State {
  return transition(validateState(current), mutation, now);
}

export class MedkitService {
  constructor(
    private store: RecordStore,
    private initial: () => State,
    private clock = () => new Date().toISOString(),
  ) {}
  async load(): Promise<State> {
    const current = await this.store.read();
    return current
      ? validateState(current)
      : this.store.transact((value) => value ?? this.initial());
  }
  execute(mutation: Mutation): Promise<State> {
    return this.store.transact((value) =>
      applyRecordMutation(value ?? this.initial(), mutation, this.clock()),
    );
  }
  beginEdit(operationId: string, _snapshot?: State | null): RecordEdit {
    return { execute: (commands) => this.execute({ operationId, commands }) };
  }
  async export(): Promise<string> {
    return JSON.stringify(
      exportSchema.parse({
        format: 'medkit',
        exportedAt: this.clock(),
        state: await this.load(),
      }),
      null,
      2,
    );
  }
  async erase(): Promise<State> {
    // Replace the single aggregate atomically; audit, idempotency records and replaced records are erased too.
    return this.store.transactWithLog(() => ({
      state: this.initial(),
      log: emptyLog,
    }));
  }
  async backupLog(): Promise<BackupLog> {
    try {
      const saved = await this.store.readLog();
      if (dropExpired(saved, this.clock()) === saved) return saved;
      await this.store.transactWithLog((current, log) => ({
        state: current ?? this.initial(),
        log: dropExpired(log, this.clock()),
      }));
      return await this.store.readLog();
    } catch {
      // The records matter more than the notes about their backups.
      return emptyLog;
    }
  }
  /** Call this after the file was handed over, so that a failed export is not noted. */
  async noteExport(): Promise<void> {
    await this.store.transactWithLog((current, log) => ({
      state: current ?? this.initial(),
      log: { ...log, exportedAt: this.clock() },
    }));
  }
  restore(backup: Backup, seen: State): Promise<State> {
    return this.store.transactWithLog((current, log) =>
      applyBackup(current, log, backup, seen, this.clock()),
    );
  }
  undoRestore(seen: State): Promise<State> {
    return this.store.transactWithLog((current, log) =>
      undoBackup(current, dropExpired(log, this.clock()), seen),
    );
  }
  close() {
    this.store.close();
  }
}
