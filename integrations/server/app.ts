import express, {
  type Request,
  type RequestHandler,
  type ErrorRequestHandler,
} from 'express';
import path from 'node:path';
import { z } from 'zod';
import { mcpAuthRouter } from '@modelcontextprotocol/sdk/server/auth/router.js';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { connectionScopes } from '../../src/application/connected/contracts';
import { idSchema } from '../../src/domain/model';
import { DomainError } from '../../src/domain/commands';
import { createMcpServer } from '../mcp/server';
import { Database, RequestError } from './database';
import { Identity } from './identity';
import { OAuth, configuredClientSchema, type RemoteGrant } from './oauth';
import { Records } from './records';
import { consentErrorPage, consentPage } from './consent';
import { readCookie } from './cookies';
import { requestLocalizer } from './language';
import { english, UserError, type ErrorKey } from '../../src/i18n';
import { GitHubLogin, githubReturnTo, type GitHubConfig } from './github-login';
import { Members, lookupGitHubUser } from './members';
import {
  githubIdSchema,
  githubUsernameSchema,
  memberProfileSchema,
} from '../../src/application/connected/members';

export interface ServerOptions {
  db: Database;
  baseUrl: string;
  clients: z.infer<typeof configuredClientSchema>[];
  webRoot?: string;
  externalRateLimit?: boolean;
  originValidated?: boolean;
  github?: GitHubConfig;
  githubFetch?: typeof fetch;
}
/** The app translates by code. `error` stays English for other clients. */
export const failure = (key: ErrorKey) => ({
  error: english.tr(key),
  code: key,
});
const cookieName = 'medkit_session';
const sessionToken = (req: Request) => readCookie(req, cookieName);
function rateLimit(limit: number): RequestHandler {
  const entries = new Map<string, { count: number; until: number }>();
  return (req, res, next) => {
    const now = Date.now(),
      ip = req.ip ?? 'unknown';
    for (const [key, value] of entries)
      if (value.until <= now) entries.delete(key);
    const entry = entries.get(ip) ?? { count: 0, until: now + 60_000 };
    if (entries.size >= 10_000 || ++entry.count > limit) {
      res.status(429).json(failure('error.tooManyRequests'));
      return;
    }
    entries.set(ip, entry);
    next();
  };
}
export function createServerApp(options: ServerOptions) {
  const base = new URL(options.baseUrl);
  if (
    base.pathname !== '/' ||
    base.search ||
    base.hash ||
    base.username ||
    base.password ||
    (base.protocol !== 'https:' &&
      !(
        base.protocol === 'http:' &&
        ['127.0.0.1', 'localhost'].includes(base.hostname)
      ))
  )
    throw new Error(
      'Use an HTTPS origin, or HTTP loopback for local development.',
    );
  const { db } = options;
  const identity = new Identity(db),
    oauth = new OAuth(db, base, options.clients),
    records = new Records(db);
  const app = express();
  const github = options.github
    ? new GitHubLogin(db, identity, base, options.github, options.githubFetch)
    : undefined;
  const members = options.github ? new Members(db, options.github) : undefined;
  const sessionCookie = {
    httpOnly: true,
    secure: base.protocol === 'https:',
    sameSite: 'lax' as const,
    path: '/',
    maxAge: 8 * 60 * 60_000,
  };
  const githubCookie = 'medkit_github_login';
  const githubCookiePath = '/api/login/github';
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    });
    if (base.protocol === 'https:')
      res.set('Strict-Transport-Security', 'max-age=31536000');
    if (
      (!options.originValidated && req.headers.host !== base.host) ||
      (req.headers.origin && req.headers.origin !== base.origin)
    ) {
      res.status(403).json(failure('error.originNotAllowed'));
      return;
    }
    next();
  });
  if (!options.externalRateLimit) app.use(rateLimit(300));
  app.use(['/api', '/mcp'], express.json({ limit: '2mb' }));
  // Authorization endpoints take small requests, also from people who are not signed in.
  app.use(express.json({ limit: '16kb' }));
  app.use(express.urlencoded({ extended: false, limit: '8kb' }));
  const sameOrigin: RequestHandler = (req, res, next) => {
    if (req.headers.origin !== base.origin) {
      res.status(403).json(failure('error.openMedkit'));
      return;
    }
    next();
  };
  const owner = async (req: Request) => {
    const subject = await identity.session(sessionToken(req));
    if (
      req.headers['x-medkit-account'] &&
      req.headers['x-medkit-account'] !== subject
    )
      throw new RequestError(409, 'error.accountChanged');
    return subject;
  };
  app.get('/api/capabilities', (_req, res) =>
    res.json({
      connected: true,
      githubLogin: !!github,
      mcpUrl: oauth.resource.href,
      ...(oauth.claudeClientId && { claudeClientId: oauth.claudeClientId }),
    }),
  );
  app.post(
    '/api/login/github',
    sameOrigin,
    options.externalRateLimit ? (_req, _res, next) => next() : rateLimit(10),
    async (req, res) => {
      if (!github) throw new RequestError(404, 'error.githubNotConfigured');
      const input = z
        .object({
          returnTo: githubReturnTo.default('/connections'),
          redirect: z.literal('yes').optional(),
        })
        .strict()
        .parse(req.body);
      const start = await github.start(input.returnTo);
      res.cookie(githubCookie, start.browser, {
        ...sessionCookie,
        path: githubCookiePath,
        maxAge: 10 * 60_000,
      });
      if (input.redirect) {
        res.set(
          'Content-Security-Policy',
          String(res.getHeader('Content-Security-Policy')).replace(
            "form-action 'self'",
            "form-action 'self' https://github.com",
          ),
        );
        res.redirect(303, start.authorizationUrl);
      } else res.json({ authorizationUrl: start.authorizationUrl });
    },
  );
  app.get(
    '/api/login/github/callback',
    options.externalRateLimit ? (_req, _res, next) => next() : rateLimit(20),
    async (req, res) => {
      res.clearCookie(githubCookie, { path: githubCookiePath });
      try {
        if (!github) throw new Error('Not configured');
        const input = z
          .object({
            state: z.string().min(30).max(100),
            code: z.string().min(1).max(500).optional(),
            error: z.string().max(200).optional(),
          })
          .parse(req.query);
        const result = await github.finish(
          input.state,
          readCookie(req, githubCookie),
          input.error ? undefined : input.code,
        );
        res.cookie(cookieName, result.session.token, sessionCookie);
        const target = new URL(result.returnTo, base);
        if (target.pathname === '/connections')
          target.searchParams.set('signin', 'github');
        res.redirect(303, target.href);
      } catch {
        // Strip provider codes and errors from the browser URL; never echo credentials.
        res.redirect(303, new URL('/connections?signin=failed', base).href);
      }
    },
  );
  app.post(
    '/api/login',
    sameOrigin,
    options.externalRateLimit ? (_req, _res, next) => next() : rateLimit(10),
    async (req, res) => {
      const { key } = z
        .object({ key: z.string().min(30).max(100) })
        .strict()
        .parse(req.body);
      const session = await identity.login(key);
      res.cookie(cookieName, session.token, sessionCookie);
      res.json({ subject: session.subject });
    },
  );
  app.post('/api/logout', sameOrigin, async (req, res) => {
    await identity.logout(sessionToken(req));
    res.clearCookie(cookieName, { path: '/' });
    res.json({ ok: true });
  });
  const ownerJson =
    (
      action: (subject: string, req: Request) => unknown | Promise<unknown>,
    ): RequestHandler =>
    async (req, res) => {
      const result = await db.atomic(async () => action(await owner(req), req));
      res.json(result);
    };
  app.get(
    '/api/session',
    ownerJson((subject) => ({ subject })),
  );
  app.get(
    '/api/access',
    ownerJson((subject) => ({ canInvite: members?.isAdmin(subject) ?? false })),
  );
  const host = async (req: Request) => {
    const subject = await owner(req);
    if (!members) throw new RequestError(404, 'error.invitationsNotConfigured');
    members.requireAdmin(subject);
    return subject;
  };
  app.get(
    '/api/members',
    ownerJson((subject) => {
      if (!members)
        throw new RequestError(404, 'error.invitationsNotConfigured');
      return members.list(subject);
    }),
  );
  const memberLimit = options.externalRateLimit
    ? (((_req, _res, next) => next()) as RequestHandler)
    : rateLimit(10);
  app.post('/api/members/lookup', sameOrigin, memberLimit, async (req, res) => {
    await host(req);
    const { username } = z
      .object({ username: githubUsernameSchema })
      .strict()
      .parse(req.body);
    const profile = await lookupGitHubUser(
      username,
      options.github!,
      options.githubFetch,
    );
    await host(req);
    res.json(profile);
  });
  app.post('/api/members', sameOrigin, memberLimit, async (req, res) => {
    await host(req);
    const input = memberProfileSchema.strict().parse(req.body);
    const profile = await lookupGitHubUser(
      input.login,
      options.github!,
      options.githubFetch,
    );
    if (profile.githubId !== input.githubId)
      throw new RequestError(409, 'error.githubIdentityChanged');
    const result = await db.atomic(async () =>
      members!.invite(await host(req), profile),
    );
    res.json(result);
  });
  app.post('/api/members/:id/revoke', sameOrigin, async (req, res) => {
    await db.atomic(async () => {
      const admin = await host(req);
      return members!.revoke(
        admin,
        githubIdSchema.parse(req.params.id),
        oauth,
        records,
      );
    });
    res.json({ ok: true });
  });
  app.get(
    '/api/records',
    ownerJson((subject) => db.records(subject)),
  );
  app.post(
    '/api/records',
    sameOrigin,
    ownerJson((subject, req) => records.execute(subject, req.body)),
  );
  app.post(
    '/api/import',
    sameOrigin,
    ownerJson((subject, req) => records.import(subject, req.body)),
  );
  app.post('/api/erase', sameOrigin, async (req, res) => {
    const { subject, erased } = await db.atomic(async () => {
      const subject = await owner(req);
      const { version } = z
        .object({ version: z.number().int().nonnegative() })
        .strict()
        .parse(req.body);
      const erased = await records.erase(subject, version);
      await oauth.revokeAll(subject);
      return { subject, erased };
    });
    // The records are gone and access has ended. The rest is metadata, so a failure here
    // must not look like a failed deletion.
    await records.eraseAudit(subject).catch(() => {});
    res.json(erased);
  });
  app.get(
    '/api/connections',
    ownerJson((subject) => oauth.list(subject)),
  );
  app.post(
    '/api/connections/:id/revoke',
    sameOrigin,
    ownerJson(async (subject, req) => {
      const id = idSchema.parse(req.params.id);
      await oauth.revoke(id, subject);
      await records.cancelGrant(subject, id);
      await db.audit(subject, 'connection.revoke', 'owner', 'revoked');
      return { ok: true };
    }),
  );
  app.get(
    '/api/reviews',
    ownerJson((subject) => records.list(subject)),
  );
  app.post(
    '/api/reviews/:id',
    sameOrigin,
    ownerJson(async (subject, req) => {
      const { approve } = z
        .object({ approve: z.boolean() })
        .strict()
        .parse(req.body);
      return records.decide(
        subject,
        idSchema.parse(req.params.id),
        approve,
        async (id) => {
          let grant;
          try {
            grant = await oauth.grant(id);
          } catch {
            throw new RequestError(403, 'error.writeAccessEnded');
          }
          if (
            grant.subject !== subject ||
            !grant.scopes.includes('records:write')
          )
            throw new RequestError(403, 'error.writeAccessRevoked');
        },
      );
    }),
  );
  app.post(
    '/api/reviews/:id/undo',
    sameOrigin,
    ownerJson((subject, req) =>
      records.undo(subject, idSchema.parse(req.params.id)),
    ),
  );
  app.get(
    '/api/settings/ai-writes',
    ownerJson((subject) => records.aiWrites(subject)),
  );
  app.post(
    '/api/settings/ai-writes',
    sameOrigin,
    ownerJson((subject, req) => records.setAiWrites(subject, req.body)),
  );
  app.get('/connect/consent', async (req, res) => {
    let signedIn = false;
    let subject: string | undefined;
    try {
      subject = await owner(req);
      signedIn = true;
    } catch {
      /* The consent form requests an owner key. */
    }
    // Keep same-origin form POSTs identifiable; suppress referrers on the external OAuth redirect.
    res.set('Referrer-Policy', 'same-origin');
    const callbackOrigin = new URL(
      (await oauth.pending(z.string().max(100).parse(req.query.request)))
        .redirectUri,
    ).origin;
    res.set(
      'Content-Security-Policy',
      String(res.getHeader('Content-Security-Policy')).replace(
        "form-action 'self'",
        `form-action 'self' ${callbackOrigin}${github ? ' https://github.com' : ''}`,
      ),
    );
    res
      .type('html')
      .send(
        await consentPage(
          oauth,
          z.string().max(100).parse(req.query.request),
          signedIn,
          !!github,
          subject,
          requestLocalizer(req),
        ),
      );
  });
  app.post(
    '/connect/approve',
    sameOrigin,
    options.externalRateLimit ? (_req, _res, next) => next() : rateLimit(10),
    async (req, res) => {
      const input = z
        .object({
          request: z.string().max(100),
          key: z.string().max(100).optional(),
          allowWrite: z.literal('yes').optional(),
          decision: z.enum(['allow', 'deny']),
          expectedSubject: z
            .union([idSchema, z.literal('signed-out')])
            .optional(),
        })
        .strict()
        .parse(req.body);
      const redirect = await db.atomic(async () => {
        let subject = '';
        if (input.decision === 'allow') {
          let current: string | undefined;
          try {
            current = await owner(req);
          } catch (error) {
            if (!(error instanceof RequestError) || error.status !== 401)
              throw error;
          }
          if (
            !input.expectedSubject ||
            (input.expectedSubject === 'signed-out'
              ? current !== undefined
              : current !== input.expectedSubject)
          )
            throw new RequestError(409, 'error.accountChangedRestart');
          subject =
            input.expectedSubject === 'signed-out'
              ? await identity.owner(input.key ?? '')
              : current!;
        }
        return oauth.consent(
          input.request,
          subject,
          input.allowWrite === 'yes',
          input.decision === 'deny',
        );
      });
      res.redirect(303, redirect);
    },
  );
  app.use(
    mcpAuthRouter({
      provider: oauth,
      ...(options.externalRateLimit
        ? {
            authorizationOptions: { rateLimit: false as const },
            tokenOptions: { rateLimit: false as const },
            revocationOptions: { rateLimit: false as const },
          }
        : {}),
      issuerUrl: base,
      resourceServerUrl: oauth.resource,
      scopesSupported: [...connectionScopes],
      resourceName: 'MedKit personal records',
    }),
  );
  app.post(
    '/mcp',
    // Unauthenticated traffic must not consume persistent audit storage or D1 writes.
    requireBearerAuth({
      verifier: oauth,
      expectedResource: oauth.resource,
      resourceMetadataUrl: new URL(
        '/.well-known/oauth-protected-resource/mcp',
        base,
      ).href,
    }),
    async (req, res) => {
      const token = req.auth!.token;
      const authorized = async <T>(
        scopes: (typeof connectionScopes)[number][],
        tool: string,
        action: (grant: RemoteGrant) => Promise<T>,
      ): Promise<T> => {
        return db.atomic(async () => {
          const grant = await oauth.access(token, scopes);
          await db.audit(grant.subject, tool, grant.id, 'allowed');
          return action(grant);
        });
      };
      const writer = {
        reviewUrl: new URL('/connections', base).href,
        prepare: (input: Parameters<Records['propose']>[3]) =>
          authorized([...connectionScopes], 'change.prepare', (grant) =>
            records.propose(
              grant.subject,
              grant.id,
              grant.clientName,
              input,
              grant.clientId,
            ),
          ),
        save: (input: Parameters<Records['save']>[2]) =>
          authorized([...connectionScopes], 'change.save', (grant) =>
            records.save(grant.subject, grant, input),
          ),
        status: (id: string) =>
          authorized([...connectionScopes], 'change.status', (grant) =>
            records.get(grant.subject, grant.id, id, grant.clientId),
          ),
      };
      const server = createMcpServer(
        (scopes, tool) =>
          authorized(scopes, tool, async (grant) => ({
            state: (await db.records(grant.subject)).state,
            snapshotAt: new Date().toISOString(),
          })),
        { writer, live: true },
      );
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    },
  );
  app.all('/mcp', (_req, res) => res.status(405).end());
  app.use('/api', (_req, res) =>
    res.status(404).json(failure('error.unknownRoute')),
  );
  if (options.webRoot) {
    const root = path.resolve(options.webRoot);
    app.use(express.static(root, { index: false, dotfiles: 'deny' }));
    app.get(
      [
        '/',
        '/cabinet',
        '/plans',
        '/history',
        '/advisor',
        '/settings',
        '/connections',
        '/integrations',
        '/card',
        '/medicine/:id',
      ],
      (_req, res) => res.sendFile(path.join(root, 'index.html')),
    );
  }
  const errors: ErrorRequestHandler = (error, req, res, _next) => {
    if (res.headersSent) return;
    const status =
      error instanceof RequestError
        ? error.status
        : error instanceof z.ZodError || error instanceof DomainError
          ? 400
          : // The body parser rejects a request that is too large or not valid JSON.
            error.type === 'entity.too.large'
            ? 413
            : error.type === 'entity.parse.failed'
              ? 400
              : 500;
    const key: ErrorKey =
      error instanceof UserError && 'key' in error.detail
        ? (error.detail.key as ErrorKey)
        : status < 500
          ? 'error.invalidFields'
          : 'error.serverFailed';
    res.status(status);
    if (
      req.path.startsWith('/connect/') &&
      req.accepts(['json', 'html']) === 'html'
    ) {
      const i18n = requestLocalizer(req);
      res.type('html').send(consentErrorPage(i18n.tr(key), i18n));
    } else res.json(failure(key));
  };
  app.use(errors);
  return { app, identity, oauth, records };
}
