import { userError } from '../i18n';
import { openDatabaseAsync } from 'expo-sqlite';
import { readLog } from '../application/backup';
import { type RecordStore } from '../application/service';
import { validateState } from '../domain/invariants';
import { type State } from '../domain/model';

export async function openStore(name: string): Promise<RecordStore> {
  const database = await openDatabaseAsync(`${name}.sqlite`);
  await database.execAsync(
    'PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS records (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS backup_log (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);',
  );
  const parseLog = (row: { value: string } | null) => {
    try {
      return readLog(row && JSON.parse(row.value));
    } catch {
      return readLog(null);
    }
  };
  const transactWithLog: RecordStore['transactWithLog'] = async (update) => {
    let result: State | undefined;
    await database.withExclusiveTransactionAsync(async (transaction) => {
      const row = await transaction.getFirstAsync<{ value: string }>(
        'SELECT value FROM records WHERE id=1',
      );
      const log = parseLog(
        await transaction.getFirstAsync<{ value: string }>(
          'SELECT value FROM backup_log WHERE id=1',
        ),
      );
      const next = update(
        row ? validateState(JSON.parse(row.value)) : null,
        log,
      );
      result = validateState(next.state);
      await transaction.runAsync(
        'INSERT INTO records(id, value) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET value=excluded.value',
        JSON.stringify(result),
      );
      if (next.log !== log)
        await transaction.runAsync(
          'INSERT INTO backup_log(id, value) VALUES(1, ?) ON CONFLICT(id) DO UPDATE SET value=excluded.value',
          JSON.stringify(next.log),
        );
    });
    if (!result) throw userError('error.notSaved');
    return result;
  };
  return {
    async read() {
      const row = await database.getFirstAsync<{ value: string }>(
        'SELECT value FROM records WHERE id=1',
      );
      return row ? validateState(JSON.parse(row.value)) : null;
    },
    transact: (update) =>
      transactWithLog((current, log) => ({ state: update(current), log })),
    async readLog() {
      return parseLog(
        await database.getFirstAsync<{ value: string }>(
          'SELECT value FROM backup_log WHERE id=1',
        ),
      );
    },
    transactWithLog,
    async clear() {
      await database.execAsync('DELETE FROM records; DELETE FROM backup_log;');
    },
    close() {
      void database.closeAsync();
    },
  };
}
