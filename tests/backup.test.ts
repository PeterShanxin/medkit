import { randomUUID } from 'node:crypto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  compareRecords,
  hasRecords,
  maxBackupBytes,
  parseBackup,
  undoDays,
  type Backup,
} from '../src/application/backup';
import { createDemo } from '../src/application/demo';
import { MedkitService } from '../src/application/service';
import { emptyState, type State } from '../src/domain/model';
import { english } from '../src/i18n';
import { openIndexedDb } from '../src/storage/indexeddb';
import { fixture, medicineInput, mutate, now } from './fixtures';

afterEach(() => vi.restoreAllMocks());

const later = '2026-11-09T09:00:00.000Z';
const day = 86_400_000;

/** One of everything, with the entries that are easy to lose: corrected, archived and discarded ones. */
function fullRecords(): State {
  const { state: first, batchId, medicineId, dose } = fixture();
  const episodeId = randomUUID();
  const planId = randomUUID();
  const voided = dose(2);
  const archived = randomUUID();
  const oldBatch = randomUUID();
  const steps: Parameters<typeof mutate>[1][] = [
    {
      type: 'episode.add',
      id: episodeId,
      data: { title: 'Synthetic cold', onsetAt: now, notes: '示例 "notes"\n' },
    },
    {
      type: 'observation.add',
      id: randomUUID(),
      data: {
        episodeId,
        symptom: 'Runny nose',
        severity: 'mild',
        at: now,
        notes: '',
      },
    },
    {
      type: 'consultation.add',
      id: randomUUID(),
      data: {
        episodeId,
        at: now,
        notes: 'Synthetic consultation',
        diagnosis: '',
        diagnosisSource: 'user-reported',
      },
    },
    {
      type: 'regimen.add',
      id: planId,
      data: {
        medicineId,
        amount: 1,
        unit: 'tablet',
        instructions: 'Synthetic instruction',
        kind: 'scheduled',
        times: ['08:00', '20:00'],
        startOn: '2026-11-01',
        endOn: null,
        source: 'user',
        episodeId,
      },
    },
    voided,
    dose(1.5),
    {
      type: 'dose.record',
      id: randomUUID(),
      data: {
        ...dose().data,
        batchId: null,
        regimenId: planId,
        episodeId,
        outcome: 'missed',
        deductStock: false,
      },
    },
    {
      type: 'dose.void',
      id: voided.id,
      reason: 'Entered twice',
      returnStock: true,
    },
    {
      type: 'batch.adjust',
      id: batchId,
      quantity: 7.25,
      reason: 'Recount',
    },
    { type: 'medicine.save', id: archived, data: medicineInput },
    {
      type: 'batch.add',
      id: oldBatch,
      data: {
        medicineId: archived,
        quantity: 3,
        expiresOn: null,
        acquiredOn: null,
        location: '',
        lowStockAt: 0,
      },
    },
    { type: 'batch.discard', id: oldBatch },
    { type: 'medicine.archive', id: archived, archived: true },
    { type: 'episode.resolve', id: episodeId, at: now },
    {
      type: 'profile.save',
      id: first.profile.id,
      data: {
        allergyStatus: 'recorded',
        allergies: ['青霉素'],
        riskStatus: 'recorded',
        riskNotes: 'Synthetic context',
      },
    },
    { type: 'preferences.save', id: first.profile.id, theme: 'dark' },
  ];
  return steps.reduce((state, step) => mutate(state, step), first);
}

async function open(
  factory: IDBFactory,
  clock: () => string = () => now,
  name = 'records',
) {
  const store = await openIndexedDb(name, factory);
  const service = new MedkitService(
    store,
    () => emptyState(randomUUID()),
    clock,
  );
  return { store, service };
}
const backupOf = (state: State): Backup => ({
  format: 'medkit',
  exportedAt: now,
  state,
});
/** Records a new medicine, so that the revision moves on. */
const edit = (service: MedkitService, name = 'Added later') =>
  service.execute({
    operationId: randomUUID(),
    commands: [
      {
        type: 'medicine.save',
        id: randomUUID(),
        data: { ...medicineInput, name },
      },
    ],
  });

