import { z } from 'zod';
import {
  connectedRecordsSchema,
  type ConnectedRecords,
} from '../application/connected/contracts';
import type { Mutation } from '../domain/commands';
import type { RecordEdit, RecordStore } from '../application/service';
import {
  errorMessage,
  hasParams,
  isMessageKey,
  message,
  UserError,
  userError,
  type Message,
} from '../i18n';
import { validateState } from '../domain/invariants';
import { exportSchema, type State } from '../domain/model';

export class ConnectionError extends UserError {
  constructor(
    public status: number,
    detail: Message,
  ) {
    super(detail);
  }
}
/** A server names its message by code. The text covers codes this app does not know. */
const failureSchema = z.object({
  error: z.string(),
  code: z.string().optional(),
});
function serverMessage(value: unknown): Message {
  const parsed = failureSchema.safeParse(value);
  if (!parsed.success) return message('error.requestFailed');
  const { code, error } = parsed.data;
  return code && isMessageKey(code) && hasParams(code)
    ? { key: code }
    : { text: error };
}
export async function connectionRequest(
  path: string,
  body?: unknown,
  expectedSubject?: string,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(expectedSubject ? { 'X-MedKit-Account': expectedSubject } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new ConnectionError(0, message('error.cannotReach'));
  }
  let value: unknown;
  try {
    value = await response.json();
  } catch {
    throw new ConnectionError(response.status, message('error.notMedkit'));
  }
  if (!response.ok)
    throw new ConnectionError(response.status, serverMessage(value));
  return value;
}
export class ConnectedService {
  private latest: ConnectedRecords | null = null;
  private online = false;
  private get current() {
    return this.online ? this.latest : null;
  }
  private versions = new WeakMap<State, number>();
  /** Why the shown records may be out of date, one message per sentence. */
  syncProblem: Message[] = [];
  // True when the server rejected the browser session, so only signing in again helps.
  signInRequired = false;
  private closed = false;
  constructor(
    private cache: RecordStore,
    readonly subject: string,
  ) {}
  private async request(
    path: string,
    body?: unknown,
    confirm?: number,
  ): Promise<State> {
    const started = this.latest;
    const raw = await connectionRequest(path, body, this.subject);
    if (this.closed) throw userError('error.sessionEnded');
    const value = connectedRecordsSchema.parse(raw);
    validateState(value.state);
    if (value.state.profile.id !== this.subject)
      throw userError('error.accountMismatch');

    // A slower request can still carry a newer save from another device.
    const previous = this.latest;
    // A reply sent before a confirmed restore can have a higher version.
    if (started && previous && previous.version < started.version)
      return this.refresh();
    if (previous && value.version < previous.version) {
      if (previous !== started) return previous.state;
      // A restore can lower the version. Check again after seeing the higher one.
      if (confirm === undefined) return this.refresh(previous.version);
    }

    let accepted = value;
    let copied = true;
    try {
      await this.cache.transact((cached, version) => {
        // Another tab can advance the download even during a restore check.
        if (
          cached?.profile.id === this.subject &&
          version !== undefined &&
          version !== confirm &&
          (version > value.version ||
            (confirm === undefined && started && version < started.version))
        ) {
          accepted = { state: cached, version };
          return cached;
        }
        return value.state;
      }, value.version);
    } catch {
      copied = false;
    }
    if (this.closed) throw userError('error.sessionEnded');
    if (
      this.latest &&
      this.latest !== previous &&
      this.latest.version >= accepted.version
    )
      return this.latest.state;
    if (accepted !== value && confirm === undefined)
      return this.refresh(accepted.version);
    this.latest = accepted;
    this.online = true;
    this.versions.set(accepted.state, accepted.version);
    this.syncProblem = copied ? [] : [message('error.savedWithoutCopy')];
    this.signInRequired = false;
    return accepted.state;
  }
  load(): Promise<State> {
    return this.refresh();
  }
  private async refresh(confirm?: number): Promise<State> {
    const started = this.latest;
    try {
      return await this.request('records', undefined, confirm);
    } catch (error) {
      if (this.closed) throw error;
      if (this.latest && this.latest !== started) return this.latest.state;
      const cached = await this.cache.read();
      if (this.latest && this.latest !== started) return this.latest.state;
      this.signInRequired =
        error instanceof ConnectionError && error.status === 401;
      // The banner's own Sign in again button says what to do; the text says what happened.
      const problem = this.signInRequired
        ? message('error.sessionExpired')
        : errorMessage(error, 'error.refreshFailed');
      this.syncProblem = [problem];
      if (!cached) throw error;
      if (cached.profile.id !== this.subject)
        throw userError('error.cacheMismatch');
      this.online = false;
      this.syncProblem = [problem, message('error.showingDownloaded')];
      return validateState(cached);
    }
  }
  async execute(mutation: Mutation): Promise<State> {
    return this.send(mutation, this.current?.version);
  }
  beginEdit(operationId: string, snapshot = this.current?.state): RecordEdit {
    // Bind the form to the records it displayed, even when background reads advance.
    const version = snapshot ? this.versions.get(snapshot) : undefined;
    let pending: Mutation | undefined;
    let uncertain = false;
    return {
      execute: async (commands) => {
        if (this.closed) throw userError('error.sessionEnded');
        if (version === undefined) throw userError('error.reopenForm');
        pending ??= structuredClone({ operationId, commands });
        try {
          return await this.send(pending, version);
        } catch (error) {
          if (
            !uncertain &&
            error instanceof ConnectionError &&
            error.status >= 400 &&
            error.status < 500
          ) {
            pending = undefined;
            throw error;
          }
          uncertain = true;
          throw userError('error.saveUnknown');
        }
      },
    };
  }
  private async send(
    mutation: Mutation,
    version: number | undefined,
  ): Promise<State> {
    if (this.closed) throw userError('error.sessionEnded');
    if (version === undefined) throw userError('error.refreshFirst');
    return this.request('records', { ...mutation, version });
  }
  async export(): Promise<string> {
    const state = await this.load();
    return JSON.stringify(
      exportSchema.parse({
        format: 'medkit',
        exportedAt: new Date().toISOString(),
        state,
      }),
      null,
      2,
    );
  }
  async erase(): Promise<State> {
    if (!this.current) throw userError('error.reconnectToDelete');
    return this.request('erase', { version: this.current.version });
  }
  close() {
    this.closed = true;
    this.cache.close();
  }
}
