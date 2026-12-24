import { openDatabase } from '../integrations/server/sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Backup } from '../src/application/backup';
import { randomUUID } from 'node:crypto';
import { ConnectedService } from '../src/storage/connected-client';
import type { State } from '../src/domain/model';
import { fixture, medicineInput, memoryStore, now } from './fixtures';
import { english } from '../src/i18n';
import { RequestError } from '../integrations/server/database';
import { Records } from '../integrations/server/records';

afterEach(() => vi.unstubAllGlobals());
function setup(initial: State | null = null) {
  const cache = memoryStore(initial);
  const f = fixture();
  const subject = initial?.profile.id ?? f.state.profile.id;
  return { cache, client: new ConnectedService(cache, subject), f, subject };
}
it('reads cached records offline and blocks writes until a current server version is loaded', async () => {
  const f = fixture(),
    s = setup(f.state);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Offline')));
  expect((await s.client.load()).medicines).toHaveLength(1);
  expect(english.say(s.client.syncProblem)).toContain('last downloaded');
  await expect(
    s.client.execute({ operationId: randomUUID(), commands: [f.dose()] }),
  ).rejects.toThrow('Refresh');
});
it('asks for a new sign-in only when the server rejects the session', async () => {
  const f = fixture(),
    s = setup(f.state);
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      new Response(
        JSON.stringify({ error: 'Sign in again to access this space.' }),
        { status: 401 },
      ),
    );
  vi.stubGlobal('fetch', fetcher);
  expect((await s.client.load()).medicines).toHaveLength(1);
  expect(s.client.signInRequired).toBe(true);
  expect(english.say(s.client.syncProblem)).toBe(
    'Your session has expired. Showing the last downloaded records. Changes require a connection.',
  );
  fetcher.mockRejectedValue(new TypeError('Offline'));
  await s.client.load();
  expect(s.client.signInRequired).toBe(false);
  fetcher.mockResolvedValue(
    new Response(JSON.stringify({ state: f.state, version: 1 })),
  );
  await s.client.load();
  expect(s.client.signInRequired).toBe(false);
});
it('does not replace downloaded records on a version conflict or another account response', async () => {
  const s = setup();
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ state: s.f.state, version: 5 })),
    );
  vi.stubGlobal('fetch', fetcher);
  await s.client.load();
  fetcher.mockResolvedValue(
    new Response(JSON.stringify({ error: 'Records changed. Refresh.' }), {
      status: 409,
    }),
  );
  await expect(
    s.client.execute({ operationId: randomUUID(), commands: [s.f.dose()] }),
  ).rejects.toThrow('Records changed');
  expect((await s.cache.read())!.batches[0]!.quantity).toBe(10);
  fetcher.mockResolvedValue(
    new Response(JSON.stringify({ state: fixture().state, version: 6 })),
  );
  expect((await s.client.load()).profile.id).toBe(s.subject);
  expect(english.say(s.client.syncProblem)).toContain('does not match');
});
it('reports server success even when the offline cache fails', async () => {
  const s = setup();
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ state: s.f.state, version: 1 })),
      ),
  );
  s.cache.transact = async () => {
    throw new Error('Disk full');
  };
  expect((await s.client.load()).medicines).toHaveLength(1);
  expect(english.say(s.client.syncProblem)).toContain('Saved online');
});
it('does not repopulate a cache from an in-flight response after sign-out', async () => {
  const s = setup();
  let resolve!: (r: Response) => void;
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(
      () =>
        new Promise<Response>((r) => {
          resolve = r;
        }),
    ),
  );
  const pending = s.client.load();
  s.client.close();
  resolve(new Response(JSON.stringify({ state: s.f.state, version: 1 })));
  await expect(pending).rejects.toThrow('ended');
  expect(await s.cache.read()).toBeNull();
});