describe('export and restore', () => {
  it('brings every record back unchanged on another device', async () => {
    const records = fullRecords();
    const old = await open(new IDBFactory());
    await old.store.transact(() => records);
    const file = await old.service.export();

    const phone = await open(new IDBFactory());
    const seen = await phone.service.load();
    expect(hasRecords(seen)).toBe(false);
    await phone.service.restore(parseBackup(file), seen);
    const restored = await phone.service.load();
    expect(restored).toEqual(records);
    expect(JSON.parse(await phone.service.export())).toEqual(JSON.parse(file));

    // The restored records work: the next dose reduces the same stock.
    const batch = restored.batches.find((item) => !item.discarded)!;
    const after = await phone.service.execute({
      operationId: randomUUID(),
      commands: [
        {
          type: 'dose.record',
          id: randomUUID(),
          data: {
            medicineId: batch.medicineId,
            batchId: batch.id,
            regimenId: null,
            episodeId: null,
            amount: 1,
            unit: 'tablet',
            at: now,
            outcome: 'taken',
            deductStock: true,
            notes: '',
          },
        },
      ],
    });
    expect(after.batches.find(({ id }) => id === batch.id)!.quantity).toBe(
      6.25,
    );
  });
});

describe('reading a backup file', () => {
  const file = (change: (value: Record<string, any>) => void = () => {}) => {
    const value = JSON.parse(JSON.stringify(backupOf(fullRecords())));
    change(value);
    return JSON.stringify(value, null, 2);
  };
  const failure = (text: string): string => {
    try {
      parseBackup(text);
    } catch (error) {
      return (error as Error).message;
    }
    return 'accepted';
  };

  it('accepts an export with any line breaks', () => {
    expect(failure(file())).toBe('accepted');
    expect(failure(file().replaceAll('\n', '\r\n'))).toBe('accepted');
    expect(failure(JSON.stringify(JSON.parse(file())))).toBe('accepted');
    expect(failure('\uFEFF' + file())).toBe('accepted');
  });
  it.each([
    ['an empty file', ''],
    ['a consultation summary', '# MedKit consultation summary\n\nTaken: …'],
    ['a picture', '\u0089PNG\r\n\u001a\n\u0000\u0000'],
    ['another JSON file', '{"name":"medkit","version":"0.1.0"}'],
    ['a list', '[]'],
    ['nothing', 'null'],
    ['a different format', file((value) => (value.format = 'other'))],
  ])('says that %s is not a backup', (_name, text) => {
    expect(failure(text)).toContain('not a MedKit backup');
  });
  it.each([
    ['is cut short', file().slice(0, -200)],
    ['has no records', file((value) => delete value.state)],
    ['has no date', file((value) => delete value.exportedAt)],
    ['lost a list', file((value) => delete value.state.doses)],
    ['refers to a missing medicine', file((v) => v.state.medicines.pop())],
    ['has a negative stock', file((v) => (v.state.batches[0].quantity = -1))],
    ['repeats an entry', file((v) => v.state.doses.push(v.state.doses[0]))],
    ['has an unknown field', file((value) => (value.state.extra = 1))],
    ['has another version', file((value) => (value.state.schemaVersion = 0))],
  ])('rejects a backup that %s', (_name, text) => {
    expect(failure(text)).toContain('damaged or incomplete');
  });
  it('names a newer version even when its records look different', () => {
    expect(
      failure(
        file((value) => {
          value.state = { schemaVersion: 2, entries: [] };
        }),
      ),
    ).toContain('newer version');
  });
  it('rejects sample data', () => {
    expect(
      failure(JSON.stringify(backupOf(createDemo(randomUUID, english, now)))),
    ).toContain('sample data');
  });
  it('never repeats the content of the file', () => {
    for (const text of [
      'Secret diagnosis',
      '{"format":"medkit","state":"Secret diagnosis',
      file((value) => (value.state.episodes[0].title = ['Secret diagnosis'])),
      file((value) => (value.state['Secret diagnosis'] = 1)),
    ])
      expect(failure(text)).not.toContain('Secret');
  });
  it('reads years of records without a long wait', () => {
    const { state, dose } = fixture();
    const template = mutate(state, dose(1)).doses[0]!;
    state.doses = Array.from({ length: 15_000 }, () => ({
      ...template,
      id: randomUUID(),
    }));
    const text = JSON.stringify(backupOf(state), null, 2);
    expect(text.length).toBeLessThan(maxBackupBytes);
    expect(parseBackup(text).state.doses).toHaveLength(15_000);
    // The time must not grow with the product of two lists.
    state.doses = [];
    state.episodes = Array.from({ length: 20_000 }, (_, index) => ({
      id: randomUUID(),
      title: `Synthetic ${index}`,
      onsetAt: now,
      notes: '',
      createdAt: now,
      resolvedAt: null,
    }));
    state.observations = state.episodes.map(({ id }) => ({
      id: randomUUID(),
      episodeId: id,
      symptom: 'Synthetic',
      severity: 'mild',
      at: now,
      notes: '',
    }));
    const started = performance.now();
    parseBackup(JSON.stringify(backupOf(state)));
    expect(performance.now() - started).toBeLessThan(3000);
  });
});

