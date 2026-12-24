import { english, localizer } from '../src/i18n';
import type { SqlDriver } from '../integrations/server/database';
import { openDatabase } from '../integrations/server/sqlite';
import { z } from 'zod';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUUID, createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createServerApp } from '../integrations/server/app';
import { Identity } from '../integrations/server/identity';
import { Records } from '../integrations/server/records';
import { fixture, now, medicineInput, mutate } from './fixtures';
import {
  changeCommands,
  describeChange,
  reviewDescription,
} from '../src/application/connected/changes';
import {
  connectionScopes,
  type OwnerReview,
  type ProposalInput,
} from '../src/application/connected/contracts';
import {
  consultationSummary,
  healthTimeline,
} from '../src/application/queries';
import { emptyState } from '../src/domain/model';

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});
async function setup(
  extraClients: {
    client_id: string;
    client_name: string;
    redirect_uris: string[];
  }[] = [],
) {
  const db = openDatabase(':memory:');
  cleanup.push(() => db.close());
  let app: Express;
  const listener = createServer((req, res) => app(req, res));
  await new Promise<void>((resolve) =>
    listener.listen(0, '127.0.0.1', resolve),
  );
  cleanup.push(
    () => new Promise<void>((resolve) => listener.close(() => resolve())),
  );
  const base = `http://127.0.0.1:${(listener.address() as { port: number }).port}`;
  const services = createServerApp({
    db,
    baseUrl: base,
    clients: [
      {
        client_id: 'test-client',
        client_name: 'Synthetic AI client',
        redirect_uris: ['http://127.0.0.1/callback'],
      },
      ...extraClients,
    ],
  });
  app = services.app;
  const a = await services.identity.provision(),
    b = await services.identity.provision();
  const f = fixture();
  await services.records.import(a.subject, {
    format: 'medkit',
    exportedAt: now,
    state: f.state,
  });
  async function request(
    route: string,
    body?: unknown,
    options: { cookie?: string; token?: string; origin?: string } = {},
  ) {
    return fetch(base + route, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        ...(body === undefined
          ? {}
          : {
              'Content-Type': 'application/json',
              Origin: options.origin ?? base,
            }),
        ...(options.cookie ? { Cookie: options.cookie } : {}),
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'manual',
    });
  }
  async function login(key = a.key) {
    const res = await request('/api/login', { key });
    expect(res.status).toBe(200);
    return res.headers.get('set-cookie')!.split(';')[0]!;
  }
  async function authorization(
    scopes: readonly string[] = connectionScopes,
    key = a.key,
    write = true,
  ) {
    const verifier = 'v'.repeat(64);
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: 'test-client',
      redirect_uri: 'http://127.0.0.1/callback',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      scope: scopes.join(' '),
      resource: base + '/mcp',
      state: 'test-state',
    });
    const start = await fetch(base + '/authorize?' + query, {
      redirect: 'manual',
    });
    expect(start.status).toBe(302);
    const location = start.headers.get('location')!;
    const pending = new URL(location, base).searchParams.get('request')!;
    const approval = await request('/connect/approve', {
      request: pending,
      expectedSubject: 'signed-out',
      key,
      decision: 'allow',
      ...(write ? { allowWrite: 'yes' } : {}),
    });
    expect(approval.status).toBe(303);
    const callback = new URL(approval.headers.get('location')!);
    expect(callback.searchParams.get('state')).toBe('test-state');
    return { code: callback.searchParams.get('code')!, verifier };
  }
  async function exchange(fields: Record<string, string>) {
    return fetch(base + '/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: 'test-client',
        resource: base + '/mcp',
        ...fields,
      }),
    });
  }
  async function tokens(
    scopes: readonly string[] = connectionScopes,
    key = a.key,
    write = true,
  ) {
    const c = await authorization(scopes, key, write);
    const r = await exchange({
      grant_type: 'authorization_code',
      code: c.code,
      code_verifier: c.verifier,
      redirect_uri: 'http://127.0.0.1/callback',
    });
    expect(r.status, await r.clone().text()).toBe(200);
    return (await r.json()) as {
      access_token: string;
      refresh_token: string;
      scope: string;
    };
  }
  async function client(token: string) {
    const client = new Client({ name: 'medkit-synthetic-test', version: '1' });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
      }),
    );
    cleanup.push(() => client.close());
    return client;
  }
  const input = (): ProposalInput => ({
    requestId: randomUUID(),
    userStatement: 'I took one tablet at the recorded time.',
    change: { kind: 'record_dose', dose: f.dose().data },
  });
  return {
    db,
    base,
    ...services,
    a,
    b,
    f,
    request,
    login,
    authorization,
    exchange,
    tokens,
    client,
    input,
  };
}

