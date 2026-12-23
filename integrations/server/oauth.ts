import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Response } from 'express';
import type {
  OAuthServerProvider,
  AuthorizationParams,
} from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type {
  OAuthClientInformationFull,
  OAuthTokenRevocationRequest,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import {
  InvalidGrantError,
  InvalidScopeError,
  InvalidTokenError,
  InvalidRequestError,
} from '@modelcontextprotocol/sdk/server/auth/errors.js';
import {
  connectionScopeSchema,
  type ConnectionScope,
} from '../../src/application/connected/contracts';
import { Database, hash, secret, RequestError } from './database';

/** Callback that Claude's hosted apps (web, desktop, mobile) use for custom connectors. */
export const claudeCallback = 'https://claude.ai/api/mcp/auth_callback';
export const configuredClientSchema = z
  .object({
    client_id: z.string().min(1).max(200),
    client_name: z.string().min(1).max(100),
    redirect_uris: z.array(z.string().url()).min(1).max(5),
  })
  .strict();
const pendingSchema = z.object({
  clientId: z.string(),
  redirectUri: z.string(),
  state: z.string().max(2048).optional(),
  // The base64url form of a SHA-256 digest.
  codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  scopes: z.array(connectionScopeSchema),
  expiresAt: z.number(),
});
const codeSchema = pendingSchema.extend({ subject: z.string() });
const grantSchema = z.object({
  id: z.string().uuid(),
  subject: z.string().uuid(),
  clientId: z.string(),
  clientName: z.string(),
  scopes: z.array(connectionScopeSchema),
  expiresAt: z.number(),
  revoked: z.boolean(),
  // Grants consented before direct saving existed keep the review-only behaviour they agreed to.
  directWrite: z.boolean().default(false),
});
const tokenSchema = z.object({
  grantId: z.string(),
  clientId: z.string(),
  resource: z.string(),
  expiresAt: z.number(),
  used: z.boolean(),
  scopes: z.array(connectionScopeSchema),
});
export type RemoteGrant = z.infer<typeof grantSchema>;
/** A connection stays on while its client keeps refreshing tokens, and ends after this long unused. */
export const connectionIdleMs = 90 * 24 * 60 * 60_000;
/** Refreshing renews the end date of a connection at most this often. */
const connectionRenewalMs = 60 * 60_000;
export class OAuth implements OAuthServerProvider {
  readonly clientsStore;
  readonly resource: URL;
  /** Public client ID registered for Claude's callback, shown in setup guidance. */
  readonly claudeClientId: string | undefined;
  constructor(
    private db: Database,
    readonly base: URL,
    clients: z.infer<typeof configuredClientSchema>[],
    private now = Date.now,
  ) {
    this.resource = new URL('/mcp', base);
    const configured = new Map<string, OAuthClientInformationFull>();
    for (const raw of clients) {
      const client = configuredClientSchema.parse(raw);
      for (const redirect of client.redirect_uris) {
        const u = new URL(redirect);
        if (
          u.hash ||
          u.username ||
          u.password ||
          (u.protocol !== 'https:' &&
            !(
              base.protocol === 'http:' &&
              u.protocol === 'http:' &&
              ['localhost', '127.0.0.1'].includes(u.hostname)
            ))
        )
          throw new Error(
            'OAuth redirects must be exact HTTPS URLs (loopback allowed only in local development).',
          );
      }
      if (configured.has(client.client_id))
        throw new Error('Duplicate OAuth client ID.');
      configured.set(client.client_id, {
        ...client,
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      });
    }
    this.clientsStore = { getClient: (id: string) => configured.get(id) };
    this.claudeClientId = [...configured.values()].find((client) =>
      client.redirect_uris.includes(claudeCallback),
    )?.client_id;
  }
  private checkResource(resource?: URL) {
    if (resource?.href !== this.resource.href)
      throw new InvalidRequestError(
        'The resource must match this MedKit MCP endpoint.',
      );
  }
  async authorize(
    client: OAuthClientInformationFull,
    params: AuthorizationParams,
    res: Response,
  ) {
    this.checkResource(params.resource);
    const requested = params.scopes?.length
      ? params.scopes
      : ['cabinet:read', 'medication:read', 'history:read', 'safety:read'];
    const parsed = z.array(connectionScopeSchema).safeParse(requested);
    if (!parsed.success)
      throw new InvalidScopeError('Unsupported MedKit permission.');
    if (!client.redirect_uris.includes(params.redirectUri))
      throw new InvalidRequestError('Unregistered callback.');
    const pending = pendingSchema.safeParse({
      clientId: client.client_id,
      ...params,
      scopes: [...new Set(parsed.data)],
      expiresAt: this.now() + 5 * 60_000,
    });
    if (!pending.success)
      throw new InvalidRequestError('Invalid state or code challenge.');
    const request = secret();
    await this.db.put('oauth-pending', hash(request), pending.data);
    res.redirect(`/connect/consent?request=${encodeURIComponent(request)}`);
  }
  async pending(request: string) {
    const pending = await this.db.get(
      'oauth-pending',
      hash(request),
      pendingSchema,
    );
    if (!pending || pending.expiresAt <= this.now())
      throw new RequestError(400, 'error.connectionExpired');
    return {
      ...pending,
      clientName:
        this.clientsStore.getClient(pending.clientId)?.client_name ??
        pending.clientId,
    };
  }
  async consent(
    request: string,
    subject: string,
    allowWrite: boolean,
    deny = false,
  ) {
    return await this.db.atomic(async () => {
      const pending = await this.pending(request);
      const callback = new URL(pending.redirectUri);
      if (pending.state) callback.searchParams.set('state', pending.state);
      if (deny) callback.searchParams.set('error', 'access_denied');
      else {
        const code = secret();
        const scopes = pending.scopes.filter(
          (s) => s !== 'records:write' || allowWrite,
        );
        if (!scopes.length)
          throw new RequestError(400, 'error.selectPermission');
        await this.db.put(
          'oauth-codes',
          hash(code),
          codeSchema.parse({
            ...pending,
            subject,
            scopes,
            expiresAt: this.now() + 60_000,
          }),
        );
        callback.searchParams.set('code', code);
      }
      await this.db.delete('oauth-pending', hash(request));
      return callback.href;
    });
  }
  private async code(client: OAuthClientInformationFull, code: string) {
    const value = await this.db.get('oauth-codes', hash(code), codeSchema);
    if (
      !value ||
      value.clientId !== client.client_id ||
      value.expiresAt <= this.now()
    )
      throw new InvalidGrantError('Invalid or expired authorization code.');
    return value;
  }
  async challengeForAuthorizationCode(
    client: OAuthClientInformationFull,
    code: string,
  ) {
    return (await this.code(client, code)).codeChallenge;
  }
  async exchangeAuthorizationCode(
    client: OAuthClientInformationFull,
    code: string,
    verifier?: string,
    redirect?: string,
    resource?: URL,
  ) {
    this.checkResource(resource);
    return await this.db.atomic(async () => {
      const value = await this.code(client, code);
      // The SDK validates PKCE before calling this method and omits the verifier after success.
      if (
        (verifier !== undefined &&
          createHash('sha256').update(verifier).digest('base64url') !==
            value.codeChallenge) ||
        redirect !== value.redirectUri
      )
        throw new InvalidGrantError('The verifier or callback does not match.');
      const grant: RemoteGrant = {
        id: randomUUID(),
        subject: value.subject,
        clientId: client.client_id,
        clientName: client.client_name ?? client.client_id,
        scopes: value.scopes,
        expiresAt: this.now() + connectionIdleMs,
        revoked: false,
        directWrite: value.scopes.includes('records:write'),
      };
      await this.db.put('oauth-grants', grant.id, grant);
      await this.db.delete('oauth-codes', hash(code));
      await this.db.audit(
        grant.subject,
        'connection.authorize',
        grant.id,
        'allowed',
      );
      return await this.tokens(grant, grant.scopes);
    });
  }
  async grant(id: string): Promise<RemoteGrant> {
    const value = await this.db.get('oauth-grants', id, grantSchema);
    if (
      !value ||
      value.revoked ||
      value.expiresAt <= this.now() ||
      !this.clientsStore.getClient(value.clientId)
    )
      throw new InvalidTokenError('Connection expired or revoked.');
    return value;
  }
  private async tokens(grant: RemoteGrant, scopes: ConnectionScope[]) {
    const access = secret(),
      refresh = secret();
    const common = {
      grantId: grant.id,
      clientId: grant.clientId,
      resource: this.resource.href,
      scopes,
      used: false,
    };
    await this.db.put('oauth-access', hash(access), {
      ...common,
      expiresAt: Math.min(grant.expiresAt, this.now() + 15 * 60_000),
    });
    await this.db.put('oauth-refresh', hash(refresh), {
      ...common,
      expiresAt: grant.expiresAt,
    });
    return {
      access_token: access,
      refresh_token: refresh,
      token_type: 'Bearer',
      expires_in: Math.floor(
        (Math.min(grant.expiresAt, this.now() + 15 * 60_000) - this.now()) /
          1000,
      ),
      scope: scopes.join(' '),
    };
  }
  async exchangeRefreshToken(
    client: OAuthClientInformationFull,
    token: string,
    scopes?: string[],
    resource?: URL,
  ) {
    this.checkResource(resource);
    // Return a replay marker so revocation commits before the OAuth error is thrown.
    const result = await this.db.atomic(async () => {
      const previous = await this.db.get(
        'oauth-refresh',
        hash(token),
        tokenSchema,
      );
      if (
        !previous ||
        previous.clientId !== client.client_id ||
        previous.expiresAt <= this.now()
      )
        throw new InvalidGrantError('Invalid refresh token.');
      if (previous.used) {
        await this.revoke(previous.grantId);
        return null;
      }
      const current = await this.grant(previous.grantId);
      // Each refresh restarts the idle window, so a connection in regular use never lapses.
      const renewed = { ...current, expiresAt: this.now() + connectionIdleMs };
      const renew =
        renewed.expiresAt - current.expiresAt >= connectionRenewalMs;
      const grant = renew ? renewed : current;
      if (renew) await this.db.put('oauth-grants', grant.id, grant);
      const requested = scopes?.length ? scopes : previous.scopes;
      if (
        requested.some((s) => !previous.scopes.includes(s as ConnectionScope))
      )
        throw new InvalidScopeError('Refresh cannot add permissions.');
      await this.db.put('oauth-refresh', hash(token), {
        ...previous,
        used: true,
      });
      return this.tokens(grant, requested as ConnectionScope[]);
    });
    if (!result)
      throw new InvalidGrantError('Refresh token was already used. Reconnect.');
    return result;
  }

  async access(token: string, required: ConnectionScope[] = []) {
    const value = await this.db.get('oauth-access', hash(token), tokenSchema);
    if (
      !value ||
      value.expiresAt <= this.now() ||
      value.resource !== this.resource.href
    )
      throw new InvalidTokenError('Invalid access token.');
    const grant = await this.grant(value.grantId);
    if (required.some((s) => !value.scopes.includes(s)))
      throw new InvalidScopeError(
        'This connection does not have the required permission.',
      );
    return { ...grant, scopes: value.scopes, tokenExpiresAt: value.expiresAt };
  }
  async verifyAccessToken(token: string) {
    const grant = await this.access(token);
    return {
      token,
      clientId: grant.clientId,
      scopes: grant.scopes,
      expiresAt: Math.floor(grant.tokenExpiresAt / 1000),
      resource: this.resource,
      extra: { subject: grant.subject, grantId: grant.id },
    };
  }
  async revoke(id: string, subject?: string) {
    const grant = await this.db.get('oauth-grants', id, grantSchema);
    if (!grant || (subject && grant.subject !== subject))
      throw new RequestError(404, 'error.connectionUnavailable');
    if (grant.revoked) return;
    await this.db.put('oauth-grants', id, { ...grant, revoked: true });
  }
  async revokeAll(subject: string) {
    await this.db.atomic(async () => {
      await this.db.removeForSubject('oauth-codes', subject);
      await this.db.revokeForSubject('oauth-grants', subject);
    });
  }
  async list(subject: string) {
    return (await this.db.list('oauth-grants', grantSchema))
      .filter(
        (g) => g.subject === subject && !g.revoked && g.expiresAt > this.now(),
      )
      .map((g) => ({
        id: g.id,
        clientName: g.clientName,
        scopes: g.scopes,
        expiresAt: new Date(g.expiresAt).toISOString(),
      }));
  }
  async revokeToken(
    client: OAuthClientInformationFull,
    request: OAuthTokenRevocationRequest,
  ) {
    const token =
      (await this.db.get('oauth-access', hash(request.token), tokenSchema)) ??
      (await this.db.get('oauth-refresh', hash(request.token), tokenSchema));
    if (token?.clientId === client.client_id) await this.revoke(token.grantId);
  }
}
