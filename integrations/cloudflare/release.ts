import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import { wrangler, wranglerOutput } from './commands';
import {
  assertMigrationsApplied,
  checkRelease,
  liveVersion,
  releaseConfig,
  releaseSettings,
} from './release-plan';

// Workers Builds runs this for each commit on the production branch.
async function release() {
  if (process.env.WORKERS_CI !== '1')
    throw new Error(
      'This command runs in Cloudflare Workers Builds. Use worker:deploy to deploy by hand.',
    );
  const commit = process.env.WORKERS_CI_COMMIT_SHA ?? 'unknown';
  const settings = releaseSettings(process.env);
  const local = ts.parseConfigFileTextToJson(
    'wrangler.jsonc',
    readFileSync('wrangler.jsonc', 'utf8'),
  );
  if (local.error) throw new Error('wrangler.jsonc is not valid JSONC.');
  assertMigrationsApplied(
    readdirSync('integrations/cloudflare/migrations'),
    settings.appliedMigration,
  );

  const file = path.resolve('wrangler.production.jsonc');
  writeFileSync(
    file,
    JSON.stringify(releaseConfig(local.config, settings.databaseId)),
    { flag: 'wx' },
  );
  const config = ['--config', file];
  const live = () =>
    liveVersion(wranglerOutput(['deployments', 'status', '--json', ...config]));
  const previous = live();
  try {
    wrangler([
      'deploy',
      '--keep-vars',
      '--message',
      `Release ${commit}`,
      ...config,
    ]);
    await checkRelease(
      settings.baseUrl,
      readFileSync('dist/index.html', 'utf8'),
    );
  } catch (error) {
    // A rejected upload never goes live. A later failure can leave the new version live.
    if (live() !== previous)
      wrangler([
        'rollback',
        previous,
        '--yes',
        '--message',
        `Restore after failed release of ${commit}`,
        ...config,
      ]);
    throw new Error(`Release failed. Version ${previous} is live.`, {
      cause: error,
    });
  }
  console.log(`Released ${commit}. Previous version: ${previous}.`);
}
release().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
