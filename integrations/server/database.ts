import { AsyncLocalStorage } from 'node:async_hooks';
import { z } from 'zod';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { connectedRecordsSchema } from '../../src/application/connected/contracts';
import { validateState } from '../../src/domain/invariants';
import { emptyState, type State } from '../../src/domain/model';
import { message, UserError, type ErrorKey } from '../../src/i18n';

export const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export const secret = () => randomBytes(32).toString('base64url');
export class RequestError extends UserError {
  constructor(
    public status: number,
    key: ErrorKey,
  ) {
    super(message(key));
  }
}
export interface Statement {
  bind(...values: (string | number | null)[]): Statement;
  first<T>(): Promise<T | null>;
  all<T>(): Promise<{ results: T[] }>;
}
export interface SqlDriver {
  prepare(sql: string): Statement;
  batch(statements: Statement[]): Promise<unknown>;
  close?(): void;
}
type Row = { namespace: string; key: string; value: string; revision: string };
type Read = { namespace: string; key: string; revision: string | null };
type Transaction = {
  reads: Map<string, Read>;
  cache: Map<string, Row | null>;
  ranges: Map<string, string | null>;
  writes: Map<string, Row | Read>;
  // Statements for a whole namespace. They run before the row writes.
  bulk: Statement[];
  bulkChanged: Map<string, 'cleared' | 'updated'>;
};
/** D1 limits one bound value to 2 MB, so a larger row is bound on its own. */
const separateRowBytes = 100_000;
const rowKey = (namespace: string, key: string) =>
  JSON.stringify([namespace, key]);