describe('comparison before a restore', () => {
  it('counts what is added, changed and removed', () => {
    const { state, dose, batchId } = fixture();
    const backup = mutate(state, dose(1));
    let current = mutate(state, dose(2));
    current = mutate(current, dose(3));
    current = mutate(current, {
      type: 'medicine.save',
      id: randomUUID(),
      data: { ...medicineInput, name: 'Only on this device' },
    });
    const result = compareRecords(current, backup);
    const row = (kind: string) =>
      result.kinds.find((item) => item.kind === kind);
    expect(row('medicines')).toMatchObject({ now: 2, after: 1, removed: 1 });
    expect(row('doses')).toMatchObject({
      now: 2,
      after: 1,
      added: 1,
      removed: 2,
    });
    expect(row('batches')).toMatchObject({ changed: 1, added: 0, removed: 0 });
    expect(result.removedMedicines).toEqual(['Only on this device']);
    expect(result.same).toBe(false);
    expect(batchId).toBeTruthy();
  });
  it('sees no difference in the same records', () => {
    const records = fullRecords();
    const copy = JSON.parse(JSON.stringify(records)) as State;
    copy.preferences.theme = 'light';
    expect(compareRecords(records, copy).same).toBe(true);
  });
  it('points out an allergy that the backup does not have', () => {
    const records = fullRecords();
    const { profile } = records;
    const withProfile = (change: Partial<State['profile']>): State => ({
      ...records,
      profile: { ...profile, ...change },
    });
    const empty = emptyState(randomUUID());
    const safety = (now: State, after: State) =>
      compareRecords(now, after).safety;
    expect(safety(records, withProfile({ id: randomUUID() }))).toBe('same');
    expect(safety(records, empty)).toBe('removed');
    expect(safety(records, withProfile({ allergies: ['Latex'] }))).toBe(
      'removed',
    );
    expect(
      safety(records, withProfile({ allergies: ['青霉素', 'Latex'] })),
    ).toBe('replaced');
    expect(safety(empty, records)).toBe('added');
  });
});

