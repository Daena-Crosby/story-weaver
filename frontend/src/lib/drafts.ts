// Crash-recovery drafts in IndexedDB. A draft exists only while the server has not confirmed it.
import type { Doc } from './doc';

export type Draft = { key: string; doc: Doc; revision: number; updatedAt: string };

const DB_NAME = 'story-weavers-drafts';
const STORE = 'drafts';

export const draftKey = (userId: string, chapterId: string) => `${userId}:${chapterId}`;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => { request.result.createObjectStore(STORE, { keyPath: 'key' }); };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<T | undefined> {
  if (typeof indexedDB === 'undefined') return undefined;
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result as T);
      transaction.onerror = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export const readDraft = (key: string) => withStore<Draft>('readonly', (s) => s.get(key));
export const writeDraft = (draft: Draft) => withStore('readwrite', (s) => s.put(draft));
export const deleteDraft = (key: string) => withStore('readwrite', (s) => s.delete(key));
