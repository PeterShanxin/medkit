import { type Command, type Mutation } from '../domain/commands';
import { validateState } from '../domain/invariants';
import { exportSchema, type State } from '../domain/model';
import { transition } from '../domain/transition';
import { userError } from '../i18n';

export interface RecordStore {
  read(): Promise<State | null>;
  // Only the connected Web cache stores a server version alongside the records.
  transact(
    update: (current: State | null, serverVersion?: number) => State,
    downloadVersion?: number,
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

// Compare the details a local form replaces. A dose can change stock while
// batch details are open without changing anything in that form.
function editedDetails(state: State, command: Command) {
  switch (command.type) {
    case 'profile.save':
      return state.profile;
    case 'medicine.save':
      return state.medicines.find((item) => item.id === command.id);
    case 'batch.update': {
      const batch = state.batches.find((item) => item.id === command.id);
      return (
        batch && [
          batch.expiresOn,
          batch.acquiredOn,
          batch.location,
          batch.lowStockAt,
        ]
      );
    }
  }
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
  execute(mutation: Mutation, snapshot?: State | null): Promise<State> {
    return this.store.transact((value) => {
      const current = value ?? this.initial();
      if (snapshot && !current.appliedCommands.includes(mutation.operationId)) {
        for (const command of mutation.commands) {
          if (
            JSON.stringify(editedDetails(snapshot, command)) !==
            JSON.stringify(editedDetails(current, command))
          )
            throw userError('error.editConflict');
        }
      }
      return applyRecordMutation(current, mutation, this.clock());
    });
  }
  beginEdit(operationId: string, snapshot?: State | null): RecordEdit {
    return {
      execute: (commands) => this.execute({ operationId, commands }, snapshot),
    };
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
    // Replace the single aggregate atomically; audit and idempotency records are erased too.
    return this.store.transact(() => this.initial());
  }
  close() {
    this.store.close();
  }
}
