import {
  checkHouseholdFace,
  HOUSEHOLD_FACE_LIMIT,
  normaliseGreetingName,
  validHouseholdDescriptor,
  type HouseholdFace,
} from './householdFaceDecision.ts';

const DB = 'mirrage-household-greetings';
const STORE = 'faceTemplates';
const MODEL = 'face-api-1.7.15';

type StoredFace = HouseholdFace & {
  model: typeof MODEL;
  roomGreetingConsent?: true;
};
export type RoomFaceTemplate = HouseholdFace & { roomGreetingConsent: true };

function parseRow(value: unknown): StoredFace | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Partial<StoredFace>;
  return typeof row.id === 'string' &&
    typeof row.name === 'string' &&
    normaliseGreetingName(row.name) === row.name &&
    validHouseholdDescriptor(row.descriptor) &&
    row.model === MODEL
    ? (row as StoredFace)
    : null;
}

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onerror = () =>
      reject(new Error('This browser could not open local face storage.'));
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new Error('Close the other mirror tab, then try again.'));
    };
    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onsuccess = () => {
      if (blocked) request.result.close();
      else resolve(request.result);
    };
  });
}

async function transaction<T>(
  mode: IDBTransactionMode,
  work: (
    store: IDBObjectStore,
    result: (value: T) => void,
    fail: (error: Error) => void,
  ) => void,
  signal?: AbortSignal,
): Promise<T> {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  const db = await openStore();
  try {
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let outcome: T;
      let problem: Error | undefined;
      const cancel = () => {
        problem = new DOMException('Cancelled', 'AbortError');
        try {
          tx.abort();
        } catch {
          /* Transaction already ended. */
        }
      };
      const finish = () => signal?.removeEventListener('abort', cancel);
      tx.oncomplete = () => {
        finish();
        resolve(outcome);
      };
      tx.onabort = () => {
        finish();
        reject(problem ?? new Error('The local change was not saved.'));
      };
      signal?.addEventListener('abort', cancel, { once: true });
      const fail = (error: Error) => {
        problem = error;
        try {
          tx.abort();
        } catch {
          finish();
          reject(error);
        }
      };
      try {
        work(
          tx.objectStore(STORE),
          (value) => {
            outcome = value;
          },
          fail,
        );
      } catch {
        fail(new Error('Local face storage could not perform this request.'));
      }
    });
  } finally {
    db.close();
  }
}

export function listHouseholdFaces(): Promise<HouseholdFace[]> {
  return transaction('readonly', (store, result) => {
    const request = store.getAll();
    request.onsuccess = () =>
      result(request.result.map(parseRow).filter((row) => row !== null));
  });
}

export function listRoomGreetingFaces(): Promise<RoomFaceTemplate[]> {
  return transaction('readonly', (store, result) => {
    const request = store.getAll();
    request.onsuccess = () => {
      const eligible: RoomFaceTemplate[] = [];
      for (const value of request.result) {
        const row = parseRow(value);
        if (!row) continue;
        if (row.roomGreetingConsent === true) {
          eligible.push({
            id: row.id,
            name: row.name,
            descriptor: row.descriptor,
            roomGreetingConsent: true,
          });
        } else row.descriptor.fill(0);
      }
      result(eligible);
    };
  });
}

export function saveHouseholdFace(
  name: string,
  descriptor: Float32Array,
  signal: AbortSignal,
  options?: { roomGreetingConsent: boolean },
): Promise<void> {
  if (
    normaliseGreetingName(name) !== name ||
    !validHouseholdDescriptor(descriptor)
  ) {
    return Promise.reject(
      new Error('A valid greeting name and camera template are required.'),
    );
  }
  return transaction(
    'readwrite',
    (store, result, fail) => {
      const request = store.getAll();
      request.onsuccess = () => {
        try {
          if (signal.aborted) {
            fail(new DOMException('Cancelled', 'AbortError'));
            return;
          }
          const rows = request.result
            .map(parseRow)
            .filter((row) => row !== null);
          try {
            if (request.result.length >= HOUSEHOLD_FACE_LIMIT) {
              fail(
                new Error('This mirror can remember up to 12 introductions.'),
              );
              return;
            }
            if (
              rows.some(
                (row) =>
                  row.name.toLocaleLowerCase('en-GB') ===
                  name.toLocaleLowerCase('en-GB'),
              )
            ) {
              fail(
                new Error(
                  'That greeting name is already saved. Remove it first to introduce yourself again.',
                ),
              );
              return;
            }
            if (checkHouseholdFace(descriptor, rows).kind !== 'guest') {
              fail(
                new Error(
                  'That looks too close to an existing introduction. No new profile was saved.',
                ),
              );
              return;
            }
            const entry: StoredFace = {
              id: crypto.randomUUID(),
              name,
              descriptor,
              model: MODEL,
              ...(options?.roomGreetingConsent === true
                ? { roomGreetingConsent: true }
                : {}),
            };
            store.add(entry).onsuccess = () => result(undefined);
          } finally {
            rows.forEach((row) => row.descriptor.fill(0));
          }
        } catch {
          fail(new Error('This mirror could not save the introduction.'));
        }
      };
    },
    signal,
  );
}

export function forgetHouseholdFace(id: string): Promise<void> {
  return transaction('readwrite', (store, result) => {
    store.delete(id).onsuccess = () => result(undefined);
  });
}

export function clearHouseholdFaces(): Promise<void> {
  return transaction('readwrite', (store, result) => {
    store.clear().onsuccess = () => result(undefined);
  });
}