it('retries an uncertain form save with the original payload and deducts stock only once', async () => {
  const s = setup();
  const db = openDatabase(':memory:');
  await db.save(s.subject, s.f.state, 1);
  const records = new Records(db);
  let dropResponse = true;
  const sent: unknown[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      if (init.method === 'GET')
        return Response.json(await db.records(s.subject));
      const mutation = JSON.parse(init.body as string);
      sent.push(mutation);
      const result = await records.execute(s.subject, mutation);
      if (dropResponse) {
        dropResponse = false;
        throw new TypeError('Response lost after commit');
      }
      return Response.json(result);
    }),
  );
  try {
    const snapshot = await s.client.load();
    const edit = s.client.beginEdit(randomUUID(), snapshot);
    const original = s.f.dose();
    await expect(edit.execute([original])).rejects.toThrow(
      'original submission',
    );
    await s.client.load();
    // Forms can regenerate IDs, or the user can edit fields after an uncertain response.
    await edit.execute([s.f.dose(2)]);
    expect(sent[1]).toEqual(sent[0]);
    expect((await db.records(s.subject)).state.doses).toHaveLength(1);
    expect((await db.records(s.subject)).state.doses[0]!.id).toBe(original.id);
    expect((await db.records(s.subject)).state.batches[0]!.quantity).toBe(9);
  } finally {
    db.close();
  }
});
it('keeps the displayed form version after a background refresh and rejects stale edits', async () => {
  const s = setup();
  const db = openDatabase(':memory:');
  await db.save(s.subject, s.f.state, 1);
  const records = new Records(db);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      if (init.method === 'GET')
        return Response.json(await db.records(s.subject));
      try {
        return Response.json(
          await records.execute(s.subject, JSON.parse(init.body as string)),
        );
      } catch (e) {
        if (!(e instanceof RequestError)) throw e;
        return Response.json({ error: e.message }, { status: e.status });
      }
    }),
  );
  try {
    const displayed = await s.client.load();
    await records.execute(s.subject, {
      operationId: randomUUID(),
      version: 1,
      commands: [
        {
          type: 'medicine.save',
          id: s.f.medicineId,
          data: {
            ...medicineInput,
            ingredients: [
              { name: 'Corrected ingredient', amount: 20, unit: 'mg', per: 1 },
            ],
          },
        },
      ],
    });
    await s.client.load();
    // Even if a background response arrives before the form mounts, bind to its displayed snapshot.
    const edit = s.client.beginEdit(randomUUID(), displayed);
    await expect(
      edit.execute([
        {
          type: 'medicine.save',
          id: s.f.medicineId,
          data: { ...medicineInput, notes: 'Edited note' },
        },
      ]),
    ).rejects.toThrow('Records changed');
    expect(
      (await db.records(s.subject)).state.medicines[0]!.ingredients[0]!.name,
    ).toBe('Corrected ingredient');
  } finally {
    db.close();
  }
});
it('allows correcting a definitively rejected form submission', async () => {
  const s = setup();
  const fetcher = vi
    .fn()
    .mockResolvedValue(Response.json({ state: s.f.state, version: 1 }));
  vi.stubGlobal('fetch', fetcher);
  await s.client.load();
  const edit = s.client.beginEdit(randomUUID());
  fetcher.mockResolvedValue(
    Response.json({ error: 'Invalid amount' }, { status: 400 }),
  );
  await expect(edit.execute([s.f.dose(-1)])).rejects.toThrow('Invalid amount');
  fetcher.mockResolvedValue(Response.json({ state: s.f.state, version: 2 }));
  const corrected = s.f.dose(1);
  await edit.execute([corrected]);
  expect(JSON.parse(fetcher.mock.lastCall![1].body).commands).toEqual([
    corrected,
  ]);
});