describe('connected record integrity', () => {
  it('keeps an assistant classification reading as an unverified note', () => {
    const change: ProposalInput['change'] = {
      kind: 'add_medicine',
      medicine: {
        ...medicineInput,
        classification: 'otc',
        classificationSource: 'Package shows OTC, licence H13023693',
      },
      batch: {
        quantity: 10,
        expiresOn: null,
        acquiredOn: null,
        location: '',
        lowStockAt: 1,
      },
    };
    const state = emptyState(randomUUID());
    const [save] = changeCommands(change, randomUUID);
    const saved = mutate(state, save!).medicines[0]!;
    expect(saved.classification).toBe('unknown');
    expect(saved.labelChecked).toBe(false);
    expect(saved.notes).toBe(
      'Synthetic test record\nAssistant read the label as OTC (unverified): Package shows OTC, licence H13023693',
    );
    expect(
      describeChange(change, state, english).details.find(
        (d) => d.label === 'Label classification',
      )?.value,
    ).toContain('licence H13023693');
  });
  it('persists approved dose and stock atomically across a database restart', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'medkit-connected-'));
    cleanup.push(() => rm(dir, { recursive: true, force: true }));
    const file = path.join(dir, 'records.sqlite');
    let db = openDatabase(file);
    const { subject } = await new Identity(db).provision();
    const f = fixture();
    const records = new Records(db, () => now);
    await records.import(subject, {
      format: 'medkit',
      exportedAt: now,
      state: f.state,
    });
    const proposal = await records.propose(subject, randomUUID(), 'Test', {
      requestId: randomUUID(),
      userStatement: 'I took a tablet.',
      change: { kind: 'record_dose', dose: f.dose().data },
    });
    expect((await db.records(subject)).state.doses).toHaveLength(0);
    await records.decide(subject, proposal.id, true, () => {});
    await records.decide(subject, proposal.id, true, () => {});
    db.close();
    db = openDatabase(file);
    cleanup.push(() => db.close());
    expect((await db.records(subject)).state.doses).toHaveLength(1);
    expect((await db.records(subject)).state.batches[0]!.quantity).toBe(9);
  });
  it('checks versions, payload-bound idempotency, invalid units and failed writes', async () => {
    const s = await setup();
    const version = (await s.db.records(s.a.subject)).version;
    const mutation = {
      operationId: randomUUID(),
      commands: [s.f.dose()],
      version,
    };
    await s.records.execute(s.a.subject, mutation);
    await s.records.execute(s.a.subject, mutation);
    expect((await s.db.records(s.a.subject)).state.batches[0]!.quantity).toBe(
      9,
    );
    await expect(
      async () =>
        await s.records.execute(s.a.subject, {
          ...mutation,
          commands: [s.f.dose(2)],
        }),
    ).rejects.toThrow('different change');
    await expect(
      async () =>
        await s.records.execute(s.a.subject, {
          ...mutation,
          operationId: randomUUID(),
        }),
    ).rejects.toThrow('Records changed');
    const bad = s.f.dose();
    bad.data.unit = 'mL';
    await expect(
      async () =>
        await s.records.execute(s.a.subject, {
          operationId: randomUUID(),
          commands: [bad],
          version: version + 1,
        }),
    ).rejects.toThrow('unit');
    expect((await s.db.records(s.a.subject)).state.doses).toHaveLength(1);
  });
  it('supports medicine, batches, symptoms, recovery and visible dose corrections through shared transitions', async () => {
    const s = await setup();
    const grant = randomUUID();
    async function apply(change: ProposalInput['change']) {
      const p = await s.records.propose(s.a.subject, grant, 'Test', {
        requestId: randomUUID(),
        userStatement: 'Explicit synthetic owner request',
        change,
      });
      await s.records.decide(s.a.subject, p.id, true, () => {});
      return (await s.db.records(s.a.subject)).state;
    }
    const state = await apply({
      kind: 'add_medicine',
      medicine: medicineInput,
      batch: {
        quantity: 3,
        expiresOn: null,
        acquiredOn: null,
        location: 'Shelf',
        lowStockAt: 1,
      },
    });
    expect(state.medicines[1]!.labelChecked).toBe(false);
    const symptoms = [
      { symptom: 'Cough', severity: 'mild' as const, at: now, notes: '' },
    ];
    let updated = await apply({
      kind: 'start_episode',
      episode: { title: 'Respiratory symptoms', onsetAt: now, notes: '' },
      symptoms,
    });
    const episodeId = updated.episodes[0]!.id;
    updated = await apply({
      kind: 'record_symptom',
      observation: { ...symptoms[0]!, episodeId },
    });
    expect(updated.observations).toHaveLength(2);
    updated = await apply({
      kind: 'record_dose',
      dose: { ...s.f.dose().data, episodeId },
    });
    updated = await apply({
      kind: 'void_dose',
      doseId: updated.doses[0]!.id,
      reason: 'Duplicate report',
      returnStock: true,
    });
    expect(updated.doses[0]!.voidedAt).not.toBeNull();
    expect(updated.batches[0]!.quantity).toBe(10);
    updated = await apply({ kind: 'resolve_episode', episodeId, at: now });
    expect(updated.episodes[0]!.resolvedAt).toBe(now);
    updated = await apply({
      kind: 'adjust_stock',
      batchId: s.f.batchId,
      quantity: 5,
      reason: 'Counted stock',
    });
    expect(updated.batches[0]!.quantity).toBe(5);
    updated = await apply({
      kind: 'add_batch',
      batch: {
        medicineId: s.f.medicineId,
        quantity: 2,
        expiresOn: null,
        acquiredOn: null,
        location: 'Bag',
        lowStockAt: 1,
      },
    });
    expect(updated.batches).toHaveLength(3);
  });
});

it('rolls back stock and proposal status when the commit audit fails', async () => {
  const s = await setup();
  const p = await s.records.propose(
    s.a.subject,
    randomUUID(),
    'Test',
    s.input(),
  );
  const spy = vi.spyOn(s.db, 'audit').mockImplementationOnce(() => {
    throw new Error('Disk write failed');
  });
  await expect(
    async () => await s.records.decide(s.a.subject, p.id, true, () => {}),
  ).rejects.toThrow('Disk write failed');
  spy.mockRestore();
  expect((await s.db.records(s.a.subject)).state.doses).toHaveLength(0);
  expect((await s.db.records(s.a.subject)).state.batches[0]!.quantity).toBe(10);
  expect((await s.records.list(s.a.subject))[0]!.status).toBe('pending');
});

