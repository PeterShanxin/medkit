import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import type { Express } from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import { createMcpServer } from '../integrations/mcp/server';
import { createServerApp } from '../integrations/server/app';
import { openDatabase } from '../integrations/server/sqlite';
import {
  changeSchema,
  type ConnectedRecords,
} from '../src/application/connected/contracts';
import { planOf, statusCommand } from '../src/application/plans';
import type { RecordStore } from '../src/application/service';
import type { Command } from '../src/domain/commands';
import { exportSchema, regimenSchema, type State } from '../src/domain/model';
import { validateState } from '../src/domain/invariants';
import { ConnectedService } from '../src/storage/connected-client';
import { fixture, mutate, now } from './fixtures';

const statusCommands = (...plan: Parameters<typeof statusCommand>) => [
  statusCommand(...plan),
];

const cleanup: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const planId = randomUUID();
function withPlan() {
  const f = fixture();
  const data: Extract<Command, { type: 'regimen.add' }>['data'] = {
    medicineId: f.medicineId,
    amount: 1,
    unit: 'tablet',
    instructions: 'After breakfast',
    kind: 'scheduled',
    times: ['08:00'],
    startOn: '2026-11-01',
    endOn: null,
    source: 'user',
    episodeId: null,
  };
  const state = mutate(f.state, { type: 'regimen.add', id: planId, data });
  const change = (
    from: State,
    changes: Partial<typeof data>,
  ): Extract<Command, { type: 'regimen.change' }> => ({
    type: 'regimen.change',
    id: randomUUID(),
    replaces: planId,
    seen: from.regimens.find((plan) => plan.id === planId)!.updatedAt,
    started: true,
    data: { ...data, amount: 2, times: ['08:00', '20:00'], ...changes },
  });
  return { ...f, state, change };
}

