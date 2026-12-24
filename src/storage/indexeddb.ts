import { userError } from '../i18n';
import { validateState } from '../domain/invariants';
import { type State } from '../domain/model';
import { readLog, type StoredRecords } from '../application/backup';
import { type RecordStore } from '../application/service';

export function openIndexedDb(
  name: string,
  factory: IDBFactory = indexedDB,
): Promise<RecordStore> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('records');
    request.onerror = () => reject(userError('error.storageBlocked'));
    request.onblocked = () => reject(userError('error.otherTabs'));
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => database.close();
      const transactWithLog: RecordStore['transactWithLog'] = (update) =>
        new Promise((done, fail) => {
          const transaction = database.transaction('records', 'readwrite');
          const records = transaction.objectStore('records');
          let result: State;
          let error: unknown;
          const read = records.get('state');
          const readBackup = records.get('backup');
          readBackup.onsuccess = () => {
            try {
              const current = read.result ? validateState(read.result) : null;
              const log = readLog(readBackup.result);
              const next: StoredRecords = update(current, log);
              result = validateState(next.state);
              records.put(result, 'state');
              if (next.log !== log) records.put(next.log, 'backup');
            } catch (cause) {
              error = cause;
              transaction.abort();
            }
          };
          transaction.oncomplete = () => done(result);
          transaction.onabort = () =>
            fail(error ?? userError('error.storageWrite'));
          transaction.onerror = () => {
            error ??= userError('error.storageWrite');
          };
        });
      resolve({
        read: () =>
          new Promise((done, fail) => {
            const transaction = database.transaction('records', 'readonly');
            const read = transaction.objectStore('records').get('state');
            read.onsuccess = () => {
              try {
                done(read.result ? validateState(read.result) : null);
              } catch {
                fail(userError('error.recordsUnreadable'));
              }
            };
            read.onerror = () => fail(userError('error.recordsNotRead'));
          }),
        transact: (update) =>
          transactWithLog((current, log) => ({ state: update(current), log })),
        readLog: () =>
          new Promise((done, fail) => {
            const transaction = database.transaction('records', 'readonly');
            const read = transaction.objectStore('records').get('backup');
            read.onsuccess = () => done(readLog(read.result));
            read.onerror = () => fail(userError('error.recordsNotRead'));
          }),
        transactWithLog,
        clear: () =>
          new Promise((done, fail) => {
            const transaction = database.transaction('records', 'readwrite');
            transaction.objectStore('records').clear();
            transaction.oncomplete = () => done();
            transaction.onabort = () =>
              fail(userError('error.recordsNotDeleted'));
          }),
        close: () => database.close(),
      });
    };
  });
}
