import { openDatabase } from '../integrations/server/sqlite';
import { afterEach, expect, it, vi } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { openIndexedDb } from '../src/storage/indexeddb';
import { randomUUID } from 'node:crypto';
import { ConnectedService } from '../src/storage/connected-client';
import type { RecordStore } from '../src/application/service';
import { emptyState, type State } from '../src/domain/model';
import { fixture, medicineInput, mutate } from './fixtures';
import { english } from '../src/i18n';
import { RequestError } from '../integrations/server/database';
import { Records } from '../integrations/server/records';

afterEach(() => vi.unstubAllGlobals());
function setup(initial: State | null = null) {
  let cached = initial;
  const cache: RecordStore = {
    read: async () => cached,
    transact: async (update) => (cached = update(cached)),
    clear: async () => {
      cached = null;
    },
    close: () => {},
  };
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

const reply = (state: State, version: number) =>
  Response.json({ state, version });

function delayedRequest() {
  let finish!: (response: Response) => void;
  const delayed = new Promise<Response>((resolve) => {
    finish = resolve;
  });
  const fetcher = vi
    .fn()
    .mockReturnValueOnce(delayed)
    .mockRejectedValue(new TypeError('Offline'));
  vi.stubGlobal('fetch', fetcher);
  return { finish, fetcher };
}

it('keeps a saved dose on screen and after an offline restart across tabs', async () => {
  const f = fixture();
  const factory = new IDBFactory();
  const tab = async () =>
    new ConnectedService(
      await openIndexedDb('downloads', factory),
      f.state.profile.id,
    );
  const a = await tab(),
    b = await tab();
  vi.stubGlobal('fetch', async () => reply(f.state, 1));
  await a.load();
  await b.load();
  const { finish, fetcher } = delayedRequest();
  const refresh = a.load();
  const other = delayedRequest();
  const across = b.load();
  const command = f.dose();
  const saved = mutate(f.state, command);
  other.fetcher.mockResolvedValueOnce(reply(saved, 2));
  const result = await a.execute({
    operationId: randomUUID(),
    commands: [command],
  });
  expect(result.doses).toHaveLength(1);
  finish(reply(f.state, 1));
  other.finish(reply(f.state, 1));
  const late = await Promise.all([refresh, across]);
  a.close();
  b.close();
  const restarted = await tab();
  const offline = await restarted.load();
  restarted.close();
  expect(
    [...late, offline].map((state) => [
      state.doses.length,
      state.batches[0]!.quantity,
    ]),
  ).toEqual([
    [1, 9],
    [1, 9],
    [1, 9],
  ]);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('keeps a newer save from another device when a local save returns late', async () => {
  const { client, cache, f } = setup();
  vi.stubGlobal('fetch', async () => reply(f.state, 1));
  await client.load();
  const { finish, fetcher } = delayedRequest();
  const command = f.dose();
  const local = mutate(f.state, command);
  const remote = mutate(local, f.dose());
  const slow = client.execute({
    operationId: randomUUID(),
    commands: [command],
  });
  fetcher.mockResolvedValueOnce(reply(remote, 3));
  await client.load();
  finish(reply(local, 2));
  expect(await slow).toEqual(remote);
  expect(await cache.read()).toEqual(remote);
});

it('accepts a newer device version even from the earlier request', async () => {
  const { client, cache, f } = setup();
  const remote = mutate(f.state, f.dose());
  const { finish, fetcher } = delayedRequest();
  const slow = client.load();
  fetcher.mockResolvedValueOnce(reply(f.state, 1));
  await client.load();
  finish(reply(remote, 2));
  expect(await slow).toEqual(remote);
  expect(await cache.read()).toEqual(remote);
});

it.each(['erase', 'undo'])(
  'keeps the records after %s when a refresh returns late',
  async (action) => {
    const { client, cache, f } = setup();
    const dose = f.dose();
    const taken = mutate(f.state, dose);
    const next =
      action === 'erase'
        ? emptyState(f.state.profile.id)
        : mutate(taken, {
            type: 'dose.void',
            id: dose.id,
            reason: 'Example',
            returnStock: true,
          });
    vi.stubGlobal('fetch', async () => reply(taken, 1));
    await client.load();
    const { finish, fetcher } = delayedRequest();
    const slow = client.load();
    fetcher.mockResolvedValueOnce(reply(next, 2));
    if (action === 'erase') await client.erase();
    else await client.load();
    finish(reply(taken, 1));
    expect(await slow).toEqual(next);
    expect(await cache.read()).toEqual(next);
  },
);

it('keeps the second theme when the first successful save returns last', async () => {
  const { client, cache, f } = setup();
  const theme = (value: 'dark' | 'light') => ({
    type: 'preferences.save' as const,
    id: f.state.profile.id,
    theme: value,
  });
  const save = (value: 'dark' | 'light') =>
    client.execute({ operationId: randomUUID(), commands: [theme(value)] });
  const dark = mutate(f.state, theme('dark'));
  const light = mutate(dark, theme('light'));
  vi.stubGlobal('fetch', async () => reply(f.state, 1));
  await client.load();
  const { finish, fetcher } = delayedRequest();
  const slow = save('dark');
  fetcher
    .mockResolvedValueOnce(reply(dark, 2))
    .mockResolvedValueOnce(reply(light, 3));
  await client.load();
  await save('light');
  finish(reply(dark, 2));
  expect(await slow).toEqual(light);
  expect(await cache.read()).toEqual(light);
});

it('confirms a lower version after an offline read and can save to a restored server', async () => {
  const { client, f } = setup();
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(reply(mutate(f.state, f.dose()), 8))
    .mockRejectedValueOnce(new TypeError('Offline'))
    .mockResolvedValueOnce(reply(f.state, 1))
    .mockResolvedValueOnce(reply(f.state, 1));
  vi.stubGlobal('fetch', fetcher);
  await client.load();
  await client.load();
  const command = f.dose(2);
  const mutation = { operationId: randomUUID(), commands: [command] };
  await expect(client.execute(mutation)).rejects.toThrow('Refresh');
  expect(await client.load()).toEqual(f.state);
  expect(fetcher).toHaveBeenCalledTimes(4);
  fetcher.mockResolvedValueOnce(reply(mutate(f.state, command), 2));
  await client.execute(mutation);
  expect(JSON.parse(fetcher.mock.lastCall![1].body).version).toBe(1);
});

it('ignores a failed refresh that overlaps a successful save', async () => {
  const { client, f } = setup();
  vi.stubGlobal('fetch', async () => reply(f.state, 1));
  await client.load();
  const { finish, fetcher } = delayedRequest();
  const refresh = client.load();
  const command = f.dose();
  const saved = mutate(f.state, command);
  fetcher.mockResolvedValueOnce(reply(saved, 2));
  await client.execute({ operationId: randomUUID(), commands: [command] });
  finish(Response.json({ error: 'Expired' }, { status: 401 }));
  expect(await refresh).toEqual(saved);
  expect(client.syncProblem).toEqual([]);
  expect(client.signInRequired).toBe(false);
});

it('keeps a save that arrives while confirming a possible restore', async () => {
  const { client, cache, f } = setup();
  const initial = mutate(f.state, f.dose());
  const next = mutate(initial, f.dose());
  vi.stubGlobal('fetch', async () => reply(initial, 8));
  await client.load();
  const { finish, fetcher } = delayedRequest();
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(reply(f.state, 1))
      .mockImplementation(fetcher),
  );
  const low = client.load();
  await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
  fetcher.mockResolvedValueOnce(reply(next, 9));
  await client.load();
  finish(reply(f.state, 1));
  expect(await low).toEqual(next);
  expect(await cache.read()).toEqual(next);
});

it('checks a response sent before another tab confirmed a restore', async () => {
  const f = fixture();
  const factory = new IDBFactory();
  const tab = async () =>
    new ConnectedService(
      await openIndexedDb('restore', factory),
      f.state.profile.id,
    );
  const a = await tab(),
    b = await tab();
  const old = mutate(f.state, f.dose());
  vi.stubGlobal('fetch', async () => reply(old, 8));
  await a.load();
  await b.load();
  const { finish, fetcher } = delayedRequest();
  const pending = b.load();
  fetcher.mockImplementation(async () => reply(f.state, 1));
  expect(await a.load()).toEqual(f.state);
  finish(reply(old, 8));
  expect(await pending).toEqual(f.state);
  fetcher.mockRejectedValue(new TypeError('Offline'));
  expect(await a.load()).toEqual(f.state);
  a.close();
  b.close();
});