describe('OAuth and HTTP MCP', () => {
  it('exposes discovery, requires authentication and rejects hostile origins and callbacks', async () => {
    const s = await setup();
    const metadata = await (
      await fetch(s.base + '/.well-known/oauth-protected-resource/mcp')
    ).json();
    expect(metadata.resource).toBe(s.base + '/mcp');
    const auth = await (
      await fetch(s.base + '/.well-known/oauth-authorization-server')
    ).json();
    expect(auth.code_challenge_methods_supported).toContain('S256');
    const noAuth = await s.request('/mcp', {});
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers.get('www-authenticate')).toContain(
      'resource_metadata',
    );
    expect(
      (
        await s.request(
          '/api/login',
          { key: s.a.key },
          { origin: 'https://attacker.invalid' },
        )
      ).status,
    ).toBe(403);
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: 'test-client',
      redirect_uri: 'https://attacker.invalid/callback',
      code_challenge: 'x'.repeat(43),
      code_challenge_method: 'S256',
      resource: s.base + '/mcp',
    });
    expect(
      (await fetch(s.base + '/authorize?' + q, { redirect: 'manual' })).status,
    ).toBe(400);
  });
  it("shows the Claude client ID only when Claude's hosted callback is registered", async () => {
    const plain = await setup();
    const without = await (
      await fetch(plain.base + '/api/capabilities')
    ).json();
    expect(without).not.toHaveProperty('claudeClientId');
    const s = await setup([
      {
        client_id: 'claude',
        client_name: 'Claude',
        redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
      },
    ]);
    const capabilities = await (
      await fetch(s.base + '/api/capabilities')
    ).json();
    expect(capabilities.claudeClientId).toBe('claude');
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: 'claude',
      redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
      code_challenge: 'x'.repeat(43),
      code_challenge_method: 'S256',
      scope: connectionScopes.join(' '),
      resource: s.base + '/mcp',
    });
    const res = await fetch(s.base + '/authorize?' + q, { redirect: 'manual' });
    expect(res.status).toBe(302);
    expect(res.headers.get('location')).toContain('/connect/consent?request=');
  });

  it('binds authorization codes to PKCE, callback and resource, and prevents code replay', async () => {
    const s = await setup();
    const c = await s.authorization();
    const fields = {
      grant_type: 'authorization_code',
      code: c.code,
      code_verifier: c.verifier,
      redirect_uri: 'http://127.0.0.1/callback',
    };
    expect(
      (await s.exchange({ ...fields, code_verifier: 'wrong'.repeat(12) }))
        .status,
    ).toBe(400);
    expect(
      (
        await s.exchange({
          ...fields,
          resource: 'https://attacker.invalid/mcp',
        })
      ).status,
    ).toBe(400);
    expect((await s.exchange(fields)).status).toBe(200);
    expect((await s.exchange(fields)).status).toBe(400);
  });
  it('invalidates unexchanged codes on record deletion without revoking another account', async () => {
    const s = await setup();
    const deleted = await s.authorization();
    const other = await s.authorization(connectionScopes, s.b.key);
    const cookie = await s.login();
    const erased = await s.request(
      '/api/erase',
      { version: (await s.db.records(s.a.subject)).version },
      { cookie },
    );
    expect(erased.status).toBe(200);
    const fields = (c: typeof deleted) => ({
      grant_type: 'authorization_code',
      code: c.code,
      code_verifier: c.verifier,
      redirect_uri: 'http://127.0.0.1/callback',
    });
    expect((await s.exchange(fields(deleted))).status).toBe(400);
    expect((await s.exchange(fields(other))).status).toBe(200);
    expect(await s.oauth.list(s.a.subject)).toHaveLength(0);
    const fresh = await s.authorization();
    expect((await s.exchange(fields(fresh))).status).toBe(200);
  });
  it('runs real HTTP MCP prepare, owner confirmation, status, and readback without duplicate deductions', async () => {
    const s = await setup();
    const tokens = await s.tokens();
    const client = await s.client(tokens.access_token);
    const cookie = await s.login();
    const input = s.input();
    const prepared = await client.callTool({
      name: 'prepare_record_change',
      arguments: input,
    });
    expect(prepared.isError).not.toBe(true);
    const p = prepared.structuredContent as {
      review: { id: string; status: string };
      recorded: boolean;
    };
    expect(p.review.status).toBe('pending');
    expect(p.recorded).toBe(false);
    expect((await s.db.records(s.a.subject)).state.doses).toHaveLength(0);
    const duplicate = await client.callTool({
      name: 'prepare_record_change',
      arguments: input,
    });
    expect((duplicate.structuredContent as typeof p).review.id).toBe(
      p.review.id,
    );
    expect(
      (
        await s.request(
          `/api/reviews/${p.review.id}`,
          { approve: true },
          { token: tokens.access_token },
        )
      ).status,
    ).toBe(401);
    const other = await s.login(s.b.key);
    expect(
      (
        await s.request(
          `/api/reviews/${p.review.id}`,
          { approve: true },
          { cookie: other },
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await s.request(
          `/api/reviews/${p.review.id}`,
          { approve: true },
          { cookie },
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await s.request(
          `/api/reviews/${p.review.id}`,
          { approve: true },
          { cookie },
        )
      ).status,
    ).toBe(200);
    const status = await client.callTool({
      name: 'get_record_change_status',
      arguments: { id: p.review.id },
    });
    expect((status.structuredContent as typeof p).recorded).toBe(true);
    const doses = await client.callTool({
      name: 'get_recent_doses',
      arguments: {},
    });
    expect((doses.structuredContent as { data: unknown[] }).data).toHaveLength(
      1,
    );
    expect((await s.db.records(s.a.subject)).state.batches[0]!.quantity).toBe(
      9,
    );
    expect(
      (await (await s.request('/api/records', undefined, { cookie })).json())
        .state.doses,
    ).toHaveLength(1);
  });
  it("renders the authorization pages in the browser's language and keeps API errors in English with a code", async () => {
    const s = await setup();
    const start = await fetch(
      `${s.base}/authorize?${new URLSearchParams({
        response_type: 'code',
        client_id: 'test-client',
        redirect_uri: 'http://127.0.0.1/callback',
        code_challenge: 'c'.repeat(43),
        code_challenge_method: 'S256',
        scope: connectionScopes.join(' '),
        resource: s.base + '/mcp',
      })}`,
      { redirect: 'manual' },
    );
    const consent = new URL(start.headers.get('location')!, s.base);
    const page = async (url: string | URL, headers: Record<string, string>) => {
      const response = await fetch(url, {
        headers: { Accept: 'text/html', ...headers },
      });
      return await response.text();
    };
    expect(await page(consent, {})).toContain('<html lang="en">');
    const accepted = await page(consent, {
      'Accept-Language': 'fr, en;q=0.5, zh-SG;q=0.8',
    });
    expect(accepted).toContain('<html lang="zh-CN">');
    expect(accepted).toContain('允许添加和更正记录');
    // A language chosen in the app wins over the browser.
    expect(
      await page(consent, {
        'Accept-Language': 'zh-CN',
        Cookie: 'other=1; medkit_language=en',
      }),
    ).toContain('Allow adding and correcting records');

    const missing = `${s.base}/connect/consent?request=${randomUUID()}`;
    const failed = await page(missing, { Cookie: 'medkit_language=zh-CN' });
    expect(failed).toContain('连接没有完成');
    expect(failed).toContain('这次连接请求已失效。');

    const refused = await s.request('/api/records');
    expect(await refused.json()).toEqual({
      error: 'Sign in again to access this space.',
      code: 'error.spaceSignIn',
    });
  });
  it('enforces read scopes, separate write consent, per-account isolation and revocation', async () => {
    const s = await setup();
    const read = await s.tokens(['cabinet:read']);
    const client = await s.client(read.access_token);
    expect(
      (await client.callTool({ name: 'get_recent_doses', arguments: {} }))
        .isError,
    ).toBe(true);
    expect(
      (
        await client.callTool({
          name: 'prepare_record_change',
          arguments: s.input(),
        })
      ).isError,
    ).toBe(true);
    const declined = await s.tokens(connectionScopes, s.a.key, false);
    expect(declined.scope).not.toContain('records:write');
    const other = await s.client(
      (await s.tokens(connectionScopes, s.b.key)).access_token,
    );
    expect(
      (await other.callTool({ name: 'list_medicines', arguments: {} }))
        .structuredContent,
    ).toMatchObject({ data: [] });
    const cookie = await s.login();
    const connection = await s.oauth.access(read.access_token);
    expect(
      (
        await s.request(
          `/api/connections/${connection.id}/revoke`,
          {},
          { cookie: await s.login(s.b.key) },
        )
      ).status,
    ).toBe(404);
    await s.request(`/api/connections/${connection.id}/revoke`, {}, { cookie });
    await expect(
      client.callTool({ name: 'list_medicines', arguments: {} }),
    ).rejects.toThrow();
  });
  it('rotates refresh tokens, rejects scope escalation and revokes the grant on refresh replay', async () => {
    const s = await setup();
    const first = await s.tokens(['cabinet:read']);
    expect(
      (
        await s.exchange({
          grant_type: 'refresh_token',
          refresh_token: first.refresh_token,
          scope: 'records:write',
        })
      ).status,
    ).toBe(400);
    const refreshed = await s.exchange({
      grant_type: 'refresh_token',
      refresh_token: first.refresh_token,
    });
    expect(refreshed.status).toBe(200);
    const second = await refreshed.json();
    expect(
      (
        await s.exchange({
          grant_type: 'refresh_token',
          refresh_token: first.refresh_token,
        })
      ).status,
    ).toBe(400);
    await expect(
      async () => await s.oauth.access(second.access_token),
    ).rejects.toThrow();
  });
  it('keeps a connection in use alive and ends it after 90 days without a refresh', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const day = 24 * 60 * 60_000;
      const s = await setup();
      let current = await s.tokens(['cabinet:read']);
      const refresh = async () =>
        await s.exchange({
          grant_type: 'refresh_token',
          refresh_token: current.refresh_token,
        });
      // Two refreshes 80 days apart outlive any fixed 90-day lifetime.
      for (let i = 0; i < 2; i++) {
        vi.advanceTimersByTime(80 * day);
        const r = await refresh();
        expect(r.status).toBe(200);
        current = await r.json();
      }
      const [connection] = await s.oauth.list(s.a.subject);
      expect(Date.parse(connection!.expiresAt) - Date.now()).toBe(90 * day);
      vi.advanceTimersByTime(90 * day + 1);
      expect((await refresh()).status).toBe(400);
      expect(await s.oauth.list(s.a.subject)).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });
  it('rejects stale, expired and revoked proposals, and deletes records while revoking clients', async () => {
    const s = await setup();
    const token = await s.tokens();
    const grant = await s.oauth.access(token.access_token);
    const p = await s.records.propose(
      s.a.subject,
      grant.id,
      grant.clientName,
      s.input(),
    );
    const current = await s.db.records(s.a.subject);
    await s.records.execute(s.a.subject, {
      operationId: randomUUID(),
      commands: [s.f.dose()],
      version: current.version,
    });
    await expect(
      async () => await s.records.decide(s.a.subject, p.id, true, () => {}),
    ).rejects.toThrow('expired or records changed');
    const late = new Records(s.db, () =>
      new Date(Date.now() + 11 * 60_000).toISOString(),
    );
    const fresh = await s.records.propose(
      s.a.subject,
      grant.id,
      grant.clientName,
      s.input(),
    );
    await expect(
      async () => await late.decide(s.a.subject, fresh.id, true, () => {}),
    ).rejects.toThrow('expired');
    const cookie = await s.login();
    const response = await s.request(
      '/api/erase',
      { version: (await s.db.records(s.a.subject)).version },
      { cookie },
    );
    expect(response.status).toBe(200);
    expect((await s.db.records(s.a.subject)).state.medicines).toHaveLength(0);
    expect(await s.records.list(s.a.subject)).toHaveLength(0);
    await expect(
      async () => await s.oauth.access(token.access_token),
    ).rejects.toThrow();
  });
  it('prunes only old undecided review contents and blocks a replay through direct saving', async () => {
    const s = await setup();
    const t0 = new Date(now);
    const records = new Records(s.db, () => t0.toISOString());
    const grant = {
      id: randomUUID(),
      clientName: 'Synthetic',
      directWrite: true,
    };
    const draft = s.input();
    const pending = await records.propose(
      s.a.subject,
      grant.id,
      grant.clientName,
      draft,
    );
    const rejected = await records.propose(
      s.a.subject,
      grant.id,
      grant.clientName,
      s.input(),
    );
    await records.decide(s.a.subject, rejected.id, false, () => {});
    const applied = await records.save(s.a.subject, grant, s.input());
    const undone = await records.save(s.a.subject, grant, s.input());
    await records.undo(s.a.subject, undone.id);
    const boundary = Date.parse(pending.expiresAt) + 30 * 24 * 60 * 60 * 1000;
    const latest = new Records(s.db, () =>
      new Date(boundary - 60_000).toISOString(),
    );
    const fresh = await latest.propose(
      s.a.subject,
      grant.id,
      grant.clientName,
      s.input(),
    );
    const snapshot = await s.db.records(s.a.subject);

    await s.db.pruneReviewDrafts(boundary - 1);
    await expect(
      latest.get(s.a.subject, grant.id, pending.id),
    ).resolves.toMatchObject({ status: 'expired' });
    await s.db.pruneReviewDrafts(boundary);
    await s.db.pruneReviewDrafts(boundary);
    await expect(latest.get(s.a.subject, grant.id, pending.id)).rejects.toThrow(
      'unavailable',
    );
    await expect(
      latest.propose(s.a.subject, grant.id, grant.clientName, draft),
    ).rejects.toThrow('expired');
    await expect(latest.save(s.a.subject, grant, draft)).rejects.toThrow(
      'expired',
    );
    expect(await latest.list(s.a.subject)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: rejected.id, status: 'rejected' }),
        expect.objectContaining({ id: applied.id, status: 'applied' }),
        expect.objectContaining({ id: undone.id, status: 'undone' }),
        expect.objectContaining({ id: fresh.id, status: 'pending' }),
      ]),
    );
    expect(await latest.list(s.a.subject)).toHaveLength(4);
    expect(await s.db.records(s.a.subject)).toEqual(snapshot);
    const tombstone = await s.db.get(
      `proposals:${s.a.subject}`,
      pending.id,
      z.unknown(),
    );
    expect(tombstone).toEqual({
      pruned: true,
      requestKeyHash: expect.stringMatching(/^[a-f0-9]{64}$/),
    });
  });
  it('does not overwrite an existing connected space or import demo records', async () => {
    const s = await setup();
    await expect(
      async () =>
        await s.records.import(s.a.subject, {
          format: 'medkit',
          exportedAt: now,
          state: s.f.state,
        }),
    ).rejects.toThrow('cannot overwrite');
    await expect(
      async () =>
        await s.records.import(s.b.subject, {
          format: 'medkit',
          exportedAt: now,
          state: emptyState(randomUUID(), 'demo'),
        }),
    ).rejects.toThrow('Sample data');
  });
});

