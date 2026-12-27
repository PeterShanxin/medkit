import { randomUUID } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { openIndexedDb } from '../src/storage/indexeddb';
import { MedkitService } from '../src/application/service';
import { emptyState } from '../src/domain/model';
import { fixture, medicineInput, now } from './fixtures';

describe('atomic local persistence', () => {
  it('persists records after the store closes and reopens', async () => {
    const factory = new IDBFactory();
    const { state } = fixture();
    const first = await openIndexedDb('restart', factory);
    await first.transact(() => state);
    first.close();
    const second = await openIndexedDb('restart', factory);
    expect(await second.read()).toEqual(state);
    second.close();
  });
  it('serializes concurrent writers without losing a dose or stock update', async () => {
    const factory = new IDBFactory();
    const { state, dose } = fixture();
    const first = await openIndexedDb('concurrent', factory);
    const second = await openIndexedDb('concurrent', factory);
    await first.transact(() => state);
    const a = new MedkitService(
      first,
      () => emptyState(randomUUID()),
      () => now,
    );
    const b = new MedkitService(
      second,
      () => emptyState(randomUUID()),
      () => now,
    );
    await Promise.all([
      a.execute({ operationId: randomUUID(), commands: [dose(2)] }),
      b.execute({ operationId: randomUUID(), commands: [dose(3)] }),
    ]);
    const saved = await a.load();
    expect(saved.doses).toHaveLength(2);
    expect(saved.batches[0]!.quantity).toBe(5);
    a.close();
    b.close();
  });
  it('rolls back an entire compound transaction on validation failure', async () => {
    const factory = new IDBFactory();
    const { state, dose } = fixture();
    const store = await openIndexedDb('rollback', factory);
    await store.transact(() => state);
    const service = new MedkitService(
      store,
      () => state,
      () => now,
    );
    await expect(
      service.execute({
        operationId: randomUUID(),
        commands: [dose(2), dose(20)],
      }),
    ).rejects.toThrow('insufficient');
    expect(await store.read()).toEqual(state);
    service.close();
  });
  it('exports validated data and erases all personal record collections', async () => {
    const factory = new IDBFactory();
    const { state, dose } = fixture();
    const store = await openIndexedDb('export-delete', factory);
    await store.transact(() => state);
    const service = new MedkitService(
      store,
      () => emptyState(randomUUID()),
      () => now,
    );
    await service.execute({ operationId: randomUUID(), commands: [dose()] });
    const exported = JSON.parse(await service.export());
    expect(exported.state.doses).toHaveLength(1);
    await service.erase();
    const erased = await service.load();
    expect(erased.medicines).toEqual([]);
    expect(erased.audit).toEqual([]);
    expect(erased.appliedCommands).toEqual([]);
    expect(erased.profile.id).not.toBe(state.profile.id);
    service.close();
  });
  it('does not overwrite unreadable or future-version data', async () => {
    const factory = new IDBFactory();
    const store = await openIndexedDb('future', factory);
    store.close();
    await new Promise<void>((resolve, reject) => {
      const request = factory.open('future', 1);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction('records', 'readwrite');
        tx.objectStore('records').put({ schemaVersion: 99 }, 'state');
        tx.oncomplete = () => {
          request.result.close();
          resolve();
        };
      };
    });
    const reopened = await openIndexedDb('future', factory);
    const service = new MedkitService(reopened, () => emptyState(randomUUID()));
    await expect(service.load()).rejects.toThrow('have not been changed');
    await expect(reopened.read()).rejects.toThrow('have not been changed');
    service.close();
  });
});

const conflict = { detail: { key: 'error.editConflict' } };

it.each(['allergies', 'notes'])(
  'keeps the first profile save (%s) when another tab has an open form',
  async (first) => {
    const factory = new IDBFactory();
    const { state } = fixture();
    const tab = async () =>
      new MedkitService(
        await openIndexedDb('profile', factory),
        () => state,
        () => now,
      );
    const a = await tab();
    const b = await tab();
    try {
      const opened = await b.load();
      const stale = b.beginEdit(randomUUID(), opened);
      const id = opened.profile.id;
      const allergy = {
        allergyStatus: 'recorded' as const,
        allergies: ['Example pollen'],
      };
      const note = {
        riskStatus: 'recorded' as const,
        riskNotes: 'Example context',
      };
      const save = (includeAllergy: boolean, includeNote: boolean) => ({
        type: 'profile.save' as const,
        id,
        data: {
          ...(includeAllergy
            ? allergy
            : { allergyStatus: 'unknown' as const, allergies: [] }),
          ...(includeNote
            ? note
            : { riskStatus: 'unknown' as const, riskNotes: '' }),
        },
      });
      const edit = a.beginEdit(randomUUID(), await a.load());
      const command = save(first === 'allergies', first === 'notes');
      const saved = await edit.execute([command]);
      const refreshed = await b.load();
      expect(refreshed.profile).toMatchObject(command.data);
      await expect(
        stale.execute([save(first !== 'allergies', first !== 'notes')]),
      ).rejects.toMatchObject(conflict);
      expect(await a.load()).toEqual(saved);
      const reopened = await b
        .beginEdit(randomUUID(), refreshed)
        .execute([save(true, true)]);
      expect(reopened.profile).toMatchObject({ ...allergy, ...note });
      expect(await edit.execute([command])).toEqual(reopened);
    } finally {
      a.close();
      b.close();
    }
  },
);

it('checks only the details the form replaces, inside the transaction', async () => {
  const { state, dose, medicineId, batchId } = fixture();
  const service = new MedkitService(
    await openIndexedDb('fields', new IDBFactory()),
    () => state,
    () => now,
  );
  try {
    const open = () => service.beginEdit(randomUUID(), state);
    const medicine = {
      type: 'medicine.save' as const,
      id: medicineId,
      data: { ...medicineInput, name: 'Changed label' },
    };
    const batch = {
      type: 'batch.update' as const,
      id: batchId,
      data: {
        location: 'New shelf',
        expiresOn: null,
        acquiredOn: null,
        lowStockAt: 1,
      },
    };
    const profile = open();
    await open().execute([
      dose(),
      { type: 'preferences.save', id: state.profile.id, theme: 'dark' },
    ]);
    const saved = await open().execute([medicine, batch]);
    expect(saved.batches[0]!.quantity).toBe(9);
    await expect(
      open().execute([{ ...medicine, data: medicineInput }]),
    ).rejects.toMatchObject(conflict);
    await expect(
      open().execute([
        { ...batch, data: { ...batch.data, location: 'Old shelf' } },
      ]),
    ).rejects.toMatchObject(conflict);
    const updated = await profile.execute([
      {
        type: 'profile.save',
        id: state.profile.id,
        data: {
          allergies: [],
          allergyStatus: 'unknown',
          riskStatus: 'recorded',
          riskNotes: 'Example',
        },
      },
    ]);
    expect(updated.medicines).toEqual(saved.medicines);
    expect(updated.batches).toEqual(saved.batches);
  } finally {
    service.close();
  }
});