// AsyncLocalStorage isolates concurrent requests. No SQL transaction spans an await.
// Each commit checks every observed row and range inside the same atomic SQL batch.
export class Database {
  private context = new AsyncLocalStorage<Transaction>();
  constructor(private sql: SqlDriver) {}
  private async row(namespace: string, key: string): Promise<Row | null> {
    const tx = this.context.getStore(),
      id = rowKey(namespace, key);
    const staged = tx?.writes.get(id);
    if (staged) return 'value' in staged ? staged : null;
    if (this.cleared(namespace)) return null;
    if (tx?.cache.has(id)) return tx.cache.get(id)!;
    const value = await this.sql
      .prepare('SELECT * FROM entries WHERE namespace=? AND key=?')
      .bind(namespace, key)
      .first<Row>();
    tx?.reads.set(id, { namespace, key, revision: value?.revision ?? null });
    tx?.cache.set(id, value);
    return value;
  }
  async get<T>(
    namespace: string,
    key: string,
    schema: z.ZodType<T>,
  ): Promise<T | null> {
    const row = await this.row(namespace, key);
    return row ? schema.parse(JSON.parse(row.value)) : null;
  }
  private cleared(namespace: string) {
    const change = this.context.getStore()?.bulkChanged.get(namespace);
    if (change === 'updated')
      throw new Error('Read a namespace before its bulk update.');
    return change === 'cleared';
  }
  /** Captures the range revision. The commit guard then detects any other change to it. */
  private async observe(namespace: string) {
    const tx = this.context.getStore();
    if (!tx || tx.ranges.has(namespace)) return;
    const version = await this.sql
      .prepare('SELECT revision FROM namespaces WHERE namespace=?')
      .bind(namespace)
      .first<{ revision: string }>();
    tx.ranges.set(namespace, version?.revision ?? null);
  }
  private async rows(namespace: string): Promise<Row[]> {
    const tx = this.context.getStore();
    const cleared = this.cleared(namespace);
    // Capture the range revision before reading rows. The commit guard detects phantoms.
    await this.observe(namespace);
    const { results } = cleared
      ? { results: [] }
      : await this.sql
          .prepare('SELECT * FROM entries WHERE namespace=?')
          .bind(namespace)
          .all<Row>();
    // Range validation protects these cached rows, including against insert/delete phantoms.
    // Reuse them for later point reads so bulk revocation stays within D1 invocation limits.
    for (const row of results) {
      const id = rowKey(namespace, row.key);
      if (tx && !tx.cache.has(id)) tx.cache.set(id, row);
    }
    const rows = new Map(results.map((row) => [row.key, row]));
    for (const row of tx?.writes.values() ?? [])
      if (row.namespace === namespace) {
        if ('value' in row) rows.set(row.key, row);
        else rows.delete(row.key);
      }
    return [...rows.values()];
  }
  async list<T>(namespace: string, schema: z.ZodType<T>): Promise<T[]> {
    return (await this.rows(namespace)).map((row) =>
      schema.parse(JSON.parse(row.value)),
    );
  }
  async put(namespace: string, key: string, value: unknown): Promise<void> {
    const encoded = JSON.stringify(value);
    // Leave headroom under D1's row limit; reject before changing any record.
    if (new TextEncoder().encode(encoded).length > 1_000_000)
      throw new RequestError(413, 'error.recordsTooLarge');
    await this.atomic(async () => {
      await this.row(namespace, key);
      this.context.getStore()!.writes.set(rowKey(namespace, key), {
        namespace,
        key,
        value: encoded,
        revision: randomUUID(),
      });
    });
  }
  async delete(namespace: string, key: string): Promise<void> {
    await this.atomic(async () => {
      if (!this.context.getStore()!.ranges.has(namespace))
        await this.row(namespace, key);
      this.context.getStore()!.writes.set(rowKey(namespace, key), {
        namespace,
        key,
        revision: null,
      });
    });
  }
  /**
   * Changes many rows of a namespace in one statement. It applies to the rows that exist
   * when the transaction commits, before the row writes. Reading the namespace afterwards in the same transaction is an error.
   */
  private async bulk(
    namespace: string,
    statement: Statement,
    change: 'cleared' | 'updated' = 'updated',
  ) {
    await this.atomic(async () => {
      const tx = this.context.getStore()!;
      tx.bulk.push(statement);
      tx.bulkChanged.set(namespace, change);
    });
  }
  async clear(namespace: string) {
    await this.atomic(async () => {
      const { writes } = this.context.getStore()!;
      for (const [id, row] of writes)
        if (row.namespace === namespace) writes.delete(id);
      await this.bulk(
        namespace,
        this.sql
          .prepare('DELETE FROM entries WHERE namespace=?')
          .bind(namespace),
        'cleared',
      );
    });
  }
  async rejectPendingDrafts(namespace: string, grantId?: string) {
    await this.bulk(
      namespace,
      this.sql
        .prepare(
          `UPDATE entries SET value=json_set(value,'$.status','rejected'),
          revision=lower(hex(randomblob(16)))
          WHERE namespace=? AND json_extract(value,'$.status')='pending'
          AND (? IS NULL OR json_extract(value,'$.grantId')=?)`,
        )
        .bind(namespace, grantId ?? null, grantId ?? null),
    );
  }
  async removeForSubject(namespace: string, subject: string) {
    await this.bulk(
      namespace,
      this.sql
        .prepare(
          "DELETE FROM entries WHERE namespace=? AND json_extract(value,'$.subject')=?",
        )
        .bind(namespace, subject),
    );
  }
  async revokeForSubject(namespace: string, subject: string) {
    await this.bulk(
      namespace,
      this.sql
        .prepare(
          `UPDATE entries SET value=json_set(value,'$.revoked',json('true')),
          revision=lower(hex(randomblob(16)))
          WHERE namespace=? AND json_extract(value,'$.subject')=?
          AND json_extract(value,'$.revoked')=0`,
        )
        .bind(namespace, subject),
    );
  }
  /** Empties a namespace in bounded steps, outside a transaction. */
  async purge(namespace: string) {
    for (let step = 0; step < 20; step++) {
      const { results } = await this.sql
        .prepare(
          `DELETE FROM entries WHERE rowid IN (
          SELECT rowid FROM entries WHERE namespace=? LIMIT 5000) RETURNING 1 AS n`,
        )
        .bind(namespace)
        .all<{ n: number }>();
      if (results.length < 5000) return;
    }
  }
  /** Removes expired sessions, sign-in requests and tokens. Used refresh tokens stay until then. */
  async pruneExpired(now = Date.now()) {
    for (const [index, condition] of [
      [
        'entries_expiry',
        "namespace IN ('sessions','oauth-pending','oauth-codes','oauth-access','oauth-refresh')",
      ],
      ['github_login_expiry', "namespace='github-login'"],
    ])
      await this.sql.batch([
        this.sql
          .prepare(
            `DELETE FROM entries WHERE rowid IN (
            SELECT rowid FROM entries INDEXED BY ${index} WHERE ${condition}
            AND json_extract(value,'$.expiresAt') <= ?
            ORDER BY json_extract(value,'$.expiresAt') LIMIT 5000
          )`,
          )
          .bind(now),
      ]);
  }
  // Keep only a digest of the request key to prevent replay after removing a draft.
  async pruneReviewDrafts(now = Date.now()) {
    const cutoff = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString();
    const { results } = await this.sql
      .prepare(
        `SELECT namespace,key,revision,json_extract(value,'$.requestKey') AS requestKey
        FROM entries WHERE namespace >= 'proposals:' AND namespace < 'proposals;'
        AND json_extract(value,'$.status') = 'pending'
        AND json_extract(value,'$.expiresAt') <= ?
        AND json_type(value,'$.requestKey') = 'text'
        ORDER BY json_extract(value,'$.expiresAt'), namespace, key LIMIT 40`,
      )
      .bind(cutoff)
      .all<{
        namespace: string;
        key: string;
        revision: string;
        requestKey: string;
      }>();
    if (!results.length) return;
    await this.sql.batch(
      results.map((row) =>
        this.sql
          .prepare(
            'UPDATE entries SET value=?,revision=? WHERE namespace=? AND key=? AND revision=?',
          )
          .bind(
            JSON.stringify({
              pruned: true,
              requestKeyHash: hash(row.requestKey),
            }),
            randomUUID(),
            row.namespace,
            row.key,
            row.revision,
          ),
      ),
    );
  }
  async atomic<T>(fn: () => T | Promise<T>): Promise<T> {
    if (this.context.getStore()) return fn();
    for (let attempt = 0; attempt < 4; attempt++) {
      const tx: Transaction = {
        reads: new Map(),
        cache: new Map(),
        ranges: new Map(),
        writes: new Map(),
        bulk: [],
        bulkChanged: new Map(),
      };
      try {
        return await this.context.run(tx, async () => {
          const result = await fn();
          await this.commit(tx);
          return result;
        });
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !error.message.includes('medkit_transaction_valid')
        )
          throw error;
      }
    }
    throw new RequestError(409, 'error.recordsChangedDuring');
  }
  private async commit(tx: Transaction) {
    if (!tx.reads.size && !tx.ranges.size && !tx.writes.size && !tx.bulk.length)
      return;
    const id = randomUUID();
    const statements = [
      this.sql
        .prepare(
          `
      INSERT INTO transaction_guard(id,valid) SELECT ?,
        NOT EXISTS (
          SELECT 1 FROM json_each(?) r LEFT JOIN entries e
          ON e.namespace=json_extract(r.value,'$.namespace') AND e.key=json_extract(r.value,'$.key')
          WHERE e.revision IS NOT json_extract(r.value,'$.revision')
        ) AND NOT EXISTS (
          SELECT 1 FROM json_each(?) r LEFT JOIN namespaces n
          ON n.namespace=json_extract(r.value,'$.namespace')
          WHERE n.revision IS NOT json_extract(r.value,'$.revision')
        )`,
        )
        .bind(
          id,
          JSON.stringify([...tx.reads.values()]),
          JSON.stringify(
            [...tx.ranges].map(([namespace, revision]) => ({
              namespace,
              revision,
            })),
          ),
        ),
      ...tx.bulk,
    ];
    const writes = [...tx.writes.values()];
    const upserts: Row[] = [];
    for (const row of writes) {
      if (!('value' in row)) continue;
      if (row.value.length < separateRowBytes) upserts.push(row);
      else
        statements.push(
          this.sql
            .prepare(
              `INSERT INTO entries(namespace,key,value,revision) VALUES (?,?,?,?)
              ON CONFLICT(namespace,key) DO UPDATE SET value=excluded.value,revision=excluded.revision`,
            )
            .bind(row.namespace, row.key, row.value, row.revision),
        );
    }
    const deletions = writes.filter((row) => !('value' in row));
    if (upserts.length)
      statements.push(
        this.sql
          .prepare(
            `
      INSERT INTO entries(namespace,key,value,revision)
      SELECT json_extract(value,'$.namespace'),json_extract(value,'$.key'),json_extract(value,'$.value'),json_extract(value,'$.revision')
      FROM json_each(?) WHERE true
      ON CONFLICT(namespace,key) DO UPDATE SET value=excluded.value,revision=excluded.revision
    `,
          )
          .bind(JSON.stringify(upserts)),
      );
    if (deletions.length)
      statements.push(
        this.sql
          .prepare(
            `
      DELETE FROM entries WHERE (namespace,key) IN (
        SELECT json_extract(value,'$.namespace'),json_extract(value,'$.key') FROM json_each(?)
      )
    `,
          )
          .bind(JSON.stringify(deletions)),
      );
    statements.push(
      this.sql.prepare('DELETE FROM transaction_guard WHERE id=?').bind(id),
    );
    await this.sql.batch(statements);
  }
  async records(subject: string) {
    const value = await this.get('records', subject, connectedRecordsSchema);
    if (!value) throw new RequestError(404, 'error.recordsUnavailable');
    validateState(value.state);
    if (value.state.profile.id !== subject)
      throw new Error('Record ownership mismatch.');
    return value;
  }
  async save(subject: string, state: State, version: number) {
    const checked = validateState(state);
    if (checked.profile.id !== subject)
      throw new Error('Record ownership mismatch.');
    await this.put('records', subject, { state: checked, version });
  }
  async initialize(subject: string) {
    await this.save(subject, emptyState(subject), 0);
  }
  async audit(subject: string, action: string, actor: string, outcome: string) {
    const key = secret();
    await this.put(`audit:${subject}`, key, {
      at: new Date().toISOString(),
      action,
      actor,
      outcome,
    });
    // Metadata only. Health fields and credentials never enter the access audit.
  }
  close() {
    this.sql.close?.();
  }
}
