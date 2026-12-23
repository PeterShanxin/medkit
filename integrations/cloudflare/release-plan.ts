import { z } from 'zod';

const settingsSchema = z.object({
  MEDKIT_D1_DATABASE_ID: z.uuid(),
  MEDKIT_BASE_URL: z
    .url({ protocol: /^https$/ })
    .refine((value) => new URL(value).origin === value.replace(/\/$/, ''), {
      message: 'Use the exact public HTTPS origin.',
    }),
  MEDKIT_APPLIED_MIGRATION: z.string().regex(/^\d{4}_\w+\.sql$/),
});

export function releaseSettings(env: Record<string, string | undefined>) {
  const settings = settingsSchema.parse(env);
  return {
    databaseId: settings.MEDKIT_D1_DATABASE_ID,
    baseUrl: new URL(settings.MEDKIT_BASE_URL),
    appliedMigration: settings.MEDKIT_APPLIED_MIGRATION,
  };
}

/** Automatic releases never change the database. A new migration stops the release. */
export function assertMigrationsApplied(files: string[], applied: string) {
  const migrations = files.filter((file) => file.endsWith('.sql')).sort();
  if (!migrations.includes(applied))
    throw new Error(
      `MEDKIT_APPLIED_MIGRATION names ${applied}, which is not in this commit. Correct the build variable, then retry the build.`,
    );
  const pending = migrations.slice(migrations.indexOf(applied) + 1);
  if (pending.length)
    throw new Error(
      `Not released. The live version is unchanged. Apply these D1 migrations first: ${pending.join(', ')}. Then set MEDKIT_APPLIED_MIGRATION to ${pending.at(-1)} and retry the build.`,
    );
}

/** The checked-in settings without local vars. `--keep-vars` keeps the live values. */
export function releaseConfig(
  local: Record<string, unknown>,
  databaseId: string,
) {
  const { vars: _localOnly, ...config } = local;
  const databases = z
    .array(z.looseObject({ binding: z.literal('DB') }))
    .length(1)
    .parse(config.d1_databases);
  return {
    ...config,
    d1_databases: [{ ...databases[0], database_id: databaseId }],
  };
}

const deploymentSchema = z.object({
  versions: z
    .array(z.object({ version_id: z.uuid(), percentage: z.literal(100) }))
    .length(1),
});

/** The version to restore if the new one fails its check. */
export function liveVersion(status: string) {
  return deploymentSchema.parse(JSON.parse(status)).versions[0]!.version_id;
}

/** Whether a version came from this release, and not from another deployment. */
export function isReleasedBy(version: string, message: string) {
  return (
    z
      .object({
        annotations: z
          .looseObject({ 'workers/message': z.string().optional() })
          .optional(),
      })
      .parse(JSON.parse(version)).annotations?.['workers/message'] === message
  );
}

type Fetch = (url: URL) => Promise<Response>;

/** Resolves once the public site serves this build and its server answers. */
export async function checkRelease(
  baseUrl: URL,
  indexHtml: string,
  {
    attempts = 12,
    delay = 5_000,
    get = (url: URL) =>
      fetch(url, {
        headers: { 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(10_000),
      }),
  }: { attempts?: number; delay?: number; get?: Fetch } = {},
) {
  let problem = '';
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      const page = await get(new URL('/', baseUrl));
      const server = await get(new URL('/api/capabilities', baseUrl));
      if (!page.ok || !server.ok)
        problem = `The site answered ${page.status} and the server ${server.status}.`;
      else if ((await page.text()) !== indexHtml)
        problem = 'The site does not serve this build yet.';
      else if ((await server.json()).connected !== true)
        problem = 'The server did not report that it is connected.';
      else return;
    } catch (error) {
      problem = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(problem);
}