describe('an assistant', () => {
  async function connect(state: State) {
    const writer = {
      prepare: vi.fn(),
      save: vi.fn(),
      status: vi.fn(),
      reviewUrl: 'https://medkit.example/connections',
    };
    const server = createMcpServer(async () => ({ state, snapshotAt: now }), {
      writer,
      live: true,
    });
    const client = new Client({ name: 'test', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    cleanup.push(
      () => server.close(),
      () => client.close(),
    );
    const read = async (name: string, args: Record<string, unknown>) => {
      const result = await client.callTool({ name, arguments: args });
      expect(result.isError).not.toBe(true);
      return result.structuredContent as { data: any; limitations: string };
    };
    return { client, writer, read };
  }

  it('reads the version of the day where the person is', async () => {
    // 15 November, 02:00 in Singapore. Los Angeles still has 14 November.
    vi.useFakeTimers({
      now: Date.parse('2026-11-14T18:00:00.000Z'),
      toFake: ['Date'],
    });
    const f = withPlan();
    const change = f.change(f.state, { startOn: '2026-11-15' });
    const state = mutate(f.state, change);
    const { read } = await connect(state);
    for (const [timeZone, id, planned] of [
      ['Asia/Singapore', change.id, false],
      ['Pacific/Kiritimati', change.id, false],
      ['America/Los_Angeles', planId, true],
      ['Pacific/Pago_Pago', planId, true],
    ] as const) {
      const active = await read('get_active_medications', { timeZone });
      const summary = await read('get_medication_context_summary', {
        timeZone,
      });
      const plans = z.array(regimenSchema);
      expect(plans.parse(active.data)).toEqual([
        state.regimens.find((plan) => plan.id === id),
      ]);
      expect(plans.parse(summary.data.activePlans)).toEqual(active.data);
      const note = `Plan ${planId} has a recorded change that starts on 2026-11-15: 2 tablet, 08:00, 20:00.`;
      expect(active.limitations.includes(note), timeZone).toBe(planned);
      expect(summary.data.limitations.includes(note), timeZone).toBe(planned);
    }
  });

  it('does not hear of a cancelled change or a change of a paused plan', async () => {
    vi.useFakeTimers({ now: Date.parse(now), toFake: ['Date'] });
    const f = withPlan();
    const planned = mutate(
      f.state,
      f.change(f.state, { startOn: '2026-11-15' }),
    );
    const plan = planOf(planned, planId, '2026-11-09')!;
    for (const [commands, active] of [
      [[{ type: 'regimen.keep', id: planId, seen: plan.current.updatedAt }], 1],
      [statusCommands(plan, 'paused'), 0],
    ] as [Command[], number][]) {
      const state = commands.reduce(
        (current, command) => mutate(current, command),
        planned,
      );
      const { read } = await connect(state);
      const answer = await read('get_active_medications', {
        timeZone: 'Asia/Singapore',
      });
      expect(answer.data).toHaveLength(active);
      expect(answer.limitations).not.toContain('recorded change');
    }
  });

  it('cannot write a plan with any tool', async () => {
    const f = withPlan();
    const change = f.change(f.state, { startOn: '2026-11-15' });
    const status = { id: planId, status: 'paused', seen: now };
    const attempts: Record<string, unknown>[] = [
      ...[change, { type: 'regimen.keep', id: planId, seen: now }].flatMap(
        ({ type, ...rest }) => [
          { kind: type, ...rest },
          { kind: type, type, ...rest },
          { type, ...rest },
        ],
      ),
      ...['add', 'status', 'change', 'keep', 'replace', 'withdraw'].flatMap(
        (action) =>
          [
            `regimen.${action}`,
            `regimen_${action}`,
            `${action}_regimen`,
            `${action}_plan`,
            `${action}_medication`,
          ].map((kind) => ({ kind, ...status, data: change.data })),
      ),
      // A plan cannot travel inside a change that is allowed.
      {
        kind: 'record_dose',
        dose: { ...f.dose().data, regimenId: planId },
        regimen: change.data,
      },
      {
        kind: 'add_medicine',
        medicine: f.state.medicines[0],
        plan: change.data,
      },
    ];
    const { client, writer } = await connect(f.state);
    const { tools } = await client.listTools();
    expect(
      tools
        .filter((tool) => !tool.annotations?.readOnlyHint)
        .map((tool) => tool.name)
        .sort(),
    ).toEqual(['prepare_record_change', 'save_record_change']);
    for (const attempt of attempts) {
      expect(changeSchema.safeParse(attempt).success).toBe(false);
      for (const name of ['prepare_record_change', 'save_record_change']) {
        const answer = await client
          .callTool({
            name,
            arguments: {
              requestId: randomUUID(),
              userStatement: 'Change my plan',
              change: attempt,
            },
          })
          .catch(() => ({ isError: true }));
        expect(answer.isError, JSON.stringify(attempt)).toBe(true);
      }
    }
    expect(writer.prepare).not.toHaveBeenCalled();
    expect(writer.save).not.toHaveBeenCalled();
  });
});

describe('the owner of connected records', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse(now), toFake: ['Date'] });
  });
  async function setup() {
    const f = withPlan();
    const db = openDatabase(':memory:');
    cleanup.push(() => db.close());
    let app: Express;
    const listener = createServer((req, res) => app(req, res));
    await new Promise<void>((resolve) =>
      listener.listen(0, '127.0.0.1', resolve),
    );
    cleanup.push(() => new Promise((resolve) => listener.close(resolve)));
    const { port } = listener.address() as { port: number };
    const base = `http://127.0.0.1:${port}`;
    const services = createServerApp({ db, baseUrl: base, clients: [] });
    app = services.app;
    const { subject, key } = await services.identity.provision();
    await services.records.import(subject, {
      format: 'medkit',
      exportedAt: now,
      state: f.state,
    });
    const web = globalThis.fetch;
    let cookie = '';
    const call = (path: string, body?: unknown) =>
      web(base + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: base,
          Cookie: cookie,
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      });
    const login = await call('/api/login', { key });
    expect(login.status).toBe(200);
    cookie = login.headers.get('set-cookie')!.split(';')[0]!;
    const records = async () =>
      (await (await call('/api/records')).json()) as ConnectedRecords;
    const save = (version: number, commands: Command[]) =>
      call('/api/records', { operationId: randomUUID(), version, commands });
    return { ...f, subject, call, records, save };
  }

  it('changes, cancels and finishes a plan, but not from an old version', async () => {
    const s = await setup();
    const first = await s.records();
    const change = s.change(first.state, { startOn: '2026-11-15' });
    expect((await s.save(first.version, [change])).status).toBe(200);
    const second = await s.records();
    expect(second.version).toBe(first.version + 1);

    const stale = await s.save(first.version, [
      s.change(first.state, { startOn: '2026-11-12' }),
    ]);
    expect(stale.status).toBe(409);
    expect((await stale.json()).code).toBe('error.recordsChanged');
    // With a current version, the plan itself is still out of date.
    vi.setSystemTime(Date.parse(now) + 1000);
    const keep = (state: State): Command => ({
      type: 'regimen.keep',
      id: planId,
      seen: state.regimens[0]!.updatedAt,
    });
    expect((await s.save(second.version, [keep(second.state)])).status).toBe(
      200,
    );
    const third = await s.records();
    const outdated = await s.save(third.version, [keep(second.state)]);
    expect(outdated.status).toBe(400);
    expect((await outdated.json()).code).toBe('error.planChanged');
    expect(await s.records()).toEqual(third);
    expect(third.state.regimens.map((plan) => plan.status)).toEqual([
      'active',
      'discontinued',
    ]);
    const finish = await s.save(
      third.version,
      statusCommands(planOf(third.state, planId, '2026-11-09')!, 'completed'),
    );
    expect(finish.status).toBe(200);
    expect((await s.records()).state.regimens[0]!.status).toBe('completed');
  });

  it('saves a change once when the first answer was lost', async () => {
    const s = await setup();
    let lost = true;
    vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
      const answer = await s.call(
        path,
        init.body ? JSON.parse(init.body as string) : undefined,
      );
      if (init.method === 'POST' && lost) {
        lost = false;
        throw new TypeError('The connection ended');
      }
      return answer;
    });
    let cached: State | null = null;
    // Only the parts of a store that a download uses.
    const cache = {
      read: async () => cached,
      transact: async (update: Parameters<RecordStore['transact']>[0]) =>
        (cached = update(cached)),
      clear: async () => {},
      close: () => {},
    } as RecordStore;
    const client = new ConnectedService(cache, s.subject);
    const shown = await client.load();
    const edit = client.beginEdit(randomUUID(), shown);
    const change = s.change(shown, { startOn: '2026-11-15' });
    await expect(edit.execute([change])).rejects.toThrow('original submission');
    // The form is still open, and it gives the new version another ID.
    const saved = await edit.execute([s.change(shown, { amount: 9 })]);
    expect(saved.regimens.map((plan) => [plan.id, plan.amount])).toEqual([
      [planId, 1],
      [change.id, 2],
    ]);
    expect((await s.records()).version).toBe(2);

    // The file that the owner downloads holds both versions.
    const file = exportSchema.parse(JSON.parse(await client.export()));
    expect(validateState(file.state)).toEqual(saved);
  });
});
