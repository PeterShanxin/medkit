import { afterAll, beforeAll, expect, it } from 'vitest';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { openD1 } from '../../integrations/cloudflare/d1';
import { Identity } from '../../integrations/server/identity';
import { OAuth } from '../../integrations/server/oauth';
import { Records } from '../../integrations/server/records';
import { connectionScopes } from '../../src/application/connected/contracts';
import { latestDate } from '../../src/domain/model';
import { fixture, now } from '../fixtures';
import { z } from 'zod';

const base = 'http://127.0.0.1:8787';
const githubSubject = randomUUID();
const githubRequests: string[] = [];
let providerGithubId = 12345;
let mf: Miniflare;
let runtimeOptions: ConstructorParameters<typeof Miniflare>[0];
let directory: string;
let db: ReturnType<typeof openD1>;
let account: Awaited<ReturnType<Identity['provision']>>;
let second: typeof account;
let cookie: string;
const f = fixture();
const fetchWorker: typeof fetch = async (input, init) => {
  const r = await mf.dispatchFetch(String(input), {
    method: init?.method,
    headers: Object.fromEntries(new Headers(init?.headers)),
    body: init?.body as string | URLSearchParams | undefined,
    redirect: 'manual',
  });
  return new Response(await r.arrayBuffer(), {
    status: r.status,
    headers: Object.fromEntries(r.headers),
  });
};
async function request(
  route: string,
  body?: unknown,
  headers: Record<string, string> = {},
) {
  return fetchWorker(base + route, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      ...(body === undefined
        ? {}
        : { Origin: base, 'Content-Type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
async function exchange(fields: Record<string, string>) {
  return fetchWorker(base + '/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: 'test-client',
      resource: base + '/mcp',
      ...fields,
    }),
  });
}
async function authorize(key = account.key) {
  const verifier = 'v'.repeat(64);
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: 'test-client',
    redirect_uri: 'http://127.0.0.1/callback',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    scope: connectionScopes.join(' '),
    resource: base + '/mcp',
  });
  const start = await request('/authorize?' + query);
  expect(start.status, await start.clone().text()).toBe(302);
  const location = start.headers.get('location')!;
  const consent = await request(location);
  expect(consent.status).toBe(200);
  expect(await consent.text()).toContain('Connect Synthetic client');
  const approved = await request('/connect/approve', {
    request: new URL(location, base).searchParams.get('request'),
    expectedSubject: 'signed-out',
    key,
    decision: 'allow',
    allowWrite: 'yes',
  });
  expect(approved.status).toBe(303);
  return {
    grant_type: 'authorization_code',
    code: new URL(approved.headers.get('location')!).searchParams.get('code')!,
    code_verifier: verifier,
    redirect_uri: 'http://127.0.0.1/callback',
  };
}
beforeAll(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'medkit-d1-test-'));
  runtimeOptions = convertV4MiniflareOptions({
    name: 'medkit',
    host: '127.0.0.1',
    modules: true,
    scriptPath: '.wrangler/build/worker.js',
    compatibilityDate: '2026-11-14',
    compatibilityFlags: ['nodejs_compat'],
    bindings: {
      MEDKIT_BASE_URL: base,
      MEDKIT_GITHUB_CLIENT_ID: 'synthetic-worker-github',
      MEDKIT_GITHUB_CLIENT_SECRET: 'synthetic-worker-secret',
      MEDKIT_GITHUB_ACCOUNTS_JSON: JSON.stringify([
        { githubId: '12345', subject: githubSubject, admin: true },
      ]),
      MEDKIT_OAUTH_CLIENTS_JSON: JSON.stringify([
        {
          client_id: 'test-client',
          client_name: 'Synthetic client',
          redirect_uris: ['http://127.0.0.1/callback'],
        },
      ]),
    },
    outboundService: async (request) => {
      githubRequests.push(request.url);
      if (request.url === 'https://github.com/login/oauth/access_token') {
        const body = new URLSearchParams(await request.text());
        expect(body.get('client_secret')).toBe('synthetic-worker-secret');
        expect(body.get('code_verifier')).toBeTruthy();
        return new Response(
          JSON.stringify({
            access_token: 'synthetic-provider-token',
            token_type: 'bearer',
          }),
        );
      }
      if (request.url === 'https://api.github.com/user')
        return new Response(JSON.stringify({ id: providerGithubId }));
      if (request.url === 'https://api.github.com/users/synthetic-guest') {
        expect(request.headers.get('Authorization')).toBe(
          `Basic ${Buffer.from('synthetic-worker-github:synthetic-worker-secret').toString('base64')}`,
        );
        return Response.json({
          id: 67890,
          login: 'synthetic-guest',
          type: 'User',
        });
      }
      return new Response('Unexpected outbound request', { status: 502 });
    },
    d1Databases: ['DB'],
    ratelimits: {
      REQUEST_LIMIT: {
        namespace_id: '18431',
        simple: { limit: 300, period: 60 },
      },
      LOGIN_LIMIT: {
        namespace_id: '18432',
        simple: { limit: 10, period: 60 },
      },
    },
    assets: {
      directory: 'dist',
      binding: 'ASSETS',
      run_worker_first: true,
      routerConfig: { has_user_worker: true },
      assetConfig: { html_handling: 'none' },
    },
  });
  runtimeOptions.resourcePersistencePath = directory;
  mf = new Miniflare(runtimeOptions);
  const sql = await mf.getD1Database('DB');
  const schema = await readFile(
    'integrations/cloudflare/migrations/0001_entries.sql',
    'utf8',
  );
  await sql.exec(schema.replaceAll('\n', ' '));
  await sql.exec(
    (
      await readFile(
        'integrations/cloudflare/migrations/0002_github_login.sql',
        'utf8',
      )
    ).replaceAll('\n', ' '),
  );
  db = openD1(sql);
  await db.initialize(githubSubject);
  account = await new Identity(db).provision();
  second = await new Identity(db).provision();
  await new Records(db).import(account.subject, {
    format: 'medkit',
    exportedAt: now,
    state: f.state,
  });
  const login = await request('/api/login', { key: account.key });
  expect(login.status, await login.clone().text()).toBe(200);
  cookie = login.headers.get('set-cookie')!.split(';')[0]!;
}, 30_000);
afterAll(async () => {
  await mf?.dispose();
  if (directory) await rm(directory, { recursive: true, force: true });
});
it('serves the built app and keeps private routes out of static fallback', async () => {
  expect((await request('/cabinet')).status).toBe(200);
  expect((await request('/card')).status).toBe(200);
  expect((await request('/api/records')).status).toBe(401);
  expect((await request('/api/missing')).status).toBe(404);
  expect(
    (
      await request('/api/records', undefined, {
        Origin: 'https://untrusted.invalid',
      })
    ).status,
  ).toBe(403);
  expect(
    (await request('/api/records', undefined, { Cookie: cookie })).status,
  ).toBe(200);
});
it('rejects invalid MCP traffic without D1 audit growth and rejects stale signed-out consent', async () => {
  const headers = { 'CF-Connecting-IP': '192.0.2.77' };
  for (let i = 0; i < 5; i++) {
    expect(
      (
        await request(
          '/mcp',
          {},
          { ...headers, Authorization: `Bearer invalid-${i}` },
        )
      ).status,
    ).toBe(401);
  }
  expect(await db.list('audit:unauthenticated', z.unknown())).toHaveLength(0);
  const start = await request(
    '/authorize?' +
      new URLSearchParams({
        response_type: 'code',
        client_id: 'test-client',
        redirect_uri: 'http://127.0.0.1/callback',
        code_challenge: createHash('sha256')
          .update('v'.repeat(64))
          .digest('base64url'),
        code_challenge_method: 'S256',
        scope: 'cabinet:read',
        resource: base + '/mcp',
      }),
  );
  const location = start.headers.get('location')!;
  const html = await (await request(location)).text();
  expect(html).toContain('name="expectedSubject" value="signed-out"');
  const result = await request(
    '/connect/approve',
    {
      request: new URL(location, base).searchParams.get('request'),
      key: second.key,
      expectedSubject: 'signed-out',
      decision: 'allow',
    },
    { ...headers, Cookie: cookie },
  );
  expect(result.status).toBe(409);
});
it('completes GitHub browser sign-in through the compiled Worker and rejects callback replay', async () => {
  const headers = { 'CF-Connecting-IP': '192.0.2.44' };
  const start = await request('/api/login/github', {}, headers);
  expect(start.status).toBe(200);
  const browserCookie = start.headers.get('set-cookie')!.split(';')[0]!;
  const auth = new URL(
    ((await start.json()) as { authorizationUrl: string }).authorizationUrl,
  );
  const callback =
    '/api/login/github/callback?' +
    new URLSearchParams({
      state: auth.searchParams.get('state')!,
      code: 'synthetic-code',
    });
  const result = await request(callback, undefined, {
    ...headers,
    Cookie: browserCookie,
  });
  expect(result.status).toBe(303);
  expect(await db.list('github-login', z.unknown())).toEqual([]);
  expect(githubRequests).toEqual([
    'https://github.com/login/oauth/access_token',
    'https://api.github.com/user',
  ]);
  expect(result.headers.get('location')).toBe(
    base + '/connections?signin=github',
  );
  const cookieMatch = result.headers
    .get('set-cookie')!
    .match(/medkit_session=([^; ,]+)/)!;
  expect(cookieMatch).toBeTruthy();
  const session = await request('/api/session', undefined, {
    Cookie: cookieMatch[0],
  });
  expect(await session.json()).toEqual({ subject: githubSubject });
  const replay = await request(callback, undefined, {
    ...headers,
    Cookie: browserCookie,
  });
  expect(replay.headers.get('location')).toBe(
    base + '/connections?signin=failed',
  );
});
it('invites a new GitHub user through the compiled Worker, isolates their account and revokes their session', async () => {
  const host = await new Identity(db).loginSubject(githubSubject);
  const headers = {
    Cookie: `medkit_session=${host.token}`,
    'CF-Connecting-IP': '192.0.2.46',
  };
  const lookup = await request(
    '/api/members/lookup',
    { username: 'synthetic-guest' },
    headers,
  );
  expect(lookup.status).toBe(200);
  expect(
    (await request('/api/members', await lookup.json(), headers)).status,
  ).toBe(200);
  providerGithubId = 67890;
  try {
    const start = await request(
      '/api/login/github',
      {},
      { 'CF-Connecting-IP': '192.0.2.47' },
    );
    const auth = new URL(
      ((await start.json()) as { authorizationUrl: string }).authorizationUrl,
    );
    const result = await request(
      '/api/login/github/callback?' +
        new URLSearchParams({
          state: auth.searchParams.get('state')!,
          code: 'synthetic-guest',
        }),
      undefined,
      {
        Cookie: start.headers.get('set-cookie')!.split(';')[0]!,
        'CF-Connecting-IP': '192.0.2.47',
      },
    );
    const guestCookie = result.headers
      .get('set-cookie')!
      .match(/medkit_session=([^; ,]+)/)![0];
    const session = await request('/api/session', undefined, {
      Cookie: guestCookie,
    });
    const subject = ((await session.json()) as { subject: string }).subject;
    expect(subject).not.toBe(githubSubject);
    expect((await db.records(subject)).state.medicines).toHaveLength(0);
    expect(
      (await request('/api/members', undefined, { Cookie: guestCookie }))
        .status,
    ).toBe(403);
    expect(
      (await request('/api/members/67890/revoke', {}, headers)).status,
    ).toBe(200);
    expect(
      (await request('/api/records', undefined, { Cookie: guestCookie }))
        .status,
    ).toBe(401);
    expect((await request('/api/session', undefined, headers)).status).toBe(
      200,
    );
  } finally {
    providerGithubId = 12345;
  }
});
it('runs OAuth and real SDK MCP prepare, concurrent owner confirmation, readback and revocation on D1', async () => {
  const tokenResponse = await exchange(await authorize());
  expect(tokenResponse.status, await tokenResponse.clone().text()).toBe(200);
  const token = (await tokenResponse.json()) as { access_token: string };
  const client = new Client({ name: 'synthetic-d1-client', version: '1' });
  try {
    await client.connect(
      new StreamableHTTPClientTransport(new URL(base + '/mcp'), {
        fetch: fetchWorker,
        requestInit: {
          headers: { Authorization: `Bearer ${token.access_token}` },
        },
      }),
    );
    const proposed = await client.callTool({
      name: 'prepare_record_change',
      arguments: {
        requestId: randomUUID(),
        userStatement: 'I took one tablet.',
        change: { kind: 'record_dose', dose: f.dose().data },
      },
    });
    expect(proposed.isError, JSON.stringify(proposed)).not.toBe(true);
    const result = proposed.structuredContent as {
      review: { id: string };
      recorded: boolean;
    };
    expect(result.recorded).toBe(false);
    expect((await db.records(account.subject)).state.doses).toHaveLength(0);
    expect(
      (
        await request(
          '/api/reviews/' + result.review.id,
          { approve: true },
          { Authorization: `Bearer ${token.access_token}` },
        )
      ).status,
    ).toBe(401);
    const confirmations = await Promise.all(
      [1, 2].map(() =>
        request(
          '/api/reviews/' + result.review.id,
          { approve: true },
          { Cookie: cookie },
        ),
      ),
    );
    expect(confirmations.map((r) => r.status)).toEqual([200, 200]);
    expect((await db.records(account.subject)).state.batches[0]!.quantity).toBe(
      9,
    );
    expect((await db.records(account.subject)).state.doses).toHaveLength(1);
    expect((await db.records(second.subject)).state.doses).toHaveLength(0);
    const doses = await client.callTool({
      name: 'get_recent_doses',
      arguments: {},
    });
    expect(doses.isError).not.toBe(true);
    // Kiritimati is 14 hours ahead, so for 14 hours of each day its date is tomorrow in UTC.
    const started = latestDate(new Date().toISOString());
    const medicines = await client.callTool({
      name: 'list_medicines',
      arguments: { timeZone: 'Pacific/Kiritimati' },
    });
    const batch = await client.callTool({
      name: 'prepare_record_change',
      arguments: {
        requestId: randomUUID(),
        userStatement: 'I bought eight tablets today.',
        change: {
          kind: 'add_batch',
          batch: {
            medicineId: f.medicineId,
            quantity: 8,
            expiresOn: null,
            acquiredOn: started,
            location: '',
            lowStockAt: 0,
          },
        },
      },
    });
    expect(batch.isError, JSON.stringify(batch)).not.toBe(true);
    const dates = [started, latestDate(new Date().toISOString())];
    expect(
      dates.some((date) =>
        JSON.stringify(medicines.structuredContent).includes(
          `use ${date}, today in Pacific/Kiritimati`,
        ),
      ),
      JSON.stringify(medicines),
    ).toBe(true);
    const grants = (await (
      await request('/api/connections', undefined, { Cookie: cookie })
    ).json()) as { id: string }[];
    expect(
      (
        await request(
          '/api/connections/' + grants[0]!.id + '/revoke',
          {},
          { Cookie: cookie },
        )
      ).status,
    ).toBe(200);
    await expect(
      client.callTool({ name: 'get_recent_doses', arguments: {} }),
    ).rejects.toThrow();
  } finally {
    await client.close();
  }
}, 30_000);
it('redeems a code once and revokes a connection after concurrent refresh replay', async () => {
  const code = await authorize();
  const responses = await Promise.all([exchange(code), exchange(code)]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 400]);
  const issued = (await responses.find((r) => r.status === 200)!.json()) as {
    refresh_token: string;
  };
  const refresh = {
    grant_type: 'refresh_token',
    refresh_token: issued.refresh_token,
  };
  const refreshed = await Promise.all([exchange(refresh), exchange(refresh)]);
  expect(refreshed.map((r) => r.status).sort()).toEqual([200, 400]);
  const access = (await refreshed.find((r) => r.status === 200)!.json()) as {
    access_token: string;
  };
  expect(
    (
      await request(
        '/mcp',
        {},
        { Authorization: `Bearer ${access.access_token}` },
      )
    ).status,
  ).toBe(401);
}, 30_000);
it('rolls back every staged write on failure and retries an authorization change before commit', async () => {
  const schema = z.object({ value: z.number() });
  await db.put('synthetic', 'counter', { value: 0 });
  await expect(
    db.atomic(async () => {
      await db.put('synthetic', 'counter', { value: 100 });
      throw new Error('synthetic failure');
    }),
  ).rejects.toThrow('synthetic failure');
  expect(await db.get('synthetic', 'counter', schema)).toEqual({ value: 0 });
  await Promise.all(
    [1, 2].map(() =>
      db.atomic(async () => {
        const previous = await db.get('synthetic', 'counter', schema);
        await db.put('synthetic', 'counter', { value: previous!.value + 1 });
      }),
    ),
  );
  expect(await db.get('synthetic', 'counter', schema)).toEqual({ value: 2 });
  const sql = await mf.getD1Database('DB');
  expect(
    await sql
      .prepare('SELECT count(*) AS count FROM transaction_guard')
      .first('count'),
  ).toBe(0);
  await db.clear('synthetic');
});
it('rechecks revoked authorization after a conflicting commit and never saves the pending change', async () => {
  const sql = await mf.getD1Database('DB'),
    other = openD1(sql);
  const schema = z.object({ revoked: z.boolean() });
  await db.put('synthetic', 'grant', { revoked: false });
  let observed!: () => void, resume!: () => void;
  const read = new Promise<void>((resolve) => {
    observed = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const pending = db.atomic(async () => {
    if ((await db.get('synthetic', 'grant', schema))!.revoked)
      throw new Error('Access revoked');
    observed();
    await gate;
    await db.put('synthetic', 'forbidden', { value: 1 });
  });
  const denied = expect(pending).rejects.toThrow('Access revoked');
  await read;
  await other.put('synthetic', 'grant', { revoked: true });
  resume();
  await denied;
  expect(await db.get('synthetic', 'forbidden', z.unknown())).toBeNull();
  await db.clear('synthetic');
});
it('deletes a long history atomically without one D1 statement per entry', async () => {
  for (let i = 0; i < 60; i++)
    await db.put('synthetic', String(i), { value: i });
  await db.clear('synthetic');
  expect(await db.list('synthetic', z.unknown())).toEqual([]);
});

it('retains account, session, dose and stock across a Worker runtime restart', async () => {
  await mf.dispose();
  mf = new Miniflare(runtimeOptions);
  db = openD1(await mf.getD1Database('DB'));
  const response = await request('/api/records', undefined, { Cookie: cookie });
  expect(response.status, await response.clone().text()).toBe(200);
  const data = (await response.json()) as {
    state: { doses: unknown[]; batches: { quantity: number }[] };
  };
  expect(data.state.doses).toHaveLength(1);
  expect(data.state.batches[0]!.quantity).toBe(9);
});

it('uses bounded queries to erase an account with many historical grants', async () => {
  const subject = second.subject;
  for (let i = 0; i < 60; i++) {
    const id = randomUUID();
    await db.put('oauth-grants', id, {
      id,
      subject,
      clientId: 'test-client',
      clientName: 'Synthetic client',
      scopes: [...connectionScopes],
      expiresAt: Date.now() + 60_000,
      revoked: i % 2 === 0,
    });
  }
  const sql = await mf.getD1Database('DB');
  let queries = 0;
  const measured = openD1({
    prepare: (query) => {
      queries++;
      return sql.prepare(query);
    },
    batch: (statements) => sql.batch(statements),
  });
  const oauth = new OAuth(measured, new URL(base), [
    {
      client_id: 'test-client',
      client_name: 'Synthetic client',
      redirect_uris: ['http://127.0.0.1/callback'],
    },
  ]);
  await measured.atomic(async () => {
    const current = await measured.records(subject);
    await new Records(measured).erase(subject, current.version);
    await oauth.revokeAll(subject);
  });
  expect(queries).toBeLessThanOrEqual(50);
  expect(await oauth.list(subject)).toEqual([]);
  expect((await measured.records(account.subject)).state.doses).toHaveLength(1);
});
it('shares login throttling across trailing-slash and case variants', async () => {
  const routes = [
    '/api/login',
    '/api/login/',
    '/api/LOGIN',
    '/connect/approve/',
  ];
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++)
    statuses.push((await request(routes[i % routes.length]!, {})).status);
  expect(statuses[0]).toBe(400);
  expect(statuses[10]).toBe(429);
  for (const route of [
    ...routes,
    '/API/LOGIN',
    '/CONNECT/APPROVE/',
    '/API/LOGIN/GITHUB/',
    '/api/login/github/callback/',
  ])
    expect((await request(route, {})).status).toBe(429);
});

it('D1 strips an expired undecided draft without touching saved history', async () => {
  const namespace = `proposals:${randomUUID()}`;
  const expiresAt = '2026-01-01T00:00:00.000Z';
  const requestKey = 'synthetic-client:sample-request';
  const contents = { expiresAt, requestKey, userStatement: 'Synthetic draft' };
  await db.put(namespace, 'prune', { ...contents, status: 'pending' });
  await db.put(namespace, 'retain', { ...contents, status: 'applied' });
  await db.pruneReviewDrafts(Date.parse('2026-02-01T00:00:00.000Z'));
  expect(await db.get(namespace, 'prune', z.unknown())).toEqual({
    pruned: true,
    requestKeyHash: createHash('sha256').update(requestKey).digest('hex'),
  });
  expect(await db.get(namespace, 'retain', z.unknown())).toEqual({
    ...contents,
    status: 'applied',
  });
});
it('revokes a connection and erases an account with a large history', async () => {
  const people = await new Identity(db).provision();
  const records = new Records(db);
  const oauth = new OAuth(db, new URL(base), [
    {
      client_id: 'test-client',
      client_name: 'Synthetic client',
      redirect_uris: ['http://127.0.0.1/callback'],
    },
  ]);
  const grant = {
    id: randomUUID(),
    subject: people.subject,
    clientId: 'test-client',
    clientName: 'Synthetic client',
    scopes: [...connectionScopes],
    expiresAt: Date.now() + 60_000,
    revoked: false,
    directWrite: true,
  };
  await db.put('oauth-grants', grant.id, grant);
  const namespace = `proposals:${people.subject}`;
  const draft = await records.propose(people.subject, grant.id, 'Synthetic', {
    requestId: randomUUID(),
    userStatement: 'Synthetic request',
    change: {
      kind: 'start_episode',
      episode: { title: 'Cough', onsetAt: now, notes: '' },
      symptoms: [],
    },
  });
  const stored = await db.get(namespace, draft.id, z.looseObject({}));
  for (let i = 0; i < 24; i++)
    await db.put(namespace, randomUUID(), {
      ...stored,
      id: randomUUID(),
      requestKey: `${grant.id}:${randomUUID()}`,
      userStatement: '"'.repeat(400_000),
    });
  const login = await request(
    '/api/login',
    { key: people.key },
    {
      'CF-Connecting-IP': '192.0.2.90',
    },
  );
  const headers = { Cookie: login.headers.get('set-cookie')!.split(';')[0]! };
  const sql = await mf.getD1Database('DB');
  // The local D1 accepts larger bound values than the 2 MB that Cloudflare documents.
  const limited = openD1({
    prepare: (query) => {
      const statement = sql.prepare(query);
      const bind = statement.bind.bind(statement);
      statement.bind = (...values: unknown[]) => {
        for (const value of values)
          if (typeof value === 'string' && value.length > 2_000_000)
            throw new Error('Bound value too large');
        return bind(...values);
      };
      return statement;
    },
    batch: (statements) => sql.batch(statements),
  });
  await limited.atomic(() =>
    new Records(limited).cancelGrant(people.subject, randomUUID()),
  );
  const revoked = await request(
    `/api/connections/${grant.id}/revoke`,
    {},
    headers,
  );
  expect(revoked.status, await revoked.clone().text()).toBe(200);
  await expect(oauth.grant(grant.id)).rejects.toThrow('revoked');
  const pending = () =>
    sql
      .prepare(
        "SELECT count(*) AS n FROM entries WHERE namespace=? AND json_extract(value,'$.status')='pending'",
      )
      .bind(namespace)
      .first('n');
  expect(await pending()).toBe(0);

  await sql
    .prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<20000)
      INSERT INTO entries SELECT ?,'synthetic-'||i,'{}','r' FROM n`,
    )
    .bind(`audit:${people.subject}`)
    .run();
  const erased = await request('/api/erase', { version: 0 }, headers);
  expect(erased.status, await erased.clone().text()).toBe(200);
  for (const name of ['audit', 'proposals'])
    expect(
      await sql
        .prepare('SELECT count(*) AS n FROM entries WHERE namespace=?')
        .bind(`${name}:${people.subject}`)
        .first('n'),
    ).toBe(0);
  // Only this account was cleared.
  expect((await db.records(account.subject)).state.medicines).not.toHaveLength(
    0,
  );
});
it('bounds connection requests and removes them after they expire', async () => {
  const headers = { 'CF-Connecting-IP': '192.0.2.91' };
  const query = (extra: Record<string, string>) => ({
    response_type: 'code',
    client_id: 'test-client',
    redirect_uri: 'http://127.0.0.1/callback',
    code_challenge: 'c'.repeat(43),
    code_challenge_method: 'S256',
    resource: base + '/mcp',
    ...extra,
  });
  const count = async () =>
    (await db.list('oauth-pending', z.unknown())).length;
  const before = await count();
  expect(
    (await request('/authorize', query({ state: 's'.repeat(20_000) }), headers))
      .status,
  ).toBeGreaterThanOrEqual(400);
  const oversized: Record<string, string>[] = [
    { state: 's'.repeat(3000) },
    { code_challenge: 'c'.repeat(3000) },
  ];
  for (const extra of oversized) {
    const refused = await request('/authorize', query(extra), headers);
    expect(refused.headers.get('location')).toContain('error=invalid_request');
  }
  expect(await count()).toBe(before);
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++)
    statuses.push(
      (await request('/authorize', query({ state: 'ok' }), headers)).status,
    );
  expect(statuses).toContain(302);
  expect(statuses.at(-1)).toBe(429);
  await db.pruneExpired(Date.now() + 6 * 60_000);
  expect(await count()).toBe(0);
});