describe('replacing the records on a device', () => {
  async function restored(clock: () => string = () => now) {
    const factory = new IDBFactory();
    const device = await open(factory, clock);
    const own = fixture().state;
    await device.store.transact(() => own);
    const backup = backupOf(fullRecords());
    await device.service.restore(backup, own);
    return { ...device, factory, own, backup };
  }

  it('changes nothing when storage fails halfway', async () => {
    const factory = new IDBFactory();
    const { store, service } = await open(factory);
    const own = fixture().state;
    await store.transact(() => own);
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (key === 'backup')
        throw new DOMException('Disk full', 'QuotaExceededError');
      return put.call(this, value, key);
    });
    await expect(
      service.restore(backupOf(fullRecords()), own),
    ).rejects.toThrow();
    vi.restoreAllMocks();
    service.close();
    const reopened = await open(factory);
    expect(await reopened.service.load()).toEqual(own);
    expect((await reopened.service.backupLog()).replaced).toBeNull();
  });
  it('refuses to replace records that changed in another tab', async () => {
    const factory = new IDBFactory();
    const a = await open(factory);
    const b = await open(factory);
    const own = fixture().state;
    await a.store.transact(() => own);
    const changed = await edit(b.service);
    await expect(
      a.service.restore(backupOf(fullRecords()), own),
    ).rejects.toThrow('nothing was replaced');
    expect(await a.service.load()).toEqual(changed);
  });
  it('lets only one of two tabs restore', async () => {
    const factory = new IDBFactory();
    const a = await open(factory);
    const b = await open(factory);
    const own = fixture().state;
    await a.store.transact(() => own);
    const results = await Promise.allSettled([
      a.service.restore(backupOf(fullRecords()), own),
      b.service.restore(backupOf(fullRecords()), own),
    ]);
    expect(results.map(({ status }) => status)).toEqual([
      'fulfilled',
      'rejected',
    ]);
    const { replaced } = await b.service.backupLog();
    expect(replaced!.state).toEqual(own);
  });
  it('can be undone once, also after a restart', async () => {
    const { service, factory, own, backup } = await restored();
    service.close();
    const reopened = await open(factory);
    const seen = await reopened.service.load();
    expect(seen).toEqual(backup.state);
    expect(await reopened.service.undoRestore(seen)).toEqual(own);
    expect(await reopened.service.load()).toEqual(own);
    await expect(reopened.service.undoRestore(own)).rejects.toThrow(
      'no longer be undone',
    );
  });
  it('does not undo over records that the person has not seen', async () => {
    const { service, backup } = await restored();
    const changed = await edit(service);
    await expect(service.undoRestore(backup.state)).rejects.toThrow(
      'nothing was replaced',
    );
    expect(await service.load()).toEqual(changed);
  });
  it('goes back one restore at a time', async () => {
    const { service, backup } = await restored();
    const second = backupOf(fullRecords());
    await service.restore(second, backup.state);
    expect(await service.undoRestore(second.state)).toEqual(backup.state);
  });
  it('goes back to the latest records when they changed between two restores', async () => {
    const { service } = await restored();
    const changed = await edit(service);
    const second = backupOf(fullRecords());
    await service.restore(second, changed);
    expect(await service.undoRestore(second.state)).toEqual(changed);
  });
  it('forgets the replaced records when the time to undo has passed', async () => {
    let time = now;
    const { service, store, backup } = await restored(() => time);
    time = new Date(Date.parse(now) + undoDays * day - 1).toISOString();
    expect((await service.backupLog()).replaced).not.toBeNull();
    time = new Date(Date.parse(now) + undoDays * day).toISOString();
    await expect(service.undoRestore(backup.state)).rejects.toThrow(
      'no longer be undone',
    );
    expect((await service.backupLog()).replaced).toBeNull();
    expect((await store.readLog()).replaced).toBeNull();
    expect(await service.load()).toEqual(backup.state);
  });
  it('deletes the replaced records together with the others', async () => {
    const { service, store } = await restored();
    await service.erase();
    expect(await store.readLog()).toEqual({ exportedAt: null, replaced: null });
    expect(hasRecords(await service.load())).toBe(false);
  });
  it('deletes replaced records that this version cannot read', async () => {
    const { service, store, factory } = await restored();
    const raw = <T>(
      use: (records: globalThis.IDBObjectStore) => IDBRequest<T>,
    ): Promise<T> =>
      new Promise((resolve, reject) => {
        const request = factory.open('records', 1);
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const tx = request.result.transaction('records', 'readwrite');
          const result = use(tx.objectStore('records'));
          tx.oncomplete = () => {
            request.result.close();
            resolve(result.result);
          };
        };
      });
    const log = await store.readLog();
    await raw((records) => records.put({ ...log, later: 1 }, 'backup'));
    await service.erase();
    expect(await raw((records) => records.get('backup'))).toEqual({
      exportedAt: null,
      replaced: null,
    });
  });
  it('dates the last export of the records that are shown', async () => {
    let time = now;
    const factory = new IDBFactory();
    const { store, service } = await open(factory, () => time);
    const own = fixture().state;
    await store.transact(() => own);
    const exportedAt = async () => (await service.backupLog()).exportedAt;
    expect(await exportedAt()).toBeNull();
    time = later;
    await service.noteExport();
    expect(await exportedAt()).toBe(later);
    const backup = backupOf(fullRecords());
    await service.restore(backup, own);
    expect(await exportedAt()).toBe(backup.exportedAt);
    await service.undoRestore(backup.state);
    expect(await exportedAt()).toBe(later);
    expect(await service.load()).toEqual(own);
  });
  it('opens the records when the notes about backups are damaged', async () => {
    const { service, factory, backup } = await restored();
    service.close();
    await new Promise<void>((resolve, reject) => {
      const request = factory.open('records', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction('records', 'readwrite');
        tx.objectStore('records').put({ exportedAt: 'yesterday' }, 'backup');
        tx.oncomplete = () => {
          request.result.close();
          resolve();
        };
      };
    });
    const reopened = await open(factory);
    expect(await reopened.service.load()).toEqual(backup.state);
    expect((await reopened.service.backupLog()).replaced).toBeNull();
    expect((await edit(reopened.service)).medicines).toHaveLength(3);
  });
});
