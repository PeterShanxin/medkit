import { expect, it, vi } from 'vitest';
import {
  assertMigrationsApplied,
  checkRelease,
  isReleasedBy,
  liveVersion,
  releaseConfig,
  releaseSettings,
} from '../integrations/cloudflare/release-plan';

const databaseId = '11111111-1111-4111-8111-111111111111';
const version = '22222222-2222-4222-8222-222222222222';
const env = {
  MEDKIT_D1_DATABASE_ID: databaseId,
  MEDKIT_BASE_URL: 'https://synthetic.example',
  MEDKIT_APPLIED_MIGRATION: '0002_github_login.sql',
};
const migrations = ['0002_github_login.sql', '0001_entries.sql'];

it('requires complete release settings and an exact HTTPS origin', () => {
  expect(releaseSettings(env).baseUrl.origin).toBe(env.MEDKIT_BASE_URL);
  for (const bad of [
    { MEDKIT_D1_DATABASE_ID: undefined },
    { MEDKIT_BASE_URL: 'http://synthetic.example' },
    { MEDKIT_BASE_URL: 'https://synthetic.example/path' },
    { MEDKIT_APPLIED_MIGRATION: undefined },
  ])
    expect(() => releaseSettings({ ...env, ...bad })).toThrow();
});

it('stops when the database lacks a migration from this commit', () => {
  expect(() =>
    assertMigrationsApplied(migrations, '0002_github_login.sql'),
  ).not.toThrow();
  expect(() =>
    assertMigrationsApplied(
      [...migrations, '0003_new.sql'],
      '0002_github_login.sql',
    ),
  ).toThrow('Apply these D1 migrations first: 0003_new.sql.');
  expect(() => assertMigrationsApplied(migrations, '0009_other.sql')).toThrow(
    'not in this commit',
  );
});

it('drops local vars so that a release cannot overwrite the live ones', () => {
  const config = releaseConfig(
    {
      name: 'medkit',
      vars: { MEDKIT_BASE_URL: 'http://127.0.0.1:8787' },
      d1_databases: [{ binding: 'DB', database_id: 'local', extra: true }],
    },
    databaseId,
  );
  expect(config).toEqual({
    name: 'medkit',
    d1_databases: [{ binding: 'DB', database_id: databaseId, extra: true }],
  });
});

it('identifies one fully live version and refuses a split deployment', () => {
  const status = (...percentages: number[]) =>
    JSON.stringify({
      versions: percentages.map((percentage) => ({
        version_id: version,
        percentage,
      })),
    });
  expect(liveVersion(status(100))).toBe(version);
  expect(() => liveVersion(status(50, 50))).toThrow();
});

it('recognizes only its own version, so that it cannot undo another deployment', () => {
  const from = (annotations?: object) => JSON.stringify({ annotations });
  expect(
    isReleasedBy(from({ 'workers/message': 'Release a' }), 'Release a'),
  ).toBe(true);
  expect(
    isReleasedBy(from({ 'workers/message': 'Release b' }), 'Release a'),
  ).toBe(false);
  expect(isReleasedBy(from(), 'Release a')).toBe(false);
});

it('accepts a release only when the new page and the server both answer', async () => {
  const site = (page: string, connected: Response) =>
    vi.fn(async (url: URL) =>
      url.pathname === '/' ? new Response(page) : connected.clone(),
    );
  const base = new URL(env.MEDKIT_BASE_URL);
  const options = { attempts: 2, delay: 0 };
  const healthy = Response.json({ connected: true });
  await expect(
    checkRelease(base, 'new', { ...options, get: site('new', healthy) }),
  ).resolves.toBeUndefined();
  await expect(
    checkRelease(base, 'new', { ...options, get: site('old', healthy) }),
  ).rejects.toThrow('does not serve this build');
  await expect(
    checkRelease(base, 'new', {
      ...options,
      get: site('new', new Response('', { status: 500 })),
    }),
  ).rejects.toThrow('the server 500');
});

it('waits for the new version to reach the public address', async () => {
  const pages = ['old', 'new'];
  await expect(
    checkRelease(new URL(env.MEDKIT_BASE_URL), 'new', {
      attempts: 2,
      delay: 0,
      get: async (url) =>
        url.pathname === '/'
          ? new Response(pages.shift())
          : Response.json({ connected: true }),
    }),
  ).resolves.toBeUndefined();
});
