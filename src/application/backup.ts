import { z } from 'zod';
import { validateState } from '../domain/invariants';
import {
  exportSchema,
  stateSchema,
  timestampSchema,
  type State,
} from '../domain/model';
import { userError } from '../i18n';

export type Backup = z.infer<typeof exportSchema>;

/** Far above years of personal records, and small enough for a phone to read at once. */
export const maxBackupBytes = 20 * 1024 * 1024;
export const undoDays = 30;

/** Kept next to the records on this device. It is never part of an export. */
export const backupLogSchema = z
  .object({
    /** When the current records were last written to a file. */
    exportedAt: timestampSchema.nullable(),
    /** What the last restore replaced, so that it can be undone once. */
    replaced: z
      .object({
        state: stateSchema,
        exportedAt: timestampSchema.nullable(),
        restoredAt: timestampSchema,
        /** The revision that the restore wrote. A later one means that records changed since. */
        revision: z.number().int().nonnegative(),
      })
      .strict()
      .nullable(),
  })
  .strict();
export type BackupLog = z.infer<typeof backupLogSchema>;
export type Replaced = NonNullable<BackupLog['replaced']>;
export const emptyLog: BackupLog = { exportedAt: null, replaced: null };

/** Damaged notes about backups must never keep a person from opening the records. */
export function readLog(value: unknown): BackupLog {
  const log = backupLogSchema.safeParse(value);
  return log.success ? log.data : emptyLog;
}

const formatSchema = z.object({ format: z.literal('medkit') });
const newerSchema = z.object({
  state: z.object({ schemaVersion: z.number().gt(1) }),
});

/** Reads an exported file. Errors say what to do and never repeat the content. */
export function parseBackup(text: string): Backup {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    // A file that was cut short still starts like an export.
    throw userError(
      /^\s*\{\s*"format"\s*:\s*"medkit"/.test(text)
        ? 'error.backupDamaged'
        : 'error.notBackup',
    );
  }
  if (!formatSchema.safeParse(value).success)
    throw userError('error.notBackup');
  if (newerSchema.safeParse(value).success)
    throw userError('error.backupNewer');
  let backup: Backup;
  try {
    backup = exportSchema.parse(value);
    validateState(backup.state);
  } catch {
    throw userError('error.backupDamaged');
  }
  if (backup.state.dataset !== 'personal')
    throw userError('error.backupSample');
  return backup;
}

export const sameRecords = (a: State | null, b: State) =>
  JSON.stringify(a) === JSON.stringify(b);

export function undoUntil({ restoredAt }: Replaced): string {
  return new Date(Date.parse(restoredAt) + undoDays * 86_400_000).toISOString();
}

/** Drops the replaced records when the time to undo has passed. */
export function dropExpired(log: BackupLog, now: string): BackupLog {
  return log.replaced && Date.parse(undoUntil(log.replaced)) <= Date.parse(now)
    ? { ...log, replaced: null }
    : log;
}

/** True when records changed after the last restore. Undoing it would remove those changes. */
export const changedSinceRestore = (current: State, replaced: Replaced) =>
  current.revision !== replaced.revision;

export interface StoredRecords {
  state: State;
  log: BackupLog;
}

function checkSeen(current: State | null, seen: State): asserts current {
  if (!sameRecords(current, seen)) throw userError('error.restoreChanged');
}

/** Replaces all records. `seen` is what the person compared the backup with. */
export function applyBackup(
  current: State | null,
  log: BackupLog,
  backup: Backup,
  seen: State,
  now: string,
): StoredRecords {
  checkSeen(current, seen);
  const { revision } = backup.state;
  return {
    state: backup.state,
    log: {
      exportedAt: backup.exportedAt,
      replaced:
        log.replaced &&
        hasRecords(log.replaced.state) &&
        !changedSinceRestore(current, log.replaced)
          ? // The current records are only the last backup. The way back leads to the person's own.
            { ...log.replaced, restoredAt: now, revision }
          : {
              state: current,
              exportedAt: log.exportedAt,
              restoredAt: now,
              revision,
            },
    },
  };
}

export function undoBackup(
  current: State | null,
  log: BackupLog,
  seen: State,
): StoredRecords {
  if (!log.replaced) throw userError('error.undoUnavailable');
  checkSeen(current, seen);
  return {
    state: log.replaced.state,
    log: { exportedAt: log.replaced.exportedAt, replaced: null },
  };
}

export const recordKinds = [
  'medicines',
  'batches',
  'regimens',
  'doses',
  'episodes',
  'observations',
  'consultations',
] as const;

export interface KindComparison {
  kind: (typeof recordKinds)[number];
  now: number;
  after: number;
  added: number;
  changed: number;
  removed: number;
}
export interface Comparison {
  kinds: KindComparison[];
  /** Allergies and other health context. */
  safety: 'same' | 'added' | 'replaced' | 'removed';
  removedMedicines: string[];
  same: boolean;
}

function compareSafety(
  { profile: now }: State,
  { profile: after }: State,
): Comparison['safety'] {
  if (
    JSON.stringify({ ...now, id: '' }) === JSON.stringify({ ...after, id: '' })
  )
    return 'same';
  if (now.allergyStatus === 'unknown' && now.riskStatus === 'unknown')
    return 'added';
  const lost =
    now.allergies.some((allergy) => !after.allergies.includes(allergy)) ||
    (now.allergyStatus !== 'unknown' && after.allergyStatus === 'unknown') ||
    (now.riskStatus === 'recorded' && after.riskStatus === 'unknown');
  return lost ? 'removed' : 'replaced';
}

/** What a person gains and loses when `after` replaces `now`. */
export function compareRecords(now: State, after: State): Comparison {
  const kinds = recordKinds.map((kind): KindComparison => {
    const saved = (state: State) =>
      new Map(
        state[kind].map((item): [string, string] => [
          item.id,
          JSON.stringify(item),
        ]),
      );
    const before = saved(now);
    const next = saved(after);
    const kept = [...next].filter(([id]) => before.has(id));
    return {
      kind,
      now: before.size,
      after: next.size,
      added: next.size - kept.length,
      changed: kept.filter(([id, item]) => before.get(id) !== item).length,
      removed: before.size - kept.length,
    };
  });
  const safety = compareSafety(now, after);
  const kept = new Set(after.medicines.map(({ id }) => id));
  return {
    kinds,
    safety,
    removedMedicines: now.medicines
      .filter(({ id }) => !kept.has(id))
      .map(({ name }) => name),
    same:
      safety === 'same' &&
      kinds.every((row) => !row.added && !row.changed && !row.removed) &&
      JSON.stringify(now.audit) === JSON.stringify(after.audit),
  };
}

export const hasRecords = (state: State) =>
  recordKinds.some((kind) => state[kind].length > 0) ||
  state.profile.allergyStatus !== 'unknown' ||
  state.profile.riskStatus !== 'unknown';
