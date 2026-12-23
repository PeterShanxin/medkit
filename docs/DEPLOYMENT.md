# Cloudflare Workers + D1

The Worker serves the Web app, OAuth, and HTTP MCP. D1 stores connected accounts. The local-first app still works without this deployment. No personal records are uploaded during setup.

## Local verification

Use the Node version in `package.json`. Run from the repository root:

```sh
npm ci
npm run build:web
npm run worker:migrate
npm run worker:account -- --output /absolute/private/medkit-local-owner.json
npm run worker:dev
```

Create the private output directory first. The account command creates a new account each time. It saves the owner key to the requested file and never prints it. Unix mode 0600 does not set Windows ACLs; protect that directory with your OS account permissions. Open `http://127.0.0.1:8787`, then **Settings → Manage connections**. Enter the key yourself. Never give it to an AI client.

Local D1 lives in the ignored `.wrangler/` directory. Use synthetic records there. `npm run test:workers` runs the compiled Worker and D1 in workerd through Miniflare; build the Web app first. `npm run verify` includes that build and test sequence. These tests need no Cloudflare login.

## Deploy to your account

1. Run `npx wrangler login`, then `npx wrangler whoami`. Use your own Cloudflare account. Do not paste an API token into a conversation.
2. In that account, enable Workers Free and choose your `workers.dev` subdomain. Create D1 with `npx wrangler d1 create medkit --location apac`. The location hint is not a Singapore data-residency guarantee.
3. Copy `wrangler.jsonc` to the ignored `wrangler.production.jsonc`. Keep it valid JSON. Replace the zero `database_id` with the returned D1 ID. Set `MEDKIT_BASE_URL` to the exact `https://medkit.YOUR-SUBDOMAIN.workers.dev` origin. Change the Worker name if needed. Leave `MEDKIT_OAUTH_CLIENTS_JSON` as `[]` until you have a verified client callback. Ensure the two rate-limit namespace IDs do not overlap another application in your account.
4. Run `npm run verify` and `npm run worker:deploy -- --config wrangler.production.jsonc`. This applies versioned D1 migrations before deploying. It does not change your account plan. The checked-in local configuration cannot be used by this deployment command.
5. Run `npm run worker:account -- --remote --config wrangler.production.jsonc --output /absolute/private/medkit-owner.json` once. Store that credential file privately. If the command reports an uncertain failure, keep the file and check whether that subject exists before creating another account. D1 receives only the key hash.
6. Open the public URL and sign in through **Manage connections**. Keep local records separate for testing. Uploading actual records is an independent, explicit action in MedKit.