describe('restoring a backup into a connected space', () => {
  async function space(
    respond: (
      path: string,
      body: unknown,
    ) => Promise<unknown> | undefined = () => undefined,
  ) {
    const db = openDatabase(':memory:');
    const records = new Records(db);
    const subject = randomUUID();
    await db.initialize(subject);
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      const body: unknown = init.body
        ? JSON.parse(String(init.body))
        : undefined;
      const answer =
        (await respond(path, body)) ??
        (path === '/api/import'
          ? records.import(subject, body)
          : path === '/api/records' && body
            ? records.execute(subject, body)
            : db.records(subject));
      try {
        return new Response(JSON.stringify(await answer));
      } catch (error) {
        if (!(error instanceof RequestError)) throw error;
        return new Response(JSON.stringify({ error: error.message }), {
          status: error.status,
        });
      }
    });
    const client = new ConnectedService(memoryStore(), subject);
    return { client, records, subject, db };
  }
  const backup = (state: State): Backup => ({
    format: 'medkit',
    exportedAt: now,
    state,
  });

  it('fills a space that was never used and keeps its own identity', async () => {
    const { client, subject } = await space();
    const { state } = fixture();
    expect(client.restoreProblem).toBeTruthy();
    await client.load();
    expect(client.restoreProblem).toBeNull();
    const restored = await client.restore(backup(state));
    expect(restored).toEqual({
      ...state,
      profile: { ...state.profile, id: subject },
    });
    expect(english.say(client.restoreProblem!)).toContain('never used');
    expect((await client.backupLog()).exportedAt).toBe(now);
  });
  it('leaves a space with saved records alone and says what to do', async () => {
    const { client, subject, db } = await space();
    await client.load();
    await client.execute({
      operationId: randomUUID(),
      commands: [
        { type: 'medicine.save', id: randomUUID(), data: medicineInput },
      ],
    });
    const before = await db.records(subject);
    await expect(client.restore(backup(fixture().state))).rejects.toThrow(
      'sign out in Connections',
    );
    expect(await db.records(subject)).toEqual(before);
  });
  it('recognizes a restore whose answer was lost', async () => {
    const { state } = fixture();
    let lose = true;
    const s = await space((path, body) => {
      if (path !== '/api/import' || !lose) return undefined;
      lose = false;
      return s.records.import(s.subject, body).then(() => {
        throw new TypeError('Connection lost');
      });
    });
    await s.client.load();
    expect((await s.client.restore(backup(state))).medicines).toEqual(
      state.medicines,
    );
  });
  it('reports a restore that never arrived, and allows another try', async () => {
    const { state } = fixture();
    let fail = true;
    const { client } = await space((path) =>
      path === '/api/import' && fail
        ? Promise.reject(new TypeError('Offline'))
        : undefined,
    );
    await client.load();
    await expect(client.restore(backup(state))).rejects.toThrow('Cannot reach');
    fail = false;
    expect((await client.restore(backup(state))).medicines).toHaveLength(1);
  });
  it('does not claim a result while the space cannot be reached', async () => {
    let offline = false;
    const { client } = await space(() =>
      offline ? Promise.reject(new TypeError('Offline')) : undefined,
    );
    await client.load();
    offline = true;
    await expect(client.restore(backup(fixture().state))).rejects.toThrow(
      'does not know whether',
    );
    await expect(client.restore(backup(fixture().state))).rejects.toThrow(
      'Reconnect',
    );
  });
  it('explains a backup that is too large before sending it', async () => {
    const sent: string[] = [];
    const { client } = await space((path) => {
      sent.push(path);
      return undefined;
    });
    await client.load();
    const { state } = fixture();
    const medicine = state.medicines[0]!;
    state.medicines.push(
      ...Array.from({ length: 300 }, () => ({
        ...medicine,
        id: randomUUID(),
        notes: 'x'.repeat(4000),
      })),
    );
    await expect(client.restore(backup(state))).rejects.toThrow('too large');
    expect(sent).not.toContain('/api/import');
  });
  it('notes the last export with the downloaded copy', async () => {
    const { client } = await space();
    await client.load();
    expect((await client.backupLog()).exportedAt).toBeNull();
    await client.noteExport();
    expect((await client.backupLog()).exportedAt).not.toBeNull();
    await client.load();
    expect((await client.backupLog()).exportedAt).not.toBeNull();
  });
});