it('rejects pending requests when their external grant is revoked', async () => {
  const s = await setup();
  const token = await s.tokens();
  const grant = await s.oauth.access(token.access_token);
  const proposal = await s.records.propose(
    s.a.subject,
    grant.id,
    grant.clientName,
    s.input(),
  );
  const cookie = await s.login();
  await s.request(`/api/connections/${grant.id}/revoke`, {}, { cookie });
  expect(
    (await s.records.list(s.a.subject)).find((p) => p.id === proposal.id)
      ?.status,
  ).toBe('rejected');
  expect(
    (
      await s.request(
        `/api/reviews/${proposal.id}`,
        { approve: true },
        { cookie },
      )
    ).status,
  ).toBe(409);
});

it('does not expose proposal details through a refresh token with reduced read permissions', async () => {
  const s = await setup();
  const full = await s.tokens();
  const grant = await s.oauth.access(full.access_token);
  const proposal = await s.records.propose(
    s.a.subject,
    grant.id,
    grant.clientName,
    s.input(),
  );
  const response = await s.exchange({
    grant_type: 'refresh_token',
    refresh_token: full.refresh_token,
    scope: 'records:write',
  });
  expect(response.status).toBe(200);
  const token = await response.json();
  const client = await s.client(token.access_token);
  expect(
    (
      await client.callTool({
        name: 'get_record_change_status',
        arguments: { id: proposal.id },
      })
    ).isError,
  ).toBe(true);
});

