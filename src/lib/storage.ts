const DB_NAME = 'dropscout-offline-v1';
const STORE_NAME = 'kv';

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function cacheGet<T>(key: string, fallback: T): Promise<T> {
  const db = await openDb();
  if (db) {
    try {
      const value = await new Promise<T | undefined>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => resolve(undefined);
      });
      if (value !== undefined && value !== null) return value;
    } catch {
      // fall through to localStorage
    } finally {
      db.close();
    }
  }
  try {
    const raw = localStorage.getItem(`dropscout:${key}`);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as T | null | undefined;
    return parsed !== undefined && parsed !== null ? parsed : fallback;
  } catch {
    return fallback;
  }
}

export async function cacheSet<T>(key: string, value: T): Promise<void> {
  const db = await openDb();
  if (db) {
    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
      return;
    } catch {
      // fall through to localStorage
    } finally {
      db.close();
    }
  }
  try {
    localStorage.setItem(`dropscout:${key}`, JSON.stringify(value));
  } catch {
    // quota exceeded or disabled storage
  }
}
