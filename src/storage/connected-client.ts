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
  private current: ConnectedRecords | null = null;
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
  private async accept(raw: unknown): Promise<State> {
    if (this.closed) throw userError('error.sessionEnded');
    const value = connectedRecordsSchema.parse(raw);
    validateState(value.state);
    if (value.state.profile.id !== this.subject)
      throw userError('error.accountMismatch');
    this.current = value;
    this.versions.set(value.state, value.version);
    this.syncProblem = [];
    this.signInRequired = false;
    try {
      await this.cache.transact(() => value.state);
    } catch {
      this.syncProblem = [message('error.savedWithoutCopy')];
    }
    return value.state;
  }
  async load(): Promise<State> {
    try {
      return await this.accept(
        await connectionRequest('records', undefined, this.subject),
      );
    } catch (error) {
      this.signInRequired =
        error instanceof ConnectionError && error.status === 401;
      // The banner's own Sign in again button says what to do; the text says what happened.
      const problem = this.signInRequired
        ? message('error.sessionExpired')
        : errorMessage(error, 'error.refreshFailed');
      this.syncProblem = [problem];
      const cached = await this.cache.read();
      if (!cached) throw error;
      if (cached.profile.id !== this.subject)
        throw userError('error.cacheMismatch');
      this.current = null;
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
    return this.accept(
      await connectionRequest(
        'records',
        {
          ...mutation,
          version,
        },
        this.subject,
      ),
    );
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
    return this.accept(
      await connectionRequest(
        'erase',
        { version: this.current.version },
        this.subject,
      ),
    );
  }
  close() {
    this.closed = true;
    this.cache.close();
  }
}