describe('direct saves confirmed in the assistant chat', () => {
  type Saved = {
    review: { id: string; status: string; source: string };
    recorded: boolean;
  };
  it('saves over HTTP MCP once, attributes it, and lets only the owner undo it', async () => {
    const s = await setup();
    const tokens = await s.tokens();
    const client = await s.client(tokens.access_token);
    const cookie = await s.login();
    const input = s.input();
    const first = await client.callTool({
      name: 'save_record_change',
      arguments: input,
    });
    expect(first.isError).not.toBe(true);
    const saved = first.structuredContent as Saved;
    expect(saved.recorded).toBe(true);
    expect(saved.review).toMatchObject({ status: 'applied', source: 'direct' });
    const retry = await client.callTool({
      name: 'save_record_change',
      arguments: input,
    });
    expect((retry.structuredContent as Saved).review.id).toBe(saved.review.id);
    let records = (await s.db.records(s.a.subject)).state;
    expect(records.doses).toHaveLength(1);
    expect(records.batches[0]!.quantity).toBe(9);
    const listed = (await (
      await s.request('/api/reviews', undefined, { cookie })
    ).json()) as { id: string; clientName: string; source: string }[];
    expect(listed.find((r) => r.id === saved.review.id)).toMatchObject({
      clientName: 'Synthetic AI client',
      source: 'direct',
    });
    const undo = `/api/reviews/${saved.review.id}/undo`;
    expect(
      (await s.request(undo, {}, { token: tokens.access_token })).status,
    ).toBe(401);
    expect(
      (
        await s.request(
          '/api/settings/ai-writes',
          { directSave: false },
          { token: tokens.access_token },
        )
      ).status,
    ).toBe(401);
    expect(
      (await s.request(undo, {}, { cookie: await s.login(s.b.key) })).status,
    ).toBe(404);
    expect((await s.request(undo, {}, { cookie })).status).toBe(200);
    expect((await s.request(undo, {}, { cookie })).status).toBe(200);
    records = (await s.db.records(s.a.subject)).state;
    expect(records.doses[0]!.voidedAt).not.toBeNull();
    expect(records.doses[0]!.stockReturned).toBe(true);
    expect(records.batches[0]!.quantity).toBe(10);
    const status = await client.callTool({
      name: 'get_record_change_status',
      arguments: { id: saved.review.id },
    });
    expect(status.structuredContent as Saved).toMatchObject({
      recorded: false,
      review: { status: 'undone' },
    });
  });
  it('gives the owner Chinese descriptions while assistants and records stay English', async () => {
    const s = await setup();
    const tokens = await s.tokens();
    const client = await s.client(tokens.access_token);
    const { id } = (
      (
        await client.callTool({
          name: 'save_record_change',
          arguments: s.input() as unknown as Record<string, unknown>,
        })
      ).structuredContent as { review: { id: string } }
    ).review;
    const cookie = await s.login();
    const [review] = (await (
      await s.request('/api/reviews', undefined, { cookie })
    ).json()) as OwnerReview[];
    expect(review!.title).toBe('Record actual dose');
    expect(reviewDescription(review!, localizer('zh-CN'))).toMatchObject({
      title: '记录实际用药',
      details: expect.arrayContaining([
        { label: '用量', value: '1 片' },
        { label: '计划', value: '未关联' },
      ]),
    });
    // Saved before translations existed: known names are translated, values stay.
    const { translations: _, ...older } = review!;
    expect(reviewDescription(older, localizer('zh-CN'))).toMatchObject({
      title: '记录实际用药',
      details: expect.arrayContaining([{ label: '用量', value: '1 tablet' }]),
    });

    await s.request(
      `/api/reviews/${id}/undo`,
      {},
      { cookie: `${cookie}; medkit_language=zh-CN` },
    );
    const status = await client.callTool({
      name: 'get_record_change_status',
      arguments: { id },
    });
    const timeline = await client.callTool({
      name: 'get_health_timeline',
      arguments: { limit: 20 },
    });
    for (const result of [status, timeline])
      expect(JSON.stringify(result)).not.toMatch(
        /translations|已用药|撤销|记录实际用药/,
      );
    const { state } = await s.db.records(s.a.subject);
    expect(JSON.stringify(healthTimeline(state, localizer('zh-CN')))).toContain(
      '由 AI 助手保存，后来在 MedKit 中撤销。',
    );
  });
  it('falls back to review for the owner setting, review-only kinds and older grants', async () => {
    const s = await setup();
    const tokens = await s.tokens();
    const client = await s.client(tokens.access_token);
    const cookie = await s.login();
    const save = async (input: ProposalInput) =>
      (await client.callTool({ name: 'save_record_change', arguments: input }))
        .structuredContent as Saved;
    expect(
      (
        await save({
          requestId: randomUUID(),
          userStatement: 'I have a mild cough.',
          change: {
            kind: 'start_episode',
            episode: { title: 'Cough', onsetAt: now, notes: '' },
            symptoms: [],
          },
        })
      ).review.status,
    ).toBe('pending');
    const off = await s.request(
      '/api/settings/ai-writes',
      { directSave: false },
      { cookie },
    );
    expect(await off.json()).toEqual({ directSave: false });
    expect((await save(s.input())).recorded).toBe(false);
    expect(
      await (
        await s.request('/api/settings/ai-writes', undefined, { cookie })
      ).json(),
    ).toEqual({ directSave: false });
    await s.request(
      '/api/settings/ai-writes',
      { directSave: true },
      { cookie },
    );
    expect((await save(s.input())).recorded).toBe(true);
    // A grant stored before direct saving existed has no directWrite flag.
    const grants = await s.db.list(
      'oauth-grants',
      z.object({ id: z.string() }).passthrough(),
    );
    for (const { directWrite: _, ...g } of grants as {
      id: string;
      directWrite?: boolean;
    }[])
      await s.db.put('oauth-grants', g.id, g);
    expect((await save(s.input())).review.status).toBe('pending');
    expect((await s.db.records(s.a.subject)).state.doses).toHaveLength(1);
  });
  it('undoes added medicines and batches without deleting history, and refuses a stale stock restore', async () => {
    const s = await setup();
    const grant = { id: randomUUID(), clientName: 'Test', directWrite: true };
    const save = (change: ProposalInput['change']) =>
      s.records.save(s.a.subject, grant, {
        requestId: randomUUID(),
        userStatement: 'Confirmed in the chat',
        change,
      });
    const batch = {
      quantity: 4,
      expiresOn: null,
      acquiredOn: null,
      location: 'Shelf',
      lowStockAt: 1,
    };
    const medicine = await save({
      kind: 'add_medicine',
      medicine: medicineInput,
      batch,
    });
    const extra = await save({
      kind: 'add_batch',
      batch: { ...batch, medicineId: s.f.medicineId },
    });
    await s.records.undo(s.a.subject, medicine.id);
    await s.records.undo(s.a.subject, extra.id);
    let state = (await s.db.records(s.a.subject)).state;
    expect(state.medicines).toHaveLength(2);
    expect(state.medicines[1]!.archived).toBe(true);
    expect(state.batches.slice(1).every((b) => b.discarded)).toBe(true);
    const adjusted = await save({
      kind: 'adjust_stock',
      batchId: s.f.batchId,
      quantity: 6,
      reason: 'Counted stock',
    });
    await save({ kind: 'record_dose', dose: s.f.dose().data });
    await expect(s.records.undo(s.a.subject, adjusted.id)).rejects.toThrow(
      /Records changed/,
    );
    state = (await s.db.records(s.a.subject)).state;
    expect(state.batches[0]!.quantity).toBe(5);
  });
  it('undoes a dose after its batch was undone, without returning stock to the discarded batch', async () => {
    const s = await setup();
    const grant = { id: randomUUID(), clientName: 'Test', directWrite: true };
    const save = (change: ProposalInput['change']) =>
      s.records.save(s.a.subject, grant, {
        requestId: randomUUID(),
        userStatement: 'Confirmed in the chat',
        change,
      });
    const added = await save({
      kind: 'add_batch',
      batch: {
        medicineId: s.f.medicineId,
        quantity: 4,
        expiresOn: null,
        acquiredOn: null,
        location: 'Shelf',
        lowStockAt: 1,
      },
    });
    const batchId = (await s.db.records(s.a.subject)).state.batches[1]!.id;
    const dose = await save({
      kind: 'record_dose',
      dose: { ...s.f.dose().data, batchId },
    });
    await s.records.undo(s.a.subject, added.id);
    await s.records.undo(s.a.subject, dose.id);
    const state = (await s.db.records(s.a.subject)).state;
    expect(state.doses[0]!.voidedAt).not.toBeNull();
    expect(state.batches[1]).toMatchObject({ discarded: true, quantity: 3 });
  });
  it('keeps a count made after a dose when that dose is undone', async () => {
    const s = await setup();
    const grant = { id: randomUUID(), clientName: 'Test', directWrite: true };
    const saveDose = () => s.records.save(s.a.subject, grant, s.input());
    const count = async (quantity: number) =>
      s.records.execute(s.a.subject, {
        operationId: randomUUID(),
        version: (await s.db.records(s.a.subject)).version,
        commands: [
          {
            type: 'batch.adjust',
            id: s.f.batchId,
            quantity,
            reason: 'Counted stock',
          },
        ],
      });
    const stock = async () =>
      (await s.db.records(s.a.subject)).state.batches[0]!.quantity;
    const before = await saveDose();
    await count(10);
    const after = await saveDose();
    await s.records.undo(s.a.subject, after.id);
    expect(await stock()).toBe(10);
    await s.records.undo(s.a.subject, before.id);
    expect(await stock()).toBe(10);
    const { doses } = (await s.db.records(s.a.subject)).state;
    expect(doses.map((d) => [!!d.voidedAt, d.stockReturned])).toEqual([
      [true, false],
      [true, true],
    ]);

    // An adjustment that was itself undone is not a count.
    const dose = await saveDose();
    const mistake = await s.records.save(s.a.subject, grant, {
      ...s.input(),
      change: {
        kind: 'adjust_stock',
        batchId: s.f.batchId,
        quantity: 90,
        reason: 'Mistyped',
      },
    });
    await s.records.undo(s.a.subject, mistake.id);
    await s.records.undo(s.a.subject, dose.id);
    expect(await stock()).toBe(10);
  });
  it('returns the saved change when the same client retries after reconnecting', async () => {
    const s = await setup([
      {
        client_id: 'other-client',
        client_name: 'Other client',
        redirect_uris: ['http://127.0.0.1/other'],
      },
    ]);
    const input = s.input();
    const save = async (client: Awaited<ReturnType<typeof s.client>>) =>
      (await client.callTool({ name: 'save_record_change', arguments: input }))
        .structuredContent as Saved;
    const first = await save(await s.client((await s.tokens()).access_token));
    const reconnected = await s.client((await s.tokens()).access_token);
    expect(await save(reconnected)).toEqual(first);
    expect(
      (
        await reconnected.callTool({
          name: 'get_record_change_status',
          arguments: { id: first.review.id },
        })
      ).structuredContent,
    ).toEqual(first);
    expect((await s.db.records(s.a.subject)).state.doses).toHaveLength(1);

    const grant = (clientId: string) => ({
      id: randomUUID(),
      clientId,
      clientName: 'Test',
      directWrite: true,
    });
    // Another client has its own request IDs, and cannot read this change.
    const other = grant('other-client');
    await expect(
      s.records.get(s.a.subject, other.id, first.review.id, other.clientId),
    ).rejects.toThrow('unavailable');
    expect((await s.records.save(s.a.subject, other, input)).id).not.toBe(
      first.review.id,
    );
    // A saved change wins over this connection's own unsaved request.
    const shared = s.input();
    const [one, two] = [grant('test-client'), grant('test-client')];
    const prepare = (g: typeof one) =>
      s.records.propose(s.a.subject, g.id, g.clientName, shared, g.clientId);
    const approved = await prepare(one);
    await prepare(two);
    await s.records.decide(s.a.subject, approved.id, true, () => {});
    expect(await prepare(two)).toMatchObject({
      id: approved.id,
      status: 'applied',
    });
    // A request that was never saved does not carry over to a new connection.
    const draft = s.input();
    const old = grant('test-client');
    const pending = await s.records.propose(
      s.a.subject,
      old.id,
      old.clientName,
      draft,
      old.clientId,
    );
    await s.records.cancelGrant(s.a.subject, old.id);
    const next = grant('test-client');
    expect(
      await s.records.propose(
        s.a.subject,
        next.id,
        next.clientName,
        draft,
        next.clientId,
      ),
    ).toMatchObject({
      status: 'pending',
      id: expect.not.stringMatching(pending.id),
    });
  });
  it('tells assistants which writes are immediate, and never denies a saved change', async () => {
    const s = await setup();
    const client = await s.client((await s.tokens()).access_token);
    expect(client.getInstructions()).toContain(
      'save_record_change can save immediately',
    );
    const input = s.input();
    const call = async (name: string, change: object) => {
      const result = await client.callTool({
        name,
        arguments: { ...input, ...change },
      });
      return JSON.stringify(result.content);
    };
    await call('save_record_change', {});
    for (const name of ['save_record_change', 'prepare_record_change']) {
      const text = await call(name, { userStatement: 'Reworded' });
      expect(text).toContain('may already be saved');
      expect(text).toContain('This call saved nothing');
    }
    expect(
      await call('save_record_change', {
        requestId: randomUUID(),
        change: { kind: 'resolve_episode', episodeId: randomUUID(), at: now },
      }),
    ).toContain('The change could not be saved.');
    // A lost connection after the commit leaves the result unknown.
    const save = vi
      .spyOn(s.records, 'save')
      .mockRejectedValueOnce(new Error('Network connection lost'));
    expect(await call('save_record_change', {})).toContain(
      'could not confirm the result',
    );
    save.mockRestore();
    expect((await s.db.records(s.a.subject)).state.doses).toHaveLength(1);
  });
  it('keeps the classification reading when the notes are very long, and shows the notes it stores', () => {
    const change: ProposalInput['change'] = {
      kind: 'add_medicine',
      medicine: {
        ...medicineInput,
        classification: 'prescription',
        classificationSource: 'Box says Rx only' + '!'.repeat(3900),
        notes: '💊'.repeat(2000),
      },
      batch: {
        quantity: 1,
        expiresOn: null,
        acquiredOn: null,
        location: '',
        lowStockAt: 0,
      },
    };
    const [command] = changeCommands(change, randomUUID);
    if (command?.type !== 'medicine.save')
      throw new Error('Unexpected command');
    const { notes } = command.data;
    expect(notes.length).toBeLessThanOrEqual(4000);
    expect(notes.isWellFormed()).toBe(true);
    const [kept, reading] = notes.split('\n');
    expect(kept!.length).toBeGreaterThan(3000);
    expect(reading).toContain('Box says Rx only');
    const { details } = describeChange(
      change,
      emptyState(randomUUID()),
      english,
    );
    const shown = (label: string) =>
      details.find((d) => d.label === label)?.value;
    expect(shown('Notes')).toBe(kept);
    expect(details.map((d) => d.value)).toContain(reading);
  });
  it('stops assistants before the storage limit, so the owner can still undo and add records', async () => {
    const s = await setup();
    const grant = { id: randomUUID(), clientName: 'Test', directWrite: true };
    const current = await s.db.records(s.a.subject);
    // A long history that leaves less room than assistants need.
    const saved = await s.records.save(s.a.subject, grant, s.input());
    const { state, version } = await s.db.records(s.a.subject);
    const filler = { ...state.medicines[0]!, notes: 'n'.repeat(4000) };
    while (JSON.stringify(state).length < 899_500)
      state.medicines.push({ ...filler, id: randomUUID() });
    await s.db.save(s.a.subject, state, version);
    const large: ProposalInput = {
      ...s.input(),
      change: {
        kind: 'record_dose',
        dose: { ...s.f.dose().data, notes: 'n'.repeat(4000) },
      },
    };
    await expect(
      s.records.save(s.a.subject, grant, large),
    ).rejects.toMatchObject({ status: 413 });
    await expect(
      s.records.propose(s.a.subject, grant.id, 'Test', large),
    ).rejects.toMatchObject({ status: 413 });
    expect((await s.records.undo(s.a.subject, saved.id)).status).toBe('undone');
    const dose = s.f.dose();
    await s.records.execute(s.a.subject, {
      operationId: randomUUID(),
      version: (await s.db.records(s.a.subject)).version,
      commands: [{ ...dose, data: { ...dose.data, notes: 'n'.repeat(4000) } }],
    });
    expect((await s.db.records(s.a.subject)).state.doses).toHaveLength(
      current.state.doses.length + 2,
    );
  });
  it('keeps recorded text on one line of the consultation summary', async () => {
    const s = await setup();
    const grant = { id: randomUUID(), clientName: 'Test', directWrite: true };
    await s.records.save(s.a.subject, grant, {
      ...s.input(),
      change: {
        kind: 'record_dose',
        dose: {
          ...s.f.dose().data,
          notes: 'First\nSecond\r\nThird\u2028Fourth',
        },
      },
    });
    const { state } = await s.db.records(s.a.subject);
    const lines = consultationSummary(state, english, now).split(
      /[\n\r\u2028]/,
    );
    expect(lines.filter((l) => l.includes('Second'))).toEqual([
      expect.stringContaining('First / Second / Third / Fourth'),
    ]);
  });
  it('refreshes without changing the connection list each time, and still revokes', async () => {
    const s = await setup();
    let tokens = await s.tokens();
    const grants = () =>
      s.db.list('oauth-grants', z.looseObject({ id: z.string() }));
    const [first] = await grants();
    for (let i = 0; i < 3; i++) {
      const response = await s.exchange({
        grant_type: 'refresh_token',
        refresh_token: tokens.refresh_token,
      });
      expect(response.status).toBe(200);
      tokens = await response.json();
    }
    expect(await grants()).toEqual([first]);
    const cookie = await s.login();
    await s.request(`/api/connections/${first!.id}/revoke`, {}, { cookie });
    expect(
      (await s.request('/mcp', {}, { token: tokens.access_token })).status,
    ).toBe(401);
  });
  it('revokes while other requests commit', async () => {
    const s = await setup();
    const cookie = await s.login();
    const dead = await s.tokens();
    const revokeOld = () =>
      fetch(s.base + '/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: 'test-client',
          token: dead.refresh_token,
        }),
      });
    expect((await revokeOld()).status).toBe(200);
    const active = await s.tokens();
    const client = await s.client(active.access_token);
    const [grant] = (await (
      await s.request('/api/connections', undefined, { cookie })
    ).json()) as { id: string }[];

    const driver = (s.db as unknown as { sql: SqlDriver }).sql;
    const commit = driver.batch.bind(driver);
    let attempts = 0;
    let writing = false;
    const busy = vi.spyOn(driver, 'batch').mockImplementation(async (batch) => {
      if (!writing) {
        writing = true;
        attempts++;
        await revokeOld();
        await client.callTool({
          name: 'prepare_record_change',
          arguments: s.input(),
        });
        writing = false;
      }
      return commit(batch);
    });
    const revoked = await s.request(
      `/api/connections/${grant!.id}/revoke`,
      {},
      { cookie },
    );
    expect([revoked.status, attempts]).toEqual([200, 1]);
    busy.mockRestore();
    expect(
      (await s.request('/mcp', {}, { token: active.access_token })).status,
    ).toBe(401);
    const reviews = (await (
      await s.request('/api/reviews', undefined, { cookie })
    ).json()) as OwnerReview[];
    expect(reviews.map((r) => r.status)).toEqual(['rejected']);
  });
});
