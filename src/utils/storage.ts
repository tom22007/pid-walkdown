import type {
  ColorPalette,
  ColorPresetId,
  DrawingMetadata,
  LayerKey,
  MarkupItem,
} from '../types/walkdown';

const DB_NAME = 'pid-walkdown-db';
const STORE_NAME = 'sessions';
const ACTIVE_KEY = 'active-session';

export interface StoredWalkdownState {
  pdfBytes: ArrayBuffer;
  metadata: DrawingMetadata;
  presetId: ColorPresetId;
  palette: ColorPalette;
  layerVisibility: Record<LayerKey, boolean>;
  markups: MarkupItem[];
  savedAt: string;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveActiveWalkdown(state: StoredWalkdownState): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(state, ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('IndexedDB save skipped:', err);
  }
}

export async function loadActiveWalkdown(): Promise<StoredWalkdownState | null> {
  try {
    const db = await openDb();
    const result = await new Promise<StoredWalkdownState | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
      req.onsuccess = () => resolve((req.result as StoredWalkdownState | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return result;
  } catch (err) {
    console.warn('IndexedDB load failed:', err);
    return null;
  }
}

export async function clearActiveWalkdown(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch (err) {
    console.warn('IndexedDB clear failed:', err);
  }
}