No paid plan, custom domain, CI deployment credential, public signup endpoint, or automatic upload is required. After later changes, run verification and the same deployment command, or set up [automatic releases](#automatic-releases). Do not delete or recreate the D1 database to fix an application deployment.

## Automatic releases

After a merge to `main`, the Verify workflow runs every check. If all checks pass, it moves the `production` branch to that commit. Cloudflare [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) then builds and deploys `production`. Do not commit to `production` directly. Without a connected Worker, the branch has no effect.

Deploy by hand once before you connect the Worker. In the Cloudflare dashboard, open the Worker, then **Settings → Build**, and connect this repository:

| Setting           | Value                    |
| ----------------- | ------------------------ |
| Production branch | `production`             |
| Build command     | `npm run build:web`      |
| Deploy command    | `npm run worker:release` |
| Preview builds    | Off                      |

Add these build variables. They are not secrets:

| Build variable             | Value                                                                       |
| -------------------------- | --------------------------------------------------------------------------- |
| `MEDKIT_D1_DATABASE_ID`    | The production D1 ID                                                        |
| `MEDKIT_BASE_URL`          | The exact public origin, the same as the Worker variable                    |
| `MEDKIT_APPLIED_MIGRATION` | The newest file in `integrations/cloudflare/migrations` that D1 has applied |

A release keeps the live Worker variables and secrets. Change them in the dashboard, under the Worker's **Settings → Variables and Secrets**. If you also deploy by hand, make the same change in `wrangler.production.jsonc`, because a manual deployment replaces the live variables. Other settings come from `wrangler.jsonc`.

**Migrations stop a release.** An automatic release never changes the database, and the default Workers Builds token has no D1 permission. If a commit adds a migration, the build fails and the live version stays. Review the migration and apply it with `npx wrangler d1 migrations apply DB --remote --config wrangler.production.jsonc`. Then set `MEDKIT_APPLIED_MIGRATION` to the new file name and retry the build.

**Failed releases.** A failed build or a rejected upload leaves the live version in place. After an upload, the release waits until the public address serves the new page and the server answers. If that does not happen within about a minute, it restores the previous version and the build fails. It never replaces a version that another deployment made live in the meantime.

**Roll back by hand.** Open the Worker's **Deployments** page and roll back to an earlier version, or run `npx wrangler rollback VERSION_ID --name medkit`. A rollback does not change D1. The next merge to `main` releases again, so revert the faulty commit too.

## Optional GitHub sign-in

GitHub identifies MedKit users without entering an access key on each device. This is separate from Cloudflare dashboard login and MCP consent. Configured owners and explicitly invited numeric GitHub user IDs can sign in. Other users cannot create accounts. Usernames are resolved through GitHub when inviting; sign-in uses the immutable numeric ID, not a username or email match.

1. [Register a GitHub OAuth App](https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app) with your MedKit HTTPS origin as its homepage and `https://YOUR-MEDKIT-ORIGIN/api/login/github/callback` as its callback. Do not enable device flow.
2. Obtain the intended GitHub account's numeric ID (for example, `gh api user --jq .id`) and the existing MedKit `subject` from the private provisioning file. Do not copy its `key` into configuration or chat.
3. Set `MEDKIT_GITHUB_CLIENT_ID` and `MEDKIT_GITHUB_ACCOUNTS_JSON` in the private production config's `vars`. The latter is a serialized JSON array such as `[{"githubId":"12345","subject":"EXISTING-MEDKIT-SUBJECT"}]`, with real values substituted. Map each GitHub ID once. Do not provision another MedKit account for another device.
4. Store the client secret through the local prompt from `npx wrangler secret put MEDKIT_GITHUB_CLIENT_SECRET --config wrangler.production.jsonc`. Never put it in committed files, browser code, `vars`, or chat. Node deployments use the same three environment variables.
5. Run verification and the normal migration/deployment command. Choose **Sign in with GitHub** in **Settings → Manage connections**. Verify the same account from a second browser session using synthetic records.

The server requests no repository or email scopes. It verifies the current numeric GitHub user ID and discards the provider token. State, PKCE S256, a browser-bound cookie and single-use login requests protect the flow. The resulting MedKit session lasts eight hours. GitHub receives sign-in requests, not health records. Login keeps local records separate. Keep the owner key as a private backup; self-service linking, recovery/key rotation UI and native synchronization are not implemented.

All three settings must be configured together; incomplete configuration fails startup. Leave all three absent for key-only access. Removing a mapping prevents future GitHub logins but does not revoke existing MedKit sessions. Do not log callback query strings or provider credentials. Hourly cleanup removes up to 5,000 expired GitHub login attempts in addition to the session/OAuth cleanup budget.

### Invite-only accounts

To enable host invitation management, add `"admin": true` to the intended existing owner's entry in `MEDKIT_GITHUB_ACCOUNTS_JSON`, then redeploy. This grants invitation management to that MedKit subject, including its backup-key sessions. Other configured owners are not administrators by default. Do not assign this role to guests.

The host signs in and opens **Settings → Invite people**. Look up a GitHub username, check the returned profile, then confirm the invitation. This enables access without sending a message. Share the hosted MedKit address with the intended person separately. Their first successful GitHub sign-in atomically creates one empty account. Concurrent logins reuse the same account. There is no public signup or guest access-key generation.

Profile lookup uses the OAuth application's credentials server-side for GitHub's public-user API. Credentials stay in the authorization header on the fixed GitHub API origin; redirects are rejected. This adds no repository or email permissions. GitHub rate limits can still temporarily prevent lookup and invitation.

The invitation list contains identities and access status, not health records. The application isolates each person's records, reviews and OAuth grants. Hosting operators still have database access; this is not end-to-end encryption. Invitations are limited to 100 stored entries per deployment, including revoked entries; this is an administrative guard, not a tested user-capacity claim.

Revoking an invited member blocks sign-in, removes their browser sessions, revokes their AI grants and unused authorization codes, and rejects pending changes in one transaction. Their records remain. Previously downloaded/shared copies cannot be recalled. Re-inviting the same numeric GitHub identity restores the same records but does not restore old sessions or grants. Configured owner mappings cannot be changed or revoked through the invitation UI.

A MedKit invitation does not install a ChatGPT plugin or give another ChatGPT account access to the host's private plugin. Arrange client/workspace access separately and register each actual callback. Public directory publication requires its own review and publishing workflow; no public listing or universal installation link is provided by this repository.

## Connect ChatGPT, Claude or another MCP client

The endpoint is `https://YOUR-WORKER.workers.dev/mcp`. Follow the [integration guide](INTEGRATIONS.md#authorize-an-ai-client) for permissions and client limitations. The server supports pre-registered public clients with PKCE S256. It does not implement dynamic registration or client-secret authentication.

Obtain the exact callback from the intended client's connection setup. Claude's hosted apps use `https://claude.ai/api/mcp/auth_callback`; see [Connect Claude](INTEGRATIONS.md#connect-claude). Set `MEDKIT_OAUTH_CLIENTS_JSON` in the private production config to a JSON-encoded array of `{ "client_id", "client_name", "redirect_uris" }`, then redeploy. Do not assume a universal ChatGPT callback. Registering a client alone does not grant access to any account; the owner must approve OAuth consent.

Before real records, verify with synthetic data: authorize read and write scopes, ask for a medicine or dose entry, confirm the summary in the chat, check the entry under **Connections → Saved by assistants**, undo it, read back the records, and revoke the connection. Also switch direct saving off once and check that a request then waits for review. Suggestions never count as consumption. An MCP token cannot approve a review, undo a change or change the direct-saving setting. ChatGPT account eligibility, Android behavior, and live client compatibility require separate testing.

## Cost and operating limits

Official [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) were checked on 2026-11-14. Workers Free allows 100,000 requests per day and 10 ms CPU per request. D1 Free includes 5 million rows read and 100,000 rows written per day, with 5 GB total storage; the [per-database Free limit](https://developers.cloudflare.com/d1/platform/limits/) is 500 MB. Indexes, audit writes, and transaction guards consume database operations too. This adapter runs the Worker for static assets as well, so their requests count toward its request quota.

Free limits are not a promise of capacity for a particular number of users. Exhausted quotas can make requests fail. This repository does not enable paid overages. A later paid upgrade currently starts at US$5/month plus usage above included allowances. Monitor actual requests, CPU, D1 row operations, and storage before deciding. Local workerd tests do not establish production CPU consumption or Free-tier suitability under load.

Connected records currently use one JSON aggregate per account. Writes above 1,000,000 UTF-8 bytes per stored value fail before commit, leaving room under D1's row limit. This is an explicit initial storage limit, not unlimited health-history storage. Export remains available. Assistants stop at 900,000 bytes, so the owner keeps room to undo, correct and add records. One prepared request can hold up to 100,000 characters. Larger histories need a tested storage migration. Personal local-mode storage is separate from this server limit.

## Operations and recovery

The Worker disables application observability logs and preview URLs. Do not enable request-body, Authorization, cookie, OAuth-code, or consent-URL logging. Cloudflare still operates the infrastructure; this is not end-to-end encryption. Rate limiting is per Cloudflare location and eventually consistent, not an exact global quota or a substitute for authentication.

D1 batches validate observed row and namespace revisions before committing records, stock changes, authorization state, and audit metadata together. Conflicts retry the transaction using the original expected record version. A stale intention still fails with HTTP 409. Revoking access and deleting records change stored rows in place. Hourly bounded cleanup removes expired OAuth requests, codes, access/refresh tokens, and owner sessions; the Node server runs the same cleanup. A connection request accepts a `state` of up to 2,048 characters, and `/authorize` shares the stricter login limit. Used refresh tokens remain until their expiry to detect replay. Hourly cleanup also strips the contents of never-decided review drafts at least 30 days past expiry, leaving a request digest to prevent replay. Saved, rejected and undone history remains.

D1's [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) and private exports are recovery options, not proof of a tested backup process. Review the retention available on your plan and test restoration with synthetic data first. Restoring an old database can restore old sessions and grants; isolate access and revoke them before reopening a restored deployment. Application deletion does not erase provider backups or recall external-client responses. Native device synchronization and account recovery remain unimplemented.
